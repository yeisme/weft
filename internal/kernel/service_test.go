package kernel

import (
	"context"
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/gitx"
	"github.com/yeisme/weft/internal/registry"
)

func setupRealTestService(t *testing.T) (*CoreService, string, string) {
	t.Helper()
	reg := registry.NewAdapter(registry.LookupOptions{})
	if found, _ := reg.CheckAvailability(); !found {
		t.Skip("template-registry binary not available on this host")
	}

	ctx := context.Background()
	dataDir := t.TempDir()
	repoDir := filepath.Join(t.TempDir(), "test-prompts-repo")
	if err := os.MkdirAll(repoDir, 0o755); err != nil {
		t.Fatal(err)
	}

	svc, err := NewService(ServiceConfig{
		Version:  "0.1.0-test",
		DataDir:  dataDir,
		Registry: reg,
	})
	if err != nil {
		t.Fatalf("NewService: %v", err)
	}
	t.Cleanup(func() { _ = svc.Close() })

	_, err = svc.RegisterTrustedLocalRepo(ctx, repoDir, RegisterRepoInput{
		ID:           "testrepo",
		DisplayLabel: "Test Prompts",
		Scaffold:     true,
		InitGit:      true,
	})
	if err != nil {
		t.Fatalf("RegisterTrustedLocalRepo scaffold: %v", err)
	}

	if _, err := exec.LookPath("git"); err == nil {
		runGit := func(args ...string) {
			t.Helper()
			_, stderr, err := gitx.ExecBounded(ctx, gitx.DefaultTimeout, repoDir, "git", args...)
			if err != nil {
				t.Fatalf("git %v: %v (%s)", args, err, string(stderr))
			}
		}
		runGit("config", "user.email", "test@example.com")
		runGit("config", "user.name", "Weft Test")
		runGit("add", ".")
		runGit("commit", "-m", "init scaffold")
	}

	return svc, "testrepo", repoDir
}

func TestCreateSolutionConflict409(t *testing.T) {
	svc, repoID, repoDir := setupRealTestService(t)
	ctx := context.Background()

	// Reject zh-CN canonical locale and non-prerelease version on exploratory solution.
	if _, _, err := svc.CreateSolution(ctx, CreateSolutionInput{
		RepoID:  repoID,
		Package: "image",
		ID:      "bad-locale-beta",
		Locale:  "zh-CN",
		Title:   "Bad Locale",
		Summary: "Should fail policy",
	}); err == nil {
		t.Fatal("expected policy error for zh-CN primary locale")
	}
	if _, _, err := svc.CreateSolution(ctx, CreateSolutionInput{
		RepoID:  repoID,
		Package: "image",
		ID:      "bad-version-beta",
		Version: "1.0.0",
		Title:   "Bad Version",
		Summary: "Should fail policy",
	}); err == nil {
		t.Fatal("expected policy error for non-prerelease version on exploratory solution")
	}

	// Create valid solution with policy defaults (en, 1.0.0-beta.1, exploratory).
	created, _, err := svc.CreateSolution(ctx, CreateSolutionInput{
		RepoID:  repoID,
		Package: "image",
		ID:      "portrait-studio-beta",
		Title:   "Portrait Studio Beta",
		Summary: "Studio portrait guidance in English",
		Usage:   "Original usage text that must not be clobbered",
		Tags:    []string{"domain:portrait"},
	})
	if err != nil {
		t.Fatalf("CreateSolution failed: %v", err)
	}
	if created.Version != "1.0.0-beta.1" {
		t.Errorf("Version = %q, want 1.0.0-beta.1", created.Version)
	}
	if len(created.Roles) != 1 || created.Roles[0].Name != "main" {
		t.Fatalf("unexpected roles: %+v", created.Roles)
	}
	if created.Roles[0].Contract == nil || !created.Roles[0].Contract.DigestFresh {
		t.Fatalf("expected fresh contract after CreateSolution, got %+v", created.Roles[0].Contract)
	}
	if created.Roles[0].Templates[0].Locale != "en" {
		t.Errorf("Locale = %q, want en", created.Roles[0].Templates[0].Locale)
	}

	solJSONPath := filepath.Join(repoDir, "solutions", "image", "portrait-studio-beta", "solution.json")
	beforeBytes, err := os.ReadFile(solJSONPath)
	if err != nil {
		t.Fatalf("read solution.json: %v", err)
	}

	// Second create with the same pkg+id MUST fail with 409 SOLUTION_EXISTS (NOT upsert!).
	_, _, err = svc.CreateSolution(ctx, CreateSolutionInput{
		RepoID:  repoID,
		Package: "image",
		ID:      "portrait-studio-beta",
		Title:   "Overwrite Attempt",
		Summary: "Must be rejected",
	})
	apiErr, ok := domain.AsAPIError(err)
	if !ok || apiErr.Code != domain.ErrSolutionExists || apiErr.HTTPStatus() != 409 {
		t.Fatalf("expected 409 SOLUTION_EXISTS, got %v", err)
	}

	// Verify solution.json was completely untouched.
	afterBytes, err := os.ReadFile(solJSONPath)
	if err != nil {
		t.Fatal(err)
	}
	if string(beforeBytes) != string(afterBytes) {
		t.Fatal("solution.json was modified despite 409 conflict!")
	}
}

