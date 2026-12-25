package server

import (
	"cmp"
	"fmt"
	"net/url"
	"path"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/sirrobot01/decypharr/pkg/arr"
	"github.com/sirrobot01/decypharr/pkg/arr/reacquire"
	"github.com/sirrobot01/decypharr/pkg/storage"
	"golang.org/x/text/collate"
	"golang.org/x/text/language"
)

var librarySeasonDirectory = regexp.MustCompile(`(?i)^(?:season|saison)\s+(\d+)$`)
var librarySeasonFilename = regexp.MustCompile(`(?i)(?:^|[ ._-])S(\d+)E\d+(?:$|[ ._-])`)

// Library pages contain bounded summaries; recovery history and bindings are not
// duplicated into every finding. Pagination counts files, including within seasons.
type libraryFinding struct {
	Health          *storage.EntryHealth `json:"health"`
	Job             *reacquire.Job       `json:"job"`
	File            storage.BrokenFile   `json:"file"`
	Label           string               `json:"label"`
	Category        string               `json:"category"`
	Season          *int                 `json:"season"`
	SkippedEpisodes int                  `json:"skippedEpisodes,omitempty"`
	VerifiedByPack  bool                 `json:"verifiedByPack,omitempty"`
}

type libraryPageOptions struct {
	Page, Limit          int
	Search, Status, Sort string
}
type libraryFindingsPage struct {
	Findings   []libraryFinding `json:"findings"`
	Counts     map[string]int   `json:"counts"`
	Total      int              `json:"total"`
	Page       int              `json:"page"`
	Limit      int              `json:"limit"`
	MaxRetries int              `json:"maxRetries"`
}

type libraryIdentity struct {
	Arr, Fingerprint, Kind string
	Media, Episode         int
}

func parseLibraryPage(values url.Values) (libraryPageOptions, error) {
	options := libraryPageOptions{Page: 1, Limit: 50, Search: strings.ToLower(strings.TrimSpace(values.Get("search"))), Status: values.Get("status"), Sort: values.Get("sort")}
	for name, target := range map[string]*int{"page": &options.Page, "limit": &options.Limit} {
		if value := values.Get(name); value != "" {
			parsed, err := strconv.Atoi(value)
			if err != nil || parsed < 1 {
				return options, fmt.Errorf("%s must be a positive integer", name)
			}
			*target = parsed
		}
	}
	options.Limit = min(options.Limit, 100)
	if !slices.Contains([]string{"", "all", "broken", "inconclusive", "pending", "active", "attention", "resolved", "archived"}, options.Status) {
		return options, fmt.Errorf("invalid finding status")
	}
	if !slices.Contains([]string{"", "changed", "checked", "name", "retry"}, options.Sort) {
		return options, fmt.Errorf("invalid finding sort")
	}
	return options, nil
}

func paginateLibraryFindings(findings []libraryFinding, options libraryPageOptions) libraryFindingsPage {
	counts := map[string]int{"broken": 0, "inconclusive": 0, "pending": 0, "attention": 0, "active": 0, "resolved": 0, "archived": 0}
	filtered := make([]libraryFinding, 0, len(findings))
	for _, finding := range findings {
		if options.Search != "" && !matchesLibrarySearch(finding, options.Search) {
			continue
		}

		// Keep every category count scoped to the search, before filtering and paging.
		counts[finding.Category]++
		if finding.Category == "archived" && options.Status != "archived" {
			continue
		}
		if options.Status != "" && options.Status != "all" && options.Status != finding.Category {
			continue
		}

		filtered = append(filtered, finding)
	}
	nameOrder := collate.New(language.Und, collate.Numeric, collate.IgnoreCase)
	slices.SortStableFunc(filtered, func(first, second libraryFinding) int {
		switch options.Sort {
		case "name":
			return nameOrder.CompareString(first.Label, second.Label)
		case "checked":
			return findingCheckedAt(second).Compare(findingCheckedAt(first))
		case "retry":
			return findingRetryAt(first).Compare(findingRetryAt(second))
		default:
			return findingChangedAt(second).Compare(findingChangedAt(first))
		}
	})
	total := len(filtered)
	page := min(options.Page, max(1, (total+options.Limit-1)/options.Limit))
	start := (page - 1) * options.Limit
	return libraryFindingsPage{Findings: filtered[start:min(start+options.Limit, total)], Counts: counts, Total: total, Page: page, Limit: options.Limit}
}

