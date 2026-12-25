package server

import (
	"net/url"
	"testing"
	"time"

	"github.com/sirrobot01/decypharr/pkg/arr/reacquire"
	"github.com/sirrobot01/decypharr/pkg/storage"
)

func TestLibraryFiltersSeparateReadFailuresFromRecoveryJobs(t *testing.T) {
	incidents, jobs := largeLibraryFindings(7)
	incidents[1].Status = storage.HealthUnknown
	jobs[2].Status = reacquire.StatusQueued
	jobs[3].Status = reacquire.StatusRetryScheduled
	for _, incident := range incidents[4:] {
		incident.LibraryRemoved = true
		incident.LibraryArchived = true
		incident.Status = storage.HealthUnknown
	}
	jobs[5].Status = reacquire.StatusWaitingForImport
	jobs[6].Status = reacquire.StatusFailed
	findings := buildLibraryFindings(incidents, []reacquire.Job{jobs[2], jobs[3], jobs[5], jobs[6]})

	for filter, total := range map[string]int{
		"all": 6, "broken": 1, "inconclusive": 1, "pending": 2, "archived": 1, "attention": 1, "active": 1,
	} {
		options, err := parseLibraryPage(url.Values{"status": {filter}})
		if err != nil {
			t.Fatal(err)
		}
		page := paginateLibraryFindings(findings, options)
		if page.Total != total || page.Counts["archived"] != 1 || page.Counts["pending"] != 2 {
			t.Errorf("%s returned %d results with counts %v", filter, page.Total, page.Counts)
		}
	}
}

func TestLibraryExpiredResolutionDoesNotReappearAsOrphan(t *testing.T) {
	incidents, jobs := largeLibraryFindings(2)
	now := time.Now()
	for index, health := range incidents {
		health.Status = storage.HealthHealthy
		health.LibraryArchived = true
		health.LastCheckedAt = now
		health.LastFailedAt = now.Add(-40 * 24 * time.Hour)
		jobs[index].LibraryAudit = true
	}
	jobs[1].Status = reacquire.StatusQueued
	findings := buildLibraryFindings(incidents, jobs)
	if len(findings) != 1 || findings[0].Category != "pending" || findings[0].Job.ID != jobs[1].ID {
		t.Fatalf("lost an active job or revived an expired resolution: %+v", findings)
	}
}

func TestLibrarySeasonSummaryOnlyGroupsOlderSkippedUnknowns(t *testing.T) {
	incidents, jobs := largeLibraryFindings(6)
	now := time.Now()
	incidents[0].LastCheckedAt = now
	for _, health := range incidents[1:] {
		incidents[0].LibrarySkippedEntries = append(incidents[0].LibrarySkippedEntries, health.EntryName)
		health.Status = storage.HealthUnknown
		health.LastCheckedAt = now.Add(-time.Hour)
	}
	incidents[2].Status = storage.HealthBroken
	incidents[3].LibraryPaused = true
	incidents[4].LastCheckedAt = now.Add(time.Second)
	jobs[5].Status = reacquire.StatusQueued
	findings := buildLibraryFindings(incidents, jobs[5:])
	if len(findings) != 5 || findings[0].SkippedEpisodes != 5 || findings[1].Health.EntryName != incidents[2].EntryName {
		t.Fatalf("unexpected season summary: %+v", findings)
	}
	if len(findings[0].Health.LibrarySkippedEntries) != 0 || len(incidents[0].LibrarySkippedEntries) != 5 {
		t.Fatal("summaries must omit internal keys without changing stored history")
	}
}
