package repair

import (
	"time"

	"github.com/sirrobot01/decypharr/pkg/storage"
)

const resolvedFindingRetention = 30 * 24 * time.Hour

// Only a completed full audit can retire findings. Keep the health record for
// scheduling and matching a replacement, even after it leaves the findings list.
func (s *librarySweep) reconcileFindings() {
	for _, name := range s.removed {
		s.updateFinding(name, func(current *storage.EntryHealth) bool {
			if !current.LibraryRemoved || current.LibraryPaused {
				return false
			}
			current.LibraryArchived = true
			return true
		})
	}

	cutoff := s.run.CompletedAt.Add(-resolvedFindingRetention)
	for _, health := range s.resolutions {
		if health.LastCheckedAt.Before(s.run.StartedAt) || !canRetireResolution(health, cutoff) {
			continue
		}
		s.updateFinding(health.EntryName, func(current *storage.EntryHealth) bool {
			if !canRetireResolution(current, cutoff) {
				return false
			}
			current.LibraryArchived = true
			return true
		})
	}

	for _, group := range s.skippedSeasons {
		s.recordSkippedEpisodes(group)
	}
}

func canRetireResolution(health *storage.EntryHealth, cutoff time.Time) bool {
	return health.Status == storage.HealthHealthy && !health.LibraryArchived && !health.LibraryPaused &&
		!health.LastFailedAt.IsZero() && health.LastOKAt.After(health.LastFailedAt) &&
		!health.StatusChangedAt.IsZero() && !health.StatusChangedAt.After(cutoff)
}

func (s *librarySweep) recordSkippedEpisodes(group []*storage.EntryHealth) {
	first := group[0]
	// A restored original lets the sweep read the remaining episodes.
	if first.Status != storage.HealthBroken {
		return
	}
	s.updateFinding(first.EntryName, func(current *storage.EntryHealth) bool {
		if current.Status != storage.HealthBroken || !current.LastCheckedAt.Equal(first.LastCheckedAt) {
			return false
		}
		current.LibrarySkippedEntries = make([]string, 0, len(group)-1)
		for _, episode := range group[1:] {
			current.LibrarySkippedEntries = append(current.LibrarySkippedEntries, episode.EntryName)
		}
		return true
	})
}

// Reread under the same lock as pause/resume so a concurrent user decision
// survives. These bookkeeping changes must not advance the last check time.
func (s *librarySweep) updateFinding(name string, update func(*storage.EntryHealth) bool) {
	service := s.service
	service.auditControlMu.Lock()
	defer service.auditControlMu.Unlock()

	health, err := service.storage.GetEntryHealth(name)
	if err == nil && health.LibraryFile != nil && update(health) {
		err = service.storage.SaveEntryHealth(health)
	}
	if err != nil {
		service.logger.Warn().Err(err).Str("entry", name).Msg("Could not reconcile library finding")
	}
}