func matchesLibrarySearch(finding libraryFinding, search string) bool {
	searchable := finding.Label + " " + finding.File.ArrName + " " + finding.File.SourcePath
	if finding.Health != nil {
		searchable += " " + finding.Health.FailureReason
	}
	if finding.Job != nil {
		searchable += " " + finding.Job.LastError
	}
	return strings.Contains(strings.ToLower(searchable), search)
}

func buildLibraryFindings(incidents []*storage.EntryHealth, jobs []reacquire.Job) []libraryFinding {
	// Index incidents by both Arr file ID and stable media identity: a replacement
	// has a new file ID but must still join the original incident.
	incidentIndex := make(map[libraryIdentity][]int)
	findings := make([]libraryFinding, 0, len(incidents))
	for _, health := range incidents {
		if health.LibraryFile == nil {
			continue
		}
		index := len(findings)
		findings = append(findings, newLibraryFinding(health, nil, *health.LibraryFile))
		for _, key := range libraryFileIdentities(*health.LibraryFile) {
			incidentIndex[key] = append(incidentIndex[key], index)
		}
	}
	slices.SortFunc(jobs, func(first, second reacquire.Job) int {
		if comparison := first.CreatedAt.Compare(second.CreatedAt); comparison != 0 {
			return comparison
		}
		return cmp.Compare(first.ID, second.ID)
	})
	for _, job := range jobs {
		if job.Cause != reacquire.CauseRepair {
			continue
		}
		matched := false
		isLibrary := job.LibraryAudit
		for _, binding := range job.Bindings {
			if binding.Confidence == reacquire.ConfidenceLibraryFile {
				isLibrary = true
			}
			for _, key := range libraryBindingIdentities(binding) {
				for _, index := range incidentIndex[key] {
					findings[index] = newLibraryFinding(findings[index].Health, &job, findings[index].File)
					if findings[index].File.SeasonNumber == 0 && binding.SeasonNumber > 0 {
						season := binding.SeasonNumber
						findings[index].Season = &season
					}
					matched = true
				}
			}
		}
		if matched || !isLibrary || job.Status == reacquire.StatusCancelled {
			continue
		}
		for _, binding := range job.Bindings {
			file := storage.BrokenFile{ArrName: binding.ArrName, ArrFingerprint: binding.ArrInstanceFingerprint, ArrKind: storage.ArrKind(binding.ArrType), MediaID: binding.MovieID, SeasonNumber: binding.SeasonNumber, SourcePath: binding.LibraryPath, ArrFileID: binding.ArrFileID}
			if file.MediaID == 0 {
				file.MediaID = binding.SeriesID
			}
			if len(binding.EpisodeIDs) > 0 {
				file.EpisodeID = binding.EpisodeIDs[0]
			}
			findings = append(findings, newLibraryFinding(nil, &job, file))
		}
	}
	applyVerifiedPackSamples(findings)
	return visibleLibraryFindings(findings)
}

type libraryPack struct {
	jobID, arrName, fingerprint string
	seriesID, season            int
}

