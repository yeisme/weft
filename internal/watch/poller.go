// Package watch implements a low-overhead 1.5s stat-walk snapshot watcher over
// registered template repositories, emitting domain.EventSolutionChanged and
// domain.EventRepoStatus events tagged with origin ("weft" vs "external").
package watch

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/events"
	"github.com/yeisme/weft/internal/gitx"
)

const (
	// DefaultInterval is the stat-walk polling interval (1.5s).
	DefaultInterval = 1500 * time.Millisecond
	// DefaultSelfWriteTTL bounds how long a Weft self-write tag stays active.
	DefaultSelfWriteTTL = 10 * time.Second
)

type fileSig struct {
	size    int64
	modNano int64
}

type watchedRepo struct {
	repoID      string
	root        string
	snapshot    map[string]fileSig
	catalogSig  fileSig
	hasCatalog  bool
	selfMarks   map[string]time.Time // repo-relative path or "solutions/<pkg>/<id>" -> expiry
}

// Poller periodically walks registered repositories with os.Stat/WalkDir and
// broadcasts domain-level change events without holding kqueue file descriptors.
type Poller struct {
	pub      events.Publisher
	interval time.Duration

	mu      sync.Mutex
	repos   map[string]*watchedRepo
	running bool
	cancel  context.CancelFunc
	done    chan struct{}
}

// NewPoller constructs a stat-walk Poller publishing events to pub.
func NewPoller(pub events.Publisher, interval time.Duration) *Poller {
	if interval <= 0 {
		interval = DefaultInterval
	}
	return &Poller{
		pub:      pub,
		interval: interval,
		repos:    make(map[string]*watchedRepo),
	}
}

// WatchRepo adds or updates a watched repository and takes its initial stat snapshot.
func (p *Poller) WatchRepo(_ context.Context, repoID, repoRoot string) error {
	if repoID == "" || repoRoot == "" {
		return domain.NewError(domain.ErrInvalidArgument, "repoID and repoRoot are required")
	}
	cleanRoot := filepath.Clean(repoRoot)
	if eval, err := filepath.EvalSymlinks(cleanRoot); err == nil && eval != "" {
		cleanRoot = eval
	}
	snap, catSig, hasCat := takeRepoSnapshot(cleanRoot)

	p.mu.Lock()
	p.repos[repoID] = &watchedRepo{
		repoID:     repoID,
		root:       cleanRoot,
		snapshot:   snap,
		catalogSig: catSig,
		hasCatalog: hasCat,
		selfMarks:  make(map[string]time.Time),
	}
	p.mu.Unlock()
	return nil
}

// UnwatchRepo removes repoID from polling.
func (p *Poller) UnwatchRepo(repoID string) {
	p.mu.Lock()
	delete(p.repos, repoID)
	p.mu.Unlock()
}

// MarkSelfWrite tags one or more repo-relative paths (and/or the solution dir) as written
// by Weft so the next poll emits origin:"weft" rather than origin:"external".
func (p *Poller) MarkSelfWrite(repoID, pkg, id string, relPaths []string) {
	p.mu.Lock()
	defer p.mu.Unlock()
	wr, ok := p.repos[repoID]
	if !ok {
		return
	}
	exp := time.Now().Add(DefaultSelfWriteTTL)
	solPrefix := "solutions/" + pkg + "/" + id
	if len(relPaths) == 0 && pkg != "" && id != "" {
		wr.selfMarks[solPrefix] = exp
		return
	}
	for _, rel := range relPaths {
		rel = filepath.ToSlash(strings.TrimPrefix(rel, "./"))
		if !strings.HasPrefix(rel, "solutions/") && pkg != "" && id != "" {
			rel = solPrefix + "/" + rel
		}
		wr.selfMarks[rel] = exp
	}
}

