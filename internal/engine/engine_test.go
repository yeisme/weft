package engine_test

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/agent"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/engine"
	"github.com/yeisme/weft/internal/events"
	"github.com/yeisme/weft/internal/skills"
	"github.com/yeisme/weft/internal/translate"
	"github.com/yeisme/weft/internal/vault/index"
	"github.com/yeisme/weft/internal/vault/store"
)

func TestEngineEventTriggerDedupeDryRunAndHotReload(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	st, err := store.Open(ctx, filepath.Join(dir, "vault.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	hub := events.NewHub(64)
	idx := index.New()
	creds := agent.NewCredentials(dir)
	skillEng := skills.NewEngine(st, idx, creds, nil)
	transSvc := translate.NewService(st, creds, nil, hub, nil)

	// Prepare disk rule + disk skill inside ${WEFT_DATA}/engine/
	if err := os.MkdirAll(filepath.Join(dir, "engine", "rules"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(dir, "engine", "skills"), 0o755); err != nil {
		t.Fatal(err)
	}
	yamlRule := `slug: web-auto-tag-file
name: Web Auto Tag YAML
description: Adds #web-clip on web asset
trigger_event: vault.asset
filter_query: "source:web -has:tag"
action_kind: add_tags
enabled: true
action_config:
  tags: [web-clip]
`
	if err := os.WriteFile(filepath.Join(dir, "engine", "rules", "web_tag.yaml"), []byte(yamlRule), 0o600); err != nil {
		t.Fatal(err)
	}
	jsonSkill := `{"slug":"custom-yaml-skill","name":"Custom File Skill","description":"Loaded from engine/skills","system_prompt":"Summarize","allowed_tools":["weft_find"],"enabled":true}`
	if err := os.WriteFile(filepath.Join(dir, "engine", "skills", "custom.json"), []byte(jsonSkill), 0o600); err != nil {
		t.Fatal(err)
	}

	eng := engine.New(engine.Config{
		Store: st, Index: idx, Hub: hub, Skills: skillEng, Translate: transSvc,
		DataDir: dir, DedupeWindow: 30 * time.Second,
	})
	reloadResp, err := eng.Reload(ctx)
	if err != nil || reloadResp.LoadedRules != 1 || reloadResp.LoadedSkills != 1 {
		t.Fatalf("Reload = (%+v, %v)", reloadResp, err)
	}
	loadedRule, err := st.GetAutomationRule(ctx, "web-auto-tag-file")
	if err != nil || loadedRule.SourceFile != "rules/web_tag.yaml" || strings.Contains(loadedRule.SourceFile, "/Users/") {
		t.Fatalf("loaded rule = (%+v, %v)", loadedRule, err)
	}

	// Create matching untagged web asset and hydrate index
	asset, err := st.CreateAsset(ctx, domain.Asset{
		Title: "Swiss Grid Reference", Stage: domain.StageSpark, SourceType: domain.SourceWeb, Rights: domain.RightsLicensed,
	}, domain.BlobMeta{SHA256: strings.Repeat("c", 64), Size: 256, MIME: "text/markdown", CreatedAt: time.Now().UTC()})
	if err != nil {
		t.Fatal(err)
	}
	idx.UpsertAsset(asset)

	// Dry-run test returns match count & sample_asset_ids without mutating asset
	dry, err := eng.TestRule(ctx, loadedRule.ID)
	if err != nil || dry.MatchedCount != 1 || len(dry.SampleAssetIDs) != 1 || dry.SampleAssetIDs[0] != asset.ID {
		t.Fatalf("TestRule = (%+v, %v)", dry, err)
	}

	// Subscribe to capture engine.run broadcast, then start engine and publish 2 duplicate events
	sub, err := hub.Subscribe(ctx, 0)
	if err != nil {
		t.Fatal(err)
	}
	defer sub.Cancel()
	if err := eng.Start(ctx); err != nil {
		t.Fatal(err)
	}
	defer eng.Stop()

	_, _ = hub.Publish(ctx, domain.EventVaultAsset, domain.VaultAssetPayload{Op: "created", AssetID: asset.ID, Revision: 1})
	_, _ = hub.Publish(ctx, domain.EventVaultAsset, domain.VaultAssetPayload{Op: "updated", AssetID: asset.ID, Revision: 2})

	sawEngineRun := false
	deadline := time.After(1 * time.Second)
	for !sawEngineRun {
		select {
		case ev := <-sub.Events:
			if ev.Type == domain.EventEngineRun {
				sawEngineRun = true
			}
		case <-deadline:
			t.Fatal("timed out waiting for engine.run SSE event")
		}
	}

	// Wait briefly to confirm 30s dedupe prevented a second run
	time.Sleep(80 * time.Millisecond)
	runs, err := st.ListAutomationRuns(ctx, loadedRule.ID, 10)
	if err != nil || len(runs) != 1 {
		t.Fatalf("expected exactly 1 deduplicated run, got %d (%+v) err=%v", len(runs), runs, err)
	}
	updatedAsset, err := st.GetAsset(ctx, asset.ID)
	if err != nil || len(updatedAsset.Tags) != 1 || updatedAsset.Tags[0].Value != "web-clip" {
		t.Fatalf("expected #web-clip tag applied by engine, got %+v err=%v", updatedAsset.Tags, err)
	}
}
