package repair

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/sirrobot01/decypharr/internal/config"
	"github.com/sirrobot01/decypharr/pkg/arr"
	"github.com/sirrobot01/decypharr/pkg/arr/reacquire"
	"github.com/sirrobot01/decypharr/pkg/storage"
)

func TestLibraryAuditSafetyThresholds(t *testing.T) {
	for _, test := range []struct {
		probed, broken, unknown int
		hold                    bool
	}{
		{4, 4, 0, false},
		{50, 5, 0, true},
		{50, 1, 4, true},
		{51, 5, 0, false},
		{46000, 99, 0, false},
		{46000, 100, 0, false},
		{16987, 147, 8, false},
		{46557, 4655, 0, false},
		{46557, 4655, 1, true},
		{46000, 1, 25000, true},
	} {
		stats := storage.RepairRunStats{Probed: test.probed, Broken: test.broken, Unknown: test.unknown}
		if holdLibraryRepairs(stats) != test.hold {
			t.Errorf("unexpected protection decision for %+v", stats)
		}
	}
}

func TestLibraryAuditContinuesAfterTimeoutAndStopsOnSaturation(t *testing.T) {
	setLibraryWorkers(t, 2)
	service := New(Dependencies{Storage: newRepairTestStorage(t)})
	run := &storage.RepairRun{ID: "timeout", LibraryReport: &storage.LibraryAuditReport{AutoRepair: true}}
	sweep := &librarySweep{service: service, run: run}
	blocked := make(chan struct{})
	defer close(blocked)

	probe := func(ctx context.Context, health *storage.EntryHealth) libraryProbeResult {
		return service.boundedLibraryIO(ctx, 40*time.Millisecond, func() libraryProbeResult {
			if health.EntryName == "blocked" {
				<-blocked
			}
			return libraryProbeResult{status: storage.HealthHealthy}
		})
	}
	group := []*storage.EntryHealth{{EntryName: "blocked"}, {EntryName: "works", LastFailedAt: time.Now()}}
	if err := sweep.scan(t.Context(), [][]*storage.EntryHealth{group}, probe); err != nil {
		t.Fatal(err)
	}
	if run.Stats.Probed != 2 || run.Stats.Unknown != 1 || run.Stats.Healthy != 1 || run.LibraryReport.Timeouts != 1 || run.LibraryReport.ReadableAgain != 1 {
		t.Fatalf("unexpected result %+v, %+v", run.Stats, run.LibraryReport)
	}
	if err := sweep.scan(t.Context(), [][]*storage.EntryHealth{group}, probe); !errors.Is(err, errLibraryBusy) {
		t.Fatalf("expected saturation, got %v", err)
	}
	if libraryProbeCount(service) != 2 || run.Stats.Probed != 3 || run.Stats.Unknown != 2 {
		t.Fatalf("saturation leaked workers or marked an untested file: %+v", run.Stats)
	}
}

func TestLibrarySweepRetriesTransientErrorsWithoutDoubleCounting(t *testing.T) {
	store := newRepairTestStorage(t)
	service := New(Dependencies{Storage: store})
	run := &storage.RepairRun{ID: "transient", LibraryReport: &storage.LibraryAuditReport{}}
	sweep := &librarySweep{service: service, run: run}
	path := filepath.Join(t.TempDir(), "film.mkv")
	writeLibrarySample(t, path)
	health := &storage.EntryHealth{EntryName: "film", Status: storage.HealthUnknown, LastFailedAt: time.Now().Add(-time.Hour),
		LibraryFile: &storage.BrokenFile{SourcePath: path}}
	sweep.record([]*storage.EntryHealth{health}, libraryProbeResult{storage.HealthUnknown, "library_read_error"}, true)
	if err := sweep.retryTransientReads(t.Context()); err != nil {
		t.Fatal(err)
	}
	saved, err := store.GetEntryHealth("film")
	if err != nil || saved.Status != storage.HealthHealthy || saved.LastOKAt.IsZero() {
		t.Fatalf("retry was not persisted: %+v, %v", saved, err)
	}
	if run.Stats.Probed != 1 || run.Stats.Unknown != 0 || run.Stats.Healthy != 1 || run.LibraryReport.Retried != 1 || run.LibraryReport.ReadableAgain != 1 {
		t.Fatalf("incorrect retry totals %+v, %+v", run.Stats, run.LibraryReport)
	}
}

