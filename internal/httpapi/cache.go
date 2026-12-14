package httpapi

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/yeisme/weft/pkg/apitypes"
)

// M19 Wave 2B · backend hot-query TTL cache.
//
// The vault index already memoises facets/insights per generation, but the
// handlers below still re-serialise JSON, re-run SQLite side queries (tag meta,
// tag previews, backlink scans, studio pulse) and re-encode on every drawer or
// document switch. This cache keeps the *serialised* hot responses for a short
// TTL and pairs every entry with a strong ETag derived from the body bytes, so
// repeat requests collapse into a 304 Not Modified with zero body work.
//
// Invalidation is domain-scoped and explicit: mutating handlers call
// invalidateCacheDomains with the cache domains they touch. Keys are plain
// strings so a domain can fan out to many entries (e.g. "backlinks:<projectID>").

const (
	// DefaultHotQueryCacheTTL bounds how long a serialised hot response may be
	// served before the handler re-computes it. Writes invalidate immediately,
	// so the TTL only guards against writes that bypass the HTTP layer.
	DefaultHotQueryCacheTTL = 2 * time.Second

	// DefaultHotQueryCacheMaxEntries bounds the cache so a user hopping between
	// hundreds of projects cannot grow it without limit.
	DefaultHotQueryCacheMaxEntries = 256

	// hotQueryCacheControl asks browsers to revalidate on every use. The body
	// is served from memory and the round-trip collapses to a 304, so there is
	// no reason to let a copy go stale in the browser's HTTP cache.
	hotQueryCacheControl = "no-cache"
)

// Cache domain keys. A domain names *what* changed, not which entry to evict;
// see invalidateCacheDomains for the matching rules.
const (
	cacheDomainFacets    = "facets"
	cacheDomainTags      = "tags"
	cacheDomainInsights  = "insights"
	cacheDomainBacklinks = "backlinks"
)

// Domain sets bundled by *what a write touches*, so handlers name intent
// rather than remember which read models embed which counts.
var (
	// assetMutationDomains: any write that adds, removes or re-tags an asset
	// (capture, ingest, patch, delete, batch, auto-tag apply, trash, changes).
	assetMutationDomains = []string{cacheDomainFacets, cacheDomainTags, cacheDomainInsights}
	// tagMutationDomains: tag rename / merge / meta / delete / group writes and
	// AI auto-classify apply. Facets and insights embed tag counts.
	tagMutationDomains = []string{cacheDomainTags, cacheDomainFacets, cacheDomainInsights}
	// projectMutationDomains: project, task, topic, module and canvas writes.
	// Backlinks are a cross-project scan (any document may mention any other,
	// tasks/canvas nodes reference projects), so the whole domain is busted.
	// Insights embed project/task/canvas pulse counts.
	projectMutationDomains = []string{cacheDomainBacklinks, cacheDomainInsights}
	// vaultWideMutationDomains: pack import / changes apply-undo, which can
	// touch assets, projects and tags at once.
	vaultWideMutationDomains = []string{cacheDomainFacets, cacheDomainTags, cacheDomainInsights, cacheDomainBacklinks}
)

// cacheDomainKey builds the storage key for a domain-scoped entry.
func cacheDomainKey(domain, scope string) string {
	if scope == "" {
		return domain
	}
	return domain + ":" + scope
}

type hotCacheEntry struct {
	body      []byte
	etag      string
	expiresAt time.Time
	// insertedAt orders eviction once maxEntries is reached (FIFO by insert,
	// refreshed on re-store so frequently used entries survive longest).
	insertedAt  time.Time
	insertedSeq uint64
}

// hotQueryCache is a bounded TTL cache for serialised hot JSON responses.
// It is safe for concurrent use. The zero value is ready to use.
type hotQueryCache struct {
	mu         sync.Mutex
	ttl        time.Duration
	maxEntries int
	now        func() time.Time
	entries    map[string]hotCacheEntry
	sequence   uint64
}

func newHotQueryCache(ttl time.Duration, maxEntries int) *hotQueryCache {
	if ttl <= 0 {
		ttl = DefaultHotQueryCacheTTL
	}
	if maxEntries <= 0 {
		maxEntries = DefaultHotQueryCacheMaxEntries
	}
	return &hotQueryCache{ttl: ttl, maxEntries: maxEntries, now: time.Now, entries: make(map[string]hotCacheEntry)}
}

// computeETag derives a strong, deterministic validator from the body bytes.
// Because it is a pure function of the representation, a 304 is always safe to
// serve: the cached body is byte-identical to what a fresh render produced.
func computeETag(body []byte) string {
	sum := sha256.Sum256(body)
	return `"` + hex.EncodeToString(sum[:]) + `"`
}

