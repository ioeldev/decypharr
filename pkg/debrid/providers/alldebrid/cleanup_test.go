package alldebrid

import (
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/sirrobot01/decypharr/internal/config"
	"github.com/sirrobot01/decypharr/internal/request"
)

const failedUpload = `{"id":42,"hash":"` + recoveryHash + `","filename":"Release","statusCode":7,"uploadDate":100}`

func TestFailedMagnetsProtectsActiveReadyUnknownAndAmbiguousHashes(t *testing.T) {
	oldPath := config.GetMainPath()
	config.SetConfigPath(t.TempDir())
	t.Cleanup(func() { config.Reset(); config.SetConfigPath(oldPath) })

	for _, code := range []int{-1, 0, 1, 2, 3, 4, 16, 99} {
		if _, ok := failedMagnet(magnetInfo{Id: 42, Hash: recoveryHash, Filename: "Release", UploadDate: 100, StatusCode: code}); ok {
			t.Fatalf("accepted status %d", code)
		}
	}
	for _, input := range []string{
		strings.Replace(failedUpload, recoveryHash, "invalid", 1),
		strings.Replace(failedUpload, "100", "0", 1),
		strings.Replace(failedUpload, "Release", "", 1),
		failedUpload + `,{"id":99,"statusCode":4,"hash":"` + strings.ToUpper(recoveryHash) + `"}`,
	} {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			fmt.Fprintf(w, `{"status":"success","data":{"magnets":[%s]}}`, input)
		}))
		defer server.Close()
		failed, err := testAllDebrid(server.URL).FailedMagnets(t.Context())
		if err != nil || len(failed) != 0 {
			t.Fatalf("unsafe input %s: %v %v", input, failed, err)
		}
	}
}

func TestDeleteFailedMagnetRevalidatesWithoutRetryOrRestart(t *testing.T) {
	oldPath := config.GetMainPath()
	config.SetConfigPath(t.TempDir())
	t.Cleanup(func() { config.Reset(); config.SetConfigPath(oldPath) })

	for _, scenario := range []struct {
		name, current       string
		busy                bool
		wantDelete, wantErr bool
	}{
		{name: "failed", current: failedUpload, wantDelete: true},
		{name: "ready", current: strings.Replace(failedUpload, `":7`, `":4`, 1)},
		{name: "changed hash", current: strings.Replace(failedUpload, recoveryHash, strings.Repeat("b", 40), 1)},
		{name: "different ID", current: strings.Replace(failedUpload, "42", "43", 1)},
		{name: "new upload", current: strings.Replace(failedUpload, "100", "200", 1)},
		{name: "ambiguous", current: failedUpload + "," + failedUpload, wantErr: true},
		{name: "busy", current: failedUpload, busy: true, wantErr: true},
		{name: "api error", current: failedUpload, wantDelete: true, wantErr: true},
		{name: "gateway error", current: failedUpload, wantDelete: true, wantErr: true},
	} {
		t.Run(scenario.name, func(t *testing.T) {
			var deletes atomic.Int32
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				switch r.URL.Path {
				case "/v4.1/magnet/status":
					if r.URL.Query().Get("id") != "42" {
						t.Error("wrong ID")
					}
					fmt.Fprintf(w, `{"status":"success","data":{"magnets":[%s]}}`, scenario.current)
				case "/v4/magnet/delete":
					deletes.Add(1)
					if r.Method != http.MethodPost || r.FormValue("id") != "42" {
						t.Error("wrong deletion target")
					}
					if scenario.name == "gateway error" {
						w.WriteHeader(502)
						return
					}
					if scenario.name == "api error" {
						fmt.Fprint(w, `{"status":"error","error":{"code":"MAGNET_INVALID_ID"}}`)
						return
					}
					fmt.Fprint(w, `{"status":"success","data":{"message":"deleted"}}`)
				default:
					t.Errorf("unexpected request %s", r.URL.Path)
				}
			}))
			defer server.Close()
			client := testAllDebrid(server.URL + "/v4.1")
			client.client = request.New(request.WithMaxRetries(3), request.WithRetryableStatus(502))
			expected := FailedMagnet{ID: "42", Hash: recoveryHash, Name: "Release", Uploaded: 100, StatusCode: 7}
			deleted, err := client.DeleteFailedMagnet(t.Context(), expected, func() error {
				if scenario.busy {
					return errors.New("recovery started")
				}
				return nil
			})
			if (err != nil) != scenario.wantErr || (deletes.Load() == 1) != scenario.wantDelete || deleted != (scenario.wantDelete && !scenario.wantErr) {
				t.Fatalf("deleted=%t deletes=%d err=%v", deleted, deletes.Load(), err)
			}
		})
	}
}