func TestLibrarySweepCancellationPreservesPreviousHealth(t *testing.T) {
	store := newRepairTestStorage(t)
	service := New(Dependencies{Storage: store})
	health := &storage.EntryHealth{EntryName: "cancelled", Status: storage.HealthHealthy, LibraryFile: &storage.BrokenFile{}}
	if err := store.SaveEntryHealth(health); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	service.auditOneLibraryFile(ctx, health)
	saved, err := store.GetEntryHealth("cancelled")
	if err != nil || saved.Status != storage.HealthHealthy || !saved.LastCheckedAt.IsZero() {
		t.Fatalf("cancelled probe changed health: %+v %v", saved, err)
	}
}

func TestLibraryRecoverySamplesConfirmedPackOnly(t *testing.T) {
	store := newRepairTestStorage(t)
	dir := t.TempDir()
	old := config.Get().Mount
	t.Cleanup(func() { _, _ = config.Update(func(c *config.Config) error { c.Mount = old; return nil }) })
	if _, err := config.Update(func(c *config.Config) error { c.Mount.MountPath = dir; c.Mount.Type = "dfs"; return nil }); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "version.txt"), []byte("mounted"), 0600); err != nil {
		t.Fatal(err)
	}
	writeLibrarySample(t, filepath.Join(dir, "one.mkv"))
	writeLibrarySample(t, filepath.Join(dir, "two.mkv"))
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/v3/episodefile":
			fmt.Fprintf(w, `[{"id":31,"seriesId":4,"seasonNumber":2,"path":"%s/one.mkv"},{"id":32,"seriesId":4,"seasonNumber":2,"path":"%s/two.mkv"}]`, dir, dir)
		case "/api/v3/episode":
			fmt.Fprint(w, `[{"id":1,"episodeFileId":31},{"id":2,"episodeFileId":32}]`)
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()
	instance := arr.Arr{Name: "tv", Host: server.URL, Type: arr.Sonarr, Token: "test"}
	registry := arr.New()
	registry.AddOrUpdate(instance)
	service := New(Dependencies{Storage: store, Arrs: registry})
	job := reacquire.Job{ID: "pack", ArrType: arr.Sonarr, Strategy: reacquire.StrategySeasonPackFirst,
		Status: reacquire.StatusReady, Mutations: []reacquire.Mutation{{Kind: reacquire.MutationReleaseGrab, State: reacquire.MutationConfirmed}}}
	for episode := 1; episode <= 2; episode++ {
		job.Bindings = append(job.Bindings, reacquire.Binding{ArrName: "tv", ArrInstanceFingerprint: instance.Fingerprint(),
			ArrFileID: episode, EpisodeIDs: []int{episode}, SeriesID: 4, SeasonNumber: 2})
		health := &storage.EntryHealth{EntryName: fmt.Sprint(episode), Status: storage.HealthBroken,
			LastFailedAt: time.Now().Add(-time.Duration(episode) * time.Hour),
			LibraryFile: &storage.BrokenFile{ArrName: "tv", ArrFingerprint: instance.Fingerprint(), ArrKind: storage.ArrKindSonarr,
				MediaID: 4, ArrFileID: episode, EpisodeID: episode, SeasonNumber: 2}}
		if err := store.SaveEntryHealth(health); err != nil {
			t.Fatal(err)
		}
	}
	service.VerifyLibraryRecovery(t.Context(), job)
	first, err := store.GetEntryHealth("1")
	if err != nil || first.PackSampleJobID != job.ID || first.Status != storage.HealthHealthy || first.LibraryFile.ArrFileID != 31 {
		t.Fatalf("wrong sample: %+v %v", first, err)
	}
	second, err := store.GetEntryHealth("2")
	if err != nil || second.Status != storage.HealthBroken || !second.LastCheckedAt.IsZero() {
		t.Fatalf("an unsampled episode was changed: %+v %v", second, err)
	}
	job.ReplacementDownloadIDs = []string{"a", "b"}
	if importedSeasonPack(job) {
		t.Fatal("multiple downloads treated as one pack")
	}
	job.ReplacementDownloadIDs = nil
	job.Mutations[0].Kind = reacquire.MutationEpisodeSearch
	service.VerifyLibraryRecovery(t.Context(), job)
	second, err = store.GetEntryHealth("2")
	if err != nil || second.Status != storage.HealthHealthy || second.PackSampleJobID != "" {
		t.Fatalf("individual episode fallback skipped a read: %+v %v", second, err)
	}
}

