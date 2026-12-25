package repair

import (
	"context"
	"errors"
	"sync"
	"time"

	"github.com/sirrobot01/decypharr/pkg/storage"
	"golang.org/x/sync/errgroup"
)

type librarySweep struct {
	service *Service
	run     *storage.RepairRun
	mu      sync.Mutex
	// Each group starts at the first broken file. The tail has not been read.
	pending        [][]*storage.EntryHealth
	retries        []*storage.EntryHealth
	removed        []string
	resolutions    []*storage.EntryHealth
	skippedSeasons [][]*storage.EntryHealth
}

var errLibraryBusy = errors.New("library_io_busy: all read workers remained occupied for 30 seconds")

func (r *Service) executeLibraryAudit(ctx context.Context, run *storage.RepairRun, opts RunOptions, stop *repairStopState) {
	cfg := r.cfg()
	autoRepair := cfg.AutoRepair
	if opts.AutoRepair != nil {
		autoRepair = *opts.AutoRepair
	}
	run.LibraryReport = &storage.LibraryAuditReport{Targeted: len(opts.LibraryEntries) > 0, AutoRepair: autoRepair}
	sweep := &librarySweep{service: r, run: run}
	err := sweep.execute(ctx, opts, cfg.ReplaceWholeSeason)
	switch {
	case ctx.Err() != nil:
		reason := "library audit cancelled"
		if stop != nil && stop.get() {
			reason = "library audit stopped by schedule"
		}
		// Incomplete scans never dispatch a final batch of repairs.
		r.finalizeRun(run, storage.RepairRunCancelled, "", reason)
	case err != nil:
		r.finalizeRun(run, storage.RepairRunFailed, err.Error(), "")
	default:
		r.finalizeRun(run, storage.RepairRunCompleted, "", "")
		if run.Status == storage.RepairRunCompleted && opts.IgnoreLastChecked && !run.LibraryReport.Targeted {
			sweep.reconcileFindings()
		}
	}
}

func (s *librarySweep) execute(ctx context.Context, opts RunOptions, replaceWholeSeason bool) error {
	selection, err := s.service.collectLibraryAuditFiles(ctx, opts)
	if err != nil {
		return err
	}
	s.removed = selection.removed
	if len(selection.files) == 0 {
		return nil
	}
	s.run.Stats.Candidates = len(selection.files)
	if ready := s.service.libraryMountReady(ctx); ready.status != storage.HealthHealthy {
		return errors.New(ready.reason)
	}

	groups := groupLibraryAuditFiles(selection.files, replaceWholeSeason)
	if !replaceWholeSeason {
		selection.seasonSizes = nil
	}
	for len(groups) > 0 {
		s.run.Stage = storage.RepairStageProbing
		s.service.saveRun(s.run)
		if err := s.scan(ctx, groups, s.service.auditOneLibraryFile); err != nil {
			return err
		}
		if err := s.retryTransientReads(ctx); err != nil {
			return err
		}
		if !s.run.LibraryReport.AutoRepair || s.holdRepairs(selection.seasonSizes) {
			return nil
		}
		if len(s.pending) == 0 {
			return nil
		}
		groups = s.repair(ctx)
	}
	return nil
}

type libraryProbe func(context.Context, *storage.EntryHealth) libraryProbeResult

func (s *librarySweep) scan(ctx context.Context, groups [][]*storage.EntryHealth, probe libraryProbe) error {
	workers, workerCtx := errgroup.WithContext(ctx)
	workers.SetLimit(s.service.workers())
	for _, group := range groups {
		if workerCtx.Err() != nil {
			break
		}
		workers.Go(func() error {
			for index, health := range group {
				if workerCtx.Err() != nil {
					return workerCtx.Err()
				}
				wasBroken := unresolvedLibraryFailure(health)
				result := probe(workerCtx, health)
				if workerCtx.Err() != nil {
					return workerCtx.Err()
				}
				if result.reason == "library_io_busy" {
					return errLibraryBusy
				}
				s.record(group[index:], result, wasBroken)
				if result.status == storage.HealthBroken {
					break
				}
			}
			return nil
		})
	}
	return workers.Wait()
}

func unresolvedLibraryFailure(health *storage.EntryHealth) bool {
	return health.Status == storage.HealthBroken || health.LastFailedAt.After(health.LastOKAt)
}

