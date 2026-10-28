package reacquire

import (
	"fmt"
	"slices"
)

type ClearQueueResult struct {
	Cancelled int `json:"cancelled"`
	Skipped   int `json:"skipped"`
}

// ClearableRepairJobs is a preview; eligibility is checked again on confirmation.
func (s *Service) ClearableRepairJobs() []string {
	s.jobsMu.RLock()
	defer s.jobsMu.RUnlock()
	ids := make([]string, 0)
	for _, job := range s.jobs {
		if s.canCancelQueuedRepairLocked(job) {
			ids = append(ids, job.ID)
		}
	}
	slices.Sort(ids)
	return ids
}

// ClearRepairQueue only cancels the confirmed snapshot, never newly enqueued work.
func (s *Service) ClearRepairQueue(ids []string) (ClearQueueResult, error) {
	result := ClearQueueResult{}
	release, err := s.beginOperation()
	if err != nil {
		return result, err
	}
	defer release()
	defer s.signal()

	s.jobsMu.Lock()
	defer s.jobsMu.Unlock()
	seen := make(map[string]bool)
	for _, id := range ids {
		if seen[id] {
			continue
		}
		seen[id] = true
		job, exists := s.jobs[id]
		if !exists || !s.canCancelQueuedRepairLocked(job) {
			result.Skipped++
			continue
		}
		_, err := s.updateJobStateLocked(id, StatusCancelled, func(current *Job) {
			current.LastError = "Cancelled by user when clearing the repair queue"
			current.Paused = false
		}, true, &job)
		if err != nil {
			return result, fmt.Errorf("clear repair queue after cancelling %d jobs: %w", result.Cancelled, err)
		}
		result.Cancelled++
	}
	return result, nil
}

func (s *Service) canCancelQueuedRepairLocked(job Job) bool {
	if job.Cause != CauseRepair || !job.newDispatch() {
		return false
	}
	if _, executing := s.executing[job.ID]; executing {
		return false
	}
	if job.Uncached != nil && (job.Uncached.Reserved || job.Uncached.Phase != UncachedComplete) {
		return false
	}
	for _, mutation := range job.Mutations {
		if mutation.State == MutationIntent && mutation.Attempts > 0 {
			return false
		}
	}
	return true
}