func TestLibraryNotificationDistinguishesRestoredFromQueued(t *testing.T) {
	run := &storage.RepairRun{Stats: storage.RepairRunStats{Queued: 3, Restored: 1}, LibraryReport: &storage.LibraryAuditReport{NewBroken: 4}}
	text := discordContextFor(run)
	if !strings.Contains(text, "1 restored immediately") || !strings.Contains(text, "3 queued") || !strings.Contains(text, "4 new") {
		t.Fatal(text)
	}
	run.LibraryReport.RepairsHeld = true
	if !strings.Contains(discordContextFor(run), "repairs held") {
		t.Fatal("missing protection warning")
	}
}

func TestLibrarySweepLimitsEntireSeasonImpact(t *testing.T) {
	for _, test := range []struct {
		candidates, scope, limit int
		hold                     bool
	}{
		{250, 99, 100, false},
		{250, 100, 100, true},
		{46557, 100, 4656, false},
		{46557, 4655, 4656, false},
		{46557, 4656, 4656, true},
	} {
		stats := storage.RepairRunStats{Candidates: test.candidates, Probed: test.candidates - test.scope + 2, Broken: 2}
		report := &storage.LibraryAuditReport{}
		first := &storage.BrokenFile{ArrKind: storage.ArrKindSonarr, MediaID: 1, SeasonNumber: 1}
		second := &storage.BrokenFile{ArrKind: storage.ArrKindSonarr, MediaID: 1, SeasonNumber: 2}
		sweep := &librarySweep{run: &storage.RepairRun{Stats: stats, LibraryReport: report}, pending: [][]*storage.EntryHealth{
			{{LibraryFile: first}}, {{LibraryFile: second}},
		}}
		sizes := map[librarySeason]int{seasonOf(first): 32, seasonOf(second): test.scope - 32}
		if sweep.holdRepairs(sizes) != test.hold || report.RepairScope != test.scope || report.RepairScopeLimit != test.limit {
			t.Errorf("unexpected whole-season impact for %+v: %+v", test, report)
		}
	}
}

func TestLibrarySweepLargeBacklogCountsMoviesAndWholeSeasons(t *testing.T) {
	run := &storage.RepairRun{
		Stats:         storage.RepairRunStats{Candidates: 46557, Probed: 45557, Broken: 160, Unknown: 9, SkippedSeason: 1000},
		LibraryReport: &storage.LibraryAuditReport{AutoRepair: true},
	}
	sweep := &librarySweep{run: run}
	sizes := make(map[librarySeason]int)
	for id := 1; id <= 160; id++ {
		file := &storage.BrokenFile{ArrKind: storage.ArrKindRadarr, MediaID: id}
		if id <= 100 {
			file.ArrKind = storage.ArrKindSonarr
			file.SeasonNumber = 1
			sizes[seasonOf(file)] = 11
		}
		sweep.pending = append(sweep.pending, []*storage.EntryHealth{{LibraryFile: file}})
	}
	if sweep.holdRepairs(sizes) || run.LibraryReport.RepairScope != 1160 {
		t.Fatalf("ordinary backlog held or counted incorrectly: %+v", run.LibraryReport)
	}

	// A later pass after original-file restoration must not count the same season twice.
	sweep.pending = sweep.pending[:1]
	if sweep.holdRepairs(sizes) || run.LibraryReport.RepairScope != 1160 {
		t.Fatalf("counted an affected season twice: %+v", run.LibraryReport)
	}
}

func TestLibrarySweepLargeInventoryWithIsolatedStall(t *testing.T) {
	const total = 46478
	setLibraryWorkers(t, 10)
	service := New(Dependencies{Storage: newRepairTestStorage(t)})
	run := &storage.RepairRun{ID: "large-audit", LibraryReport: &storage.LibraryAuditReport{AutoRepair: true}}
	sweep := &librarySweep{service: service, run: run}
	groups := make([][]*storage.EntryHealth, total)
	for index := range groups {
		groups[index] = []*storage.EntryHealth{{}}
	}
	stalled := groups[224][0]
	probe := func(ctx context.Context, health *storage.EntryHealth) libraryProbeResult {
		if health == stalled {
			return libraryProbeResult{storage.HealthUnknown, "library_read_timeout"}
		}
		return libraryProbeResult{status: storage.HealthHealthy}
	}
	if err := sweep.scan(t.Context(), groups, probe); err != nil {
		t.Fatal(err)
	}
	if run.Stats.Probed != total || run.Stats.Healthy != total-1 || run.Stats.Unknown != 1 || run.LibraryReport.Timeouts != 1 {
		t.Fatalf("unexpected coverage %+v %+v", run.Stats, run.LibraryReport)
	}
}