func TestNoOpPromptSaveZeroDiff(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git not installed")
	}
	svc, repoID, repoDir := setupRealTestService(t)
	ctx := context.Background()

	_, _, err := svc.CreateSolution(ctx, CreateSolutionInput{
		RepoID:  repoID,
		Package: "writing",
		ID:      "lossless-check-beta",
		Title:   "Lossless Check",
		Summary: "Verify zero diff on no-op prompt save",
	})
	if err != nil {
		t.Fatalf("CreateSolution: %v", err)
	}

	// Commit clean state to git.
	runGit := func(args ...string) string {
		t.Helper()
		out, stderr, err := gitx.ExecBounded(ctx, gitx.DefaultTimeout, repoDir, "git", args...)
		if err != nil {
			t.Fatalf("git %v: %v (%s)", args, err, string(stderr))
		}
		return string(out)
	}
	runGit("add", ".")
	runGit("commit", "-m", "add lossless-check-beta")

	key := domain.SolutionKey{Repo: repoID, Package: "writing", ID: "lossless-check-beta"}

	// Metadata file write MUST fail with 403 METADATA_FILE_READONLY.
	if _, _, err := svc.WriteFile(ctx, key, "solution.json", []byte("{}"), `"sha256:abc"`); err == nil {
		t.Fatal("expected METADATA_FILE_READONLY on solution.json")
	} else if apiErr, ok := domain.AsAPIError(err); !ok || apiErr.Code != domain.ErrMetadataFileReadonly {
		t.Fatalf("got %v, want METADATA_FILE_READONLY", err)
	}
	if _, _, err := svc.WriteFile(ctx, key, "contracts/main.en.json", []byte("{}"), `"sha256:abc"`); err == nil {
		t.Fatal("expected METADATA_FILE_READONLY on contracts/main.en.json")
	} else if apiErr, ok := domain.AsAPIError(err); !ok || apiErr.Code != domain.ErrMetadataFileReadonly {
		t.Fatalf("got %v, want METADATA_FILE_READONLY", err)
	}

	// Read exact prompt bytes and save verbatim with matching If-Match ETag.
	fc, err := svc.ReadFile(ctx, key, "prompts/main.en.md")
	if err != nil {
		t.Fatalf("ReadFile: %v", err)
	}
	if fc.ReadOnly {
		t.Fatal("prompt file should not be read-only")
	}

	// Empty If-Match -> 428 PRECONDITION_REQUIRED.
	if _, _, err := svc.WriteFile(ctx, key, "prompts/main.en.md", []byte(fc.Content), ""); err == nil {
		t.Fatal("expected 428 PRECONDITION_REQUIRED")
	} else if apiErr, ok := domain.AsAPIError(err); !ok || apiErr.Code != domain.ErrPreconditionRequired {
		t.Fatalf("got %v, want PRECONDITION_REQUIRED", err)
	}

	// Matching If-Match with identical bytes -> zero diff!
	saved, job, err := svc.WriteFile(ctx, key, "prompts/main.en.md", []byte(fc.Content), fc.ETag)
	if err != nil {
		t.Fatalf("WriteFile no-op: %v", err)
	}
	if saved.ETag != fc.ETag {
		t.Fatalf("ETag changed on no-op save: got %s, want %s", saved.ETag, fc.ETag)
	}
	if job != nil {
		t.Fatalf("expected nil refresh job on identical no-op save, got %+v", job)
	}

	// Assert git diff --exit-code AND clean porcelain status across entire repo.
	if _, stderr, err := gitx.ExecBounded(ctx, gitx.DefaultTimeout, repoDir, "git", "diff", "--exit-code"); err != nil {
		t.Fatalf("git diff non-empty after no-op prompt save: %v (%s)", err, string(stderr))
	}
	statusOut := strings.TrimSpace(runGit("status", "--porcelain"))
	if statusOut != "" {
		t.Fatalf("git status not clean after no-op save:\n%s", statusOut)
	}
}

