package manager

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/go-co-op/gocron/v2"
	"github.com/puzpuzpuz/xsync/v4"
	"github.com/sirrobot01/decypharr/internal/config"
	"github.com/sirrobot01/decypharr/pkg/arr/reacquire"
	"github.com/sirrobot01/decypharr/pkg/debrid/providers/alldebrid"
	"github.com/sirrobot01/decypharr/pkg/repair"
	"github.com/sirrobot01/decypharr/pkg/storage"
)

func TestMagnetFailureHistoryRequiresSevenDays(t *testing.T) {
	path := filepath.Join(t.TempDir(), "history.json")
	now := time.Now().UTC()
	magnet := alldebrid.FailedMagnet{Hash: strings.Repeat("a", 40), ID: "1", StatusCode: 11, Uploaded: 100}
	for day := 0; day <= 7; day++ {
		history, err := loadFailureHistory(path)
		if err != nil {
			t.Fatal(err)
		}
		scan := now.AddDate(0, 0, day)
		if history.observe(magnet, scan) != (day == 7) {
			t.Fatalf("wrong eligibility on day %d", day)
		}
		if err := history.save(path, scan); err != nil {
			t.Fatal(err)
		}
	}
	history, err := loadFailureHistory(path)
	if err != nil {
		t.Fatal(err)
	}
	if history.observe(magnet, now.AddDate(0, 0, 9)) {
		t.Error("missed scan did not reset age")
	}
	magnet.StatusCode = 7
	if history.observe(magnet, now.AddDate(0, 0, 8)) {
		t.Error("different error kept age")
	}
	magnet.StatusCode = 11
	magnet.Hash = strings.Repeat("b", 40)
	if history.observe(magnet, now.AddDate(0, 0, 8)) {
		t.Error("changed hash kept age")
	}
	if err := os.WriteFile(path, []byte("{"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := loadFailureHistory(path); err == nil {
		t.Error("ignored damaged state")
	}
}

func newCleanupManager(t *testing.T) *Manager {
	t.Helper()
	oldPath := config.GetMainPath()
	config.Reset()
	config.SetConfigPath(t.TempDir())
	t.Cleanup(func() { config.Reset(); config.SetConfigPath(oldPath) })
	manager, _, _ := recoveryManagerFixture(t)
	manager.config = &config.Config{AllDebridCleanup: config.AllDebridCleanup{Mode: config.CleanupDryRun, LibraryRoots: []string{t.TempDir()}}}
	manager.repair = &repair.Service{}
	service, err := reacquire.NewService(reacquire.ServiceOptions{Directory: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = service.Close() })
	manager.arrService = service
	manager.queueRestored.Store(true)
	manager.jobQueue = &JobQueue{}
	manager.processingEntries = xsync.NewMap[string, struct{}]()
	manager.fixer = NewFixer(manager)
	if err := os.MkdirAll(filepath.Join(config.GetMainPath(), "db"), 0700); err != nil {
		t.Fatal(err)
	}
	return manager
}

func TestCleanupProtectsSymlinksBindingsPlacementsAndQueue(t *testing.T) {
	manager := newCleanupManager(t)
	root := manager.config.AllDebridCleanup.LibraryRoots[0]
	if _, err := manager.magnetProtection(t.Context()); err == nil {
		t.Fatal("empty library accepted")
	}
	if err := os.Symlink("/mnt/remote/__all__/Season/episode.mkv", filepath.Join(root, "dangling")); err != nil {
		t.Fatal(err)
	}
	if err := manager.storage.AddOrUpdate(&storage.Entry{InfoHash: "split", Name: "show", Providers: map[string]*storage.ProviderEntry{"account": {Provider: "account", ID: "42"}}}); err != nil {
		t.Fatal(err)
	}
	if err := manager.storage.AddQueue(&storage.Entry{InfoHash: "queued", Name: "pending"}); err != nil {
		t.Fatal(err)
	}
	if err := manager.arrService.Index().Upsert(reacquire.Binding{EntryID: "entry", EntryFileID: "file", DownloadID: "DOWNLOAD", ArrName: "sonarr"}); err != nil {
		t.Fatal(err)
	}
	protection, err := manager.magnetProtection(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	if !protection.linked(alldebrid.FailedMagnet{Name: "season.mkv"}) || !protection.linked(alldebrid.FailedMagnet{Name: "Episode.mkv"}) || !protection.hashes["queued"] ||
		!protection.hashes["split"] || !protection.hashes["download"] || !protection.placements["account:42"] {
		t.Fatalf("missing protections: %+v", protection)
	}
	if manager.checkMagnetUnused("queued") == nil || manager.checkMagnetUnused("split") == nil {
		t.Error("accepted queued or managed magnet")
	}
	manager.fixer.inFlightRepairs.Store("busy", &FixerRequest{})
	if manager.checkCleanupIdle() == nil {
		t.Fatal("ignored in-flight fix")
	}
}

func TestCleanupDryRunThenDelete(t *testing.T) {
	manager := newCleanupManager(t)
	hash := strings.Repeat("a", 40)
	var deletes atomic.Int32
	var startRepair atomic.Bool
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/v4.1/magnet/status":
			if r.URL.Query().Get("id") != "" && startRepair.Load() {
				manager.fixer.inFlightRepairs.Store(hash, &FixerRequest{})
			}
			fmt.Fprintf(w, `{"status":"success","data":{"magnets":[{"id":42,"hash":"%s","statusCode":11,"uploadDate":100,"filename":"Movie"}]}}`, hash)
		case "/v4/magnet/delete":
			deletes.Add(1)
			fmt.Fprint(w, `{"status":"success","data":{"message":"deleted"}}`)
		default:
			t.Error("unexpected request")
		}
	}))
	defer server.Close()
	client, err := alldebrid.New(config.Debrid{Name: "test", Provider: "alldebrid"}, nil)
	if err != nil {
		t.Fatal(err)
	}
	client.Host = server.URL + "/v4.1"
	protection := magnetProtection{}
	report, err := manager.cleanFailedMagnets(t.Context(), client, protection)
	if err != nil || report.Observing != 1 || deletes.Load() != 0 {
		t.Fatalf("first scan %+v %v", report, err)
	}
	path := filepath.Join(config.GetMainPath(), "db", "alldebrid-cleanup-"+recoveryProviderFingerprint(client)+".json")
	history, err := loadFailureHistory(path)
	if err != nil {
		t.Fatal(err)
	}
	observation := history.previous["42"]
	observation.FirstSeen = time.Now().Add(-8 * 24 * time.Hour)
	history.Failures["42"] = observation
	if err := history.save(path, time.Now().Add(-24*time.Hour)); err != nil {
		t.Fatal(err)
	}
	report, err = manager.cleanFailedMagnets(t.Context(), client, protection)
	if err != nil || report.Eligible != 1 || deletes.Load() != 0 {
		t.Fatalf("dry run %+v %v", report, err)
	}
	manager.config.AllDebridCleanup.Mode = config.CleanupDelete
	startRepair.Store(true)
	report, err = manager.cleanFailedMagnets(t.Context(), client, protection)
	if err == nil || report.Deleted != 0 || deletes.Load() != 0 {
		t.Fatalf("ignored new repair %+v %v", report, err)
	}
	manager.fixer.inFlightRepairs.Delete(hash)
	startRepair.Store(false)
	report, err = manager.cleanFailedMagnets(t.Context(), client, protection)
	if err != nil || report.Deleted != 1 || deletes.Load() != 1 {
		t.Fatalf("delete %+v %v", report, err)
	}
}

func TestCleanupScheduleIsOptIn(t *testing.T) {
	scheduler, err := gocron.NewScheduler()
	if err != nil {
		t.Fatal(err)
	}
	defer scheduler.Shutdown()
	manager := &Manager{config: &config.Config{}, scheduler: scheduler}
	if err := manager.scheduleAllDebridCleanup(t.Context()); err != nil || len(scheduler.Jobs()) != 0 {
		t.Fatal("unexpected default schedule")
	}
	manager.config.AllDebridCleanup = config.AllDebridCleanup{Mode: "unknown", LibraryRoots: []string{t.TempDir()}}
	if err := manager.scheduleAllDebridCleanup(t.Context()); err == nil {
		t.Fatal("invalid mode accepted")
	}
	manager.config.AllDebridCleanup.Mode = config.CleanupDryRun
	if err := manager.scheduleAllDebridCleanup(t.Context()); err != nil || len(scheduler.Jobs()) != 1 {
		t.Fatalf("schedule: %v", err)
	}
}
