package httpapi_test

import (
	"context"
	"encoding/json"
	"net/http"
	"path/filepath"
	"testing"

	"github.com/yeisme/weft/internal/events"
	"github.com/yeisme/weft/internal/httpapi"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/pkg/apitypes"
)

func TestM17_AudioLibraryPlaylistsAndPlayback(t *testing.T) {
	srv, _ := newTestServer(t)

	// 1. Seed starter data (3 Hi-Res WAVs + 1 curated playlist)
	rec := doJSONReq(t, srv, "POST", "/api/v1/vault/starter:seed?locale=en", "test-token", map[string]any{"locale": "en"})
	if rec.Code != http.StatusOK {
		t.Fatalf("starter:seed status=%d body=%s", rec.Code, rec.Body.String())
	}

	// 2. GET /api/v1/audio/library
	rec = doJSONReq(t, srv, "GET", "/api/v1/audio/library", "test-token", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("audio/library status=%d body=%s", rec.Code, rec.Body.String())
	}
	var lib apitypes.AudioLibraryResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &lib); err != nil {
		t.Fatalf("unmarshal audio library: %v", err)
	}
	if len(lib.Tracks) != 3 {
		t.Fatalf("tracks=%d, want 3", len(lib.Tracks))
	}
	if lib.HiResCount != 3 {
		t.Fatalf("hires_count=%d, want 3", lib.HiResCount)
	}
	if len(lib.Albums) < 2 || len(lib.Artists) < 2 || len(lib.Playlists) != 1 {
		t.Fatalf("unexpected grouping: albums=%d artists=%d playlists=%d", len(lib.Albums), len(lib.Artists), len(lib.Playlists))
	}
	for _, tr := range lib.Tracks {
		if len(tr.WaveformPeaks) != 48 {
			t.Fatalf("track %s waveform len=%d, want 48", tr.AssetID, len(tr.WaveformPeaks))
		}
		if tr.AudioURL == "" || tr.LyricsLRC == "" || tr.CoverURL == "" {
			t.Fatalf("track %s missing audio_url, cover_url, or lyrics_lrc: %+v", tr.AssetID, tr)
		}
	}

	// 3. PATCH /api/v1/audio/tracks/{asset_id}
	targetID := lib.Tracks[0].AssetID
	newGenre := "Ambient Electronic"
	rec = doJSONReq(t, srv, "PATCH", "/api/v1/audio/tracks/"+targetID, "test-token", apitypes.PatchAudioTrackRequest{Genre: &newGenre})
	if rec.Code != http.StatusOK {
		t.Fatalf("patch track status=%d body=%s", rec.Code, rec.Body.String())
	}
	var patched apitypes.AudioTrackDTO
	_ = json.Unmarshal(rec.Body.Bytes(), &patched)
	if patched.Genre != newGenre {
		t.Fatalf("patched genre=%q, want %q", patched.Genre, newGenre)
	}

	// 4. POST /api/v1/audio/tracks/{asset_id}:play
	pos := int64(1250)
	rec = doJSONReq(t, srv, "POST", "/api/v1/audio/tracks/"+targetID+":play", "test-token", apitypes.RecordTrackPlayRequest{PositionMS: &pos, IncrementPlay: true})
	if rec.Code != http.StatusOK {
		t.Fatalf("play track status=%d body=%s", rec.Code, rec.Body.String())
	}
	var played apitypes.AudioTrackDTO
	_ = json.Unmarshal(rec.Body.Bytes(), &played)
	if played.PlayCount != 1 || played.LastPositionMS != 1250 || played.LastPlayedAt == "" {
		t.Fatalf("unexpected play state: %+v", played)
	}

	// 5. Playlist CRUD
	rec = doJSONReq(t, srv, "POST", "/api/v1/audio/playlists", "test-token", apitypes.CreateAudioPlaylistRequest{
		Name:     "Studio Mix",
		TrackIDs: []string{lib.Tracks[0].AssetID, lib.Tracks[1].AssetID},
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create playlist status=%d body=%s", rec.Code, rec.Body.String())
	}
	var pl apitypes.AudioPlaylistDTO
	_ = json.Unmarshal(rec.Body.Bytes(), &pl)
	if pl.TrackCount != 2 {
		t.Fatalf("playlist track_count=%d, want 2", pl.TrackCount)
	}

	newName := "Studio Mix v2"
	rec = doJSONReq(t, srv, "PATCH", "/api/v1/audio/playlists/"+pl.ID, "test-token", apitypes.PatchAudioPlaylistRequest{Name: &newName})
	if rec.Code != http.StatusOK {
		t.Fatalf("patch playlist status=%d", rec.Code)
	}

	rec = doJSONReq(t, srv, "PUT", "/api/v1/audio/playlists/"+pl.ID+"/items", "test-token", apitypes.ReplacePlaylistItemsRequest{
		TrackIDs: []string{lib.Tracks[2].AssetID},
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("replace playlist items status=%d body=%s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &pl)
	if pl.TrackCount != 1 || pl.TrackIDs[0] != lib.Tracks[2].AssetID {
		t.Fatalf("unexpected replaced playlist items: %+v", pl)
	}

	rec = doJSONReq(t, srv, "DELETE", "/api/v1/audio/playlists/"+pl.ID, "test-token", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("delete playlist status=%d", rec.Code)
	}
}

func TestM17_UndoRedoTrashRevisionsAndBacklinks(t *testing.T) {
	srv, _ := newTestServer(t)

	rec := doJSONReq(t, srv, "POST", "/api/v1/vault/starter:seed?locale=en", "test-token", map[string]any{"locale": "en"})
	if rec.Code != http.StatusOK {
		t.Fatalf("starter:seed status=%d", rec.Code)
	}

	// List assets
	rec = doJSONReq(t, srv, "GET", "/api/v1/vault/assets?limit=5", "test-token", nil)
	var listResp apitypes.ListAssetsResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &listResp)
	if len(listResp.Items) < 2 {
		t.Fatalf("expected >=2 assets")
	}
	assetID := listResp.Items[0].ID

	// 1. Bidirectional Undo / Redo
	rec = doJSONReq(t, srv, "POST", "/api/v1/changes:apply", "test-token", map[string]any{
		"asset_ids": []string{assetID},
		"add_tags":  []string{"m17-tag"},
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("changes:apply status=%d body=%s", rec.Code, rec.Body.String())
	}
	var applyResp apitypes.ChangeApplyResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &applyResp)

	rec = doJSONReq(t, srv, "POST", "/api/v1/changes:undo", "test-token", map[string]any{"change_id": applyResp.ChangeID})
	if rec.Code != http.StatusOK {
		t.Fatalf("changes:undo status=%d body=%s", rec.Code, rec.Body.String())
	}

	rec = doJSONReq(t, srv, "POST", "/api/v1/changes:redo", "test-token", map[string]any{"change_id": applyResp.ChangeID})
	if rec.Code != http.StatusOK {
		t.Fatalf("changes:redo status=%d body=%s", rec.Code, rec.Body.String())
	}
	var redoResp apitypes.ChangesRedoResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &redoResp)
	if redoResp.ChangeID != applyResp.ChangeID || redoResp.RestoredCount != 1 {
		t.Fatalf("unexpected redo resp: %+v", redoResp)
	}

	// 2. Trash: batch delete -> list trash -> restore -> batch delete -> purge
	rec = doJSONReq(t, srv, "POST", "/api/v1/vault/assets:batch", "test-token", map[string]any{
		"asset_ids": []string{assetID},
		"delete":    true,
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("batch delete status=%d body=%s", rec.Code, rec.Body.String())
	}

	rec = doJSONReq(t, srv, "GET", "/api/v1/vault/trash", "test-token", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("list trash status=%d body=%s", rec.Code, rec.Body.String())
	}
	var trashResp apitypes.ListTrashResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &trashResp)
	if trashResp.Total != 1 || trashResp.Items[0].ID != assetID || trashResp.Items[0].RetentionDaysLeft != nil {
		t.Fatalf("unexpected trash resp: %+v", trashResp)
	}

	rec = doJSONReq(t, srv, "POST", "/api/v1/vault/trash:restore", "test-token", apitypes.RestoreTrashRequest{AssetIDs: []string{assetID}})
	if rec.Code != http.StatusOK {
		t.Fatalf("restore trash status=%d body=%s", rec.Code, rec.Body.String())
	}
	var restoreResp apitypes.RestoreTrashResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &restoreResp)
	if restoreResp.RestoredCount != 1 {
		t.Fatalf("unexpected restore resp: %+v", restoreResp)
	}

	// Delete again and purge
	_ = doJSONReq(t, srv, "POST", "/api/v1/vault/assets:batch", "test-token", map[string]any{"asset_ids": []string{assetID}, "delete": true})
	rec = doJSONReq(t, srv, "DELETE", "/api/v1/vault/trash/"+assetID, "test-token", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("purge trash status=%d body=%s", rec.Code, rec.Body.String())
	}

	// 3. Project Revisions & Backlinks
	rec = doJSONReq(t, srv, "POST", "/api/v1/projects", "test-token", apitypes.CreateProjectRequest{
		Title:       "Target Architecture",
		MarkdownDoc: "# Original v1",
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create project status=%d body=%s", rec.Code, rec.Body.String())
	}
	var pTarget apitypes.CreatorProjectDTO
	_ = json.Unmarshal(rec.Body.Bytes(), &pTarget)

	docV2 := "# Updated v2"
	rec = doJSONReq(t, srv, "PATCH", "/api/v1/projects/"+pTarget.ID, "test-token", apitypes.PatchProjectRequest{MarkdownDoc: &docV2})
	if rec.Code != http.StatusOK {
		t.Fatalf("patch project status=%d", rec.Code)
	}

	rec = doJSONReq(t, srv, "GET", "/api/v1/projects/"+pTarget.ID+"/revisions", "test-token", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("list revisions status=%d body=%s", rec.Code, rec.Body.String())
	}
	var revList apitypes.ListProjectRevisionsResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &revList)
	if len(revList.Items) != 1 || revList.Items[0].MarkdownDoc != "# Original v1" {
		t.Fatalf("unexpected revisions: %+v", revList)
	}

	rec = doJSONReq(t, srv, "POST", "/api/v1/projects/"+pTarget.ID+"/revisions/"+revList.Items[0].ID+":restore", "test-token", map[string]any{})
	if rec.Code != http.StatusOK {
		t.Fatalf("restore revision status=%d body=%s", rec.Code, rec.Body.String())
	}
	rec = doJSONReq(t, srv, "GET", "/api/v1/projects/"+pTarget.ID, "test-token", nil)
	_ = json.Unmarshal(rec.Body.Bytes(), &pTarget)
	if pTarget.MarkdownDoc != "# Original v1" {
		t.Fatalf("expected restored markdown_doc '# Original v1', got %q", pTarget.MarkdownDoc)
	}

	beforeTitle := "Title Before"
	beforeSummary := "Summary Before"
	beforeDoc := "# Title Before"
	rec = doJSONReq(t, srv, "POST", "/api/v1/projects", "test-token", apitypes.CreateProjectRequest{
		Title: beforeTitle, Summary: beforeSummary, MarkdownDoc: beforeDoc,
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create title revision project status=%d body=%s", rec.Code, rec.Body.String())
	}
	var pTitle apitypes.CreatorProjectDTO
	_ = json.Unmarshal(rec.Body.Bytes(), &pTitle)
	afterTitle := "Title After"
	rec = doJSONReq(t, srv, "PATCH", "/api/v1/projects/"+pTitle.ID, "test-token", apitypes.PatchProjectRequest{Title: &afterTitle})
	if rec.Code != http.StatusOK {
		t.Fatalf("patch title-only project status=%d body=%s", rec.Code, rec.Body.String())
	}
	rec = doJSONReq(t, srv, "GET", "/api/v1/projects/"+pTitle.ID+"/revisions", "test-token", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("list title revisions status=%d body=%s", rec.Code, rec.Body.String())
	}
	var titleRevList apitypes.ListProjectRevisionsResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &titleRevList)
	if len(titleRevList.Items) != 1 || titleRevList.Items[0].Title != beforeTitle || titleRevList.Items[0].Summary != beforeSummary {
		t.Fatalf("unexpected title-only revision: %+v", titleRevList)
	}
	rec = doJSONReq(t, srv, "POST", "/api/v1/projects/"+pTitle.ID+"/revisions/"+titleRevList.Items[0].ID+":restore", "test-token", map[string]any{})
	if rec.Code != http.StatusOK {
		t.Fatalf("restore title-only revision status=%d body=%s", rec.Code, rec.Body.String())
	}
	rec = doJSONReq(t, srv, "GET", "/api/v1/projects/"+pTitle.ID, "test-token", nil)
	_ = json.Unmarshal(rec.Body.Bytes(), &pTitle)
	if pTitle.Title != beforeTitle || pTitle.Summary != beforeSummary || pTitle.MarkdownDoc != beforeDoc {
		t.Fatalf("title-only restore did not restore full snapshot: %+v", pTitle)
	}

	// Create referencing projects (mention + aliased wikilink) and check backlinks
	rec = doJSONReq(t, srv, "POST", "/api/v1/projects", "test-token", apitypes.CreateProjectRequest{
		Title:       "Referencing Project",
		MarkdownDoc: "See weft://project/" + pTarget.ID + " and [[Target Architecture]]",
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create ref project status=%d", rec.Code)
	}
	rec = doJSONReq(t, srv, "POST", "/api/v1/projects", "test-token", apitypes.CreateProjectRequest{
		Title:       "Aliased Wikilink Project",
		MarkdownDoc: "See [[Target Architecture|Arch Overview]] for details.",
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create aliased ref project status=%d", rec.Code)
	}
	rec = doJSONReq(t, srv, "GET", "/api/v1/projects/"+pTarget.ID+"/backlinks", "test-token", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("backlinks status=%d body=%s", rec.Code, rec.Body.String())
	}
	var bl apitypes.ProjectBacklinksResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &bl)
	if bl.Total < 2 {
		t.Fatalf("expected >=2 backlinks (mention + aliased wikilink), got %+v", bl)
	}
	for _, item := range bl.Items {
		if item.SourceKind == "project" && item.Route != "/build/"+item.SourceID {
			t.Fatalf("expected /build/<id> route for project backlink, got %q", item.Route)
		}
	}
}

func TestM17_ReadOnlyBlocksMutations(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	vaultDir := filepath.Join(dir, "vault")
	hub := events.NewHub(16)
	rwSvc, err := ingest.NewService(ctx, ingest.Config{VaultDir: vaultDir, EventHub: hub, Workers: 1})
	if err != nil {
		t.Fatalf("rw ingest.NewService: %v", err)
	}
	_ = rwSvc.Close()

	roSvc, err := ingest.NewService(ctx, ingest.Config{VaultDir: vaultDir, EventHub: hub, ReadOnly: true})
	if err != nil {
		t.Fatalf("ro ingest.NewService: %v", err)
	}
	t.Cleanup(func() { _ = roSvc.Close() })
	core := kernel.NewCoreService(kernel.CoreServiceConfig{Version: "0.8.0", Vault: roSvc, Events: hub})
	srv := httpapi.NewServer(core, httpapi.Options{DataDir: dir, APIToken: "test-token", VaultService: roSvc})

	cases := []struct {
		method, path string
		body         any
	}{
		{"PATCH", "/api/v1/audio/tracks/ast_1", map[string]any{"artist": "x"}},
		{"POST", "/api/v1/audio/tracks/ast_1:play", map[string]any{"increment_play": true}},
		{"POST", "/api/v1/audio/playlists", map[string]any{"name": "x"}},
		{"PATCH", "/api/v1/audio/playlists/pl_1", map[string]any{"name": "y"}},
		{"DELETE", "/api/v1/audio/playlists/pl_1", nil},
		{"PUT", "/api/v1/audio/playlists/pl_1/items", map[string]any{"track_ids": []string{}}},
		{"POST", "/api/v1/changes:redo", map[string]any{}},
		{"POST", "/api/v1/vault/trash:restore", map[string]any{"asset_ids": []string{"ast_1"}}},
		{"DELETE", "/api/v1/vault/trash/ast_1", nil},
		{"POST", "/api/v1/projects/p1/revisions/r1:restore", map[string]any{}},
	}
	for _, tc := range cases {
		rec := doJSONReq(t, srv, tc.method, tc.path, "test-token", tc.body)
		if rec.Code >= 200 && rec.Code < 300 {
			t.Fatalf("%s %s unexpectedly succeeded in read-only mode: %d", tc.method, tc.path, rec.Code)
		}
	}
}
