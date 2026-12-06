// Package remotes manages local subscriptions and bounded catalog synchronization.
package remotes

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/fsx"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/pkg/apitypes"
)

const BuiltinID = "builtin-weft-market"

func invalid(msg string) error { return domain.NewError(domain.ErrInvalidArgument, msg) }

// Pin the vetted DNS answer in the actual connection. Do not use environment
// proxies or forward authentication headers across redirects.
func registryClient() *http.Client {
	dial := net.Dialer{Timeout: 8 * time.Second}
	tr := &http.Transport{DisableKeepAlives: true, DialContext: func(ctx context.Context, network, addr string) (net.Conn, error) {
		h, port, e := net.SplitHostPort(addr)
		if e != nil {
			return nil, e
		}
		if h == "localhost" || h == "127.0.0.1" {
			return dial.DialContext(ctx, network, net.JoinHostPort("127.0.0.1", port))
		}
		ips, e := net.DefaultResolver.LookupNetIP(ctx, "ip", h)
		if e != nil || len(ips) == 0 {
			return nil, invalid("remote host could not be resolved")
		}
		for _, ip := range ips {
			if !domain.PublicRegistryIP(ip) {
				return nil, invalid("disallowed remote network")
			}
		}
		return dial.DialContext(ctx, network, net.JoinHostPort(ips[0].String(), port))
	}}
	return &http.Client{Timeout: 15 * time.Second, Transport: tr, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
}

// CatalogItem keeps optional starter cards in the private cache. The public
// catalog projection is the frozen RemoteCatalogItemDTO.
type CatalogItem struct {
	apitypes.RemoteCatalogItemDTO
	StageItems []apitypes.CreateDramaStageItemRequest `json:"stage_items,omitempty"`
}

type Service struct {
	client      *http.Client
	DataDir     string
	Credentials *Credentials
	mu          sync.Mutex
}

func NewService(dir string) *Service {
	return &Service{client: registryClient(), DataDir: dir, Credentials: NewCredentials(dir)}
}

func (s *Service) fetchCatalog(ctx context.Context, r domain.RemoteSource) ([]CatalogItem, error) {
	req, e := http.NewRequestWithContext(ctx, "GET", r.URL, nil)
	if e != nil {
		return nil, invalid("invalid registry request")
	}
	token, e := s.Credentials.GetToken(r.ID)
	if e != nil {
		return nil, e
	}
	if token != "" {
		switch r.AuthMode {
		case "bearer":
			req.Header.Set("Authorization", "Bearer "+token)
		case "header":
			req.Header.Set("X-Weft-License", token)
		}
	}
	resp, e := s.client.Do(req)
	if e != nil {
		return nil, invalid("registry connection failed")
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return nil, invalid("registry returned an unsuccessful response")
	}
	const limit = 8 << 20
	b, e := io.ReadAll(io.LimitReader(resp.Body, limit+1))
	if e != nil {
		return nil, invalid("cannot read registry catalog")
	}
	if len(b) > limit {
		return nil, domain.NewError(domain.ErrPayloadTooLarge, "registry catalog exceeds 8 MiB")
	}
	var wrapper struct {
		Items []CatalogItem `json:"items"`
	}
	if e = json.Unmarshal(b, &wrapper); e != nil {
		e = json.Unmarshal(b, &wrapper.Items)
	}
	if e != nil || wrapper.Items == nil {
		return nil, invalid("invalid registry catalog")
	}
	seen := map[string]bool{}
	for i := range wrapper.Items {
		it := &wrapper.Items[i]
		if !domain.ValidRemoteID(it.ID) || seen[it.ID] || it.Title == "" && it.Name == "" {
			return nil, invalid("invalid registry catalog item")
		}
		seen[it.ID] = true
		if it.Tier == "" {
			it.Tier = r.Tier
		}
		if it.Tier != "" && !slices.Contains([]string{"free", "pro", "team", "community"}, it.Tier) {
			return nil, invalid("invalid catalog tier")
		}
		if it.Name == "" {
			it.Name = it.Title
		}
		if it.Title == "" {
			it.Title = it.Name
		}
		if it.SolutionRef == "" && len(it.StageItems) == 0 && it.PreviewPrompt == "" {
			return nil, invalid("catalog item has no template or starter content")
		}
		it.Installed = false
		if it.Tags == nil {
			it.Tags = []string{}
		}
		if it.TargetModels == nil {
			it.TargetModels = []string{}
		}
		if it.SolutionRef != "" {
			if _, _, err := ParseSolutionRef(it.SolutionRef); err != nil {
				return nil, err
			}
		}
		if e := domain.ValidatePublicData(it, token); e != nil {
			return nil, e
		}
	}
	return wrapper.Items, nil
}

func ParseSolutionRef(s string) (domain.SolutionKey, string, error) {
	ref, ok := strings.CutPrefix(s, "promptrepo://")
	parts := strings.Split(ref, "/")
	if !ok || len(parts) != 3 {
		return domain.SolutionKey{}, "", invalid("invalid template reference")
	}
	id, ver, ok := strings.Cut(parts[2], "@")
	if !ok || !domain.ValidRemoteID(id) || !domain.ValidRemoteID(ver) || !domain.ValidRemoteID(parts[0]) || !domain.ValidRemoteID(parts[1]) {
		return domain.SolutionKey{}, "", invalid("invalid template reference")
	}
	return domain.SolutionKey{Repo: parts[0], Package: parts[1], ID: id}, ver, nil
}

type Registrar func(context.Context, string, kernel.RegisterRepoInput) (domain.RepoSummary, error)

func (s *Service) Sync(ctx context.Context, svc kernel.Service, id string, register Registrar) (domain.RemoteSource, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	r, e := svc.Vault().GetRemoteSource(ctx, id)
	if e != nil {
		return r, e
	}
	if e = r.Validate(); e != nil {
		return r, e
	}
	var items []CatalogItem
	if r.Kind == "git" {
		if register == nil {
			return r, domain.NewError(domain.ErrDaemonRequired, "repository registration unavailable")
		}
		root, head, _, e := s.syncGit(ctx, r)
		if e != nil {
			return r, e
		}
		r.RemoteHead = head
		r.UpdatesAvailable = 0 // The checkout now includes the fetched commits.
		repo, e := register(ctx, root, kernel.RegisterRepoInput{ID: "remote-" + id, DisplayLabel: r.Name})
		if e != nil {
			return r, e
		}
		r.LocalRepoID = repo.ID
		items = []CatalogItem{}
		q := kernel.ListSolutionsQuery{Limit: 200}
		for {
			page, e := svc.ListSolutions(ctx, repo.ID, q)
			if e != nil {
				return r, e
			}
			for _, sol := range page.Items {
				label := sol.Locales["en"]
				items = append(items, CatalogItem{RemoteCatalogItemDTO: apitypes.RemoteCatalogItemDTO{ID: sol.Key.Package + "/" + sol.Key.ID, Package: sol.Key.Package, Name: sol.Key.ID, Title: label.Title, Summary: label.Summary, Category: sol.Category, Tier: r.Tier, Version: sol.Version, RolesCount: len(sol.Roles), Tags: append([]string{}, sol.Tags...), TargetModels: []string{}, SolutionRef: sol.Key.Ref(sol.Version)}})
			}
			if page.NextCursor == "" {
				break
			}
			q.Cursor = page.NextCursor
		}
	} else {
		items, e = s.fetchCatalog(ctx, r)
		if e != nil {
			return r, e
		}
	}
	r.CachedCatalogJSON, e = json.Marshal(items)
	if e != nil {
		return r, e
	}
	r.LastSyncAt = time.Now().UTC().Format(time.RFC3339Nano)
	return svc.Vault().UpdateRemoteSource(ctx, r)
}

func (s *Service) syncGit(ctx context.Context, r domain.RemoteSource) (string, string, int, error) {
	if err := r.Validate(); err != nil {
		return "", "", 0, err
	}
	if !domain.ValidRemoteID(r.ID) {
		return "", "", 0, invalid("invalid source identifier")
	}
	root, e := os.OpenRoot(s.DataDir)
	if e != nil {
		return "", "", 0, e
	}
	defer root.Close()
	if e = root.Mkdir("remotes", 0700); e != nil && !errors.Is(e, os.ErrExist) {
		return "", "", 0, e
	}
	dir := filepath.Join(s.DataDir, "remotes")
	info, e := os.Lstat(dir)
	if e != nil || !info.IsDir() {
		return "", "", 0, invalid("invalid clone directory")
	}
	realDir, e := filepath.EvalSymlinks(dir)
	if e != nil {
		return "", "", 0, e
	}
	dest, e := fsx.ResolveInRoot(dir, r.ID)
	if e != nil || filepath.Clean(dest) != filepath.Join(realDir, r.ID) {
		return "", "", 0, invalid("invalid clone destination")
	}
	ctx, cancel := context.WithTimeout(ctx, 90*time.Second)
	defer cancel()
	git := func(cwd string, args ...string) (string, error) {
		cmd := exec.CommandContext(ctx, "git", append([]string{"-c", "core.hooksPath=" + os.DevNull, "-c", "protocol.allow=never", "-c", "protocol.https.allow=always", "-c", "protocol.ssh.allow=always", "-c", "http.followRedirects=false"}, args...)...)
		cmd.Dir = cwd
		cmd.WaitDelay = 2 * time.Second
		environment := os.Environ()
		environment = slices.DeleteFunc(environment, func(entry string) bool {
			name, _, _ := strings.Cut(entry, "=")
			switch name {
			case "GIT_DIR", "GIT_COMMON_DIR", "GIT_INDEX_FILE", "GIT_WORK_TREE", "GIT_OBJECT_DIRECTORY", "GIT_ALTERNATE_OBJECT_DIRECTORIES":
				return true
			}
			return false
		})
		if cwd == dest {
			environment = append(environment, "GIT_DIR="+filepath.Join(dest, ".git"), "GIT_WORK_TREE="+dest)
		}
		cmd.Env = append(environment, "GIT_TERMINAL_PROMPT=0", "GIT_CONFIG_NOSYSTEM=1", "GIT_CONFIG_GLOBAL="+os.DevNull)
		b, e := cmd.Output()
		if e != nil {
			return "", invalid("git synchronization failed")
		}
		return strings.TrimSpace(string(b)), nil
	}
	updates := 0
	if _, e = os.Lstat(dest); errors.Is(e, os.ErrNotExist) {
		tmp, e := os.MkdirTemp(dir, ".clone-")
		if e != nil {
			return "", "", 0, e
		}
		defer os.RemoveAll(tmp)
		if _, e = git(dir, "clone", "--depth", "1", "--branch", r.BranchOrTag, "--", r.URL, tmp); e != nil {
			return "", "", 0, e
		}
		if e = os.Rename(tmp, dest); e != nil {
			return "", "", 0, e
		}
	} else {
		if e != nil {
			return "", "", 0, e
		}
		// Never let Git discover an ancestor repository or follow a linked worktree.
		info, err := os.Lstat(filepath.Join(dest, ".git"))
		if err != nil || !info.IsDir() {
			return "", "", 0, invalid("clone metadata is not a directory")
		}
		if _, err = os.Lstat(filepath.Join(dest, ".git", "commondir")); !errors.Is(err, os.ErrNotExist) {
			return "", "", 0, invalid("linked worktree cannot be synchronized")
		}
		if _, e = git(dest, "fetch", "--", r.URL, r.BranchOrTag); e != nil {
			return "", "", 0, e
		}
		n, e := git(dest, "rev-list", "--count", "HEAD..FETCH_HEAD")
		if e != nil {
			return "", "", 0, e
		}
		updates, e = strconv.Atoi(n)
		if e != nil {
			return "", "", 0, e
		}
		if _, e = git(dest, "merge", "--ff-only", "FETCH_HEAD"); e != nil {
			return "", "", 0, e
		}
	}
	head, e := git(dest, "rev-parse", "HEAD")
	return dest, head, updates, e
}

func (s *Service) SyncBuiltin() error {
	return fsx.WriteAtomic(filepath.Join(s.DataDir, "market-sync"), []byte(time.Now().UTC().Format(time.RFC3339Nano)), 0600)
}

func (s *Service) Builtin() apitypes.RemoteSourceDTO {
	created := time.Date(2026, 12, 6, 0, 0, 0, 0, time.UTC)
	synced := ""
	updated := created
	if b, e := os.ReadFile(filepath.Join(s.DataDir, "market-sync")); e == nil {
		if t, e := time.Parse(time.RFC3339Nano, string(b)); e == nil {
			updated = t
			synced = t.Format(time.RFC3339Nano)
		}
	}
	return apitypes.RemoteSourceDTO{ID: BuiltinID, Name: "Weft 官方做剧市场源", Kind: "builtin_market", URL: "builtin://weft-official-market", BranchOrTag: "main", Tier: "pro", AuthMode: "none", RemoteHead: "v1.0.0", ItemCount: len(Market()), Builtin: true, CreatedAt: created, UpdatedAt: updated, LastSyncAt: synced}
}
