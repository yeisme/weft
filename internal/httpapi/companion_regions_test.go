package httpapi_test

import (
	"bytes"
	"encoding/json"
	"image"
	"image/color"
	"image/png"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/events"
	"github.com/yeisme/weft/internal/httpapi"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/pkg/apitypes"
)

func ingestPNGAsset(t *testing.T, srv http.Handler, token, title, collectionID string, c color.RGBA) apitypes.AssetDTO {
	t.Helper()
	var imgBuf bytes.Buffer
	img := image.NewRGBA(image.Rect(0, 0, 16, 16))
	for y := 0; y < 16; y++ {
		for x := 0; x < 16; x++ {
			img.Set(x, y, c)
		}
	}
	if err := png.Encode(&imgBuf, img); err != nil {
		t.Fatalf("png.Encode: %v", err)
	}
	var body bytes.Buffer
	mw := multipart.NewWriter(&body)
	fw, err := mw.CreateFormFile("file", title+".png")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := io.Copy(fw, &imgBuf); err != nil {
		t.Fatal(err)
	}
	_ = mw.WriteField("title", title)
	if collectionID != "" {
		_ = mw.WriteField("collection_id", collectionID)
	}
	_ = mw.Close()

	req := httptest.NewRequest(http.MethodPost, "http://127.0.0.1/api/v1/vault/assets:ingest", &body)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	req.Header.Set(httpapi.TokenHeaderName, token)
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusCreated {
		t.Fatalf("ingest %s -> %d: %s", title, rec.Code, rec.Body.String())
	}
	var resp apitypes.IngestAssetResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatal(err)
	}
	return resp.Asset
}

func doOriginReq(t *testing.T, srv http.Handler, method, path, origin, weftToken, bearerToken string, body any) *httptest.ResponseRecorder {
	t.Helper()
	var r io.Reader
	if body != nil {
		raw, _ := json.Marshal(body)
		r = bytes.NewReader(raw)
	}
	req := httptest.NewRequest(method, "http://127.0.0.1"+path, r)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if origin != "" {
		req.Header.Set("Origin", origin)
	}
	if weftToken != "" {
		req.Header.Set(httpapi.TokenHeaderName, weftToken)
	}
	if bearerToken != "" {
		req.Header.Set("Authorization", "Bearer "+bearerToken)
	}
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	return rec
}

