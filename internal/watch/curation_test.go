package watch_test

import (
	"image/color"
	"os"
	"path/filepath"
	"testing"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/internal/watch"
)

func TestStudioCurationAfterRealScan(t *testing.T) {
	ctx := t.Context()
	data, folder := t.TempDir(), t.TempDir()
	vault, err := ingest.NewService(ctx, ingest.Config{VaultDir: filepath.Join(data, "vault"), Workers: 1})
	if err != nil {
		t.Fatal(err)
	}
	defer vault.Close()
	watcher := watch.NewService(data, vault, nil, nil, watch.Options{})
	rule, err := watcher.Config().Add(watch.AddRuleInput{Path: folder, Tags: []string{"layout", "sample:demo"}})
	if err != nil {
		t.Fatal(err)
	}
	st := vault.Store()
	for _, mode := range []string{"inbox_suggestion", "l1_auto_draft", "l2_approval"} {
		if _, err = st.SaveWatchSkill(ctx, domain.WatchSkillBinding{Enabled: true, Trigger: "folder_ingest", Ref: rule.ID, Delivery: mode}); err != nil {
			t.Fatal(err)
		}
	}
	if err = os.WriteFile(filepath.Join(folder, "blue.png"), makePNGBytes(t, color.RGBA{B: 200, A: 255}), 0600); err != nil {
		t.Fatal(err)
	}
	scan, err := watcher.ScanRule(ctx, rule.ID)
	if err != nil || scan.Ingested != 1 || scan.Errors != 0 {
		t.Fatalf("scan %+v %v", scan, err)
	}
	preview, err := st.PreviewSkill(ctx, domain.WatchSkillBinding{Trigger: "folder_ingest", Ref: rule.ID}, nil)
	if err != nil || len(preview.BlastRadius.Targets) != 1 {
		t.Fatal(preview, err)
	}
	other, err := st.PreviewSkill(ctx, domain.WatchSkillBinding{Trigger: "folder_ingest", Ref: "elsewhere"}, nil)
	if err != nil || len(other.BlastRadius.Targets) != 0 {
		t.Fatal(other, err)
	}
	inbox, err := st.ListDistillInbox(ctx, "pending", "")
	if err != nil || len(inbox) != 2 || len(inbox[0].SourceRefs) != 1 || inbox[0].SourceRefs[0] != "weft://asset/"+scan.AssetIDs[0] {
		t.Fatal(inbox, err)
	}
	cards, err := st.EvalRuns(ctx, "", "", false)
	if err != nil || len(cards) != 2 {
		t.Fatal(cards, err)
	}
	for _, c := range cards {
		switch c.Tier {
		case "L1":
			if _, err = st.DecideEval(ctx, c.SnapshotID, "rollback", "", "", ""); err != nil {
				t.Fatal(err)
			}
		case "L2":
			if c.Status != "pending" {
				t.Fatal(c)
			}
		default:
			t.Fatal(c)
		}
	}
	inbox, err = st.ListDistillInbox(ctx, "pending", "")
	if err != nil || len(inbox) != 1 {
		t.Fatal(inbox, err)
	}
}