// Start begins the background polling loop until ctx is cancelled or Stop is called.
func (p *Poller) Start(ctx context.Context) error {
	p.mu.Lock()
	if p.running {
		p.mu.Unlock()
		return nil
	}
	runCtx, cancel := context.WithCancel(ctx)
	done := make(chan struct{})
	p.running = true
	p.cancel = cancel
	p.done = done
	p.mu.Unlock()

	go func() {
		defer close(done)
		ticker := time.NewTicker(p.interval)
		defer ticker.Stop()
		for {
			select {
			case <-runCtx.Done():
				return
			case <-ticker.C:
				p.PollOnce(runCtx)
			}
		}
	}()
	return nil
}

// Stop terminates the polling loop cleanly and waits for the goroutine to exit.
func (p *Poller) Stop() error {
	p.mu.Lock()
	if !p.running {
		p.mu.Unlock()
		return nil
	}
	cancel := p.cancel
	done := p.done
	p.running = false
	p.cancel = nil
	p.done = nil
	p.mu.Unlock()

	if cancel != nil {
		cancel()
	}
	if done != nil {
		<-done
	}
	return nil
}

// PollOnce runs a single synchronous snapshot diff pass across all watched repositories.
func (p *Poller) PollOnce(ctx context.Context) {
	p.mu.Lock()
	list := make([]*watchedRepo, 0, len(p.repos))
	for _, wr := range p.repos {
		list = append(list, wr)
	}
	p.mu.Unlock()

	for _, wr := range list {
		if ctx.Err() != nil {
			return
		}
		p.pollRepo(ctx, wr)
	}
}

func (p *Poller) pollRepo(ctx context.Context, wr *watchedRepo) {
	newSnap, newCatSig, newHasCat := takeRepoSnapshot(wr.root)

	p.mu.Lock()
	oldSnap := wr.snapshot
	oldCatSig := wr.catalogSig
	oldHasCat := wr.hasCatalog
	wr.snapshot = newSnap
	wr.catalogSig = newCatSig
	wr.hasCatalog = newHasCat

	changedBySol := map[string][]string{}
	record := func(repoRel string) {
		parts := strings.Split(repoRel, "/")
		if len(parts) < 4 || parts[0] != "solutions" {
			return
		}
		solKey := parts[1] + "/" + parts[2]
		changedBySol[solKey] = append(changedBySol[solKey], repoRel)
	}

	for rel, sig := range newSnap {
		if oldSig, ok := oldSnap[rel]; !ok || oldSig != sig {
			record(rel)
		}
	}
	for rel := range oldSnap {
		if _, ok := newSnap[rel]; !ok {
			record(rel)
		}
	}

	catalogChanged := oldHasCat != newHasCat || oldCatSig != newCatSig
	now := time.Now()
	// Prune expired self-write marks.
	for k, exp := range wr.selfMarks {
		if now.After(exp) {
			delete(wr.selfMarks, k)
		}
	}

	type pendingChange struct {
		pkg      string
		id       string
		relPaths []string
		origin   domain.ChangeOrigin
	}
	var changes []pendingChange

	solKeys := make([]string, 0, len(changedBySol))
	for k := range changedBySol {
		solKeys = append(solKeys, k)
	}
	sort.Strings(solKeys)

	for _, sk := range solKeys {
		parts := strings.SplitN(sk, "/", 2)
		pkg, id := parts[0], parts[1]
		solPrefix := "solutions/" + pkg + "/" + id
		paths := changedBySol[sk]
		sort.Strings(paths)

		origin := domain.OriginExternal
		if exp, ok := wr.selfMarks[solPrefix]; ok && now.Before(exp) {
			origin = domain.OriginWeft
			delete(wr.selfMarks, solPrefix)
		} else if len(paths) > 0 {
			allWeft := true
			for _, rp := range paths {
				if exp, ok := wr.selfMarks[rp]; !ok || now.After(exp) {
					allWeft = false
					break
				}
			}
			if allWeft {
				origin = domain.OriginWeft
				for _, rp := range paths {
					delete(wr.selfMarks, rp)
				}
			}
		}

		// Strip solution prefix so RelPaths are clean solution-relative paths.
		solRels := make([]string, 0, len(paths))
		for _, rp := range paths {
			solRels = append(solRels, strings.TrimPrefix(rp, solPrefix+"/"))
		}

		changes = append(changes, pendingChange{
			pkg:      pkg,
			id:       id,
			relPaths: solRels,
			origin:   origin,
		})
	}
	repoID := wr.repoID
	repoRoot := wr.root
	p.mu.Unlock()

	if p.pub == nil {
		return
	}

	for _, ch := range changes {
		rev := computeDirMerkleRev(filepath.Join(repoRoot, "solutions", ch.pkg, ch.id))
		_, _ = p.pub.Publish(ctx, domain.EventSolutionChanged, domain.SolutionChangedPayload{
			Repo: repoID,
			Key: domain.SolutionKey{
				Repo:    repoID,
				Package: ch.pkg,
				ID:      ch.id,
			},
			Revision: rev,
			RelPaths: ch.relPaths,
			Origin:   ch.origin,
		})
	}

	if catalogChanged || len(changes) > 0 {
		gitSt, _ := gitx.Status(ctx, repoRoot)
		_, _ = p.pub.Publish(ctx, domain.EventRepoStatus, domain.RepoStatusPayload{
			RepoID:    repoID,
			GitBranch: gitSt.Branch,
			GitHead:   gitSt.Head,
			GitDirty:  gitSt.Dirty,
		})
	}
}