func TestRegionsCRUDUndoAndSSE(t *testing.T) {
	ctx := t.Context()
	dir := t.TempDir()
	hub := events.NewHub(64)
	vaultSvc, err := ingest.NewService(ctx, ingest.Config{VaultDir: dir + "/vault", EventHub: hub, Workers: 1})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = vaultSvc.Close() })
	core := kernel.NewCoreService(kernel.CoreServiceConfig{Version: "0.8.0", Vault: vaultSvc, Events: hub})
	srv := httpapi.NewServer(core, httpapi.Options{DataDir: dir, APIToken: "studio-secret", VaultService: vaultSvc, EventHub: hub})
	tok := "studio-secret"

	sub, err := hub.Subscribe(ctx, 0)
	if err != nil {
		t.Fatal(err)
	}
	defer sub.Cancel()

	asset := ingestPNGAsset(t, srv, tok, "Hero", "", color.RGBA{200, 80, 40, 255})

	// Create region
	rec := doJSONReq(t, srv, http.MethodPost, "/api/v1/vault/assets/"+asset.ID+"/regions", tok, map[string]any{
		"kind": "rect", "x": 0.1, "y": 0.2, "w": 0.4, "h": 0.3,
		"label": "Header Nav", "note": "Hairline divider", "color_hex": "#A8482A", "tags": []string{"nav", "header"},
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create region -> %d: %s", rec.Code, rec.Body.String())
	}
	var created apitypes.AssetRegionDTO
	if err := json.Unmarshal(rec.Body.Bytes(), &created); err != nil {
		t.Fatal(err)
	}
	if created.ID == "" || created.AssetID != asset.ID || created.Revision != 1 || rec.Header().Get("ETag") != `W/"1"` {
		t.Fatalf("unexpected created region: %+v etag=%q", created, rec.Header().Get("ETag"))
	}

	// List regions
	rec = doJSONReq(t, srv, http.MethodGet, "/api/v1/vault/assets/"+asset.ID+"/regions", tok, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("list regions -> %d: %s", rec.Code, rec.Body.String())
	}
	var listed apitypes.ListAssetRegionsResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &listed)
	if len(listed.Items) != 1 || listed.Items[0].ID != created.ID {
		t.Fatalf("unexpected listed regions: %+v", listed)
	}

	// Patch with stale If-Match fails 412, valid If-Match succeeds 200
	staleReq := httptest.NewRequest(http.MethodPatch, "http://127.0.0.1/api/v1/vault/assets/"+asset.ID+"/regions/"+created.ID, strings.NewReader(`{"label":"Stale"}`))
	staleReq.Header.Set("Content-Type", "application/json")
	staleReq.Header.Set(httpapi.TokenHeaderName, tok)
	staleReq.Header.Set("If-Match", `W/"99"`)
	staleRec := httptest.NewRecorder()
	srv.ServeHTTP(staleRec, staleReq)
	if staleRec.Code != http.StatusPreconditionFailed {
		t.Fatalf("expected 412 on stale If-Match, got %d", staleRec.Code)
	}

	rec = doJSONReq(t, srv, http.MethodPatch, "/api/v1/vault/assets/"+asset.ID+"/regions/"+created.ID, tok, map[string]any{
		"label": "Updated Nav",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("patch region -> %d: %s", rec.Code, rec.Body.String())
	}
	var patched apitypes.AssetRegionDTO
	_ = json.Unmarshal(rec.Body.Bytes(), &patched)
	if patched.Label != "Updated Nav" || patched.Revision != 2 {
		t.Fatalf("unexpected patched region: %+v", patched)
	}

	// Soft-delete region -> returns change_id -> undo restores it -> redo removes it again
	rec = doJSONReq(t, srv, http.MethodDelete, "/api/v1/vault/assets/"+asset.ID+"/regions/"+created.ID, tok, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("delete region -> %d: %s", rec.Code, rec.Body.String())
	}
	var delResp apitypes.DeleteAssetRegionResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &delResp)
	if !delResp.Deleted || delResp.ID != created.ID || delResp.ChangeID == "" {
		t.Fatalf("unexpected delete response: %+v", delResp)
	}

	rec = doJSONReq(t, srv, http.MethodGet, "/api/v1/vault/assets/"+asset.ID+"/regions", tok, nil)
	_ = json.Unmarshal(rec.Body.Bytes(), &listed)
	if len(listed.Items) != 0 {
		t.Fatalf("expected 0 regions after delete, got %+v", listed)
	}

	// Undo restores deleted region
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/changes:undo", tok, map[string]any{"change_id": delResp.ChangeID})
	if rec.Code != http.StatusOK {
		t.Fatalf("undo delete region -> %d: %s", rec.Code, rec.Body.String())
	}
	rec = doJSONReq(t, srv, http.MethodGet, "/api/v1/vault/assets/"+asset.ID+"/regions", tok, nil)
	_ = json.Unmarshal(rec.Body.Bytes(), &listed)
	if len(listed.Items) != 1 || listed.Items[0].Label != "Updated Nav" {
		t.Fatalf("expected restored region after undo, got %+v", listed)
	}

	// Redo re-deletes region
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/changes:redo", tok, map[string]any{"change_id": delResp.ChangeID})
	if rec.Code != http.StatusOK {
		t.Fatalf("redo delete region -> %d: %s", rec.Code, rec.Body.String())
	}
	rec = doJSONReq(t, srv, http.MethodGet, "/api/v1/vault/assets/"+asset.ID+"/regions", tok, nil)
	_ = json.Unmarshal(rec.Body.Bytes(), &listed)
	if len(listed.Items) != 0 {
		t.Fatalf("expected 0 regions after redo, got %+v", listed)
	}

	// Drain hub events and confirm vault.region events were emitted
	regionEvents := 0
	for {
		select {
		case ev := <-sub.Events:
			if ev.Type == domain.EventVaultRegion {
				regionEvents++
			}
		default:
			goto doneDrain
		}
	}
doneDrain:
	if regionEvents < 3 {
		t.Fatalf("expected at least 3 vault.region events (created/updated/deleted), got %d", regionEvents)
	}
}

