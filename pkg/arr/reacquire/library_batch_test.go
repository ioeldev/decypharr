package reacquire

import (
	"fmt"
	"sync/atomic"
	"testing"
	"time"

	"github.com/sirrobot01/decypharr/internal/config"
	"github.com/sirrobot01/decypharr/pkg/arr"
)

func TestLibraryBatchSurvivesRestartAndLimitsActiveReplacements(t *testing.T) {
	configureRepairQueueTest(t)
	if _, err := config.Update(func(settings *config.Config) error {
		settings.Repair.QueueBatchSize = 50
		settings.Repair.QueueMaxActive = 30
		return nil
	}); err != nil {
		t.Fatal(err)
	}

	var clock atomic.Int64
	clock.Store(time.Now().UnixNano())
	now := func() time.Time { return time.Unix(0, clock.Load()) }
	directory := t.TempDir()
	openQueue := func() *Service {
		service, err := NewService(ServiceOptions{Directory: directory})
		if err != nil {
			t.Fatal(err)
		}
		service.now = now
		if err := service.Start(t.Context()); err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { _ = service.Close() })
		return service
	}

	service := openQueue()
	for id := 1; id <= 21; id++ {
		movie := libraryMovieBinding(id)
		if _, err := service.enqueueLibrary(Request{EntryID: movie.EntryID, FileID: movie.EntryFileID, Cause: CauseRepair}, movie); err != nil {
			t.Fatal(err)
		}
		clock.Add(int64(time.Millisecond))
	}

	var firstID string
	for slot := 1; slot <= 20; slot++ {
		if slot == 20 {
			if err := service.Close(); err != nil {
				t.Fatal(err)
			}
			service = openQueue()
			if status := service.RepairQueueStatus(); status.LibraryInBatch != 19 || status.LibraryBatchSize != 20 || status.LibraryMaxActive != 20 {
				t.Fatalf("lost the partial library batch on restart: %+v", status)
			}
		}
		job, ok := service.nextJob()
		if !ok || !job.LibraryAudit {
			t.Fatalf("no library job for slot %d", slot)
		}
		if slot == 1 {
			firstID = job.ID
		}
		if err := service.reserveRepairDispatch(job); err != nil {
			t.Fatal(err)
		}
		if _, err := service.updateJobDurable(job.ID, StatusWaitingForImport, nil); err != nil {
			t.Fatal(err)
		}
		clock.Add(int64(10 * time.Second))
	}

	status := service.RepairQueueStatus()
	if status.LibraryInBatch != 0 || status.InBatch != 0 || status.Queued != 1 || !status.NextAllowedAt.Equal(now().Add(50*time.Second)) {
		t.Fatalf("the twentieth replacement did not start a cooldown: %+v", status)
	}
	clock.Add(int64(50 * time.Second))
	if _, ok := service.nextJob(); ok {
		t.Fatal("started a twenty-first library job while twenty imports were still pending")
	}
	if _, err := service.updateJobDurable(firstID, StatusReady, nil); err != nil {
		t.Fatal(err)
	}
	if next, ok := service.nextJob(); !ok || next.Bindings[0].MovieID != 21 {
		t.Fatal("the next batch did not resume when capacity became available")
	}
}

func TestLibraryBatchRespectsSmallerSharedQueue(t *testing.T) {
	configureRepairQueueTest(t)
	service, err := NewService(ServiceOptions{Directory: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	var clock atomic.Int64
	clock.Store(time.Now().UnixNano())
	service.now = func() time.Time { return time.Unix(0, clock.Load()) }
	if err := service.Start(t.Context()); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = service.Close() })

	provider := Job{Status: StatusQueued, Cause: CauseRepair}
	if err := service.reserveRepairDispatch(provider); err != nil {
		t.Fatal(err)
	}
	if status := service.RepairQueueStatus(); status.LibraryInBatch != 0 || status.LibraryBatchSize != 2 || status.LibraryMaxActive != 1 {
		t.Fatalf("incorrect library limits: %+v", status)
	}
	clock.Add(int64(10 * time.Second))
	retry := Job{Status: StatusRetryScheduled, LibraryAudit: true, Cause: CauseRepair}
	if err := service.reserveRepairDispatch(retry); err != nil {
		t.Fatal(err)
	}
	if status := service.RepairQueueStatus(); status.InBatch != 0 || status.LibraryInBatch != 0 || !status.NextAllowedAt.Equal(service.now().Add(time.Minute)) {
		t.Fatalf("library retry ignored the smaller shared batch: %+v", status)
	}
}

func TestLibraryMovieBatchSlotExcludesOtherMoviesInDownload(t *testing.T) {
	configureRepairQueueTest(t)
	service, err := NewService(ServiceOptions{Directory: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	if err := service.Start(t.Context()); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = service.Close() })

	for id := 1; id <= 2; id++ {
		movie := libraryMovieBinding(id)
		movie.DownloadID = "collection"
		if err := service.UpsertBinding(movie); err != nil {
			t.Fatal(err)
		}
	}
	first := libraryMovieBinding(1)
	first.DownloadID = "collection"
	job, err := service.enqueueLibrary(Request{Cause: CauseRepair, EntryID: first.EntryID, FileID: first.EntryFileID}, first)
	if err != nil || len(job.Bindings) != 1 || job.Bindings[0].MovieID != 1 {
		t.Fatalf("movie repair included an unrelated title: %+v, %v", job, err)
	}
}

func libraryMovieBinding(id int) Binding {
	return Binding{
		ArrName: "movies", ArrType: arr.Radarr, ArrInstanceFingerprint: testArrInstanceFingerprint,
		EntryID: fmt.Sprint("movie", id), EntryFileID: fmt.Sprint("file", id), ArrFileID: id,
		LibraryPath: fmt.Sprintf("/movies/%d.mkv", id), MovieID: id, Confidence: ConfidenceExactPath,
	}
}
