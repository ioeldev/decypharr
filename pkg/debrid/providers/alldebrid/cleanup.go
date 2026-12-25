package alldebrid

import (
	"context"
	"encoding/hex"
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"strings"

	"github.com/sirrobot01/decypharr/internal/request"
)

// FailedMagnet identifies a particular failed upload, even across restarts.
type FailedMagnet struct {
	ID         string
	Hash       string
	Name       string
	StatusCode int
	Uploaded   int64
	Completed  int64
}

func (ad *AllDebrid) FailedMagnets(ctx context.Context) ([]FailedMagnet, error) {
	magnets, err := ad.magnetInventory(ctx)
	if err != nil {
		return nil, err
	}

	counts := make(map[string]int)
	for _, magnet := range magnets {
		counts[strings.ToLower(magnet.Hash)]++
	}

	var failed []FailedMagnet
	for _, magnet := range magnets {
		candidate, ok := failedMagnet(magnet)
		if ok && counts[candidate.Hash] == 1 {
			failed = append(failed, candidate)
		}
	}
	return failed, nil
}

func failedMagnet(magnet magnetInfo) (FailedMagnet, bool) {
	// Only documented terminal errors. Unknown states, ready and active are protected.
	if magnet.StatusCode < 5 || magnet.StatusCode > 15 || magnet.Id <= 0 ||
		magnet.UploadDate <= 0 || magnet.CompletionDate < 0 || strings.TrimSpace(magnet.Filename) == "" {
		return FailedMagnet{}, false
	}
	hash, err := hex.DecodeString(magnet.Hash)
	if err != nil || len(hash) != 20 {
		return FailedMagnet{}, false
	}
	return FailedMagnet{
		ID: strconv.Itoa(magnet.Id), Hash: strings.ToLower(magnet.Hash), Name: magnet.Filename,
		StatusCode: magnet.StatusCode, Uploaded: magnet.UploadDate, Completed: magnet.CompletionDate,
	}, true
}

// DeleteFailedMagnet rechecks the exact placement without invoking CheckStatus,
// which can restart no-peer downloads. Never replay a delete on an uncertain response.
func (ad *AllDebrid) DeleteFailedMagnet(ctx context.Context, expected FailedMagnet, canDelete func() error) (bool, error) {
	var result TorrentInfoResponse
	response, err := ad.doRequest(ctx, ad.client, "/magnet/status", map[string]string{"id": expected.ID}, &result)
	if err != nil {
		return false, err
	}
	if err := validateAllDebridResponse(response, result.Status, result.Error); err != nil {
		return false, err
	}
	if len(result.Data.Magnets) != 1 {
		return false, fmt.Errorf("ambiguous AllDebrid cleanup status")
	}

	current, failed := failedMagnet(result.Data.Magnets[0])
	if !failed || current != expected {
		return false, nil
	}
	if err := canDelete(); err != nil {
		return false, err
	}

	return ad.deleteObservedMagnet(ctx, expected.ID)
}

func (ad *AllDebrid) deleteObservedMagnet(ctx context.Context, id string) (bool, error) {
	form := url.Values{"id": {id}}
	deletion, err := http.NewRequestWithContext(ctx, http.MethodPost, ad.recoveryV4Endpoint("/magnet/delete"), strings.NewReader(form.Encode()))
	if err != nil {
		return false, err
	}
	deletion.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	response, err := ad.client.DoOnce(deletion)
	if err != nil {
		return false, err
	}
	defer request.DrainAndCloseResponse(response)

	var receipt struct {
		Status string         `json:"status"`
		Error  *errorResponse `json:"error"`
	}
	if err := request.DecodeJSON(response, &receipt); err != nil {
		return false, err
	}
	if err := validateAllDebridResponse(response, receipt.Status, receipt.Error); err != nil {
		return false, err
	}
	return true, nil
}
