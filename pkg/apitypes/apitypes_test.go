package apitypes_test

import (
	"encoding/json"
	"reflect"
	"strings"
	"testing"

	"github.com/yeisme/weft/pkg/apitypes"
)

func TestErrorEnvelopeAndFlexTagsJSON(t *testing.T) {
	env := apitypes.ErrorEnvelope{
		Error: apitypes.ErrorDetail{Code: "REVISION_CONFLICT", Message: "conflict", Retryable: false},
	}
	raw, err := json.Marshal(env)
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	var decoded apitypes.ErrorEnvelope
	if err := json.Unmarshal(raw, &decoded); err != nil || decoded.Error.Code != "REVISION_CONFLICT" {
		t.Fatalf("roundtrip mismatch: %+v err=%v", decoded, err)
	}

	var f1 apitypes.FlexTagList
	if err := json.Unmarshal([]byte(`["ai","site:github"]`), &f1); err != nil || len(f1) != 2 {
		t.Fatalf("FlexTagList string array failed: %v %v", f1, err)
	}
	var f2 apitypes.FlexTagList
	if err := json.Unmarshal([]byte(`[{"ns":"tag","value":"ai"},{"ns":"site","value":"github"}]`), &f2); err != nil || len(f2) != 2 || f2[0] != "ai" || f2[1] != "site:github" {
		t.Fatalf("FlexTagList object array failed: %v %v", f2, err)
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
		apitypes.AuthStatusResponse{},
		apitypes.MCPToolDetailDTO{},
		apitypes.MCPStatusResponse{},
		apitypes.BlobMetaDTO{},
		apitypes.AssetTagDTO{},
		apitypes.AssetDTO{},
		apitypes.ListAssetsResponse{},
		apitypes.IngestAssetResponse{},
		apitypes.UpdateAssetRequest{},
		apitypes.BatchAssetsRequest{},
		apitypes.BatchAssetsResponse{},
		apitypes.VaultFacetsResponse{},
		apitypes.CollectionItemDTO{},
		apitypes.CollectionDTO{},
		apitypes.CaptureSnippetRequest{},
		apitypes.CaptureURLRequest{},
		apitypes.CaptureThoughtRequest{},
		apitypes.TagGroupDTO{},
		apitypes.TagItemDTO{},
		apitypes.TagMetaDTO{},
		apitypes.CreatorProjectDTO{},
		apitypes.ProjectAssetDTO{},
		apitypes.ImportPackResponse{},
		apitypes.ChangeLogDTO{},
		apitypes.AgentProviderDTO{},
		apitypes.CreatorSkillDTO{},
		apitypes.SkillRunDTO{},
		apitypes.SkillProposalDTO{},
		apitypes.CreatorInsightsResponse{},
		apitypes.TelemetryEventDTO{},
		apitypes.SSEEventDTO{},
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
