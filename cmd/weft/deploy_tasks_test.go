package main

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/app"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/platform"
	"github.com/yeisme/weft/pkg/apitypes"
)

func TestCLIDeployBundleAndTaskList(t *testing.T) {
	ctx := context.Background()
	dataDir := t.TempDir()
	t.Setenv(platform.EnvDataDir, dataDir)

	b, err := app.OpenLocal(ctx, dataDir, false)
	if err != nil {
		t.Fatal(err)
	}
	_, err = b.Vault.Store().CreateProject(ctx, domain.CreatorProject{
		Slug: "cli-pack", Title: "CLI Demo Pack", Summary: "Exported from CLI test", Stage: domain.ProjectMonetized,
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	_, err = b.Vault.Store().CreateTask(ctx, domain.CreatorTask{
		Title: "Ship deploy bundle", Status: domain.TaskTodo, Priority: domain.PriorityP1, AssigneeKind: domain.AssigneeAgent,
	})
	if err != nil {
		t.Fatal(err)
	}
	_ = b.Close()

	// 1. weft task list --no-daemon --json
	var stdout, stderr bytes.Buffer
	code := run(ctx, []string{"task", "list", "--no-daemon", "--json"}, &stdout, &stderr)
	if code != 0 {
		t.Fatalf("weft task list exit=%d stderr=%s", code, stderr.String())
	}
	var taskResp apitypes.ListTasksResponse
	if err := json.Unmarshal(stdout.Bytes(), &taskResp); err != nil || len(taskResp.Items) != 1 || taskResp.Items[0].Title != "Ship deploy bundle" {
		t.Fatalf("unexpected weft task list output: %s err=%v", stdout.String(), err)
	}

	// 2. weft deploy bundle --target hub --out <zip> --no-daemon --json
	outZip := filepath.Join(t.TempDir(), "hub.zip")
	stdout.Reset()
	stderr.Reset()
	code = run(ctx, []string{"deploy", "bundle", "--target", "hub", "--out", outZip, "--no-daemon", "--json"}, &stdout, &stderr)
	if code != 0 {
		t.Fatalf("weft deploy bundle exit=%d stderr=%s", code, stderr.String())
	}
	raw, err := os.ReadFile(outZip)
	if err != nil || len(raw) == 0 {
		t.Fatalf("read outZip: len=%d err=%v", len(raw), err)
	}
	zr, err := zip.NewReader(bytes.NewReader(raw), int64(len(raw)))
	if err != nil {
		t.Fatalf("invalid zip: %v", err)
	}
	seen := map[string]bool{}
	for _, f := range zr.File {
		seen[f.Name] = true
	}
	for _, req := range []string{"index.html", "vercel.json", "wrangler.toml", "README.deploy.md"} {
		if !seen[req] {
			t.Fatalf("CLI bundle missing %q (got %v)", req, seen)
		}
	}
	if !strings.Contains(stdout.String(), `"target": "hub"`) {
		t.Fatalf("unexpected CLI JSON summary: %s", stdout.String())
	}
}