func TestPromptEditRefreshesContractDigest(t *testing.T) {
	svc, repoID, repoDir := setupRealTestService(t)
	ctx := context.Background()

	created, _, err := svc.CreateSolution(ctx, CreateSolutionInput{
		RepoID:  repoID,
		Package: "design",
		ID:      "refresh-loop-beta",
		Title:   "Refresh Loop Beta",
		Summary: "Verifies automatic contract refresh on prompt edit",
	})
	if err != nil {
		t.Fatalf("CreateSolution: %v", err)
	}

	key := domain.SolutionKey{Repo: repoID, Package: "design", ID: "refresh-loop-beta"}
	origContract := created.Roles[0].Contract
	if origContract == nil {
		t.Fatal("expected initial contract")
	}

	// Read current prompt and ETag.
	fc, err := svc.ReadFile(ctx, key, "prompts/main.en.md")
	if err != nil {
		t.Fatalf("ReadFile: %v", err)
	}

	// Edit prompt with new bytes -> MUST enqueue contract refresh (--locale en) + catalog build + validate!
	newBody := "# Refresh Loop Beta\n\nDescribe {{subject}} with crisp lighting.\n"
	updatedFile, job, err := svc.WriteFile(ctx, key, "prompts/main.en.md", []byte(newBody), fc.ETag)
	if err != nil {
		t.Fatalf("WriteFile: %v", err)
	}
	if updatedFile.SHA256 == fc.SHA256 {
		t.Fatal("expected updated prompt SHA256")
	}
	if job == nil || job.Kind != domain.JobContractRefresh {
		t.Fatalf("expected JobContractRefresh job, got %+v", job)
	}

	waitCtx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	doneJob, err := svc.WaitJob(waitCtx, job.ID)
	if err != nil {
		t.Fatalf("WaitJob: %v", err)
	}
	if doneJob.State != domain.JobSucceeded {
		t.Fatalf("refresh job did not succeed: state=%s err=%s msg=%s", doneJob.State, doneJob.ErrorCode, doneJob.Message)
	}

	// Reload solution and verify contract template_digest & DigestFresh updated cleanly.
	reloaded, err := svc.GetSolution(ctx, key)
	if err != nil {
		t.Fatalf("GetSolution after refresh: %v", err)
	}
	newContract := reloaded.Roles[0].Contract
	if newContract == nil {
		t.Fatal("expected contract after refresh")
	}
	if newContract.TemplateDigest == origContract.TemplateDigest {
		t.Fatalf("contract template_digest did not update: still %s", newContract.TemplateDigest)
	}
	if newContract.TemplateDigest != updatedFile.SHA256 {
		t.Fatalf("contract template_digest = %s, want %s", newContract.TemplateDigest, updatedFile.SHA256)
	}
	if !newContract.DigestFresh {
		t.Fatal("expected DigestFresh=true after refresh job completed")
	}

	// Consistency should now detect undeclared {{subject}}.
	if len(reloaded.Roles[0].Consistency.Undeclared) != 1 || reloaded.Roles[0].Consistency.Undeclared[0] != "subject" {
		t.Fatalf("expected undeclared [subject], got %+v", reloaded.Roles[0].Consistency)
	}

	// ApplyCommands dry-run + live to declare {{subject}} via contract.input.set!
	cmds := []domain.AuthoringCommand{
		{
			Op: domain.OpContractInputSet,
			Args: map[string]any{
				"role":     "main",
				"locale":   "en",
				"name":     "subject",
				"type":     "string",
				"required": true,
				"labels":   map[string]string{"en": "Subject"},
			},
		},
		{
			Op:   domain.OpContractValidate,
			Args: map[string]any{"role": "main", "locale": "en"},
		},
	}

	dryRes, _, err := svc.ApplyCommands(ctx, key, "", cmds, true)
	if err != nil || !dryRes.DryRun || len(dryRes.ArgvPreview) != 2 {
		t.Fatalf("ApplyCommands dry-run: res=%+v err=%v", dryRes, err)
	}

	applyRes, buildJob, err := svc.ApplyCommands(ctx, key, reloaded.Revision.ETag, cmds, false)
	if err != nil || !applyRes.Applied {
		t.Fatalf("ApplyCommands live: res=%+v err=%v", applyRes, err)
	}
	if buildJob != nil {
		jb, err := svc.WaitJob(waitCtx, buildJob.ID)
		if err != nil || jb.State != domain.JobSucceeded {
			t.Fatalf("post-apply build job failed: job=%+v err=%v", jb, err)
		}
	}

	// CheckRepo (catalog validate + strict consumer decode) MUST pass!
	chk, err := svc.CheckRepo(ctx, repoID)
	if err != nil {
		t.Fatalf("CheckRepo: %v", err)
	}
	if !chk.OK || !chk.CatalogValidate.OK || !chk.ConsumerStrict.OK {
		t.Fatalf("CheckRepo failed after prompt edit + apply: %+v", chk)
	}

	// Ensure ZERO host absolute paths leaked in CheckResult, Job, or Solution JSON.
	for name, val := range map[string]any{"check": chk, "job": doneJob, "solution": reloaded} {
		b, _ := json.Marshal(val)
		if strings.Contains(string(b), repoDir) {
			t.Errorf("%s JSON leaked host repoDir %q: %s", name, repoDir, string(b))
		}
	}
}

