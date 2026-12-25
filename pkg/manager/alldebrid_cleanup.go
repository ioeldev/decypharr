package manager

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/go-co-op/gocron/v2"
	"github.com/sirrobot01/decypharr/internal/config"
	"github.com/sirrobot01/decypharr/internal/utils"
	"github.com/sirrobot01/decypharr/pkg/debrid/providers/alldebrid"
	"github.com/sirrobot01/decypharr/pkg/storage"
)

const magnetGracePeriod = 7 * 24 * time.Hour

type cleanupReport struct {
	Failed, Linked, Managed, Observing, Eligible, Changed, Deleted int
}

type cleanupBatch struct {
	client   *alldebrid.AllDebrid
	eligible []alldebrid.FailedMagnet
	report   *cleanupReport
	history  *failureHistory
}

type magnetProtection struct {
	folders    map[string]bool
	files      map[string]bool
	hashes     map[string]bool
	placements map[string]bool
}

func (m *Manager) scheduleAllDebridCleanup(ctx context.Context) error {
	settings := m.config.AllDebridCleanup
	if settings.Mode == "" {
		return nil
	}
	if err := settings.Validate(); err != nil {
		return err
	}
	_, err := m.scheduler.NewJob(gocron.CronJob("0 1 * * *", false), gocron.NewTask(m.runAllDebridCleanup),
		gocron.WithContext(ctx), gocron.WithName("alldebrid-cleanup"), gocron.WithTags("decypharr"),
		gocron.WithSingletonMode(gocron.LimitModeReschedule))
	return err
}

func (m *Manager) runAllDebridCleanup(ctx context.Context) {
	if err := m.checkCleanupIdle(); err != nil {
		m.logger.Info().Err(err).Msg("Deferring AllDebrid cleanup")
		return
	}
	protection, err := m.magnetProtection(ctx)
	if err != nil {
		m.logger.Error().Err(err).Msg("Cannot verify AllDebrid cleanup protections")
		return
	}

	for _, account := range m.config.Debrids {
		if ctx.Err() != nil {
			return
		}
		client, ok := m.ProviderClient(account.Name).(*alldebrid.AllDebrid)
		if !ok {
			continue
		}
		if err := m.checkCleanupIdle(); err != nil {
			m.logger.Info().Err(err).Msg("Deferring remaining AllDebrid accounts")
			return
		}
		report, err := m.cleanFailedMagnets(ctx, client, protection)
		if err != nil {
			m.logger.Error().Err(err).Str("account", account.Name).Msg("AllDebrid cleanup stopped")
		}
		m.logger.Info().Str("account", account.Name).Str("mode", m.config.AllDebridCleanup.Mode).
			Interface("counts", report).Msg("AllDebrid cleanup summary")
	}
}

func (m *Manager) checkCleanupIdle() error {
	if m.arrService == nil || m.repair == nil || !m.queueRestored.Load() {
		return errors.New("recovery or queue state unavailable")
	}
	if m.repair.IsRunning() || m.arrService.HasPendingRecovery() || m.fixer.inFlightRepairs.Size() > 0 {
		return errors.New("repair or recovery pending")
	}
	if m.jobQueue.Len() > 0 || m.jobQueue.ActiveCount() > 0 || m.processingEntries.Size() > 0 {
		return errors.New("download work pending")
	}
	return nil
}

func (m *Manager) cleanFailedMagnets(ctx context.Context, client *alldebrid.AllDebrid, protection magnetProtection) (cleanupReport, error) {
	var report cleanupReport
	failed, err := client.FailedMagnets(ctx)
	if err != nil {
		return report, err
	}
	path := filepath.Join(config.GetMainPath(), "db", "alldebrid-cleanup-"+recoveryProviderFingerprint(client)+".json")
	history, err := loadFailureHistory(path)
	if err != nil {
		return report, err
	}

	now := time.Now().UTC()
	account := client.Config().Name
	report.Failed = len(failed)
	var eligible []alldebrid.FailedMagnet
	for _, magnet := range failed {
		switch {
		case protection.linked(magnet):
			report.Linked++
		case protection.hashes[magnet.Hash] || protection.placements[account+":"+magnet.ID]:
			report.Managed++
		case history.observe(magnet, now):
			eligible = append(eligible, magnet)
		default:
			report.Observing++
		}
	}
	report.Eligible = len(eligible)
	if err := history.save(path, now); err != nil {
		return report, err
	}

	run := cleanupBatch{client: client, eligible: eligible, report: &report, history: history}
	err = m.applyMagnetCleanup(ctx, run)
	if report.Changed+report.Deleted > 0 {
		err = errors.Join(err, history.save(path, now))
	}
	return report, err
}