func TestCompanionPairingCORSScopesAndRevocation(t *testing.T) {
	ctx := t.Context()
	dir := t.TempDir()
	hub := events.NewHub(64)
	vaultSvc, err := ingest.NewService(ctx, ingest.Config{VaultDir: dir + "/vault", EventHub: hub, Workers: 1})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = vaultSvc.Close() })
	core := kernel.NewCoreService(kernel.CoreServiceConfig{Version: "0.8.0", Vault: vaultSvc, Events: hub})
	srv := httpapi.NewServer(core, httpapi.Options{DataDir: dir, APIToken: "studio-primary", VaultService: vaultSvc, EventHub: hub})
	primaryTok := "studio-primary"

	sub, err := hub.Subscribe(ctx, 0)
	if err != nil {
		t.Fatal(err)
	}
	defer sub.Cancel()

	chromeOrigin := "chrome-extension://abcdefghijklmnopabcdefghijklmnop"
	otherChromeOrigin := "chrome-extension://pppppppppppppppppppppppppppppppp"
	mozOrigin := "moz-extension://12345678-1234-5678-1234-567812345678"

	// 1. Evil web origin ALWAYS blocked (even on pair:start).
	if rec := doOriginReq(t, srv, http.MethodPost, "/api/v1/companion/pair:start", "https://evil.example", "", "", map[string]any{"name": "Evil"}); rec.Code != http.StatusForbidden {
		t.Fatalf("evil origin on pair:start -> %d, want 403", rec.Code)
	}
	// 2. Unpaired chrome-extension / moz-extension blocked on non-pair routes!
	if rec := doOriginReq(t, srv, http.MethodGet, "/api/v1/vault/assets", chromeOrigin, "", "", nil); rec.Code != http.StatusForbidden {
		t.Fatalf("unpaired chrome-extension on vault/assets -> %d, want 403", rec.Code)
	}
	if rec := doOriginReq(t, srv, http.MethodGet, "/api/v1/vault/assets", mozOrigin, "", "", nil); rec.Code != http.StatusForbidden {
		t.Fatalf("unpaired moz-extension on vault/assets -> %d, want 403", rec.Code)
	}
	// 3. Unpaired chrome-extension IS allowed on OPTIONS + POST /api/v1/companion/pair:start
	// and MUST NOT receive Access-Control-Allow-Credentials: true.
	if rec := doOriginReq(t, srv, http.MethodOptions, "/api/v1/companion/pair:start", chromeOrigin, "", "", nil); rec.Code != http.StatusNoContent || rec.Header().Get("Access-Control-Allow-Origin") != chromeOrigin || rec.Header().Get("Access-Control-Allow-Credentials") != "" || !strings.Contains(rec.Header().Get("Access-Control-Allow-Headers"), "Authorization") {
		t.Fatalf("OPTIONS pair:start -> %d ACAO=%q ACAC=%q ACAH=%q", rec.Code, rec.Header().Get("Access-Control-Allow-Origin"), rec.Header().Get("Access-Control-Allow-Credentials"), rec.Header().Get("Access-Control-Allow-Headers"))
	}

	startRec := doOriginReq(t, srv, http.MethodPost, "/api/v1/companion/pair:start", chromeOrigin, "", "", map[string]any{
		"name": "Weft Clipper", "kind": "clipper", "scopes": []string{"capture", "read", "tag"},
	})
	if startRec.Code != http.StatusCreated {
		t.Fatalf("pair:start -> %d: %s", startRec.Code, startRec.Body.String())
	}
	var ch apitypes.PairingChallengeDTO
	_ = json.Unmarshal(startRec.Body.Bytes(), &ch)
	if ch.ChallengeID == "" || len(ch.Code) != 6 || ch.Status != "pending" || ch.AllowedOrigin != chromeOrigin || ch.Token != "" {
		t.Fatalf("unexpected challenge DTO: %+v", ch)
	}

	// Verify SSE event companion.pair_requested emitted!
	sawPairEvent := false
	for {
		select {
		case ev := <-sub.Events:
			if ev.Type == domain.EventCompanionPairRequested {
				sawPairEvent = true
			}
		default:
			goto donePairEvent
		}
	}
