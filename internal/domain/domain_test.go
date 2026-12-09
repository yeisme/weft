package domain_test

import (
	"encoding/json"
	"errors"
	"net/http"
	"reflect"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/domain"
)

func TestErrorCodeHTTPStatuses(t *testing.T) {
	cases := map[domain.ErrorCode]int{
		domain.ErrInvalidArgument:      http.StatusBadRequest,
		domain.ErrPathDenied:           http.StatusForbidden,
		domain.ErrForbiddenOrigin:      http.StatusForbidden,
		domain.ErrNotFound:             http.StatusNotFound,
		domain.ErrRepoBusy:             http.StatusConflict,
		domain.ErrRevisionConflict:     http.StatusPreconditionFailed,
		domain.ErrPayloadTooLarge:      http.StatusRequestEntityTooLarge,
		domain.ErrUnsupportedMedia:     http.StatusUnsupportedMediaType,
		domain.ErrValidationFailed:     http.StatusUnprocessableEntity,
		domain.ErrLocked:               http.StatusLocked,
		domain.ErrPreconditionRequired: http.StatusPreconditionRequired,
		domain.ErrInternal:             http.StatusInternalServerError,
		domain.ErrDaemonRequired:       http.StatusServiceUnavailable,
		domain.ErrDaemonVersionSkew:    http.StatusServiceUnavailable,
		domain.ErrDaemonBusyUpgrade:    http.StatusServiceUnavailable,
		domain.ErrDaemonUnhealthy:      http.StatusServiceUnavailable,
		domain.ErrProRequired:          http.StatusPaymentRequired,
	}
	for code, want := range cases {
		if got := code.HTTPStatus(); got != want {
			t.Errorf("ErrorCode(%q).HTTPStatus() = %d, want %d", code, got, want)
		}
	}
}

func TestAPIErrorSanitizesCause(t *testing.T) {
	secretErr := errors.New("open /Users/secret/private.key: permission denied")
	err := domain.WrapError(domain.ErrPathDenied, "path is outside vault", secretErr)
	if strings.Contains(err.Error(), "/Users/secret") {
		t.Fatalf("APIError.Error() leaked cause path: %q", err.Error())
	}
	raw, mErr := json.Marshal(err)
	if mErr != nil || strings.Contains(string(raw), "/Users/secret") {
		t.Fatalf("JSON serialized APIError leaked cause path: %s err=%v", string(raw), mErr)
	}
	got, ok := domain.AsAPIError(err)
	if !ok || got.Code != domain.ErrPathDenied || !errors.Is(err, secretErr) {
		t.Fatalf("AsAPIError/Unwrap failed")
	}
}

func TestParseTagAndRedact(t *testing.T) {
	tg, err := domain.ParseTag("#灵感-UI")
	if err != nil || tg.NS != "tag" || tg.Value != "灵感-ui" || tg.Key() != "灵感-ui" {
		t.Fatalf("ParseTag flat CJK = (%+v, %v)", tg, err)
	}
	scoped, err := domain.ParseTag("site:github.com")
	if err != nil || scoped.NS != "site" || scoped.Value != "github.com" || scoped.Key() != "site:github.com" {
		t.Fatalf("ParseTag scoped = (%+v, %v)", scoped, err)
	}
	if _, err := domain.ParseTag("   "); err == nil {
		t.Fatal("expected empty tag error")
	}

	redacted := domain.RedactSensitiveText("Key sk-1234567890abcdef at /Users/alice/secret/app.go")
	if strings.Contains(redacted, "sk-1234567890") || strings.Contains(redacted, "/Users/alice") {
		t.Fatalf("RedactSensitiveText leaked sensitive text: %q", redacted)
	}
}

func TestNoHostAbsolutePathFieldsInDomain(t *testing.T) {
	forbidden := []string{
		"root_path", "repo_path", "dir_path", "abs_path",
		"host_path", "local_path", "binary_path", "file_path",
		"RootPath", "RepoPath", "DirPath", "AbsPath",
		"HostPath", "LocalPath", "BinaryPath", "FilePath",
	}
	types := []any{
		domain.BlobMeta{},
		domain.Asset{},
		domain.Collection{},
		domain.CollectionItem{},
		domain.CreatorProject{},
		domain.ProjectAsset{},
		domain.TagGroup{},
		domain.TagMeta{},
		domain.ChangeLogEntry{},
		domain.AgentProvider{},
		domain.AgentProfile{},
		domain.AgentRun{},
		domain.TelemetryEvent{},
		domain.Event{},
		domain.APIError{},
	}
	for _, sample := range types {
		rt := reflect.TypeOf(sample)
		for i := range rt.NumField() {
			f := rt.Field(i)
			tag := strings.Split(f.Tag.Get("json"), ",")[0]
			for _, bad := range forbidden {
				if strings.EqualFold(f.Name, bad) || strings.EqualFold(tag, bad) {
					t.Errorf("type %s exposes forbidden host path field %s (json:%q)", rt.Name(), f.Name, tag)
				}
			}
		}
	}
}