func (m *Manager) applyMagnetCleanup(ctx context.Context, batch cleanupBatch) error {
	account := batch.client.Config().Name
	mode := m.config.AllDebridCleanup.Mode
	for _, magnet := range batch.eligible {
		if err := ctx.Err(); err != nil {
			return err
		}
		if mode != config.CleanupDelete {
			m.logger.Info().Str("account", account).Str("magnet_id", magnet.ID).Int("status_code", magnet.StatusCode).
				Msg("Would delete expired or failed AllDebrid magnet")
			continue
		}
		if err := m.checkCleanupIdle(); err != nil {
			return err
		}
		deleted, err := batch.client.DeleteFailedMagnet(ctx, magnet, func() error {
			return m.checkMagnetUnused(magnet.Hash)
		})
		if err != nil {
			return fmt.Errorf("delete magnet %s: %w", magnet.ID, err)
		}
		delete(batch.history.Failures, magnet.ID)
		if !deleted {
			batch.report.Changed++
			continue
		}
		batch.report.Deleted++
		m.logger.Info().Str("account", account).Str("magnet_id", magnet.ID).Int("status_code", magnet.StatusCode).
			Msg("Deleted expired or failed AllDebrid magnet after seven days")
	}
	return nil
}

func (m *Manager) checkMagnetUnused(hash string) error {
	if err := m.checkCleanupIdle(); err != nil {
		return err
	}
	exists, err := m.storage.Exists(hash)
	if err != nil {
		return err
	}
	if exists || m.storage.IsQueued(hash) {
		return errors.New("magnet is now managed or queued")
	}
	return nil
}

func (m *Manager) magnetProtection(ctx context.Context) (magnetProtection, error) {
	protection := magnetProtection{folders: map[string]bool{}, files: map[string]bool{}, hashes: map[string]bool{}, placements: map[string]bool{}}
	for _, root := range m.config.AllDebridCleanup.LibraryRoots {
		if err := protection.scanLibrary(ctx, root); err != nil {
			return protection, err
		}
	}
	for _, binding := range m.arrService.Index().All() {
		protection.hashes[strings.ToLower(binding.EntryID)] = true
		protection.hashes[strings.ToLower(binding.DownloadID)] = true
	}

	err := m.storage.ForEachStoredOrQueued(func(entry *storage.Entry) error {
		protection.hashes[strings.ToLower(entry.InfoHash)] = true
		for provider, placement := range entry.Providers {
			if placement != nil {
				protection.placements[provider+":"+placement.ID] = true
				protection.placements[placement.Provider+":"+placement.ID] = true
			}
		}
		for _, file := range entry.Files {
			protection.hashes[strings.ToLower(file.InfoHash)] = true
		}
		return ctx.Err()
	})
	return protection, err
}

// Read link text only. Following a dangling link can trigger DFS stream recovery.
func (protection magnetProtection) scanLibrary(ctx context.Context, root string) error {
	links := 0
	err := filepath.WalkDir(root, func(path string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if err := ctx.Err(); err != nil {
			return err
		}
		if path == root && !entry.IsDir() {
			return errors.New("expected a library directory")
		}
		if entry.Type()&fs.ModeSymlink == 0 {
			return nil
		}
		target, err := os.Readlink(path)
		if err != nil {
			return err
		}
		if !filepath.IsAbs(target) {
			target = filepath.Join(filepath.Dir(path), target)
		}
		protection.folders[strings.ToLower(filepath.Base(filepath.Dir(target)))] = true
		protection.files[strings.ToLower(filepath.Base(target))] = true
		links++
		return nil
	})
	if err != nil {
		return err
	}
	if links == 0 {
		return fmt.Errorf("no symlinks in library root %q", root)
	}
	return nil
}

func (protection magnetProtection) linked(magnet alldebrid.FailedMagnet) bool {
	name := strings.ToLower(filepath.Base(magnet.Name))
	return protection.files[name] || protection.folders[name] || protection.folders[utils.RemoveExtension(name)] || protection.folders[magnet.Hash]
}