func (s *librarySweep) record(group []*storage.EntryHealth, result libraryProbeResult, wasBroken bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	stats := &s.run.Stats
	report := s.run.LibraryReport
	stats.Probed++
	switch result.status {
	case storage.HealthHealthy:
		stats.Healthy++
		if !group[0].LastFailedAt.IsZero() && !group[0].LibraryArchived {
			s.resolutions = append(s.resolutions, group[0])
		}
		if wasBroken {
			report.ReadableAgain++
		}
	case storage.HealthBroken:
		stats.Broken++
		if !wasBroken {
			report.NewBroken++
		}
		stats.SkippedSeason += len(group) - 1
		if len(group) > 1 {
			s.skippedSeasons = append(s.skippedSeasons, group)
		}
		s.pending = append(s.pending, group)
	default:
		stats.Unknown++
		switch result.reason {
		case "library_read_timeout":
			report.Timeouts++
		case "library_read_error", "library_open_error", "library_stat_error", "library_inconsistent_read":
			s.retries = append(s.retries, group[0])
		}
	}
	// The UI polls every two seconds. Persist file state immediately, but avoid
	// rewriting the same progress record tens of thousands of times.
	if stats.Probed == 1 || time.Since(s.run.UpdatedAt) >= time.Second {
		s.service.saveRun(s.run)
	}
}

// A second read may clear an inconclusive result, never promote it to a
// destructive action. Do not retry stuck syscalls or amplify a broad outage.
func (s *librarySweep) retryTransientReads(ctx context.Context) error {
	retries := s.retries
	s.retries = nil
	if holdLibraryRepairs(s.run.Stats) {
		return nil
	}
	for _, health := range retries {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		result := s.service.probeLibraryPath(ctx, health.LibraryFile.SourcePath)
		if result.reason == "library_io_busy" {
			return errLibraryBusy
		}
		if ctx.Err() != nil {
			return ctx.Err()
		}
		s.run.LibraryReport.Retried++
		if result.reason == "library_read_timeout" {
			s.run.LibraryReport.Timeouts++
		}
		if result.status != storage.HealthHealthy {
			continue
		}
		if unresolvedLibraryFailure(health) {
			s.run.LibraryReport.ReadableAgain++
		}
		health.Status = storage.HealthHealthy
		health.FailureReason = ""
		health.LastCheckedAt = time.Now()
		health.LastOKAt = health.LastCheckedAt
		health.NextCheckDueAt = health.LastCheckedAt.Add(s.service.recheckInterval())
		s.service.saveHealth(health)
		s.run.Stats.Unknown--
		s.run.Stats.Healthy++
	}
	return nil
}

// Round up so that a scan just below 10% is still eligible for recovery.
func librarySafetyThreshold(files, minimum int) int {
	return max(minimum, (files+9)/10)
}

// Inconclusive reads can indicate a storage outage.
func holdLibraryRepairs(stats storage.RepairRunStats) bool {
	return stats.Broken+stats.Unknown >= librarySafetyThreshold(stats.Probed, 5)
}

func (s *librarySweep) holdRepairs(seasonSizes map[librarySeason]int) bool {
	report := s.run.LibraryReport
	stats := s.run.Stats
	if holdLibraryRepairs(stats) {
		report.RepairsHeld = true
		report.SuspectLimit = librarySafetyThreshold(stats.Probed, 5)
		return true
	}
	// The first broken episode in each season represents all its imported
	// files, including those omitted by the recheck interval. Count once.
	for _, group := range s.pending {
		file := group[0].LibraryFile
		if file.ArrKind != storage.ArrKindSonarr || seasonSizes == nil {
			report.RepairScope++
			continue
		}
		key := seasonOf(file)
		if size, exists := seasonSizes[key]; exists {
			report.RepairScope += size
			seasonSizes[key] = 0
		} else {
			report.RepairScope += len(group)
		}
	}
	// Use the original selection, including skipped siblings. Keep the
	// existing allowance for a normal season in a small or targeted audit.
	report.RepairScopeLimit = librarySafetyThreshold(stats.Candidates, 100)
	report.RepairsHeld = report.RepairScope >= report.RepairScopeLimit
	return report.RepairsHeld
}

func (s *librarySweep) repair(ctx context.Context) [][]*storage.EntryHealth {
	s.run.Stage = storage.RepairStageRepairing
	s.service.saveRun(s.run)
	var remaining [][]*storage.EntryHealth
	for _, group := range s.pending {
		if ctx.Err() != nil {
			break
		}
		s.service.healBrokenEntry(ctx, s.run, &s.mu, group[0])
		// A restored original makes the remaining season files worth checking.
		if len(group) > 1 && group[0].Status == storage.HealthHealthy {
			s.run.Stats.SkippedSeason -= len(group) - 1
			remaining = append(remaining, group[1:])
		}
	}
	s.pending = nil
	return remaining
}