donePairEvent:
	if !sawPairEvent {
		t.Fatal("expected SSE event companion.pair_requested")
	}

	// Unauthenticated approve MUST fail (403); extension origin approve MUST fail (403).
	if rec := doOriginReq(t, srv, http.MethodPost, "/api/v1/companion/pair/"+ch.ChallengeID+":approve", "", "", "", map[string]any{"code": ch.Code}); rec.Code != http.StatusForbidden {
		t.Fatalf("unauthenticated approve -> %d, want 403", rec.Code)
	}
	if rec := doOriginReq(t, srv, http.MethodPost, "/api/v1/companion/pair/"+ch.ChallengeID+":approve", chromeOrigin, "", "", map[string]any{"code": ch.Code}); rec.Code != http.StatusForbidden {
		t.Fatalf("unpaired extension approve -> %d, want 403", rec.Code)
	}

	// Wrong code rejected (400)
	if rec := doJSONReq(t, srv, http.MethodPost, "/api/v1/companion/pair/"+ch.ChallengeID+":approve", primaryTok, map[string]any{"code": "000000"}); rec.Code != http.StatusBadRequest && ch.Code != "000000" {
		t.Fatalf("wrong code approve -> %d, want 400", rec.Code)
	}

	// Approve with primary Studio auth
	appRec := doJSONReq(t, srv, http.MethodPost, "/api/v1/companion/pair/"+ch.ChallengeID+":approve", primaryTok, map[string]any{"code": ch.Code, "approved": true})
	if appRec.Code != http.StatusOK {
		t.Fatalf("approve -> %d: %s", appRec.Code, appRec.Body.String())
	}
	var approved apitypes.PairingChallengeDTO
	_ = json.Unmarshal(appRec.Body.Bytes(), &approved)
	if approved.Status != "approved" || !approved.Approved || approved.Token != "" || approved.Client == nil || approved.Client.ID == "" {
		t.Fatalf("unexpected approve response: %+v", approved)
	}

	// Different extension origin cannot claim token (403)
	if rec := doOriginReq(t, srv, http.MethodGet, "/api/v1/companion/pair/"+ch.ChallengeID, otherChromeOrigin, "", "", nil); rec.Code != http.StatusForbidden {
		t.Fatalf("wrong origin claim -> %d, want 403", rec.Code)
	}

	// Matching extension origin claims token ONCE
	claimRec := doOriginReq(t, srv, http.MethodGet, "/api/v1/companion/pair/"+ch.ChallengeID, chromeOrigin, "", "", nil)
	if claimRec.Code != http.StatusOK {
		t.Fatalf("claim poll -> %d: %s", claimRec.Code, claimRec.Body.String())
	}
	var claimed apitypes.PairingChallengeDTO
	_ = json.Unmarshal(claimRec.Body.Bytes(), &claimed)
	if claimed.Status != "approved" || !strings.HasPrefix(claimed.Token, "wft_cmp_") {
		t.Fatalf("expected wft_cmp_ token on first claim, got %+v", claimed)
	}
	clipperToken := claimed.Token

	// Second poll returns status=claimed with NO plaintext token
	secondRec := doOriginReq(t, srv, http.MethodGet, "/api/v1/companion/pair/"+ch.ChallengeID, chromeOrigin, "", "", nil)
	var second apitypes.PairingChallengeDTO
	_ = json.Unmarshal(secondRec.Body.Bytes(), &second)
	if second.Status != "claimed" || second.Token != "" {
		t.Fatalf("expected token wiped on second poll, got %+v", second)
	}

	// Paired chrome-extension can now call read + capture + tag routes (both X-Weft-Token and Authorization: Bearer)
	if rec := doOriginReq(t, srv, http.MethodGet, "/api/v1/vault/assets", chromeOrigin, "", clipperToken, nil); rec.Code != http.StatusOK || rec.Header().Get("Access-Control-Allow-Origin") != chromeOrigin {
		t.Fatalf("paired Bearer read -> %d ACAO=%q body=%s", rec.Code, rec.Header().Get("Access-Control-Allow-Origin"), rec.Body.String())
	}
	// Paired extension WITHOUT token on read route MUST be rejected (403)
	if rec := doOriginReq(t, srv, http.MethodGet, "/api/v1/vault/assets", chromeOrigin, "", "", nil); rec.Code != http.StatusForbidden {
		t.Fatalf("paired extension without token -> %d, want 403", rec.Code)
	}
	// Capture succeeds
	capRec := doOriginReq(t, srv, http.MethodPost, "/api/v1/capture/thought", chromeOrigin, clipperToken, "", map[string]any{"title": "Clip", "content": "Clipped note"})
	if capRec.Code != http.StatusCreated {
		t.Fatalf("paired capture -> %d: %s", capRec.Code, capRec.Body.String())
	}
	var capOut struct {
		Asset apitypes.AssetDTO `json:"asset"`
	}
	_ = json.Unmarshal(capRec.Body.Bytes(), &capOut)

	// Tagging (PATCH asset) succeeds
	if rec := doOriginReq(t, srv, http.MethodPatch, "/api/v1/vault/assets/"+capOut.Asset.ID, chromeOrigin, "", clipperToken, map[string]any{"tags": []string{"clip"}}); rec.Code != http.StatusOK {
		t.Fatalf("paired tag patch -> %d: %s", rec.Code, rec.Body.String())
	}
	// Destructive DELETE asset requires full scope -> 403
	if rec := doOriginReq(t, srv, http.MethodDelete, "/api/v1/vault/assets/"+capOut.Asset.ID, chromeOrigin, clipperToken, "", nil); rec.Code != http.StatusForbidden {
		t.Fatalf("clipper delete asset without full scope -> %d, want 403", rec.Code)
	}
	// Batch delete without full scope -> 403
	if rec := doOriginReq(t, srv, http.MethodPost, "/api/v1/vault/assets:batch", chromeOrigin, clipperToken, "", map[string]any{"asset_ids": []string{capOut.Asset.ID}, "delete": true}); rec.Code != http.StatusForbidden {
		t.Fatalf("clipper batch delete without full scope -> %d, want 403", rec.Code)
	}
	// Companion token CANNOT list/revoke companion clients (primary auth only)
	if rec := doOriginReq(t, srv, http.MethodGet, "/api/v1/companion/clients", chromeOrigin, clipperToken, "", nil); rec.Code != http.StatusForbidden {
		t.Fatalf("companion listing clients -> %d, want 403", rec.Code)
	}

	// Security regression: a paired extension carrying a valid Studio weft_session cookie
	// MUST NOT receive Access-Control-Allow-Credentials nor escalate via cookie fallback!
	studioSessionID, err := srv.Auth().IssueSession()
	if err != nil {
		t.Fatalf("IssueSession: %v", err)
	}
	// Verify cookie works for legitimate same-origin Studio request.
	sameOriginCookieReq := httptest.NewRequest(http.MethodGet, "http://127.0.0.1/api/v1/companion/clients", nil)
	sameOriginCookieReq.AddCookie(&http.Cookie{Name: httpapi.SessionCookieName, Value: studioSessionID})
	sameOriginCookieRec := httptest.NewRecorder()
	srv.ServeHTTP(sameOriginCookieRec, sameOriginCookieReq)
	if sameOriginCookieRec.Code != http.StatusOK {
		t.Fatalf("same-origin Studio session cookie on /companion/clients -> %d, want 200", sameOriginCookieRec.Code)
	}
	// Same cookie sent from paired chrome-extension origin MUST be rejected on primary-only & out-of-scope routes.
	for _, tc := range []struct {
		name, method, path string
		body               string
	}{
		{"list_clients_cookie_only", http.MethodGet, "/api/v1/companion/clients", ""},
		{"delete_asset_cookie_plus_token", http.MethodDelete, "/api/v1/vault/assets/" + capOut.Asset.ID, ""},
		{"batch_delete_cookie_plus_token", http.MethodPost, "/api/v1/vault/assets:batch", `{"asset_ids":["` + capOut.Asset.ID + `"],"delete":true}`},
	} {
		var bodyReader io.Reader
		if tc.body != "" {
			bodyReader = strings.NewReader(tc.body)
		}
		extReq := httptest.NewRequest(tc.method, "http://127.0.0.1"+tc.path, bodyReader)
		if tc.body != "" {
			extReq.Header.Set("Content-Type", "application/json")
		}
		extReq.Header.Set("Origin", chromeOrigin)
		extReq.AddCookie(&http.Cookie{Name: httpapi.SessionCookieName, Value: studioSessionID})
		if tc.name != "list_clients_cookie_only" {
			extReq.Header.Set(httpapi.TokenHeaderName, clipperToken)
		}
		extRec := httptest.NewRecorder()
		srv.ServeHTTP(extRec, extReq)
		if extRec.Code != http.StatusForbidden {
			t.Fatalf("%s: expected 403 (no cookie escalation for extension), got %d: %s", tc.name, extRec.Code, extRec.Body.String())
		}
		if extRec.Header().Get("Access-Control-Allow-Credentials") != "" {
			t.Fatalf("%s: extension origin must never receive Access-Control-Allow-Credentials", tc.name)
		}
	}

	// Contract regression: POST /api/v1/design-systems is authorized under ScopeCapture,
	// while DELETE /api/v1/design-systems/{id} stays restricted to ScopeFull.
	dsCreateRec := doOriginReq(t, srv, http.MethodPost, "/api/v1/design-systems", chromeOrigin, clipperToken, "", map[string]any{
		"name": "Clipped Editorial Tokens", "category": "web-extracted", "source_kind": "url", "design_md": "# Tokens",
	})
	if dsCreateRec.Code != http.StatusCreated {
		t.Fatalf("clipper POST /api/v1/design-systems -> %d: %s", dsCreateRec.Code, dsCreateRec.Body.String())
	}
	var dsCreated apitypes.DesignSystemDTO
	_ = json.Unmarshal(dsCreateRec.Body.Bytes(), &dsCreated)
	if dsCreated.ID == "" {
		t.Fatalf("expected created design system ID, got %s", dsCreateRec.Body.String())
	}
	if rec := doOriginReq(t, srv, http.MethodDelete, "/api/v1/design-systems/"+dsCreated.ID, chromeOrigin, clipperToken, "", nil); rec.Code != http.StatusForbidden {
		t.Fatalf("clipper DELETE /api/v1/design-systems without full scope -> %d, want 403", rec.Code)
	}

	// Primary Studio auth lists clients with last_used_at set and zero secret leakage
	listRec := doJSONReq(t, srv, http.MethodGet, "/api/v1/companion/clients", primaryTok, nil)
	if listRec.Code != http.StatusOK {
		t.Fatalf("list clients -> %d: %s", listRec.Code, listRec.Body.String())
	}
	if strings.Contains(listRec.Body.String(), clipperToken) || strings.Contains(listRec.Body.String(), "token_hash") {
		t.Fatalf("secret leaked in client list: %s", listRec.Body.String())
	}
	var clientsResp apitypes.ListCompanionClientsResponse
	_ = json.Unmarshal(listRec.Body.Bytes(), &clientsResp)
	if len(clientsResp.Items) != 1 || clientsResp.Items[0].LastUsedAt == nil {
		t.Fatalf("unexpected clients list: %+v", clientsResp)
	}

	// Test scope isolation with capture-only and read-only clients (loopback / moz-extension)
	pairAndClaim := func(name, origin string, scopes []string) (string, string) {
		t.Helper()
		sr := doOriginReq(t, srv, http.MethodPost, "/api/v1/companion/pair:start", origin, "", "", map[string]any{
			"name": name, "kind": "custom", "scopes": scopes,
		})
		if sr.Code != http.StatusCreated {
			t.Fatalf("start %s -> %d: %s", name, sr.Code, sr.Body.String())
		}
		var c apitypes.PairingChallengeDTO
		_ = json.Unmarshal(sr.Body.Bytes(), &c)
		ar := doJSONReq(t, srv, http.MethodPost, "/api/v1/companion/pair/"+c.ChallengeID+":approve", primaryTok, map[string]any{"code": c.Code})
		if ar.Code != http.StatusOK {
			t.Fatalf("approve %s -> %d: %s", name, ar.Code, ar.Body.String())
		}
		pr := doOriginReq(t, srv, http.MethodGet, "/api/v1/companion/pair/"+c.ChallengeID, origin, "", "", nil)
		var out apitypes.PairingChallengeDTO
		_ = json.Unmarshal(pr.Body.Bytes(), &out)
		return out.ClientID, out.Token
	}

	_, captureOnlyTok := pairAndClaim("CaptureOnly", mozOrigin, []string{"capture"})
	if rec := doOriginReq(t, srv, http.MethodGet, "/api/v1/vault/assets", mozOrigin, captureOnlyTok, "", nil); rec.Code != http.StatusForbidden {
		t.Fatalf("capture-only token on GET assets -> %d, want 403", rec.Code)
	}
	if rec := doOriginReq(t, srv, http.MethodPost, "/api/v1/capture/thought", mozOrigin, "", captureOnlyTok, map[string]any{"title": "Moz", "content": "Hello"}); rec.Code != http.StatusCreated {
		t.Fatalf("capture-only token on capture/thought -> %d: %s", rec.Code, rec.Body.String())
	}

	_, readOnlyTok := pairAndClaim("ReadOnly", "", []string{"read"})
	if rec := doOriginReq(t, srv, http.MethodGet, "/api/v1/vault/assets", "", readOnlyTok, "", nil); rec.Code != http.StatusOK {
		t.Fatalf("read-only token on GET assets -> %d: %s", rec.Code, rec.Body.String())
	}
	if rec := doOriginReq(t, srv, http.MethodPost, "/api/v1/capture/thought", "", readOnlyTok, "", map[string]any{"title": "No", "content": "No"}); rec.Code != http.StatusForbidden {
		t.Fatalf("read-only token on capture -> %d, want 403", rec.Code)
	}
	if rec := doOriginReq(t, srv, http.MethodPost, "/api/v1/design-systems", "", readOnlyTok, "", map[string]any{"name": "Blocked"}); rec.Code != http.StatusForbidden {
		t.Fatalf("read-only token on POST /api/v1/design-systems -> %d, want 403", rec.Code)
	}

	_, fullTok := pairAndClaim("FullClient", "", []string{"full"})
	if rec := doOriginReq(t, srv, http.MethodDelete, "/api/v1/vault/assets/"+capOut.Asset.ID, "", fullTok, "", nil); rec.Code != http.StatusOK {
		t.Fatalf("full token on DELETE asset -> %d: %s", rec.Code, rec.Body.String())
	}
	// Even full token cannot approve pairing or revoke clients!
	if rec := doOriginReq(t, srv, http.MethodDelete, "/api/v1/companion/clients/"+approved.Client.ID, "", fullTok, "", nil); rec.Code != http.StatusForbidden {
		t.Fatalf("full token revoking client -> %d, want 403", rec.Code)
	}

	// Test Deny flow
	denyStart := doJSONReq(t, srv, http.MethodPost, "/api/v1/companion/pair:start", "", map[string]any{"name": "Untrusted"})
	var denyCh apitypes.PairingChallengeDTO
	_ = json.Unmarshal(denyStart.Body.Bytes(), &denyCh)
	denyRes := doJSONReq(t, srv, http.MethodPost, "/api/v1/companion/pair/"+denyCh.ChallengeID+":approve", primaryTok, map[string]any{"deny": true, "approved": false})
	if denyRes.Code != http.StatusOK {
		t.Fatalf("deny -> %d: %s", denyRes.Code, denyRes.Body.String())
	}
	pollDenied := doJSONReq(t, srv, http.MethodGet, "/api/v1/companion/pair/"+denyCh.ChallengeID, "", nil)
	var deniedDTO apitypes.PairingChallengeDTO
	_ = json.Unmarshal(pollDenied.Body.Bytes(), &deniedDTO)
	if deniedDTO.Status != "denied" || !deniedDTO.Denied || deniedDTO.Token != "" {
		t.Fatalf("expected denied challenge without token, got %+v", deniedDTO)
	}

	// Revoke Clipper -> BOTH token and CORS origin immediately rejected with 403!
	revRec := doJSONReq(t, srv, http.MethodDelete, "/api/v1/companion/clients/"+approved.Client.ID, primaryTok, nil)
	if revRec.Code != http.StatusOK {
		t.Fatalf("revoke -> %d: %s", revRec.Code, revRec.Body.String())
	}
	if rec := doOriginReq(t, srv, http.MethodGet, "/api/v1/vault/assets", chromeOrigin, clipperToken, "", nil); rec.Code != http.StatusForbidden {
		t.Fatalf("revoked extension origin GET -> %d, want 403", rec.Code)
	}
	if rec := doOriginReq(t, srv, http.MethodPost, "/api/v1/capture/thought", "", clipperToken, "", map[string]any{"title": "Revoked", "content": "Nope"}); rec.Code != http.StatusForbidden {
		t.Fatalf("revoked token loopback POST -> %d, want 403", rec.Code)
	}
	if rec := doOriginReq(t, srv, http.MethodGet, "/api/v1/vault/assets", "", clipperToken, "", nil); rec.Code != http.StatusForbidden {
		t.Fatalf("revoked token loopback GET -> %d, want 403", rec.Code)
	}
}