func (c *hotQueryCache) len() int {
	c.mu.Lock()
	defer c.mu.Unlock()
	return len(c.entries)
}

// get returns a live entry, or false when absent or expired.
func (c *hotQueryCache) get(key string) (hotCacheEntry, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	e, ok := c.entries[key]
	if !ok {
		return hotCacheEntry{}, false
	}
	if !c.now().Before(e.expiresAt) {
		delete(c.entries, key)
		return hotCacheEntry{}, false
	}
	return e, true
}

// put stores a freshly rendered body under key. Storing an existing key
// refreshes its position so hot entries outlive cold ones during eviction.
func (c *hotQueryCache) put(key string, body []byte) hotCacheEntry {
	c.mu.Lock()
	defer c.mu.Unlock()
	now := c.now()
	c.sequence++
	// Body bytes are owned by the cache from here on; handlers may reuse their
	// buffers (e.g. the index's facets snapshot) after we return.
	stored := append([]byte(nil), body...)
	e := hotCacheEntry{body: stored, etag: computeETag(stored), expiresAt: now.Add(c.ttl), insertedAt: now, insertedSeq: c.sequence}
	c.evictExpiredLocked(now)
	if _, exists := c.entries[key]; !exists && len(c.entries) >= c.maxEntries {
		c.evictOldestLocked()
	}
	c.entries[key] = e
	return e
}

func (c *hotQueryCache) evictExpiredLocked(now time.Time) {
	for k, e := range c.entries {
		if !now.Before(e.expiresAt) {
			delete(c.entries, k)
		}
	}
}

// evictOldestLocked drops the single least-recently-stored entry.
func (c *hotQueryCache) evictOldestLocked() {
	oldestKey := ""
	var oldest time.Time
	var oldestSeq uint64
	for k, e := range c.entries {
		if oldestKey == "" || e.insertedAt.Before(oldest) || (e.insertedAt.Equal(oldest) && e.insertedSeq < oldestSeq) {
			oldestKey, oldest = k, e.insertedAt
			oldestSeq = e.insertedSeq
		}
	}
	if oldestKey != "" {
		delete(c.entries, oldestKey)
	}
}

// invalidate removes every entry whose key matches the domain.
//
// A domain without a colon ("tags") is a prefix match that also clears every
// scoped child ("tags:…"), so one write busts all locales / ids at once. A
// domain with a colon ("backlinks:<projectID>") is an exact match.
func (c *hotQueryCache) invalidate(domain string) int {
	domain = strings.TrimSpace(domain)
	if domain == "" {
		return 0
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	removed := 0
	if strings.Contains(domain, ":") {
		if _, ok := c.entries[domain]; ok {
			delete(c.entries, domain)
			removed++
		}
		return removed
	}
	prefix := domain + ":"
	for k := range c.entries {
		if k == domain || strings.HasPrefix(k, prefix) {
			delete(c.entries, k)
			removed++
		}
	}
	return removed
}

func (c *hotQueryCache) clear() {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.entries = make(map[string]hotCacheEntry)
}

// --- test access surface ---------------------------------------------------------
//
// The package's tests live in httpapi_test (see server_test.go), so the cache
// primitive exposes a minimal, explicitly-suffixed surface for white-box unit
// tests. These are not part of the handler API and should not be used outside
// tests.

// HotQueryCacheForTest mirrors hotCacheEntry for assertions.
type HotQueryCacheForTest = hotQueryCache

type HotCacheEntryForTest = hotCacheEntry

func NewHotQueryCacheForTest(ttl time.Duration, maxEntries int) *HotQueryCacheForTest {
	return newHotQueryCache(ttl, maxEntries)
}

func (c *hotQueryCache) SetClockForTest(now func() time.Time) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.now = now
}

func (c *hotQueryCache) GetForTest(key string) (HotCacheEntryForTest, bool) { return c.get(key) }

func (c *hotQueryCache) PutForTest(key string, body []byte) HotCacheEntryForTest {
	return c.put(key, body)
}

func (c *hotQueryCache) InvalidateForTest(domain string) int { return c.invalidate(domain) }

func (c *hotQueryCache) LenForTest() int                   { return c.len() }
func (e hotCacheEntry) ETagForTest() string                { return e.etag }
func (e hotCacheEntry) BodyForTest() []byte                { return e.body }
func IfNoneMatchSatisfiedForTest(header, etag string) bool { return ifNoneMatchSatisfied(header, etag) }
func ClearServerHotCacheForTest(s *Server)                 { clearServerHotCache(s) }

// --- Server plumbing ---------------------------------------------------------

