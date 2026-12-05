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
		domain.ErrMetadataFileReadonly: http.StatusForbidden,
		domain.ErrForbiddenOrigin:      http.StatusForbidden,
		domain.ErrNotFound:             http.StatusNotFound,
		domain.ErrSolutionExists:       http.StatusConflict,
		domain.ErrRepoBusy:             http.StatusConflict,
		domain.ErrEvidenceImmutable:    http.StatusConflict,
		domain.ErrStaleTemplateDigest:  http.StatusConflict,
		domain.ErrRevisionConflict:     http.StatusPreconditionFailed,
		domain.ErrPayloadTooLarge:      http.StatusRequestEntityTooLarge,
		domain.ErrUnsupportedMedia:     http.StatusUnsupportedMediaType,
		domain.ErrRegistryFailed:       http.StatusUnprocessableEntity,
		domain.ErrLocked:               http.StatusLocked,
		domain.ErrPreconditionRequired: http.StatusPreconditionRequired,
		domain.ErrInternal:             http.StatusInternalServerError,
		domain.ErrRegistryUnavailable:  http.StatusServiceUnavailable,
		domain.ErrDaemonRequired:       http.StatusServiceUnavailable,
		domain.ErrDaemonVersionSkew:    http.StatusServiceUnavailable,
		domain.ErrDaemonBusyUpgrade:    http.StatusServiceUnavailable,
		domain.ErrDaemonUnhealthy:      http.StatusServiceUnavailable,
	}
	for code, want := range cases {
		if got := code.HTTPStatus(); got != want {
			t.Errorf("ErrorCode(%q).HTTPStatus() = %d, want %d", code, got, want)
		}
	}
}

func TestAPIErrorSanitizesCause(t *testing.T) {
	secretErr := errors.New("open /Users/secret/private.key: permission denied")
	err := domain.WrapError(domain.ErrPathDenied, "path is outside repository", secretErr)
	if strings.Contains(err.Error(), "/Users/secret") {
		t.Fatalf("APIError.Error() leaked cause path: %q", err.Error())
	}
	raw, mErr := json.Marshal(err)
	if mErr != nil {
		t.Fatalf("json.Marshal(APIError): %v", mErr)
	}
	if strings.Contains(string(raw), "/Users/secret") {
		t.Fatalf("JSON serialized APIError leaked cause path: %s", string(raw))
	}
	got, ok := domain.AsAPIError(err)
	if !ok || got.Code != domain.ErrPathDenied {
		t.Fatalf("AsAPIError failed: got=%v ok=%v", got, ok)
	}
	if !errors.Is(err, secretErr) {
		t.Fatalf("expected Unwrap to preserve internal cause")
	}
}

func TestSolutionKeyRef(t *testing.T) {
	k := domain.SolutionKey{Repo: "official", Package: "image", ID: "eikona-human-realtexture"}
	if got := k.Ref("1.0.0-beta.1"); got != "promptrepo://official/image/eikona-human-realtexture@1.0.0-beta.1" {
		t.Fatalf("unexpected ref: %s", got)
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
		domain.Revision{},
		domain.RepoSummary{},
		domain.RepoStatus{},
		domain.SolutionKey{},
		domain.Solution{},
		domain.Role{},
		domain.TemplateVariant{},
		domain.ContractView{},
		domain.InputSpec{},
		domain.LocaleMirror{},
		domain.Consistency{},
		domain.FixtureCase{},
		domain.TutorialRef{},
		domain.FileContent{},
		domain.AuthoringCommand{},
		domain.Recipe{},
		domain.RecipeStep{},
		domain.RecipeEdge{},
		domain.BlobMeta{},
		domain.Asset{},
		domain.Collection{},
		domain.CollectionItem{},
		domain.TemplateAssetLink{},
		domain.RenderEvidence{},
		domain.Job{},
		domain.Event{},
		domain.SolutionChangedPayload{},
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