// Use the latest job per episode, before search or pagination can hide the
// sample. Keep the episode's own read result intact for the next audit.
func applyVerifiedPackSamples(findings []libraryFinding) {
	verified := make(map[libraryPack]int)
	for _, finding := range findings {
		job, health := finding.Job, finding.Health
		if job == nil || health == nil || job.ID == "" || health.PackSampleJobID != job.ID {
			continue
		}
		if job.Status != reacquire.StatusReady || job.ArrType != arr.Sonarr || job.Strategy != reacquire.StrategySeasonPackFirst ||
			!job.LibraryAudit || !job.WholeSeasonReplacement || job.CompletedAt.IsZero() {
			continue
		}
		if health.Status != storage.HealthHealthy || health.LastCheckedAt.Before(job.CompletedAt) || health.LibraryRemoved || health.LibraryPaused {
			continue
		}
		file := finding.File
		if file.ArrKind == storage.ArrKindSonarr && file.MediaID > 0 && file.EpisodeID > 0 && file.SeasonNumber > 0 {
			verified[finding.pack()] = file.EpisodeID
		}
	}
	for index := range findings {
		finding := &findings[index]
		job, health := finding.Job, finding.Health
		if finding.Category != "active" || job == nil || health == nil || health.LibraryRemoved || health.LibraryPaused {
			continue
		}
		if job.Status != reacquire.StatusReady || !health.LastCheckedAt.Before(job.CompletedAt) || finding.File.ArrKind != storage.ArrKindSonarr {
			continue
		}
		sampleID, ok := verified[finding.pack()]
		if ok && finding.File.EpisodeID > 0 && finding.File.EpisodeID != sampleID {
			finding.Category = "resolved"
			finding.VerifiedByPack = true
		}
	}
}

func (finding *libraryFinding) pack() libraryPack {
	file := finding.File
	return libraryPack{finding.Job.ID, file.ArrName, file.ArrFingerprint, file.MediaID, file.SeasonNumber}
}

// Apply retention after joining jobs. Otherwise an old import can reappear as
// an orphan, or an active recovery can disappear with its old library file.
func visibleLibraryFindings(findings []libraryFinding) []libraryFinding {
	skipped := make(map[string]*storage.EntryHealth)
	for index := range findings {
		finding := &findings[index]
		health := finding.Health
		if health == nil || health.Status != storage.HealthBroken {
			continue
		}
		finding.SkippedEpisodes = len(health.LibrarySkippedEntries)
		for _, name := range health.LibrarySkippedEntries {
			skipped[name] = health
		}
		health.LibrarySkippedEntries = nil
	}
	return slices.DeleteFunc(findings, func(finding libraryFinding) bool {
		health := finding.Health
		if health == nil || health.LibraryPaused {
			return false
		}
		if finding.Category == "resolved" && health.LibraryArchived {
			return true
		}
		parent := skipped[health.EntryName]
		return parent != nil && finding.Category == "inconclusive" && finding.Job == nil &&
			!health.LibraryRemoved && health.LastCheckedAt.Before(parent.LastCheckedAt)
	})
}

func libraryFileIdentities(file storage.BrokenFile) []libraryIdentity {
	keys := make([]libraryIdentity, 0, 2)
	if file.ArrFileID > 0 {
		keys = append(keys, libraryIdentity{file.ArrName, file.ArrFingerprint, "file", file.ArrFileID, 0})
	}
	if file.MediaID > 0 && file.ArrKind == storage.ArrKindRadarr {
		keys = append(keys, libraryIdentity{file.ArrName, file.ArrFingerprint, "movie", file.MediaID, 0})
	}
	if file.MediaID > 0 && file.EpisodeID > 0 && file.ArrKind == storage.ArrKindSonarr {
		keys = append(keys, libraryIdentity{file.ArrName, file.ArrFingerprint, "episode", file.MediaID, file.EpisodeID})
	}
	return keys
}

func libraryBindingIdentities(binding reacquire.Binding) []libraryIdentity {
	keys := libraryFileIdentities(storage.BrokenFile{ArrName: binding.ArrName, ArrFingerprint: binding.ArrInstanceFingerprint, ArrFileID: binding.ArrFileID, ArrKind: storage.ArrKindRadarr, MediaID: binding.MovieID})
	for _, episode := range binding.EpisodeIDs {
		keys = append(keys, libraryIdentity{binding.ArrName, binding.ArrInstanceFingerprint, "episode", binding.SeriesID, episode})
	}
	return keys
}

