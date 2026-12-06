package remotes

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/registry"
	"github.com/yeisme/weft/internal/vault/ingest"
)

func TestRemoteURLs(t *testing.T) {
	for _, u := range []string{"-u", "file:///tmp/repo", "https://host/a/../b", "ssh://-bad/x", "git@host:repo;cmd", "git@host:repo\nflag", "https://host/a%2fb", "https://user:pass@host/repo", "https://host/path?token=private"} {
		if domain.ValidateRemoteURL("git", u) == nil {
			t.Errorf("git accepted %q", u)
		}
	}
	for _, u := range []string{"https://example.org/org/repo.git", "git@example.org:org/repo", "ssh://git@example.org:2222/org/repo"} {
		if e := domain.ValidateRemoteURL("git", u); e != nil {
			t.Fatal(u, e)
		}
	}
	for _, u := range []string{"http://10.0.0.1", "https://10.0.0.1", "https://172.31.2.4/items", "https://192.168.0.2", "https://169.254.169.254/meta", "https://[fd00::1]", "https://[::ffff:10.0.0.8]", "http://example.com"} {
		if domain.ValidateRemoteURL("registry_http", u) == nil {
			t.Errorf("registry accepted %q", u)
		}
	}
	for _, u := range []string{"http://127.0.0.1:8911/feed", "http://localhost:9011", "https://example.org/feed"} {
		if e := domain.ValidateRemoteURL("registry_http", u); e != nil {
			t.Fatal(e)
		}
	}
}

type transportFunc func(*http.Request) (*http.Response, error)

func (f transportFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
func TestCredentialFileAndRegistry(t *testing.T) {
	dir := t.TempDir()
	svc := NewService(dir)
	const token = "fixture-test-credential"
	if e := svc.Credentials.SetToken("src", token); e != nil {
		t.Fatal(e)
	}
	f, e := os.Stat(filepath.Join(dir, "remote_credentials.json"))
	if e != nil || f.Mode().Perm() != 0600 {
		t.Fatal(f, e)
	}
	for _, mode := range []string{"bearer", "header"} {
		body := `{"items":[{"id":"kit","name":"Kit","solution_ref":"promptrepo://official/image/kit@1.0.0"}]}`
		svc.client = &http.Client{Transport: transportFunc(func(r *http.Request) (*http.Response, error) {
			if mode == "bearer" && r.Header.Get("Authorization") != "Bearer "+token || mode == "header" && r.Header.Get("X-Weft-License") != token {
				t.Error("missing selected authentication header")
			}
			return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(body))}, nil
		})}
		src := domain.RemoteSource{ID: "src", URL: "https://example.org/catalog", Kind: "registry_http", AuthMode: mode}
		items, e := svc.fetchCatalog(t.Context(), src)
		if e != nil || len(items) != 1 {
			t.Fatal(items, e)
		}
		data, _ := json.Marshal(items)
		if strings.Contains(string(data), token) {
			t.Fatal("credential leak")
		}
		for _, bad := range []string{`{"items":[{"id":"a","title":"` + token + `"}]}`, `{"items":[{"id":"a","title":"/home/private/dir"}]}`, `{"items":null}`, strings.Repeat("x", 8<<20+1)} {
			body = bad
			if _, e := svc.fetchCatalog(t.Context(), src); e == nil {
				t.Fatal("invalid feed accepted")
			}
		}
	}
	if e := svc.Credentials.DeleteToken("src"); e != nil {
		t.Fatal(e)
	}
	if has, e := svc.Credentials.HasToken("src"); e != nil || has {
		t.Fatal(has, e)
	}
}

func TestGitCloneAndFastForward(t *testing.T) {
	repo := t.TempDir()
	run := func(args ...string) string {
		t.Helper()
		cmd := exec.Command("git", args...)
		cmd.Dir = repo
		b, e := cmd.CombinedOutput()
		if e != nil {
			t.Fatalf("git %v: %s", args, b)
		}
		return strings.TrimSpace(string(b))
	}
	run("init", "-b", "main")
	run("config", "user.email", "test@example.org")
	run("config", "user.name", "Weft test")
	commit := func(text string) {
		if e := os.WriteFile(filepath.Join(repo, "note"), []byte(text), 0644); e != nil {
			t.Fatal(e)
		}
		run("add", "note")
		run("commit", "-m", "sample")
	}
	commit("one")
	// Exercise Git's actual shallow SSH transfer without opening a listener.
	ssh := filepath.Join(t.TempDir(), "ssh")
	if e := os.WriteFile(ssh, []byte("#!/bin/sh\nexec git-upload-pack \"$WEFT_TEST_UPSTREAM\"\n"), 0700); e != nil {
		t.Fatal(e)
	}
	t.Setenv("GIT_SSH_COMMAND", ssh)
	t.Setenv("GIT_SSH_VARIANT", "ssh")
	t.Setenv("WEFT_TEST_UPSTREAM", repo)
	svc := NewService(t.TempDir())
	r := domain.RemoteSource{ID: "sample", Kind: "git", URL: "git@example.org:org/sample", BranchOrTag: "main"}
	path, head, n, e := svc.syncGit(context.Background(), r)
	if e != nil || head != run("rev-parse", "HEAD") || n != 0 || filepath.Base(path) != "sample" {
		t.Fatal(head, n, e)
	}
	commit("two")
	_, head, n, e = svc.syncGit(t.Context(), r)
	if e != nil || head != run("rev-parse", "HEAD") || n != 1 {
		t.Fatal(head, n, e)
	}
	r.ID = "../outside"
	if _, _, _, e = svc.syncGit(t.Context(), r); e == nil {
		t.Fatal("unsafe destination")
	}
}

