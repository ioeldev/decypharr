package repair

import (
	"testing"
	"time"

	"github.com/sirrobot01/decypharr/pkg/storage"
)

func TestLibraryRetentionKeepsReadHistoryAndUserDecisions(t *testing.T) {
	store := newRepairTestStorage(t)
	service := New(Dependencies{Storage: store})
	now := time.Now().Truncate(time.Second)
	started := now.Add(-time.Hour)
	run := &storage.RepairRun{StartedAt: started, CompletedAt: now, Status: storage.RepairRunCompleted}
	var files []*storage.EntryHealth
	sweep := &librarySweep{service: service, run: run}
	previousRead := started.Add(-time.Hour)
	for _, name := range []string{"expired", "recent", "unread", "paused", "removed", "broken", "skipped"} {
		health := &storage.EntryHealth{
			EntryName: name, LibraryFile: &storage.BrokenFile{LibraryAudit: true},
			Status: storage.HealthHealthy, StatusChangedAt: now.Add(-resolvedFindingRetention),
			LastCheckedAt: now, LastOKAt: now, LastFailedAt: now.Add(-40 * 24 * time.Hour),
		}
		switch name {
		case "recent":
			health.StatusChangedAt = health.StatusChangedAt.Add(time.Second)
		case "unread":
			health.LastCheckedAt = previousRead
		case "removed":
			health.LibraryRemoved = true
			health.Status = storage.HealthUnknown
			sweep.removed = append(sweep.removed, name)
		case "broken":
			health.Status = storage.HealthBroken
		case "skipped":
			health.Status = storage.HealthUnknown
			health.LastCheckedAt = previousRead
		}
		files = append(files, health)
		if err := store.SaveEntryHealth(health); err != nil {
			t.Fatal(err)
		}
	}
	if err := service.PauseLibraryIncident("paused", true); err != nil {
		t.Fatal(err)
	}
	sweep.resolutions = files[:4]
	sweep.skippedSeasons = [][]*storage.EntryHealth{files[5:]}
	sweep.reconcileFindings()

	for _, original := range files {
		current, err := store.GetEntryHealth(original.EntryName)
		if err != nil {
			t.Fatal(err)
		}
		archive := original.EntryName == "expired" || original.EntryName == "removed"
		if current.LibraryArchived != archive || !current.LastCheckedAt.Equal(original.LastCheckedAt) || current.Status != original.Status {
			t.Errorf("unexpected retention result for %s: %+v", original.EntryName, current)
		}
		if current.EntryName == "broken" && (len(current.LibrarySkippedEntries) != 1 || current.LibrarySkippedEntries[0] != "skipped") {
			t.Fatal("broken episode lost its skipped sibling")
		}
		if current.EntryName == "paused" && !current.LibraryPaused {
			t.Fatal("concurrent pause lost")
		}
	}

	expired, err := store.GetEntryHealth("expired")
	if err != nil {
		t.Fatal(err)
	}
	expired.Status = storage.HealthBroken
	service.saveHealth(expired)
	if expired.LibraryArchived {
		t.Fatal("new failure stayed archived")
	}
}