func newLibraryFinding(health *storage.EntryHealth, job *reacquire.Job, file storage.BrokenFile) libraryFinding {
	finding := libraryFinding{File: file, Category: "inconclusive"}
	finding.Label = path.Base(path.Dir(file.SourcePath)) + " / " + path.Base(file.SourcePath)
	if file.SourcePath == "" {
		finding.Label = fmt.Sprintf("Media %d", file.MediaID)
	}
	if health != nil {
		summary := *health
		summary.BrokenFiles = nil
		summary.LibraryFile = nil
		finding.Health = &summary
		if health.DisplayName != "" {
			finding.Label = health.DisplayName
		}
	}
	if job != nil {
		summary := *job
		summary.Bindings = nil
		summary.Attempts = nil
		summary.Mutations = nil
		summary.ReplacementDownloadIDs = nil
		finding.Job = &summary
	}
	finding.Season = libraryFindingSeason(file)
	if health != nil && health.LibraryRemoved && health.LibraryArchived && !health.LibraryPaused &&
		(job == nil || job.Status == reacquire.StatusCancelled || job.Status == reacquire.StatusReady) {
		finding.Category = "archived"
		return finding
	}
	if job != nil && job.Status == reacquire.StatusReady && health != nil {
		sampled := health.PackSampleJobID != "" && health.PackSampleJobID == job.ID
		hasImportTime := !job.CompletedAt.IsZero()
		if !sampled && hasImportTime && health.LastCheckedAt.Before(job.CompletedAt) {
			// A previous read cannot validate a new import of the same episode.
			finding.Category = "active"
			return finding
		}
		if (sampled || hasImportTime) && (health.Status == storage.HealthBroken || health.Status == storage.HealthUnknown) {
			finding.Category = "attention"
			return finding
		}
	}
	if health != nil && health.Status == storage.HealthHealthy && !health.LastFailedAt.IsZero() && (job == nil || job.Status == "ready" || job.Status == "cancelled") {
		finding.Category = "resolved"
		return finding
	}
	if job == nil || job.Status == reacquire.StatusCancelled {
		if health != nil && health.Status == storage.HealthBroken {
			finding.Category = "broken"
		}
		return finding
	}
	switch job.Status {
	case reacquire.StatusQueued, reacquire.StatusRetryScheduled:
		finding.Category = "pending"
	case "needs_attention", "failed":
		finding.Category = "attention"
	case "resolving", "invalidating", "blocklisting", "searching", "waiting_for_grab", "waiting_for_download", "waiting_for_import", "ready":
		finding.Category = "active"
	}
	return finding
}

func libraryFindingSeason(file storage.BrokenFile) *int {
	if file.SeasonNumber > 0 {
		return &file.SeasonNumber
	}
	parent := path.Base(path.Dir(file.SourcePath))
	match := librarySeasonDirectory.FindStringSubmatch(parent)
	if match == nil {
		match = librarySeasonFilename.FindStringSubmatch(path.Base(file.SourcePath))
	}
	if match != nil {
		season, _ := strconv.Atoi(match[1])
		return &season
	}
	if strings.EqualFold(parent, "specials") {
		season := 0
		return &season
	}
	return nil
}

func findingChangedAt(finding libraryFinding) time.Time {
	changed := time.Time{}
	if finding.Health != nil {
		changed = finding.Health.StatusChangedAt
		if changed.IsZero() {
			changed = finding.Health.LastFailedAt
			if finding.Health.LastOKAt.After(changed) {
				changed = finding.Health.LastOKAt
			}
		}
	}
	if finding.Job != nil {
		for _, candidate := range []time.Time{finding.Job.PhaseStartedAt, finding.Job.CompletedAt, finding.Job.StartedAt, finding.Job.CreatedAt} {
			if candidate.IsZero() {
				continue
			}
			if candidate.After(changed) {
				changed = candidate
			}
			break
		}
	}
	return changed
}
func findingCheckedAt(finding libraryFinding) time.Time {
	if finding.Health != nil {
		return finding.Health.LastCheckedAt
	}
	return time.Time{}
}
func findingRetryAt(finding libraryFinding) time.Time {
	if finding.Job != nil && !finding.Job.RetryAt.IsZero() {
		return finding.Job.RetryAt
	}
	return time.Date(9999, 1, 1, 0, 0, 0, 0, time.UTC)
}
