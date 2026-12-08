package translate_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/agent"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/events"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/translate"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

func TestProtectAndRestoreTokensLossless(t *testing.T) {
	src := strings.Join([]string{
		"---",
		"title: Weft Editorial Guide",
		"locale: en",
		"---",
		"",
		"# Weft Guide",
		"",
		"Use `tabular-nums` with Weft and visit https://weft.local/docs?lang=en.",
		"See asset weft://asset/ast_01HXYZ123 for Spark details.",
		"",
		"```ts",
		"const url = 'https://keep.me';",
		"const ref = 'weft://asset/ast_CODE';",
		"```",
	}, "\n")

	glossary := []domain.GlossaryTerm{
		{SourceTerm: "Weft", TargetLocale: "zh-CN", TargetTerm: "Weft", Locked: true},
		{SourceTerm: "Spark", TargetLocale: "zh-CN", TargetTerm: "灵感", Locked: true},
	}

	prot := translate.ProtectTokens(src, glossary)
	if len(prot.Tokens) < 8 {
		t.Fatalf("expected >=8 protected tokens, got %d: %+v", len(prot.Tokens), prot.Tokens)
	}
	for _, mustNotAppear := range []string{"tabular-nums", "weft://asset/ast_01HXYZ123", "https://weft.local/docs?lang=en", "const ref = 'weft://asset/ast_CODE';", "title:", "locale:"} {
		if strings.Contains(prot.Masked, mustNotAppear) {
			t.Fatalf("masked text still contains unprotected token %q:\n%s", mustNotAppear, prot.Masked)
		}
	}

	// Simulate an LLM translating prose while keeping sentinels (including one with extra inner spaces).
	simulated := strings.Replace(prot.Masked, "Use ", "使用 ", 1)
	simulated = strings.Replace(simulated, "[[WEFT_KEEP_0]]", "[[ WEFT_KEEP_0 ]]", 1)
	restored := translate.RestoreTokens(simulated, prot.Tokens)

	for _, want := range []string{
		"---\ntitle: Weft Editorial Guide\nlocale: en\n---",
		"使用 `tabular-nums`",
		"https://weft.local/docs?lang=en",
		"weft://asset/ast_01HXYZ123",
		"灵感 details",
		"```ts\nconst url = 'https://keep.me';\nconst ref = 'weft://asset/ast_CODE';\n```",
	} {
		if !strings.Contains(restored, want) {
			t.Fatalf("restored missing %q:\n%s", want, restored)
		}
	}
}

