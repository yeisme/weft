package apitypes_test

import (
	"encoding/json"
	"reflect"
	"strings"
	"testing"

	"github.com/yeisme/weft/pkg/apitypes"
)

func TestErrorEnvelopeJSON(t *testing.T) {
	env := apitypes.ErrorEnvelope{
		Error: apitypes.ErrorDetail{
			Code:      "REVISION_CONFLICT",
			Message:   "file changed on disk",
			Details:   map[string]any{"current": `"sha256:abc"`},
			Retryable: false,
		},
	}
	raw, err := json.Marshal(env)
	if err != nil {
		t.Fatalf("marshal error envelope: %v", err)
	}
	var decoded apitypes.ErrorEnvelope
	if err := json.Unmarshal(raw, &decoded); err != nil {
		t.Fatalf("unmarshal error envelope: %v", err)
	}
	if decoded.Error.Code != env.Error.Code || decoded.Error.Message != env.Error.Message {
		t.Fatalf("roundtrip mismatch: got %+v, want %+v", decoded, env)
	}
}

func TestNoHostAbsolutePathFieldsInAPITypes(t *testing.T) {
	forbidden := []string{
		"root_path", "repo_path", "dir_path", "abs_path",
		"host_path", "local_path", "binary_path", "file_path",
		"remote_path", "fs_path", "full_path",
		"RootPath", "RepoPath", "DirPath", "AbsPath",
		"HostPath", "LocalPath", "BinaryPath", "FilePath",
		"RemotePath", "FSPath", "FullPath",
	}
	types := []any{
		apitypes.ErrorDetail{},
		apitypes.ErrorEnvelope{},
		apitypes.HealthResponse{},
		apitypes.DrainResponse{},
		apitypes.RepoGrantDTO{},
		apitypes.RepoDTO{},
		apitypes.ListReposResponse{},
		apitypes.RegisterRepoRequest{},
		apitypes.RepoStatusDTO{},
		apitypes.FacetBucketDTO{},
		apitypes.RepoFacetsDTO{},
		apitypes.SolutionKeyDTO{},
		apitypes.RevisionDTO{},
		apitypes.LocaleTextDTO{},
		apitypes.TemplateVariantDTO{},
		apitypes.InputSpecDTO{},
		apitypes.ContractViewDTO{},
		apitypes.ConsistencyDTO{},
		apitypes.FixtureCaseDTO{},
		apitypes.FixtureSummaryDTO{},
		apitypes.TutorialRefDTO{},
		apitypes.LocaleMirrorDTO{},
		apitypes.RoleDTO{},
		apitypes.SolutionSummaryDTO{},
		apitypes.ListSolutionsResponse{},
		apitypes.SolutionDetailDTO{},
		apitypes.CreateSolutionRequest{},
		apitypes.CreateSolutionResponse{},
		apitypes.FileContentDTO{},
		apitypes.PutFileRequest{},
		apitypes.PutFileResponse{},
		apitypes.AuthoringCommandDTO{},
		apitypes.ApplyCommandsRequest{},
		apitypes.ApplyCommandsResponse{},
		apitypes.PreviewRequest{},
		apitypes.PreviewIssueDTO{},
		apitypes.PreviewResponse{},
		apitypes.RecipeBindingDTO{},
		apitypes.RecipeStepDTO{},
		apitypes.RecipeEdgeDTO{},
		apitypes.RecipeFindingDTO{},
		apitypes.RecipeConformanceDTO{},
		apitypes.RecipeSummaryDTO{},
		apitypes.RecipeDetailDTO{},
		apitypes.CheckRecipeResponse{},
		apitypes.BlobMetaDTO{},
		apitypes.AssetTagDTO{},
		apitypes.AssetDTO{},
		apitypes.ListAssetsResponse{},
		apitypes.IngestAssetResponse{},
		apitypes.UpdateAssetRequest{},
		apitypes.CollectionItemDTO{},
		apitypes.CollectionDTO{},
		apitypes.CreateCollectionRequest{},
		apitypes.UpsertCollectionItemRequest{},
		apitypes.TemplateAssetLinkDTO{},
		apitypes.CreateTemplateAssetLinkRequest{},
		apitypes.RenderEvidenceDTO{},
		apitypes.RecordEvidenceRequest{},
		apitypes.CreateJobRequest{},
		apitypes.JobDTO{},
		apitypes.SSEEventDTO{},
		apitypes.SolutionChangedEventDTO{},
		apitypes.RepoStatusEventDTO{},
		apitypes.JobProgressEventDTO{},
		apitypes.JobDoneEventDTO{},
		apitypes.VaultAssetEventDTO{},
		apitypes.DaemonStateEventDTO{},
		apitypes.ResyncEventDTO{},
	}
	for _, sample := range types {
		rt := reflect.TypeOf(sample)
		for i := range rt.NumField() {
			f := rt.Field(i)
			tag := strings.Split(f.Tag.Get("json"), ",")[0]
			for _, bad := range forbidden {
				if strings.EqualFold(f.Name, bad) || strings.EqualFold(tag, bad) {
					t.Errorf("DTO %s exposes forbidden host path field %s (json:%q)", rt.Name(), f.Name, tag)
				}
			}
		}
	}
}
