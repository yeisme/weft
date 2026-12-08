package httpapi_test

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"testing"

	"github.com/yeisme/weft/pkg/apitypes"
)

func TestM12StarterSeedTopicsTasksAgentTagsAndDeployHTTP(t *testing.T) {
	srv, _ := newTestServer(t)

	// 1. Seed zh-CN starter workspace -> verifies readable @[label](weft://asset/...) + Topics/Modules/Tasks
	rec := doJSONReq(t, srv, http.MethodPost, "/api/v1/vault/starter:seed?locale=zh-CN", "test-token", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("starter:seed -> %d: %s", rec.Code, rec.Body.String())
	}
	var seedResp struct {
		Seeded      bool `json:"seeded"`
		TopicCount  int  `json:"topic_count"`
		ModuleCount int  `json:"module_count"`
		TaskCount   int  `json:"task_count"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &seedResp)
	if !seedResp.Seeded || seedResp.TopicCount < 2 || seedResp.ModuleCount < 6 || seedResp.TaskCount < 6 {
		t.Fatalf("unexpected starter M12 counts: %+v (%s)", seedResp, rec.Body.String())
	}

	// Verify starter projects use readable @[瑞士暖纸十二栏版面网格](weft://asset/<id>) syntax!
	rec = doJSONReq(t, srv, http.MethodGet, "/api/v1/projects", "", nil)
	var projList apitypes.ListProjectsResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &projList)
	if len(projList.Items) < 2 {
		t.Fatalf("expected >=2 projects, got %d", len(projList.Items))
	}
	foundReadableZH := false
	var buildingProjID, monetizedProjID string
	for _, p := range projList.Items {
		if strings.Contains(p.MarkdownDoc, "@[瑞士暖纸十二栏版面网格](weft://asset/") {
			foundReadableZH = true
		}
		if p.Stage == "building" {
			buildingProjID = p.ID
		}
		if p.Stage == "monetized" {
			monetizedProjID = p.ID
		}
	}
	if !foundReadableZH {
		t.Fatalf("expected readable @[瑞士暖纸十二栏版面网格](weft://asset/...) in seeded projects")
	}

	// Verify EN counterpart translation also uses English readable @[Swiss Editorial Paper Grid](weft://asset/...)
	rec = doJSONReq(t, srv, http.MethodGet, "/api/v1/translations/project/"+monetizedProjID, "", nil)
	var trResp apitypes.ListTranslationsResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &trResp)
	if len(trResp.Items) == 0 || !strings.Contains(trResp.Items[0].MarkdownDoc, "@[Swiss Editorial Paper Grid](weft://asset/") {
		t.Fatalf("expected English readable mention in EN translation, got %+v", trResp.Items)
	}

	// 2. Topics & Modules REST CRUD
	rec = doJSONReq(t, srv, http.MethodGet, "/api/v1/topics", "", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/topics -> %d: %s", rec.Code, rec.Body.String())
	}
	var topicsResp apitypes.ListTopicsResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &topicsResp)
	if len(topicsResp.Items) < 2 || len(topicsResp.Items[0].Modules) < 3 || topicsResp.Items[0].TotalTaskCount == 0 {
		t.Fatalf("expected >=2 seeded topics with modules & task counts, got %+v", topicsResp.Items)
	}

	// Create, patch, add module, patch module, delete module, delete topic
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/topics", "test-token", apitypes.CreateTopicRequest{
		Name: "Launch Sprint", Description: "M12 verification", Tags: []string{"release", "design"},
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("POST /api/v1/topics -> %d: %s", rec.Code, rec.Body.String())
	}
	var newTopic apitypes.TopicDTO
	_ = json.Unmarshal(rec.Body.Bytes(), &newTopic)

	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/topics/"+newTopic.ID+"/modules", "test-token", apitypes.CreateModuleRequest{
		Name: "QA Checklist", Kind: "release", Status: "active", Tags: []string{"release"},
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("POST /api/v1/topics/{id}/modules -> %d: %s", rec.Code, rec.Body.String())
	}
	var newMod apitypes.TopicModuleDTO
	_ = json.Unmarshal(rec.Body.Bytes(), &newMod)

	doneMod := "done"
	rec = doJSONReq(t, srv, http.MethodPatch, "/api/v1/modules/"+newMod.ID, "test-token", apitypes.PatchModuleRequest{Status: &doneMod})
	if rec.Code != http.StatusOK {
		t.Fatalf("PATCH /api/v1/modules/{id} -> %d: %s", rec.Code, rec.Body.String())
	}
	rec = doJSONReq(t, srv, http.MethodDelete, "/api/v1/modules/"+newMod.ID, "test-token", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("DELETE /api/v1/modules/{id} -> %d", rec.Code)
	}
	rec = doJSONReq(t, srv, http.MethodDelete, "/api/v1/topics/"+newTopic.ID, "test-token", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("DELETE /api/v1/topics/{id} -> %d", rec.Code)
	}

	// 3. Tasks REST CRUD + Agent Dispatch + Project Checklist Sync
	rec = doJSONReq(t, srv, http.MethodGet, "/api/v1/tasks?assignee_kind=agent", "", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/tasks?assignee_kind=agent -> %d", rec.Code)
	}
	var agentTasks apitypes.ListTasksResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &agentTasks)
	if len(agentTasks.Items) < 1 {
		t.Fatalf("expected >=1 seeded agent task, got %+v", agentTasks)
	}

	// Dispatch agent on seeded agent task -> moves status to review & returns session_id + message_markdown
	agentTaskID := agentTasks.Items[0].ID
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/tasks/"+agentTaskID+":run-agent", "test-token", apitypes.RunTaskAgentRequest{
		Locale: "zh-CN",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("POST /api/v1/tasks/{id}:run-agent -> %d: %s", rec.Code, rec.Body.String())
	}
	var runResp apitypes.RunTaskAgentResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &runResp)
	if runResp.SessionID == "" || runResp.MessageMarkdown == "" || runResp.Task.Status != "review" {
		t.Fatalf("unexpected run-agent response: %+v", runResp)
	}

	// Project checklist sync endpoint
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/projects/"+buildingProjID+":sync-tasks", "test-token", map[string]any{})
	if rec.Code != http.StatusOK {
		t.Fatalf("POST /api/v1/projects/{id}:sync-tasks -> %d: %s", rec.Code, rec.Body.String())
	}
	var syncResp apitypes.SyncProjectTasksResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &syncResp)
	if syncResp.Synced < 2 || len(syncResp.Items) < 2 {
		t.Fatalf("unexpected sync-tasks response: %+v", syncResp)
	}

	// 4. Cross-Entity Tags endpoint
	rec = doJSONReq(t, srv, http.MethodGet, "/api/v1/tags/design/entities", "", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/tags/design/entities -> %d: %s", rec.Code, rec.Body.String())
	}
	var tagEnt apitypes.TagEntitiesResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &tagEnt)
	if tagEnt.Tag != "design" || len(tagEnt.Assets) == 0 || len(tagEnt.Tasks) == 0 || len(tagEnt.Topics) == 0 || len(tagEnt.Modules) == 0 {
		t.Fatalf("expected all 4 entity types for #design, got assets=%d tasks=%d topics=%d modules=%d",
			len(tagEnt.Assets), len(tagEnt.Tasks), len(tagEnt.Topics), len(tagEnt.Modules))
	}

	// 5. Cloud Deploy endpoints (providers, bundle.zip, offline deploy run, history)
	rec = doJSONReq(t, srv, http.MethodGet, "/api/v1/deploy/providers", "", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/deploy/providers -> %d: %s", rec.Code, rec.Body.String())
	}
	var provResp apitypes.ListDeployProvidersResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &provResp)
	if len(provResp.Items) != 2 || provResp.Items[0].Provider != "vercel" || provResp.Items[1].Provider != "cloudflare" {
		t.Fatalf("unexpected deploy providers: %+v", provResp)
	}

	// Download bilingual hub bundle.zip
	rec = doJSONReq(t, srv, http.MethodGet, "/api/v1/deploy/bundle.zip?target=hub&locale=bilingual", "", nil)
	if rec.Code != http.StatusOK || rec.Header().Get("Content-Type") != "application/zip" {
		t.Fatalf("GET /api/v1/deploy/bundle.zip -> %d ct=%q body=%s", rec.Code, rec.Header().Get("Content-Type"), rec.Body.String())
	}
	zr, err := zip.NewReader(bytes.NewReader(rec.Body.Bytes()), int64(rec.Body.Len()))
	if err != nil {
		t.Fatalf("invalid bundle zip: %v", err)
	}
	entryHTML := ""
	seenEntries := map[string]bool{}
	for _, f := range zr.File {
		seenEntries[f.Name] = true
		if f.Name == "index.html" {
			rc, _ := f.Open()
			b, _ := io.ReadAll(rc)
			_ = rc.Close()
			entryHTML = string(b)
		}
	}
	for _, reqName := range []string{"index.html", "vercel.json", "wrangler.toml", "README.deploy.md"} {
		if !seenEntries[reqName] {
			t.Fatalf("bundle.zip missing %q", reqName)
		}
	}
	if strings.Contains(entryHTML, "allow-same-origin") || strings.Contains(entryHTML, "<script") {
		t.Fatal("bundle index.html contains forbidden allow-same-origin or <script>")
	}

	// Record offline bundle deployment via POST /api/v1/deploy/run & check history
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/deploy/run", "test-token", apitypes.DeployRunRequest{
		Provider: "bundle", TargetKind: "hub", Locale: "bilingual", SiteName: "my-weft-hub",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("POST /api/v1/deploy/run -> %d: %s", rec.Code, rec.Body.String())
	}
	var depDTO apitypes.DeploymentDTO
	_ = json.Unmarshal(rec.Body.Bytes(), &depDTO)
	if depDTO.ID == "" || depDTO.Status != "ready" || depDTO.Provider != "bundle" {
		t.Fatalf("unexpected deployment DTO: %+v", depDTO)
	}

	rec = doJSONReq(t, srv, http.MethodGet, "/api/v1/deploy/history?limit=10", "", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/deploy/history -> %d", rec.Code)
	}
	var histResp apitypes.ListDeploymentsResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &histResp)
	if len(histResp.Items) != 1 || histResp.Items[0].ID != depDTO.ID {
		t.Fatalf("unexpected deploy history: %+v", histResp)
	}
}