func TestCreateWithLocaleDescribeAndDeleteSolution(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git not installed")
	}
	svc, repoID, repoDir := setupRealTestService(t)
	ctx := context.Background()

	sol, _, err := svc.CreateSolutionWithLocales(ctx, CreateSolutionInput{
		RepoID:  repoID,
		Package: "image",
		ID:      "bilingual-meta-beta",
		Title:   "Bilingual Meta Beta",
		Summary: "Canonical English summary",
	}, map[string]domain.LocaleText{
		"zh-CN": {
			Title:   "双语元数据测试",
			Summary: "仅用于展示的中文摘要",
		},
	})
	if err != nil {
		t.Fatalf("CreateSolutionWithLocales: %v", err)
	}
	if _, ok := sol.Locales["zh-CN"]; !ok {
		t.Fatalf("expected zh-CN display locale metadata, got %+v", sol.Locales)
	}
	if len(sol.Roles[0].Templates) != 1 || sol.Roles[0].Templates[0].Locale != "en" {
		t.Fatalf("zh-CN must NOT be registered as template, got %+v", sol.Roles[0].Templates)
	}

	key := domain.SolutionKey{Repo: repoID, Package: "image", ID: "bilingual-meta-beta"}

	// Deleting uncommitted (dirty) solution MUST fail.
	if err := svc.DeleteSolution(ctx, key, sol.Revision.ETag); err == nil {
		t.Fatal("expected DeleteSolution to reject dirty uncommitted solution")
	}

	// Commit so working tree is clean, then DeleteSolution moves to trash and rebuilds catalog.
	_, stderr, err := gitx.ExecBounded(ctx, gitx.DefaultTimeout, repoDir, "git", "add", ".")
	if err != nil {
		t.Fatalf("git add: %v (%s)", err, string(stderr))
	}
	_, stderr, err = gitx.ExecBounded(ctx, gitx.DefaultTimeout, repoDir, "git", "commit", "-m", "commit bilingual-meta-beta")
	if err != nil {
		t.Fatalf("git commit: %v (%s)", err, string(stderr))
	}

	// Mismatched If-Match -> 412 REVISION_CONFLICT.
	if err := svc.DeleteSolution(ctx, key, `"rev:deadbeef"`); err == nil {
		t.Fatal("expected 412 REVISION_CONFLICT on stale ETag")
	} else if apiErr, ok := domain.AsAPIError(err); !ok || apiErr.Code != domain.ErrRevisionConflict {
		t.Fatalf("got %v, want REVISION_CONFLICT", err)
	}

	// Matching If-Match on clean working tree -> succeeds!
	if err := svc.DeleteSolution(ctx, key, sol.Revision.ETag); err != nil {
		t.Fatalf("DeleteSolution clean: %v", err)
	}
	chk, err := svc.CheckRepo(ctx, repoID)
	if err != nil || !chk.OK {
		t.Fatalf("CheckRepo after DeleteSolution: chk=%+v err=%v", chk, err)
	}
}

