package registry

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/domain"
)

func makeFakeExecutable(t *testing.T, path string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte("#!/bin/sh\nexit 0\n"), 0o755); err != nil {
		t.Fatal(err)
	}
}

func TestBundledRegistryFirst(t *testing.T) {
	tmp := t.TempDir()
	exeDir := filepath.Join(tmp, "Weft.app", "Contents", "MacOS")
	exePath := filepath.Join(exeDir, "weft")
	bundledResources := filepath.Join(tmp, "Weft.app", "Contents", "Resources", "bin", "template-registry")
	bundledSibling := filepath.Join(exeDir, "template-registry")
	envBin := filepath.Join(tmp, "env-bin", "template-registry")
	pathBin := filepath.Join(tmp, "path-bin", "template-registry")
	homeDir := filepath.Join(tmp, "home")
	localBin := filepath.Join(homeDir, ".local", "bin", "template-registry")
	workspaceBin := filepath.Join(homeDir, "workspace", "yeisme-agent-templates", "bin", "template-registry")

	for _, p := range []string{exePath, bundledResources, bundledSibling, envBin, pathBin, localBin, workspaceBin} {
		makeFakeExecutable(t, p)
	}

	opts := LookupOptions{
		ExePath:  func() (string, error) { return exePath, nil },
		Getenv:   func(k string) string { if k == EnvRegistryBin { return envBin }; return "" },
		LookPath: func(string) (string, error) { return pathBin, nil },
		HomeDir:  func() (string, error) { return homeDir, nil },
		GOOS:     "darwin",
	}

	// 1. Bundled Resources/bin wins over everything (including WEFT_REGISTRY_BIN and PATH).
	got, err := FindBinary(opts)
	if err != nil {
		t.Fatalf("FindBinary (bundled resources): %v", err)
	}
	if got.Source != "bundled" || got.Path != bundledResources {
		t.Fatalf("got (%s, %s), want (bundled, %s)", got.Source, got.Path, bundledResources)
	}

	// 2. Remove Resources/bin -> sibling <exeDir>/template-registry wins.
	_ = os.Remove(bundledResources)
	got, err = FindBinary(opts)
	if err != nil || got.Source != "bundled" || got.Path != bundledSibling {
		t.Fatalf("sibling bundled failed: got (%+v, %v), want %s", got, err, bundledSibling)
	}

	// 3. Remove sibling -> WEFT_REGISTRY_BIN wins over PATH.
	_ = os.Remove(bundledSibling)
	got, err = FindBinary(opts)
	if err != nil || got.Source != "env" || got.Path != envBin {
		t.Fatalf("env override failed: got (%+v, %v), want %s", got, err, envBin)
	}

	// 4. Clear env -> PATH wins over ~/.local/bin and ~/workspace/...
	opts.Getenv = func(string) string { return "" }
	got, err = FindBinary(opts)
	if err != nil || got.Source != "path" || got.Path != pathBin {
		t.Fatalf("path lookup failed: got (%+v, %v), want %s", got, err, pathBin)
	}

	// 5. No PATH -> ~/.local/bin wins over ~/workspace/...
	opts.LookPath = func(string) (string, error) { return "", os.ErrNotExist }
	got, err = FindBinary(opts)
	if err != nil || got.Source != "local_bin" || got.Path != localBin {
		t.Fatalf("local_bin fallback failed: got (%+v, %v), want %s", got, err, localBin)
	}

	// 6. Remove ~/.local/bin -> ~/workspace/yeisme-agent-templates/bin/template-registry.
	_ = os.Remove(localBin)
	got, err = FindBinary(opts)
	if err != nil || got.Source != "workspace" || got.Path != workspaceBin {
		t.Fatalf("workspace fallback failed: got (%+v, %v), want %s", got, err, workspaceBin)
	}

	// 7. Remove last candidate -> REGISTRY_UNAVAILABLE without leaking host path.
	_ = os.Remove(workspaceBin)
	_, err = FindBinary(opts)
	apiErr, ok := domain.AsAPIError(err)
	if !ok || apiErr.Code != domain.ErrRegistryUnavailable {
		t.Fatalf("expected REGISTRY_UNAVAILABLE, got %v", err)
	}
	if strings.Contains(apiErr.Error(), tmp) {
		t.Fatalf("error leaked host path: %q", apiErr.Error())
	}
}

