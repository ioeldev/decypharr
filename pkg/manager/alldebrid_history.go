package manager

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"time"

	"github.com/sirrobot01/decypharr/pkg/debrid/providers/alldebrid"
)

type failureIdentity struct {
	Hash                string
	Code                int
	Uploaded, Completed int64
}

type failureObservation struct {
	failureIdentity
	FirstSeen time.Time
}

type failureHistory struct {
	LastScan time.Time
	Failures map[string]failureObservation
	previous map[string]failureObservation
}

func loadFailureHistory(path string) (*failureHistory, error) {
	history := &failureHistory{}
	data, err := os.ReadFile(path)
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return nil, err
	}
	if err == nil {
		if err := json.Unmarshal(data, history); err != nil {
			return nil, err
		}
	}
	history.previous = history.Failures
	history.Failures = make(map[string]failureObservation)
	return history, nil
}

// AllDebrid reports upload time, not failure time. Start over on changed
// identities, missed daily scans or a backwards clock jump.
func (history *failureHistory) observe(magnet alldebrid.FailedMagnet, now time.Time) bool {
	identity := failureIdentity{
		Hash: magnet.Hash, Code: magnet.StatusCode, Uploaded: magnet.Uploaded, Completed: magnet.Completed,
	}
	previous, found := history.previous[magnet.ID]
	gap := now.Sub(history.LastScan)
	continuous := gap >= 0 && gap <= 36*time.Hour && !previous.FirstSeen.IsZero() && !previous.FirstSeen.After(history.LastScan)
	firstSeen := now
	if found && continuous && previous.failureIdentity == identity {
		firstSeen = previous.FirstSeen
	}
	history.Failures[magnet.ID] = failureObservation{failureIdentity: identity, FirstSeen: firstSeen}

	cutoff := now.Add(-magnetGracePeriod)
	return !firstSeen.After(cutoff) && max(identity.Uploaded, identity.Completed) < cutoff.Unix()
}

func (history *failureHistory) save(path string, now time.Time) error {
	history.LastScan = now
	tmp, err := os.CreateTemp(filepath.Dir(path), ".magnet-history-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	encodeErr := json.NewEncoder(tmp).Encode(history)
	if err := errors.Join(encodeErr, tmp.Close()); err != nil {
		return err
	}
	return os.Rename(tmp.Name(), path)
}