func takeRepoSnapshot(repoRoot string) (map[string]fileSig, fileSig, bool) {
	snap := make(map[string]fileSig)
	var catSig fileSig
	var hasCat bool

	if info, err := os.Lstat(filepath.Join(repoRoot, "catalog.json")); err == nil && info.Mode().IsRegular() {
		hasCat = true
		catSig = fileSig{size: info.Size(), modNano: info.ModTime().UnixNano()}
	}

	solRoot := filepath.Join(repoRoot, "solutions")
	if info, err := os.Stat(solRoot); err != nil || !info.IsDir() {
		return snap, catSig, hasCat
	}

	_ = filepath.WalkDir(solRoot, func(p string, d os.DirEntry, walkErr error) error {
		if walkErr != nil {
			return nil
		}
		if d.IsDir() {
			if strings.HasPrefix(d.Name(), ".") {
				return filepath.SkipDir
			}
			return nil
		}
		if d.Type()&os.ModeSymlink != 0 || !d.Type().IsRegular() {
			return nil
		}
		if d.Name() == ".DS_Store" {
			return nil
		}
		info, err := d.Info()
		if err != nil {
			return nil
		}
		rel, err := filepath.Rel(repoRoot, p)
		if err != nil {
			return nil
		}
		snap[filepath.ToSlash(rel)] = fileSig{
			size:    info.Size(),
			modNano: info.ModTime().UnixNano(),
		}
		return nil
	})
	return snap, catSig, hasCat
}

func computeDirMerkleRev(solAbsDir string) string {
	info, err := os.Stat(solAbsDir)
	if err != nil || !info.IsDir() {
		return ""
	}
	type leaf struct {
		rel  string
		hash string
	}
	var leaves []leaf
	_ = filepath.WalkDir(solAbsDir, func(p string, d os.DirEntry, walkErr error) error {
		if walkErr != nil {
			return nil
		}
		if d.IsDir() {
			if strings.HasPrefix(d.Name(), ".") && p != solAbsDir {
				return filepath.SkipDir
			}
			return nil
		}
		if d.Type()&os.ModeSymlink != 0 || !d.Type().IsRegular() || d.Name() == ".DS_Store" {
			return nil
		}
		rel, err := filepath.Rel(solAbsDir, p)
		if err != nil {
			return nil
		}
		data, err := os.ReadFile(p)
		if err != nil {
			return nil
		}
		sum := sha256.Sum256(data)
		leaves = append(leaves, leaf{rel: filepath.ToSlash(rel), hash: hex.EncodeToString(sum[:])})
		return nil
	})
	sort.Slice(leaves, func(i, j int) bool {
		return leaves[i].rel < leaves[j].rel
	})
	h := sha256.New()
	for _, lf := range leaves {
		h.Write([]byte(lf.rel))
		h.Write([]byte{0})
		h.Write([]byte(lf.hash))
		h.Write([]byte{'\n'})
	}
	return "rev:" + hex.EncodeToString(h.Sum(nil))
}