func TestRegistrySyncRetainsLastGoodCatalog(t *testing.T) {
	dir := t.TempDir()
	v, e := ingest.NewService(t.Context(), ingest.Config{VaultDir: filepath.Join(dir, "vault"), Workers: 1})
	if e != nil {
		t.Fatal(e)
	}
	defer v.Close()
	svc, e := kernel.NewService(kernel.ServiceConfig{DataDir: dir, Vault: v, DisableWatch: true})
	if e != nil {
		t.Fatal(e)
	}
	defer svc.Close()
	source, e := v.CreateRemoteSource(t.Context(), domain.RemoteSource{Name: "Registry", Kind: "registry_http", URL: "https://example.org/feed", AuthMode: "header"})
	if e != nil {
		t.Fatal(e)
	}
	rs := NewService(dir)
	token := strings.Repeat("fixture", 4)
	if e = rs.Credentials.SetToken(source.ID, token); e != nil {
		t.Fatal(e)
	}
	body := `{"items":[{"id":"station","title":"Station","solution_ref":"promptrepo://official/video/station@1.0.0"}]}`
	rs.client = &http.Client{Transport: transportFunc(func(r *http.Request) (*http.Response, error) {
		if r.Header.Get("X-Weft-License") != token {
			t.Error("missing credential")
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(body))}, nil
	})}
	row, e := rs.Sync(t.Context(), svc, source.ID, nil)
	if e != nil || row.LastSyncAt == "" || !strings.Contains(string(row.CachedCatalogJSON), "station") {
		t.Fatal(row.ID, e)
	}
	body = "invalid"
	if _, e = rs.Sync(t.Context(), svc, source.ID, nil); e == nil {
		t.Fatal("invalid feed accepted")
	}
	after, e := v.GetRemoteSource(t.Context(), source.ID)
	if e != nil || after.LastSyncAt != row.LastSyncAt || string(after.CachedCatalogJSON) != string(row.CachedCatalogJSON) {
		t.Fatal("lost last good sync")
	}
}

func TestGitRegistersReadableLocalRepo(t *testing.T) {
	reg := registry.NewAdapter(registry.LookupOptions{})
	if ok, _ := reg.CheckAvailability(); !ok {
		t.Skip("template-registry unavailable")
	}
	dir, upstream := t.TempDir(), t.TempDir()
	v, e := ingest.NewService(t.Context(), ingest.Config{VaultDir: filepath.Join(dir, "vault"), Workers: 1})
	if e != nil {
		t.Fatal(e)
	}
	defer v.Close()
	svc, e := kernel.NewService(kernel.ServiceConfig{DataDir: dir, Vault: v, DisableWatch: true, Registry: reg})
	if e != nil {
		t.Fatal(e)
	}
	defer svc.Close()
	_, e = svc.RegisterTrustedLocalRepo(t.Context(), upstream, kernel.RegisterRepoInput{ID: "upstream", Scaffold: true})
	if e != nil {
		t.Fatal(e)
	}
	sol, _, e := svc.CreateSolution(t.Context(), kernel.CreateSolutionInput{RepoID: "upstream", Package: "writing", ID: "script-beta", Title: "Script", Summary: "Write a station announcement"})
	if e != nil {
		t.Fatal(e)
	}
	for _, args := range [][]string{{"init", "-b", "main"}, {"add", "."}, {"-c", "user.email=test@example.org", "-c", "user.name=Test", "commit", "-m", "registry fixture"}} {
		cmd := exec.Command("git", args...)
		cmd.Dir = upstream
		if b, e := cmd.CombinedOutput(); e != nil {
			t.Fatal(e, string(b))
		}
	}
	shim := filepath.Join(t.TempDir(), "ssh")
	if e = os.WriteFile(shim, []byte("#!/bin/sh\nexec git-upload-pack \"$WEFT_TEST_UPSTREAM\"\n"), 0700); e != nil {
		t.Fatal(e)
	}
	t.Setenv("GIT_SSH_COMMAND", shim)
	t.Setenv("GIT_SSH_VARIANT", "ssh")
	t.Setenv("WEFT_TEST_UPSTREAM", upstream)
	r, e := v.CreateRemoteSource(t.Context(), domain.RemoteSource{Name: "Git", Kind: "git", URL: "git@example.org:team/templates"})
	if e != nil {
		t.Fatal(e)
	}
	synced, e := NewService(dir).Sync(t.Context(), svc, r.ID, svc.RegisterTrustedLocalRepo)
	if e != nil {
		t.Fatal(e)
	}
	var rows []CatalogItem
	if e = json.Unmarshal(synced.CachedCatalogJSON, &rows); e != nil || len(rows) != 1 {
		t.Fatal(e)
	}
	key := sol.Key
	key.Repo = synced.LocalRepoID
	if rows[0].SolutionRef != key.Ref(sol.Version) || synced.RemoteHead == "" || synced.LastSyncAt == "" {
		t.Fatal(synced.ID, rows[0])
	}
	if _, e = svc.GetSolution(t.Context(), key); e != nil {
		t.Fatal(e)
	}
}
