package weft_test

import (
	"bytes"
	"encoding/json"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

type goListPkg struct {
	ImportPath   string   `json:"ImportPath"`
	Imports      []string `json:"Imports"`
	Deps         []string `json:"Deps"`
	TestImports  []string `json:"TestImports"`
	XTestImports []string `json:"XTestImports"`
}

// TestImportBoundaries enforces the architectural module and package dependency
// boundaries across the root module and nested desktop module:
//  1. Root module github.com/yeisme/weft MUST NOT import github.com/egoist/mygo.
//  2. internal/domain MUST have zero internal weft dependencies (pure domain types).
//  3. pkg/apitypes MUST NOT import internal/ packages or github.com/egoist/mygo.
//  4. Nested desktop/ module may ONLY import github.com/yeisme/weft/internal/client
//     and github.com/yeisme/weft/pkg/apitypes from weft, and NEVER internal/kernel,
//     internal/vault, internal/registry, internal/repo, or github.com/yeisme/promptrepo.
func TestImportBoundaries(t *testing.T) {
	repoRoot, err := os.Getwd()
	if err != nil {
		t.Fatalf("getwd: %v", err)
	}

	rootPkgs := listPackagesWithDeps(t, repoRoot, "./...")
	if len(rootPkgs) == 0 {
		t.Fatal("go list returned zero packages for root module")
	}

	var foundDomain, foundAPITypes, foundMCP bool
	for _, pkg := range rootPkgs {
		for _, dep := range allDeps(pkg) {
			if dep == "github.com/egoist/mygo" || strings.HasPrefix(dep, "github.com/egoist/mygo/") {
				t.Errorf("root package %s must not depend on %s", pkg.ImportPath, dep)
			}
			if dep == "github.com/yeisme/promptrepo" || strings.HasPrefix(dep, "github.com/yeisme/promptrepo/") {
				t.Errorf("root package %s must not depend on %s", pkg.ImportPath, dep)
			}
		}

		if pkg.ImportPath == "github.com/yeisme/weft/internal/mcpserver" {
			foundMCP = true
			for _, imp := range pkg.Imports {
				if imp == "net" || imp == "net/http" || strings.HasPrefix(imp, "net/http/") {
					t.Errorf("internal/mcpserver must remain pure stdio with zero net/http imports, found %s", imp)
				}
			}
		}

		if pkg.ImportPath == "github.com/yeisme/weft/internal/domain" || strings.HasPrefix(pkg.ImportPath, "github.com/yeisme/weft/internal/domain/") {
			foundDomain = true
			for _, dep := range allDeps(pkg) {
				if strings.HasPrefix(dep, "github.com/yeisme/weft/") &&
					dep != "github.com/yeisme/weft/internal/domain" &&
					!strings.HasPrefix(dep, "github.com/yeisme/weft/internal/domain/") {
					t.Errorf("internal/domain package %s must have zero internal weft dependencies, found %s", pkg.ImportPath, dep)
				}
				if dep == "github.com/yeisme/promptrepo" || strings.HasPrefix(dep, "github.com/yeisme/promptrepo/") {
					t.Errorf("internal/domain package %s must not depend on %s", pkg.ImportPath, dep)
				}
			}
		}

		if pkg.ImportPath == "github.com/yeisme/weft/pkg/apitypes" || strings.HasPrefix(pkg.ImportPath, "github.com/yeisme/weft/pkg/apitypes/") {
			foundAPITypes = true
			for _, dep := range allDeps(pkg) {
				if strings.HasPrefix(dep, "github.com/yeisme/weft/internal/") {
					t.Errorf("pkg/apitypes package %s must not depend on internal package %s", pkg.ImportPath, dep)
				}
				if dep == "github.com/yeisme/promptrepo" || strings.HasPrefix(dep, "github.com/yeisme/promptrepo/") {
					t.Errorf("pkg/apitypes package %s must not depend on %s", pkg.ImportPath, dep)
				}
			}
		}
	}

	if !foundDomain {
		t.Error("expected github.com/yeisme/weft/internal/domain package in root module")
	}
	if !foundAPITypes {
		t.Error("expected github.com/yeisme/weft/pkg/apitypes package in root module")
	}
	if !foundMCP {
		t.Error("expected github.com/yeisme/weft/internal/mcpserver package in root module")
	}

	desktopDir := filepath.Join(repoRoot, "desktop")
	desktopPkgs := listPackagesWithDeps(t, desktopDir, "./...")
	if len(desktopPkgs) == 0 {
		t.Fatal("go list returned zero packages for desktop module")
	}

	for _, pkg := range desktopPkgs {
		for _, dep := range allDeps(pkg) {
			if dep == "github.com/yeisme/promptrepo" || strings.HasPrefix(dep, "github.com/yeisme/promptrepo/") {
				t.Errorf("desktop package %s must not depend on %s", pkg.ImportPath, dep)
			}
			if dep == "github.com/yeisme/weft" || strings.HasPrefix(dep, "github.com/yeisme/weft/") {
				if isAllowedDesktopWeftDep(dep) {
					continue
				}
				t.Errorf("desktop package %s depends on forbidden weft package %s (allowed: internal/client, pkg/apitypes)", pkg.ImportPath, dep)
			}
		}
	}
}

func isAllowedDesktopWeftDep(dep string) bool {
	if dep == "github.com/yeisme/weft/desktop" || strings.HasPrefix(dep, "github.com/yeisme/weft/desktop/") {
		return true
	}
	if dep == "github.com/yeisme/weft/internal/client" || strings.HasPrefix(dep, "github.com/yeisme/weft/internal/client/") {
		return true
	}
	if dep == "github.com/yeisme/weft/pkg/apitypes" || strings.HasPrefix(dep, "github.com/yeisme/weft/pkg/apitypes/") {
		return true
	}
	return false
}

func allDeps(pkg goListPkg) []string {
	seen := make(map[string]struct{}, len(pkg.Imports)+len(pkg.Deps)+len(pkg.TestImports)+len(pkg.XTestImports))
	out := make([]string, 0, len(pkg.Imports)+len(pkg.Deps)+len(pkg.TestImports)+len(pkg.XTestImports))
	for _, list := range [][]string{pkg.Imports, pkg.Deps, pkg.TestImports, pkg.XTestImports} {
		for _, dep := range list {
			if _, ok := seen[dep]; ok {
				continue
			}
			seen[dep] = struct{}{}
			out = append(out, dep)
		}
	}
	return out
}

func listPackagesWithDeps(t *testing.T, dir, pattern string) []goListPkg {
	t.Helper()
	cmd := exec.Command("go", "list", "-deps", "-json", pattern)
	cmd.Dir = dir
	cmd.Env = append(os.Environ(), "CGO_ENABLED=0", "GOPRIVATE=github.com/yeisme/*")
	var stdout, stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		t.Fatalf("go list -deps -json %s in %s failed: %v\nstderr: %s", pattern, dir, err, stderr.String())
	}

	var pkgs []goListPkg
	dec := json.NewDecoder(&stdout)
	for {
		var p goListPkg
		err := dec.Decode(&p)
		if err == io.EOF {
			break
		}
		if err != nil {
			t.Fatalf("decode go list output in %s: %v", dir, err)
		}
		// Only collect packages belonging to the target module (skip stdlib/external
		// dependency objects returned by -deps; their import paths are already
		// present in each module package's Deps slice).
		if strings.HasPrefix(p.ImportPath, "github.com/yeisme/weft") {
			pkgs = append(pkgs, p)
		}
	}
	return pkgs
}
