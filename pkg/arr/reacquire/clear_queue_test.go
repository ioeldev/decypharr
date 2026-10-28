package reacquire

import (
	"testing"
	"time"
)

func TestClearRepairQueuePreservesActiveWorkAndHistory(t *testing.T) {
	configureRepairQueueTest(t)
	directory := t.TempDir()
	service, err := NewService(ServiceOptions{Directory: directory})
	if err != nil {
		t.Fatal(err)
	}
	if err := service.Start(t.Context()); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = service.Close() })

	queued := queuedRepairForTest(t, service, 1, CauseRepair)
	retry := queuedRepairForTest(t, service, 2, CauseRepair)
	if _, err := service.updateJobDurable(retry.ID, StatusRetryScheduled, func(job *Job) { job.RetryAt = time.Now().Add(time.Hour) }); err != nil {
		t.Fatal(err)
	}
	claimed := queuedRepairForTest(t, service, 3, CauseRepair)
	service.jobsMu.Lock()
	service.executing[claimed.ID] = *claimed
	service.jobsMu.Unlock()
	active := queuedRepairForTest(t, service, 4, CauseRepair)
	if _, err := service.updateJobDurable(active.ID, StatusWaitingForImport, nil); err != nil {
		t.Fatal(err)
	}
	manual := queuedRepairForTest(t, service, 5, CauseManual)
	if _, err := service.PauseJob(queued.ID, true); err != nil {
		t.Fatal(err)
	}

	preview := service.ClearableRepairJobs()
	if len(preview) != 2 {
		t.Fatalf("preview = %v", preview)
	}
	newer := queuedRepairForTest(t, service, 6, CauseRepair)
	result, err := service.ClearRepairQueue(append(preview, claimed.ID, active.ID, manual.ID, queued.ID))
	if err != nil || result.Cancelled != 2 || result.Skipped != 3 {
		t.Fatalf("result = %+v, error = %v", result, err)
	}
	for _, original := range []*Job{queued, retry} {
		job, _ := service.Job(original.ID)
		if job.Status != StatusCancelled || job.CompletedAt.IsZero() || !job.RetryAt.IsZero() {
			t.Fatalf("cancelled job = %+v", job)
		}
		stored, found, err := service.jobRepository.Get(job.ID)
		if err != nil || !found || stored.Status != StatusCancelled {
			t.Fatalf("persisted job = %+v, %v", stored, err)
		}
	}
	for _, original := range []*Job{claimed, active, manual, newer} {
		job, _ := service.Job(original.ID)
		if job.Status == StatusCancelled {
			t.Fatalf("protected job cancelled: %s", job.ID)
		}
	}
	replacement := queuedRepairForTest(t, service, 1, CauseRepair)
	if replacement.ID == queued.ID {
		t.Fatal("cancelled job still holds media guard")
	}
	if err := service.Close(); err != nil {
		t.Fatal(err)
	}
	restarted, err := NewService(ServiceOptions{Directory: directory})
	if err != nil {
		t.Fatal(err)
	}
	if err := restarted.Start(t.Context()); err != nil {
		t.Fatal(err)
	}
	defer restarted.Close()
	job, found := restarted.Job(retry.ID)
	if !found || job.Status != StatusCancelled {
		t.Fatalf("cancelled retry resumed after restart: %+v", job)
	}
}

func TestClearRepairQueueRechecksEligibility(t *testing.T) {
	configureRepairQueueTest(t)
	service, err := NewService(ServiceOptions{Directory: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	if err := service.Start(t.Context()); err != nil {
		t.Fatal(err)
	}
	defer service.Close()
	job := queuedRepairForTest(t, service, 1, CauseRepair)
	preview := service.ClearableRepairJobs()
	service.jobsMu.Lock()
	service.executing[job.ID] = *job
	service.jobsMu.Unlock()
	result, err := service.ClearRepairQueue(preview)
	if err != nil || result.Cancelled != 0 || result.Skipped != 1 {
		t.Fatalf("result = %+v, %v", result, err)
	}
}

func TestClearQueueProtectsUncertainAndUncachedWork(t *testing.T) {
	service := &Service{executing: make(map[string]Job)}
	for _, test := range []struct {
		name string
		job  Job
	}{
		{"started queued job", Job{Cause: CauseRepair, Status: StatusQueued, StartedAt: time.Now()}},
		{"uncertain action", Job{Cause: CauseRepair, Status: StatusRetryScheduled, Mutations: []Mutation{{State: MutationIntent, Attempts: 1}}}},
		{"uncached waiting", Job{Cause: CauseRepair, Status: StatusRetryScheduled, Uncached: &UncachedRecovery{Phase: UncachedWaiting}}},
		{"reserved uncached", Job{Cause: CauseRepair, Status: StatusRetryScheduled, Uncached: &UncachedRecovery{Phase: UncachedComplete, Reserved: true}}},
		{"needs attention", Job{Cause: CauseRepair, Status: StatusNeedsAttention}},
	} {
		t.Run(test.name, func(t *testing.T) {
			if service.canCancelQueuedRepairLocked(test.job) {
				t.Fatal("unsafe job eligible for cancellation")
			}
		})
	}
}