func TestRegistrySanitizesAbsolutePaths(t *testing.T) {
	realRoot := t.TempDir()
	// Create a symlink alias to test both repoRoot and EvalSymlinks(repoRoot) stripping.
	linkParent := t.TempDir()
	linkRoot := filepath.Join(linkParent, "repo-link")
	if err := os.Symlink(realRoot, linkRoot); err != nil {
		t.Fatalf("symlink: %v", err)
	}
	evalRoot, err := filepath.EvalSymlinks(realRoot)
	if err != nil {
		t.Fatal(err)
	}

	// Simulate spec_version 0.1 success envelope leaking absolute path in data.metadata_path.
	a := NewAdapter(LookupOptions{})
	a.Exec = func(_ context.Context, _ string, _ []string, _ []byte) ([]byte, []byte, int, error) {
		payload := map[string]any{
			"spec_version": "0.1",
			"mode":         "maintainer",
			"command":      "templateregistry.solution.tag.set",
			"status":       "success",
			"summary":      "updated " + linkRoot + "/solutions/image/demo-beta/solution.json",
			"facts": map[string]any{
				"solution_id": "demo-beta",
				"path":        evalRoot + "/solutions/image/demo-beta/solution.json",
			},
			"data": map[string]any{
				"metadata_path": evalRoot + "/solutions/image/demo-beta/solution.json",
			},
		}
		b, _ := json.Marshal(payload)
		return b, nil, 0, nil
	}

	res, err := a.RunCommand(context.Background(), linkRoot, domain.SolutionKey{Repo: "official", Package: "image", ID: "demo-beta"}, domain.AuthoringCommand{
		Op:   domain.OpSolutionTagSet,
		Args: map[string]any{"tags": []string{"domain:portrait"}},
	})
	if err != nil {
		t.Fatalf("RunCommand failed: %v", err)
	}
	rawStr := string(res.RawJSON)
	for _, forbidden := range []string{linkRoot, realRoot, evalRoot} {
		if strings.Contains(rawStr, forbidden) {
			t.Errorf("sanitized JSON still contains host path %q: %s", forbidden, rawStr)
		}
		if strings.Contains(strings.Join(res.Argv, " "), forbidden) {
			t.Errorf("sanitized Argv still contains host path %q: %v", forbidden, res.Argv)
		}
	}
	dataMap, ok := res.Envelope.Data.(map[string]any)
	if !ok || dataMap["metadata_path"] != "solutions/image/demo-beta/solution.json" {
		t.Fatalf("expected relativized metadata_path, got %#v", res.Envelope.Data)
	}

	// Simulate spec_version 0.1 failure (e.g. fixture validate OS error leaking /private/... path).
	a.Exec = func(_ context.Context, _ string, _ []string, _ []byte) ([]byte, []byte, int, error) {
		payload := map[string]any{
			"spec_version": "0.1",
			"command":      "templateregistry.fixture.validate",
			"status":       "failed",
			"error": map[string]any{
				"code":    "COMMAND_FAILED",
				"message": "open " + evalRoot + "/solutions/image/demo-beta/contracts/fixtures/main.en.fixtures.json: no such file",
			},
		}
		b, _ := json.Marshal(payload)
		return b, nil, 2, os.ErrNotExist
	}
	_, err = a.ValidateFixtures(context.Background(), linkRoot, domain.SolutionKey{Package: "image", ID: "demo-beta"}, "main", "en")
	apiErr, ok := domain.AsAPIError(err)
	if !ok || apiErr.Code != domain.ErrRegistryFailed {
		t.Fatalf("expected REGISTRY_FAILED, got %v", err)
	}
	errJSON, _ := json.Marshal(apiErr)
	for _, forbidden := range []string{linkRoot, realRoot, evalRoot} {
		if strings.Contains(string(errJSON), forbidden) {
			t.Errorf("error JSON leaked host path %q: %s", forbidden, string(errJSON))
		}
	}
	if !strings.Contains(apiErr.Message, "solutions/image/demo-beta/contracts/fixtures/main.en.fixtures.json") {
		t.Errorf("expected relativized path in error message, got %q", apiErr.Message)
	}

	// Simulate spec_version 1.0 failure (recipe conformance) + SQLITE_BUSY -> 409 REPO_BUSY.
	a.Exec = func(_ context.Context, _ string, _ []string, _ []byte) ([]byte, []byte, int, error) {
		payload := map[string]any{
			"spec_version": "1.0",
			"command":      "templateregistry.prompt.recipe.conformance",
			"status":       "failed",
			"retryable":    true,
			"error": map[string]any{
				"code":      "STATE_ERROR",
				"message":   "SQLITE_BUSY: database is locked at " + evalRoot + "/.template-registry/sessions.db",
				"retryable": true,
			},
		}
		b, _ := json.Marshal(payload)
		return b, nil, 1, os.ErrPermission
	}
	_, err = a.BuildCatalog(context.Background(), linkRoot)
	apiErr, ok = domain.AsAPIError(err)
	if !ok || apiErr.Code != domain.ErrRepoBusy || !apiErr.Retryable || apiErr.HTTPStatus() != 409 {
		t.Fatalf("expected retryable 409 REPO_BUSY for SQLITE_BUSY, got %+v", apiErr)
	}
	busyJSON, _ := json.Marshal(apiErr)
	if strings.Contains(string(busyJSON), evalRoot) {
		t.Fatalf("REPO_BUSY details leaked host path: %s", string(busyJSON))
	}
}