func TestTranslateServiceOfflineLiveAndStaleness(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	st, err := store.Open(ctx, filepath.Join(dir, "vault.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	hub := events.NewHub(32)
	sub, _ := hub.Subscribe(ctx, 0)
	defer sub.Cancel()

	asset, err := st.CreateAsset(ctx, domain.Asset{
		Title: "Weft Spark Guide", Summary: "See weft://asset/ast_99 and `code`", Note: "Spark note",
		Stage: domain.StageCurated, SourceType: domain.SourceLocal, Rights: domain.RightsLicensed,
	}, domain.BlobMeta{SHA256: strings.Repeat("b", 64), Size: 128, MIME: "text/markdown", CreatedAt: time.Now().UTC()})
	if err != nil {
		t.Fatal(err)
	}
	_, _ = st.UpsertGlossaryTerm(ctx, domain.GlossaryTerm{
		SourceTerm: "Spark", TargetLocale: "zh-CN", TargetTerm: "灵感", Locked: true,
	})

	creds := agent.NewCredentials(dir)
	svc := translate.NewService(st, creds, nil, hub, nil)

	// 1. Offline glossary fallback preserves tokens, applies glossary, persists, and emits SSE
	res, err := svc.Run(ctx, apitypes.TranslateRunRequest{
		EntityType: "asset", EntityID: asset.ID, TargetLocale: "zh-CN", Persist: true,
	})
	if err != nil {
		t.Fatalf("offline translate.Run: %v", err)
	}
	if res.ProviderMode != "offline_glossary" || !res.Persisted || res.PreservedTokens < 3 {
		t.Fatalf("unexpected offline result: %+v", res)
	}
	if !strings.Contains(res.Title, "灵感") || !strings.Contains(res.Summary, "weft://asset/ast_99") || !strings.Contains(res.Summary, "`code`") {
		t.Fatalf("expected glossary + preserved tokens in result: %+v", res)
	}
	select {
	case ev := <-sub.Events:
		if ev.Type != domain.EventTranslation {
			t.Fatalf("expected translation.updated event, got %s", ev.Type)
		}
	case <-time.After(300 * time.Millisecond):
		t.Fatal("timed out waiting for translation.updated event")
	}

	// 2. Source hash staleness detection when asset title changes
	beforeHash, _ := svc.SourceHashForEntity(ctx, "asset", asset.ID)
	if res.Translation == nil || res.Translation.SourceHash != beforeHash {
		t.Fatalf("source hash mismatch: %+v vs %q", res.Translation, beforeHash)
	}
	newTitle := "Updated Weft Spark Guide"
	if _, err := st.UpdateAsset(ctx, asset.ID, 0, kernel.UpdateAssetPatch{Title: &newTitle}); err != nil {
		t.Fatal(err)
	}
	afterHash, _ := svc.SourceHashForEntity(ctx, "asset", asset.ID)
	if afterHash == beforeHash {
		t.Fatal("expected source hash to change after updating asset title")
	}

	// 3. Live BYOK mock server test preserving [[WEFT_KEEP_N]] sentinels
	mockLLM := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Messages []struct {
				Role    string `json:"role"`
				Content string `json:"content"`
			} `json:"messages"`
		}
		_ = json.NewDecoder(r.Body).Decode(&req)
		var fields map[string]string
		_ = json.Unmarshal([]byte(req.Messages[1].Content), &fields)
		for k, v := range fields {
			fields[k] = "【译】" + v
		}
		outBytes, _ := json.Marshal(fields)
		_ = json.NewEncoder(w).Encode(map[string]any{
			"choices": []map[string]any{{"message": map[string]any{"content": string(outBytes)}}},
		})
	}))
	defer mockLLM.Close()

	if err := st.SaveProvider(ctx, store.ProviderRecord{
		AgentProvider: domain.AgentProvider{
			ID: "prov_mock", Name: "Mock Local", Kind: "openai_compatible",
			BaseURL: mockLLM.URL, DefaultModel: "mock-1", IsDefault: true,
		},
	}); err != nil {
		t.Fatal(err)
	}
	liveSvc := translate.NewService(st, creds, nil, hub, mockLLM.Client())
	liveRes, err := liveSvc.Run(ctx, apitypes.TranslateRunRequest{
		EntityType: "asset", EntityID: asset.ID, TargetLocale: "zh-CN", Persist: true,
	})
	if err != nil {
		t.Fatalf("live translate.Run: %v", err)
	}
	if liveRes.ProviderMode != "live_llm" || !strings.HasPrefix(liveRes.Title, "【译】") || !strings.Contains(liveRes.Summary, "weft://asset/ast_99") {
		t.Fatalf("unexpected live translate result: %+v", liveRes)
	}
}

func TestProtectAndRestoreReadableEntityMentions(t *testing.T) {
	src := strings.Join([]string{
		"# Sprint Blueprint",
		"Asset: @[瑞士暖纸十二栏版面网格](weft://asset/ast_01GRID) and legacy weft://asset/ast_01OLD.",
		"Task: @[Verify WCAG contrast](weft://task/tsk_01CONTRAST) and bare weft://task/tsk_01BARE.",
		"Topic: @[Swiss Warm Paper](weft://topic/top_01PAPER) + Module: @[Grid Calibration](weft://module/mod_01GRID).",
	}, "\n")

	prot := translate.ProtectTokens(src, nil)
	for _, mustHide := range []string{
		"weft://asset/ast_01GRID",
		"weft://asset/ast_01OLD",
		"weft://task/tsk_01CONTRAST",
		"weft://task/tsk_01BARE",
		"weft://topic/top_01PAPER",
		"weft://module/mod_01GRID",
		"@[瑞士暖纸十二栏版面网格]",
	} {
		if strings.Contains(prot.Masked, mustHide) {
			t.Fatalf("masked text leaked unprotected mention %q:\n%s", mustHide, prot.Masked)
		}
	}

	// Simulate LLM translating surrounding words while preserving sentinels
	simulated := strings.Replace(prot.Masked, "Asset:", "参考素材：", 1)
	simulated = strings.Replace(simulated, "Task:", "关联任务：", 1)
	restored := translate.RestoreTokens(simulated, prot.Tokens)

	if strings.Contains(restored, "WEFT_KEEP_") {
		t.Fatalf("sentinel leak after restore:\n%s", restored)
	}
	for _, want := range []string{
		"参考素材： @[瑞士暖纸十二栏版面网格](weft://asset/ast_01GRID) and legacy weft://asset/ast_01OLD.",
		"关联任务： @[Verify WCAG contrast](weft://task/tsk_01CONTRAST) and bare weft://task/tsk_01BARE.",
		"@[Swiss Warm Paper](weft://topic/top_01PAPER)",
		"@[Grid Calibration](weft://module/mod_01GRID)",
	} {
		if !strings.Contains(restored, want) {
			t.Fatalf("restored missing %q:\n%s", want, restored)
		}
	}
}