func TestCreateJobSolutionIDAliasAndDisableWatch(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	// 1. Verify CreateJob accepts "solution_id" (fallback from "id") for contract_refresh,
	// fixture_validate, and tutorial_validate without returning 400 INVALID_ARGUMENT.
	var calls [][]string
	reg := registry.NewAdapter(registry.LookupOptions{})
	reg.Exec = func(_ context.Context, _ string, args []string, _ []byte) ([]byte, []byte, int, error) {
		calls = append(calls, append([]string(nil), args...))
		return []byte(`{"spec_version":"0.1","status":"success","command":"mock"}`), nil, 0, nil
	}

	repoDir := t.TempDir()
	if err := os.WriteFile(
		filepath.Join(repoDir, "repository.json"),
		[]byte(`{"schema_version":"promptrepo.repository.v0.1","id":"aliasrepo","name":"Alias Repo","default_locale":"en","taxonomy_version":"v1"}`),
		0o644,
	); err != nil {
		t.Fatal(err)
	}

	svc, err := NewService(ServiceConfig{
		Version:       "0.1.0-test",
		DataDir:       t.TempDir(),
		Registry:      reg,
		WatchInterval: 20 * time.Millisecond,
		DisableWatch:  true,
	})
	if err != nil {
		t.Fatalf("NewService: %v", err)
	}
	defer svc.Close()

	if _, err := svc.RegisterTrustedLocalRepo(ctx, repoDir, RegisterRepoInput{ID: "aliasrepo"}); err != nil {
		t.Fatalf("RegisterTrustedLocalRepo: %v", err)
	}

	for _, kind := range []domain.JobKind{domain.JobContractRefresh, domain.JobFixtureValidate, JobTutorialValidate} {
		job, err := svc.CreateJob(ctx, CreateJobInput{
			RepoID: "aliasrepo",
			Kind:   kind,
			Params: map[string]any{
				"package":     "image",
				"solution_id": "studio-sol-beta",
				"role":        "main",
				"locale":      "en",
			},
		})
		if err != nil {
			t.Fatalf("CreateJob(%s) with solution_id failed: %v", kind, err)
		}
		waitCtx, wCancel := context.WithTimeout(ctx, 5*time.Second)
		done, wErr := svc.WaitJob(waitCtx, job.ID)
		wCancel()
		if wErr != nil || done.State != domain.JobSucceeded {
			t.Fatalf("WaitJob(%s): job=%+v err=%v", kind, done, wErr)
		}
	}
	if len(calls) < 5 {
		t.Fatalf("expected >=5 registry calls (refresh+build+validate, fixture, tutorial), got %d", len(calls))
	}

	// 2. Verify DisableWatch=true short-circuits Start(ctx) so no background polling runs.
	sub, err := svc.Events().Subscribe(ctx, 0)
	if err != nil {
		t.Fatalf("Subscribe: %v", err)
	}
	defer sub.Cancel()

	if err := svc.Start(ctx); err != nil {
		t.Fatalf("Start with DisableWatch=true: %v", err)
	}
	promptPath := filepath.Join(repoDir, "solutions", "image", "studio-sol-beta", "prompts", "main.en.md")
	if err := os.MkdirAll(filepath.Dir(promptPath), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(promptPath, []byte("external edit while watcher disabled\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	select {
	case ev := <-sub.Events:
		t.Fatalf("expected zero watcher events when DisableWatch=true, got %+v", ev)
	case <-time.After(90 * time.Millisecond):
		// Expected: poller never started.
	}
}

func TestRepoCommitValidationAndEvent(t *testing.T) {
	svc, id, root := setupRealTestService(t)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	// Break catalog JSON and keep it out of the selected commit.
	catalog := filepath.Join(root, "catalog.json")
	original, err := os.ReadFile(catalog)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(catalog, []byte("{"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "draft.txt"), []byte("first\n"), 0600); err != nil {
		t.Fatal(err)
	}
	req := domain.RepoCommitInput{Message: "save draft", Paths: []string{"draft.txt"}}
	if _, err := svc.RepoCommit(ctx, id, req); err == nil {
		t.Fatal("invalid catalog committed")
	} else if ae, ok := domain.AsAPIError(err); !ok || ae.Code != domain.ErrValidationFailed {
		t.Fatalf("validation error: %v", err)
	}
	sub, err := svc.Events().Subscribe(ctx, 0)
	if err != nil {
		t.Fatal(err)
	}
	defer sub.Cancel()
	no := false
	req.Validate = &no
	first, err := svc.RepoCommit(ctx, id, req)
	if err != nil || first.Validated || len(first.CommittedFiles) != 1 || first.CommittedFiles[0] != "draft.txt" {
		t.Fatalf("scoped commit: %+v %v", first, err)
	}
	timeout := time.After(2 * time.Second)
	for received := false; !received; {
		select {
		case ev := <-sub.Events:
			if ev.Type == domain.EventRepoGitChanged {
				var info map[string]string
				if err := json.Unmarshal(ev.Data, &info); err != nil || info["repo_id"] != id || info["commit_hash"] != first.CommitHash {
					t.Fatalf("event: %s", ev.Data)
				}
				received = true
			}
		case <-timeout:
			t.Fatal("missing repo.git.changed")
		}
	}
	if err := os.WriteFile(catalog, original, 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "draft.txt"), []byte("second\n"), 0600); err != nil {
		t.Fatal(err)
	}
	req.Validate = nil
	second, err := svc.RepoCommit(ctx, id, req)
	if err != nil || !second.Validated || second.CommitHash == first.CommitHash {
		t.Fatalf("validated commit: %+v %v", second, err)
	}
}