// serverHotCaches associates every *Server with its own hot-query cache.
//
// The cache is keyed off the Server pointer instead of living as a struct field
// so that this file stays self-contained and does not widen the Server type.
// Entries are weak in practice: tests build one Server per case and the map is
// small (bounded by live servers), and clearServerHotCache is available for
// callers that want to drop a Server explicitly.
var serverHotCaches sync.Map // map[*Server]*hotQueryCache

// hotCache returns the Server's cache, creating it on first use. It never
// returns nil, so callers built from a zero-value Server are also covered.
func (s *Server) hotCache() *hotQueryCache {
	if c, ok := serverHotCaches.Load(s); ok {
		return c.(*hotQueryCache)
	}
	c := newHotQueryCache(DefaultHotQueryCacheTTL, DefaultHotQueryCacheMaxEntries)
	actual, _ := serverHotCaches.LoadOrStore(s, c)
	return actual.(*hotQueryCache)
}

// clearServerHotCache drops the cache associated with a Server.
func clearServerHotCache(s *Server) { serverHotCaches.Delete(s) }

// invalidateCacheDomains busts the hot-query cache for the given domains.
//
// It is the single write-side hook: every mutating handler names the domains it
// touches and nothing else needs to know how entries are keyed. Unknown or
// empty domains are ignored so callers can pass user input (e.g. an empty
// project id) without harm.
//
// Because any project document may mention any other project, a backlinks
// invalidation always clears the whole "backlinks" domain rather than one
// project's entry; pass cacheDomainBacklinks for that.
func (s *Server) invalidateCacheDomains(domains ...string) {
	c := s.hotCache()
	for _, d := range domains {
		c.invalidate(d)
	}
}

// writeCachedJSON emits a serialised hot response with its strong ETag and
// short-circuits If-None-Match to 304 Not Modified. It returns the status
// actually written so callers can keep telemetry honest.
//
// Vary is intentionally left to the caller: only responses that actually
// select a representation by request header (e.g. insights by locale) should
// advertise it, and they do so before calling this helper.
func writeCachedJSON(w http.ResponseWriter, r *http.Request, e hotCacheEntry) int {
	h := w.Header()
	body := e.body
	if h.Get("X-Weft-Internal-Protocol") == "v2" {
		h.Del("X-Weft-Internal-Protocol")
		h.Set("Content-Type", apitypes.StudioV2Accept)
		h.Add("Vary", "Accept")
		enveloped, err := json.Marshal(apitypes.StudioResponseEnvelope{
			Data: json.RawMessage(e.body),
			Meta: apitypes.StudioResponseMeta{API: apitypes.APIVersion, RequestID: h.Get("X-Request-ID")},
		})
		if err != nil {
			WriteError(w, err)
			return http.StatusInternalServerError
		}
		body = enveloped
	} else {
		h.Set("Content-Type", "application/json; charset=utf-8")
	}
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("Cache-Control", hotQueryCacheControl)
	etag := e.etag
	if h.Get("Content-Type") == apitypes.StudioV2Accept {
		// request_id is response-scoped metadata and must not invalidate the
		// cached representation on every request.
		etag = computeETag(append([]byte("studio-v2\x00"), e.body...))
	}
	h.Set("ETag", etag)
	if r != nil && ifNoneMatchSatisfied(r.Header.Get("If-None-Match"), etag) {
		w.WriteHeader(http.StatusNotModified)
		return http.StatusNotModified
	}
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(body)
	return http.StatusOK
}

// ifNoneMatchSatisfied implements RFC 9110 §13.1.2 for GET/HEAD: a list of
// entity tags (or "*") matches when any member equals the current tag. Weak
// comparison is used because our tags are strong and a client may send W/"…".
func ifNoneMatchSatisfied(header, etag string) bool {
	header = strings.TrimSpace(header)
	if header == "" {
		return false
	}
	if header == "*" {
		return true
	}
	for _, raw := range strings.Split(header, ",") {
		cand := strings.TrimSpace(raw)
		cand = strings.TrimPrefix(cand, "W/")
		if cand != "" && cand == etag {
			return true
		}
	}
	return false
}

// readThroughHotCache returns the cached entry for key or, on a miss, calls
// render to produce a fresh body and stores it. render must return the exact
// bytes to serve; errors must be handled by the caller before reaching here.
// A nil body short-circuits to a miss without caching so callers can delegate
// error rendering to their normal path.
func (s *Server) readThroughHotCache(key string, render func() []byte) (hotCacheEntry, bool) {
	c := s.hotCache()
	if e, ok := c.get(key); ok {
		return e, true
	}
	body := render()
	if len(body) == 0 {
		return hotCacheEntry{}, false
	}
	return c.put(key, body), true
}