func TestCollectionsPreviewAssetIDsEnrichment(t *testing.T) {
	srv, _ := newTestServer(t)
	tok := "test-token"

	// Create manual folder, empty folder, and smart folder.
	createCol := func(body map[string]any) apitypes.CollectionDTO {
		t.Helper()
		rec := doJSONReq(t, srv, http.MethodPost, "/api/v1/vault/collections", tok, body)
		if rec.Code != http.StatusCreated {
			t.Fatalf("create collection -> %d: %s", rec.Code, rec.Body.String())
		}
		var c apitypes.CollectionDTO
		_ = json.Unmarshal(rec.Body.Bytes(), &c)
		return c
	}
	folder := createCol(map[string]any{"name": "Visual Moodboard", "kind": "folder"})
	emptyFolder := createCol(map[string]any{"name": "Empty Folder", "kind": "folder"})
	smart := createCol(map[string]any{"name": "Spark Visuals", "kind": "smart", "query_expr": "stage:spark"})

	// Ingest 4 distinct images + 1 non-visual markdown thought into the manual folder.
	img1 := ingestPNGAsset(t, srv, tok, "img1", folder.ID, color.RGBA{10, 20, 30, 255})
	img2 := ingestPNGAsset(t, srv, tok, "img2", folder.ID, color.RGBA{40, 50, 60, 255})
	img3 := ingestPNGAsset(t, srv, tok, "img3", folder.ID, color.RGBA{70, 80, 90, 255})
	img4 := ingestPNGAsset(t, srv, tok, "img4", folder.ID, color.RGBA{100, 110, 120, 255})

	docRec := doJSONReq(t, srv, http.MethodPost, "/api/v1/capture/thought", tok, map[string]any{"title": "Text Note", "content": "Not an image"})
	if docRec.Code != http.StatusCreated {
		t.Fatalf("capture thought -> %d", docRec.Code)
	}
	var docOut struct {
		Asset apitypes.AssetDTO `json:"asset"`
	}
	_ = json.Unmarshal(docRec.Body.Bytes(), &docOut)
	doJSONReq(t, srv, http.MethodPost, "/api/v1/vault/collections/"+folder.ID+"/items", tok, map[string]any{"asset_id": docOut.Asset.ID})

	// List collections -> verify preview_asset_ids capped at 3 visual images (excluding markdown doc).
	rec := doJSONReq(t, srv, http.MethodGet, "/api/v1/vault/collections", tok, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("list collections -> %d: %s", rec.Code, rec.Body.String())
	}
	var resp apitypes.ListCollectionsResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &resp)

	byID := make(map[string]apitypes.CollectionDTO, len(resp.Items))
	for _, c := range resp.Items {
		byID[c.ID] = c
	}

	gotFolder := byID[folder.ID]
	if len(gotFolder.PreviewAssetIDs) != 3 {
		t.Fatalf("manual folder preview_asset_ids len = %d (%v), want 3", len(gotFolder.PreviewAssetIDs), gotFolder.PreviewAssetIDs)
	}
	visualSet := map[string]bool{img1.ID: true, img2.ID: true, img3.ID: true, img4.ID: true}
	for _, id := range gotFolder.PreviewAssetIDs {
		if !visualSet[id] || id == docOut.Asset.ID {
			t.Fatalf("non-visual or unknown asset %q in preview_asset_ids: %v", id, gotFolder.PreviewAssetIDs)
		}
	}

	gotSmart := byID[smart.ID]
	if len(gotSmart.PreviewAssetIDs) != 3 {
		t.Fatalf("smart folder preview_asset_ids len = %d (%v), want 3", len(gotSmart.PreviewAssetIDs), gotSmart.PreviewAssetIDs)
	}
	for _, id := range gotSmart.PreviewAssetIDs {
		if id == docOut.Asset.ID {
			t.Fatalf("smart folder preview_asset_ids included non-visual asset %q", id)
		}
	}

	gotEmpty := byID[emptyFolder.ID]
	if len(gotEmpty.PreviewAssetIDs) != 0 {
		t.Fatalf("empty folder should have 0 preview_asset_ids, got %v", gotEmpty.PreviewAssetIDs)
	}
}