func TestContractRefreshPassesExplicitLocale(t *testing.T) {
	root := t.TempDir()
	key := domain.SolutionKey{Repo: "official", Package: "image", ID: "demo-beta"}

	var capturedArgv []string
	a := NewAdapter(LookupOptions{})
	a.Exec = func(_ context.Context, _ string, args []string, _ []byte) ([]byte, []byte, int, error) {
		capturedArgv = append([]string(nil), args...)
		return []byte(`{"spec_version":"0.1","command":"templateregistry.contract.refresh","status":"success","facts":{"locale":"en"}}`), nil, 0, nil
	}

	// Even when locale is omitted, contract refresh MUST explicitly pass --locale en (never rely on CLI zh-CN default!).
	_, err := a.RefreshContract(context.Background(), root, key, "main", "")
	if err != nil {
		t.Fatalf("RefreshContract default locale failed: %v", err)
	}
	idx := slices.Index(capturedArgv, "--locale")
	if idx < 0 || idx+1 >= len(capturedArgv) || capturedArgv[idx+1] != "en" {
		t.Fatalf("expected explicit --locale en in argv, got %v", capturedArgv)
	}

	// Explicit non-en locale is forwarded verbatim.
	_, err = a.RefreshContract(context.Background(), root, key, "delivery", "ja")
	if err != nil {
		t.Fatalf("RefreshContract explicit locale failed: %v", err)
	}
	idx = slices.Index(capturedArgv, "--locale")
	if idx < 0 || idx+1 >= len(capturedArgv) || capturedArgv[idx+1] != "ja" {
		t.Fatalf("expected explicit --locale ja in argv, got %v", capturedArgv)
	}
}

func TestAuthoringDryRun(t *testing.T) {
	root := t.TempDir()
	key := domain.SolutionKey{Repo: "official", Package: "image", ID: "demo-beta"}

	executed := false
	a := NewAdapter(LookupOptions{})
	a.Exec = func(_ context.Context, _ string, _ []string, _ []byte) ([]byte, []byte, int, error) {
		executed = true
		return nil, nil, 0, nil
	}

	cmds := []domain.AuthoringCommand{
		{
			Op: domain.OpContractInputSet,
			Args: map[string]any{
				"role":     "main",
				"locale":   "en",
				"name":     "subject",
				"type":     "string",
				"required": true,
				"labels":   map[string]string{"en": "Subject", "zh-CN": "主体"},
			},
		},
		{
			Op:   domain.OpContractValidate,
			Args: map[string]any{"role": "main", "locale": "en"},
		},
	}

	out, err := a.ApplyCommands(context.Background(), root, key, cmds, true)
	if err != nil {
		t.Fatalf("ApplyCommands dry-run failed: %v", err)
	}
	if executed {
		t.Fatal("dry-run must NOT execute subprocess")
	}
	if !out.DryRun || out.Applied || len(out.ArgvPreview) != 2 {
		t.Fatalf("unexpected dry-run result: %+v", out)
	}
	for _, argv := range out.ArgvPreview {
		joined := strings.Join(argv, " ")
		if strings.Contains(joined, root) {
			t.Errorf("dry-run preview leaked host root %q: %v", root, argv)
		}
		if !strings.Contains(joined, "--repository <repo>") {
			t.Errorf("expected sanitized --repository <repo> in preview: %v", argv)
		}
	}

	// Sensitive input with default/examples/enum must be rejected during planning.
	_, err = a.ApplyCommands(context.Background(), root, key, []domain.AuthoringCommand{
		{
			Op: domain.OpContractInputSet,
			Args: map[string]any{
				"name":        "api_secret",
				"type":        "string",
				"sensitivity": "sensitive",
				"default":     "leaked",
			},
		},
	}, true)
	if apiErr, ok := domain.AsAPIError(err); !ok || apiErr.Code != domain.ErrInvalidArgument {
		t.Fatalf("expected INVALID_ARGUMENT for sensitive input with default, got %v", err)
	}

	// Unsupported op must be rejected.
	_, err = a.ApplyCommands(context.Background(), root, key, []domain.AuthoringCommand{
		{Op: "shell.exec", Args: map[string]any{"cmd": "rm -rf /"}},
	}, true)
	if apiErr, ok := domain.AsAPIError(err); !ok || apiErr.Code != domain.ErrInvalidArgument {
		t.Fatalf("expected INVALID_ARGUMENT for unsupported op, got %v", err)
	}
}
