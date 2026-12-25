// Package index provides a pure-Go in-memory dense-ordinal bitset + n-gram
// search engine, SOOTY query-syntax evaluator, 64-bucket color matcher, and
// O(1) cached Facets & Creator Insights snapshots for the Weft Asset Vault.
package index

import (
	"context"
	"encoding/json"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unicode/utf8"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/cas"
	"github.com/yeisme/weft/internal/vault/format"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

const colorMatchMaxDistSq = 72 * 72

type rgb [3]uint8

type assetDoc struct {
	active                                            bool
	asset                                             domain.Asset
	titleLower, noteLower, summaryLower, excerptLower string
	urlLower, fullLower, mediaKind, ext, aspect       string
	size, createdUnix, updatedUnix, lastUsedUnix      int64
	paletteRGB                                        []rgb
	colorBuckets                                      []uint8
	colorTones, tagKeys, tagValues, grams3            []string
	runes1                                            []rune
	grams2                                            []uint64
}

type SearchRequest struct {
	Query, Stage, MediaKind, SourceType, Tag, CollectionID, ProjectID string
	Color, Aspect, QAStatus, Sort, Cursor                             string
	RatingMin, Limit                                                  int
	IncludeRestricted, IncludeUserPrivate                             bool
	// Deep lists a folder with everything below it.
	Deep bool
	// Reverse turns the order around.
	Reverse bool
}

type SearchResult struct {
	Items        []domain.Asset           `json:"items"`
	Total        int                      `json:"total"`
	NextCursor   string                   `json:"next_cursor,omitempty"`
	QueryMS      float64                  `json:"query_ms"`
	ParsedTokens []apitypes.QueryTokenDTO `json:"parsed_tokens,omitempty"`
}

type Engine struct {
	fileMatches              func(string) []string
	hasText, hasPreview      *bitset
	mu                       sync.RWMutex
	docs                     []assetDoc
	idToOrd                  map[string]uint32
	freeOrds                 []uint32
	generation, telemetryGen uint64
	lastQueryNS              atomic.Int64

	allActive, isRestricted, isUserPrivate, hasTag, hasNote, hasURL, hasSummary *bitset
	hasFolder                                                                   *bitset // lies in at least one folder in use
	byFamily, byStage, byMediaKind, bySourceType, byAspect, byQA                map[string]*bitset
	byExt, byLang, byTag, byTagValue, byCollection, byProject, byColorTone      map[string]*bitset
	byRating                                                                    [6]*bitset
	byColorBucket                                                               [64]*bitset
	byRune1                                                                     map[rune]*posting
	byGram2                                                                     map[uint64]*posting
	byGram3                                                                     map[string]*posting

	collections                         []domain.Collection
	colNameToID, projNameToID           map[string]string
	projects                            []domain.CreatorProject
	telemetrySnap                       store.TelemetrySnapshot
	ordersDirty                         bool
	orderNewest, orderUpdated           []uint32
	orderRating, orderTitle             []uint32
	orderRecent, orderSize, orderFormat []uint32
	facetsCacheGen                      uint64
	facetsCacheDTO                      apitypes.VaultFacetsResponse
	facetsCacheJSON                     []byte
	insightsCacheGen, insightsCacheTGen uint64
	insightsCacheDTO                    apitypes.CreatorInsightsResponse
	insightsCacheJSON                   []byte
}

func New() *Engine {
	e := &Engine{}
	e.resetLocked(256)
	return e
}

func (e *Engine) resetLocked(capHint int) {
	capHint = max(capHint, 64)
	e.docs, e.idToOrd, e.freeOrds = make([]assetDoc, 0, capHint), make(map[string]uint32, capHint), nil
	e.allActive, e.isRestricted, e.isUserPrivate = newBitset(capHint), newBitset(capHint), newBitset(capHint)
	e.hasTag, e.hasNote, e.hasURL, e.hasSummary = newBitset(capHint), newBitset(capHint), newBitset(capHint), newBitset(capHint)
	e.hasFolder = newBitset(capHint)
	e.hasText, e.hasPreview = &bitset{}, &bitset{}
	e.byFamily = make(map[string]*bitset)
	e.byStage, e.byMediaKind, e.bySourceType = make(map[string]*bitset, 8), make(map[string]*bitset, 8), make(map[string]*bitset, 8)
	e.byAspect, e.byQA, e.byExt, e.byLang = make(map[string]*bitset, 6), make(map[string]*bitset, 4), make(map[string]*bitset, 16), make(map[string]*bitset, 16)
	e.byTag, e.byTagValue = make(map[string]*bitset, 128), make(map[string]*bitset, 128)
	e.byCollection, e.byProject, e.byColorTone = make(map[string]*bitset, 32), make(map[string]*bitset, 32), make(map[string]*bitset, 4)
	for i := range e.byRating {
		e.byRating[i] = newBitset(capHint)
	}
	for i := range e.byColorBucket {
		e.byColorBucket[i] = newBitset(capHint)
	}
	e.byRune1, e.byGram2, e.byGram3 = make(map[rune]*posting, 512), make(map[uint64]*posting, 4096), make(map[string]*posting, 8192)
	e.colNameToID, e.projNameToID, e.ordersDirty = make(map[string]string), make(map[string]string), true
}

func (e *Engine) Hydrate(ctx context.Context, st *store.Store) error {
	if st == nil {
		return nil
	}
	snap, err := st.HydrateAllForIndex(ctx)
	if err != nil {
		return err
	}
	telSnap, _ := st.AggregateTelemetry(ctx)
	e.mu.Lock()
	defer e.mu.Unlock()
	e.resetLocked(len(snap.Assets) + 64)
	e.fileMatches = st.MatchFileText
	e.setCollectionsLocked(snap.Collections)
	e.setProjectsLocked(snap.Projects)
	for _, a := range snap.Assets {
		e.upsertAssetLocked(a)
	}
	e.telemetrySnap = telSnap
	e.generation++
	e.telemetryGen++
	e.rebuildOrdersLocked()
	e.facetsCacheGen, e.insightsCacheGen = 0, 0
	return nil
}

func (e *Engine) Stats() (int, uint64, float64) {
	e.mu.RLock()
	cnt, gen := e.allActive.count(), e.generation
	e.mu.RUnlock()
	return cnt, gen, float64(e.lastQueryNS.Load()) / 1e6
}

func (e *Engine) GetAsset(id string) (domain.Asset, bool) {
	e.mu.RLock()
	defer e.mu.RUnlock()
	if ord, ok := e.idToOrd[id]; ok && int(ord) < len(e.docs) && e.docs[ord].active {
		return e.docs[ord].asset, true
	}
	return domain.Asset{}, false
}

func (e *Engine) UpsertAsset(a domain.Asset) {
	e.mu.Lock()
	e.upsertAssetLocked(a)
	e.generation++
	e.ordersDirty = true
	e.mu.Unlock()
}

func (e *Engine) DeleteAsset(id string) {
	e.mu.Lock()
	defer e.mu.Unlock()
	ord, ok := e.idToOrd[id]
	if !ok {
		return
	}
	e.removeDocLocked(ord)
	delete(e.idToOrd, id)
	e.freeOrds = append(e.freeOrds, ord)
	e.generation++
	e.ordersDirty = true
}

func (e *Engine) SyncAssetFromStore(ctx context.Context, st *store.Store, id string) {
	if st == nil || id == "" {
		return
	}
	if a, err := st.GetAsset(ctx, id); err != nil {
		e.DeleteAsset(id)
	} else {
		e.UpsertAsset(a)
	}
}

func (e *Engine) SyncCollections(ctx context.Context, st *store.Store) {
	if st == nil {
		return
	}
	cols, err := st.ListCollections(ctx, "")
	if err != nil {
		return
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	e.setCollectionsLocked(cols)
	e.byCollection = make(map[string]*bitset, len(cols))
	for i := range e.docs {
		if e.docs[i].active {
			e.docs[i].asset.CollectionIDs = nil
		}
	}
	e.hasFolder = newBitset(max(len(e.docs), 64))
	for _, c := range cols {
		for _, it := range c.Items {
			if ord, ok := e.idToOrd[it.AssetID]; ok {
				e.setMapBit(e.byCollection, c.ID, ord)
				e.hasFolder.set(ord)
				e.docs[ord].asset.CollectionIDs = append(e.docs[ord].asset.CollectionIDs, c.ID)
			}
		}
	}
	// By folder ID, as a direct read from the store gives them.
	for i := range e.docs {
		if e.docs[i].active {
			sort.Strings(e.docs[i].asset.CollectionIDs)
		}
	}
	e.generation++
}

// Collections returns the folders in use, in list order.
func (e *Engine) Collections() []domain.Collection {
	e.mu.RLock()
	defer e.mu.RUnlock()
	return append([]domain.Collection(nil), e.collections...)
}

// folderSubtree returns the ID and everything below it, each once: a loop with a visited set.
func (e *Engine) folderSubtree(id string) []string {
	children := make(map[string][]string, len(e.collections))
	for _, c := range e.collections {
		if c.ParentID != "" {
			children[c.ParentID] = append(children[c.ParentID], c.ID)
		}
	}
	out := []string{id}
	seen := map[string]bool{id: true}
	for i := 0; i < len(out); i++ {
		for _, ch := range children[out[i]] {
			if !seen[ch] {
				seen[ch] = true
				out = append(out, ch)
			}
		}
	}
	return out
}

// FolderPreviewIDs names up to n assets with a picture that lie directly in a folder, newest first. It walks the
// folder's own bits, not the whole library, so a folder list stays fast with many folders.
func (e *Engine) FolderPreviewIDs(id string, n int) []string {
	e.mu.RLock()
	defer e.mu.RUnlock()
	bs := e.byCollection[id]
	if bs == nil || n <= 0 {
		return nil
	}
	ords := make([]uint32, 0, bs.count())
	bs.forEach(func(ord uint32) {
		if cas.HasPicture(e.docs[ord].asset.Blob) {
			ords = append(ords, ord)
		}
	})
	sort.Slice(ords, func(i, j int) bool {
		a, b := &e.docs[ords[i]], &e.docs[ords[j]]
		if a.createdUnix != b.createdUnix {
			return a.createdUnix > b.createdUnix
		}
		return a.asset.ID > b.asset.ID
	})
	if len(ords) > n {
		ords = ords[:n]
	}
	out := make([]string, len(ords))
	for i, ord := range ords {
		out[i] = e.docs[ord].asset.ID
	}
	return out
}

// FolderCounts says how many assets in use lie directly in a folder, and how many lie in it and everything below it,
// each asset once. A folder that is not in use counts nothing.
func (e *Engine) FolderCounts(id string) (direct, deep int) {
	e.mu.RLock()
	defer e.mu.RUnlock()
	if bs := e.byCollection[id]; bs != nil {
		direct = bs.count()
	}
	union := &bitset{}
	for _, fid := range e.folderSubtree(id) {
		if bs := e.byCollection[fid]; bs != nil {
			if union.words == nil {
				union = bs.clone(len(bs.words))
				continue
			}
			union.orWith(bs)
		}
	}
	deep = union.count()
	return direct, deep
}

func (e *Engine) SyncProjects(ctx context.Context, st *store.Store) {
	if st == nil {
		return
	}
	projs, err := st.ListProjects(ctx, "")
	if err != nil {
		return
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	e.setProjectsLocked(projs)
	e.byProject = make(map[string]*bitset, len(projs))
	for i := range e.docs {
		if e.docs[i].active {
			e.docs[i].asset.ProjectIDs = nil
		}
	}
	for _, p := range projs {
		for _, pa := range p.Assets {
			if ord, ok := e.idToOrd[pa.AssetID]; ok {
				e.setMapBit(e.byProject, p.ID, ord)
				e.docs[ord].asset.ProjectIDs = append(e.docs[ord].asset.ProjectIDs, p.ID)
			}
		}
	}
	e.generation++
}

func (e *Engine) SyncTelemetry(ctx context.Context, st *store.Store) {
	if st == nil {
		return
	}
	if snap, err := st.AggregateTelemetry(ctx); err == nil {
		e.mu.Lock()
		e.telemetrySnap = snap
		e.telemetryGen++
		e.mu.Unlock()
	}
}

func (e *Engine) setCollectionsLocked(cols []domain.Collection) {
	e.collections, e.colNameToID = cols, make(map[string]string, len(cols)*2)
	for _, c := range cols {
		e.colNameToID[strings.ToLower(c.Name)] = c.ID
		e.colNameToID[strings.ToLower(c.ID)] = c.ID
	}
}

func (e *Engine) setProjectsLocked(projs []domain.CreatorProject) {
	e.projects, e.projNameToID = projs, make(map[string]string, len(projs)*3)
	for _, p := range projs {
		e.projNameToID[strings.ToLower(p.ID)] = p.ID
		e.projNameToID[strings.ToLower(p.Slug)] = p.ID
		e.projNameToID[strings.ToLower(p.Title)] = p.ID
	}
}

func (e *Engine) setMapBit(m map[string]*bitset, key string, ord uint32) {
	if key == "" {
		return
	}
	bs := m[key]
	if bs == nil {
		bs = newBitset(max(len(e.docs), int(ord)+1))
		m[key] = bs
	}
	bs.set(ord)
}

func addPosting[K comparable](m map[K]*posting, k K, ord uint32) {
	p := m[k]
	if p == nil {
		p = &posting{}
		m[k] = p
	}
	p.add(ord)
}

func (e *Engine) upsertAssetLocked(a domain.Asset) {
	var ord uint32
	if existing, ok := e.idToOrd[a.ID]; ok {
		e.removeDocLocked(existing)
		ord = existing
	} else if n := len(e.freeOrds); n > 0 {
		ord, e.freeOrds = e.freeOrds[n-1], e.freeOrds[:n-1]
		e.idToOrd[a.ID] = ord
	} else {
		ord = uint32(len(e.docs))
		e.docs = append(e.docs, assetDoc{})
		e.idToOrd[a.ID] = ord
	}

	doc := buildAssetDoc(a)
	e.docs[ord] = doc
	e.allActive.set(ord)
	if a.Sensitivity == domain.SensitivityRestricted {
		e.isRestricted.set(ord)
	}
	if a.Rights == domain.RightsUserPrivate {
		e.isUserPrivate.set(ord)
	}
	if len(a.Tags) > 0 {
		e.hasTag.set(ord)
	}
	if strings.TrimSpace(a.Note) != "" {
		e.hasNote.set(ord)
	}
	if strings.TrimSpace(a.SourceURL) != "" {
		e.hasURL.set(ord)
	}
	if strings.TrimSpace(a.Summary) != "" {
		e.hasSummary.set(ord)
	}
	e.setMapBit(e.byStage, string(a.Stage), ord)
	if a.Blob != nil {
		if a.Blob.HasText {
			e.hasText.set(ord)
		}
		if a.Blob.Preview == domain.PreviewReady {
			e.hasPreview.set(ord)
		}
	}
	if a.Blob != nil && a.Blob.Family != "" {
		e.setMapBit(e.byFamily, a.Blob.Family, ord)
	}
	e.setMapBit(e.byMediaKind, doc.mediaKind, ord)
	e.setMapBit(e.bySourceType, string(a.SourceType), ord)
	e.setMapBit(e.byAspect, doc.aspect, ord)
	e.setMapBit(e.byQA, string(a.QAStatus), ord)
	e.setMapBit(e.byExt, doc.ext, ord)
	e.setMapBit(e.byLang, strings.ToLower(a.Language), ord)
	if a.Rating >= 0 && a.Rating <= 5 {
		e.byRating[a.Rating].set(ord)
	}
	for _, k := range doc.tagKeys {
		e.setMapBit(e.byTag, k, ord)
	}
	for _, v := range doc.tagValues {
		e.setMapBit(e.byTagValue, v, ord)
	}
	for _, cid := range a.CollectionIDs {
		e.setMapBit(e.byCollection, cid, ord)
	}
	for _, pid := range a.ProjectIDs {
		e.setMapBit(e.byProject, pid, ord)
	}
	for _, b := range doc.colorBuckets {
		e.byColorBucket[b].set(ord)
	}
	for _, t := range doc.colorTones {
		e.setMapBit(e.byColorTone, t, ord)
	}
	for _, r := range doc.runes1 {
		addPosting(e.byRune1, r, ord)
	}
	for _, g2 := range doc.grams2 {
		addPosting(e.byGram2, g2, ord)
	}
	for _, g3 := range doc.grams3 {
		addPosting(e.byGram3, g3, ord)
	}
}

func (e *Engine) removeDocLocked(ord uint32) {
	if int(ord) >= len(e.docs) || !e.docs[ord].active {
		return
	}
	doc := &e.docs[ord]
	a := doc.asset
	clr := func(m map[string]*bitset, k string) {
		if bs := m[k]; bs != nil {
			bs.clear(ord)
		}
	}
	for _, bs := range []*bitset{e.allActive, e.isRestricted, e.isUserPrivate, e.hasTag, e.hasText, e.hasPreview, e.hasNote, e.hasURL, e.hasSummary} {
		bs.clear(ord)
	}
	clr(e.byStage, string(a.Stage))
	if doc.asset.Blob != nil {
		clr(e.byFamily, doc.asset.Blob.Family)
	}
	clr(e.byMediaKind, doc.mediaKind)
	clr(e.bySourceType, string(a.SourceType))
	clr(e.byAspect, doc.aspect)
	clr(e.byQA, string(a.QAStatus))
	clr(e.byExt, doc.ext)
	clr(e.byLang, strings.ToLower(a.Language))
	if a.Rating >= 0 && a.Rating <= 5 {
		e.byRating[a.Rating].clear(ord)
	}
	for _, k := range doc.tagKeys {
		clr(e.byTag, k)
	}
	for _, v := range doc.tagValues {
		clr(e.byTagValue, v)
	}
	for _, cid := range a.CollectionIDs {
		clr(e.byCollection, cid)
	}
	for _, pid := range a.ProjectIDs {
		clr(e.byProject, pid)
	}
	for _, b := range doc.colorBuckets {
		e.byColorBucket[b].clear(ord)
	}
	for _, t := range doc.colorTones {
		clr(e.byColorTone, t)
	}
	for _, r := range doc.runes1 {
		if p := e.byRune1[r]; p != nil {
			p.remove(ord)
		}
	}
	for _, g2 := range doc.grams2 {
		if p := e.byGram2[g2]; p != nil {
			p.remove(ord)
		}
	}
	for _, g3 := range doc.grams3 {
		if p := e.byGram3[g3]; p != nil {
			p.remove(ord)
		}
	}
	*doc = assetDoc{}
}

func (e *Engine) ensureOrders() {
	e.mu.RLock()
	dirty := e.ordersDirty
	e.mu.RUnlock()
	if dirty {
		e.mu.Lock()
		if e.ordersDirty {
			e.rebuildOrdersLocked()
		}
		e.mu.Unlock()
	}
}

func (e *Engine) rebuildOrdersLocked() {
	base := make([]uint32, 0, e.allActive.count())
	e.allActive.forEach(func(ord uint32) { base = append(base, ord) })
	sortCopy := func(less func(a, b *assetDoc) bool) []uint32 {
		out := append([]uint32(nil), base...)
		sort.Slice(out, func(i, j int) bool { return less(&e.docs[out[i]], &e.docs[out[j]]) })
		return out
	}
	e.orderNewest = sortCopy(func(a, b *assetDoc) bool {
		if a.createdUnix != b.createdUnix {
			return a.createdUnix > b.createdUnix
		}
		return a.asset.ID > b.asset.ID
	})
	e.orderUpdated = sortCopy(func(a, b *assetDoc) bool {
		if a.updatedUnix != b.updatedUnix {
			return a.updatedUnix > b.updatedUnix
		}
		return a.asset.ID > b.asset.ID
	})
	e.orderRating = sortCopy(func(a, b *assetDoc) bool {
		if a.asset.Rating != b.asset.Rating {
			return a.asset.Rating > b.asset.Rating
		}
		return a.createdUnix > b.createdUnix
	})
	e.orderTitle = sortCopy(func(a, b *assetDoc) bool {
		if a.titleLower != b.titleLower {
			return a.titleLower < b.titleLower
		}
		return a.asset.ID < b.asset.ID
	})
	e.orderRecent = sortCopy(func(a, b *assetDoc) bool {
		if a.lastUsedUnix != b.lastUsedUnix {
			return a.lastUsedUnix > b.lastUsedUnix
		}
		return a.updatedUnix > b.updatedUnix
	})
	// Size: largest first. Format: by format name, then newest.
	e.orderSize = sortCopy(func(a, b *assetDoc) bool {
		if a.size != b.size {
			return a.size > b.size
		}
		return a.createdUnix > b.createdUnix
	})
	e.orderFormat = sortCopy(func(a, b *assetDoc) bool {
		if a.ext != b.ext {
			return a.ext < b.ext
		}
		return a.createdUnix > b.createdUnix
	})
	e.ordersDirty = false
}

// filterLocked is the one reading of a request: the bitset of everything it asks for, whatever the order or the page.
func (e *Engine) filterLocked(req SearchRequest, words int) *bitset {
	res := e.allActive.clone(words)
	if !req.IncludeRestricted {
		res.andNotWith(e.isRestricted)
	}
	if !req.IncludeUserPrivate {
		res.andNotWith(e.isUserPrivate)
	}
	expr, _ := ParseQuery(req.Query)
	if expr != nil {
		res.andWith(e.evalExprLocked(expr, words))
	}
	for _, kv := range [][2]string{
		{"stage", req.Stage}, {"type", req.MediaKind}, {"source", req.SourceType}, {"tag", req.Tag},
		{"folder", req.CollectionID}, {"project", req.ProjectID}, {"color", req.Color}, {"aspect", req.Aspect}, {"qa", req.QAStatus},
	} {
		if v := strings.ToLower(strings.TrimSpace(kv[1])); v != "" {
			if kv[0] == "folder" && req.Deep {
				// The folder and everything below it.
				union := &bitset{words: make([]uint64, words)}
				for _, fid := range e.folderSubtree(e.resolveCollection(v)) {
					if bs := e.byCollection[fid]; bs != nil {
						union.orWith(bs)
					}
				}
				res.andWith(union)
				continue
			}
			res.andWith(e.evalPredLocked(kv[0], v, words))
		}
	}
	if req.RatingMin > 0 {
		res.andWith(e.evalPredLocked("rating", ">="+strconv.Itoa(req.RatingMin), words))
	}
	return res
}

// resolveCollection names a folder by ID or by name, as the folder filter does.
func (e *Engine) resolveCollection(val string) string {
	if id, ok := e.colNameToID[val]; ok {
		return id
	}
	return val
}

func (e *Engine) Search(req SearchRequest) SearchResult {
	start := time.Now()
	e.ensureOrders()
	e.mu.RLock()
	defer e.mu.RUnlock()

	_, parsedTokens := ParseQuery(req.Query)
	words := len(e.allActive.words)
	res := e.filterLocked(req, words)
	total := res.count()
	limit, offset := req.Limit, 0
	if limit <= 0 {
		limit = 60
	}
	limit = min(limit, 200)
	if n, err := strconv.Atoi(strings.TrimSpace(req.Cursor)); err == nil && n > 0 {
		offset = n
	}

	order := e.orderNewest
	switch strings.ToLower(strings.TrimSpace(req.Sort)) {
	case "updated":
		order = e.orderUpdated
	case "rating":
		order = e.orderRating
	case "title":
		order = e.orderTitle
	case "recent":
		order = e.orderRecent
	case "size":
		order = e.orderSize
	case "format":
		order = e.orderFormat
	}
	visit := order
	if req.Reverse {
		visit = make([]uint32, len(order))
		for i, ord := range order {
			visit[len(order)-1-i] = ord
		}
	}

	items := make([]domain.Asset, 0, min(limit, max(0, total-offset)))
	skipped := 0
	for _, ord := range visit {
		if !res.has(ord) {
			continue
		}
		if skipped < offset {
			skipped++
			continue
		}
		items = append(items, e.docs[ord].asset)
		if len(items) >= limit {
			break
		}
	}
	nextCursor := ""
	if offset+len(items) < total {
		nextCursor = strconv.Itoa(offset + len(items))
	}
	elapsed := time.Since(start)
	e.lastQueryNS.Store(elapsed.Nanoseconds())
	return SearchResult{
		Items: items, Total: total, NextCursor: nextCursor,
		QueryMS: float64(elapsed.Microseconds()) / 1000.0, ParsedTokens: parsedTokens,
	}
}

// Summarize answers what lies in the place a request describes, from the same reading of the request as Search. It
// walks the whole result once, so it does not page.
func (e *Engine) Summarize(req SearchRequest) apitypes.PlaceSummaryResponse {
	start := time.Now()
	e.ensureOrders()
	e.mu.RLock()
	defer e.mu.RUnlock()
	words := len(e.allActive.words)
	res := e.filterLocked(req, words)
	out := apitypes.PlaceSummaryResponse{Kinds: []apitypes.PlaceShareDTO{}, Formats: []apitypes.PlaceShareDTO{}, Tags: []apitypes.FacetBucketDTO{}, Sites: []apitypes.FacetBucketDTO{}, Colors: []string{}, PreviewAssetIDs: []string{}}
	kindCount, kindSize, formatCount, formatSize := map[string]int{}, map[string]int64{}, map[string]int{}, map[string]int64{}
	tagCount, siteCount, colorCount := map[string]int{}, map[string]int{}, map[string]int{}
	var previews []uint32
	setIf := func(dst **time.Time, unix int64, keepOlder bool) {
		if unix == 0 {
			return
		}
		if *dst == nil || (keepOlder && unix < (*dst).Unix()) || (!keepOlder && unix > (*dst).Unix()) {
			t := time.Unix(unix, 0).UTC()
			*dst = &t
		}
	}
	res.forEach(func(ord uint32) {
		d := &e.docs[ord]
		out.Total++
		out.SizeBytes += d.size
		kind := d.mediaKind
		if kind == "" {
			kind = "document"
		}
		kindCount[kind], kindSize[kind] = kindCount[kind]+1, kindSize[kind]+d.size
		if d.ext != "" {
			formatCount[d.ext], formatSize[d.ext] = formatCount[d.ext]+1, formatSize[d.ext]+d.size
		}
		for _, k := range d.tagKeys {
			// The site is one of the tags Weft writes itself, and the only one of them that a place is asked about.
			if strings.HasPrefix(k, "site:") {
				siteCount[k]++
				continue
			}
			if !domain.IsSelfWrittenTagKey(k) {
				tagCount[k]++
			}
		}
		if len(d.tagKeys) == 0 {
			out.Untagged++
		}
		if b := d.asset.Blob; b != nil {
			for _, hx := range b.Palette {
				if norm := strings.ToUpper(strings.TrimSpace(hx)); len(norm) == 7 && norm[0] == '#' {
					colorCount[norm]++
				}
			}
		}
		setIf(&out.OldestAt, d.createdUnix, true)
		setIf(&out.NewestAt, d.createdUnix, false)
		setIf(&out.ChangedAt, d.updatedUnix, false)
		if d.asset.Blob != nil && cas.HasPicture(d.asset.Blob) {
			previews = append(previews, ord)
		}
	})
	out.Colors = topKeys(colorCount, 8)
	out.Kinds = topShares(kindCount, kindSize, 0)
	out.Formats = topShares(formatCount, formatSize, 8)
	out.Tags = topBuckets(tagCount, 12)
	out.Sites = topBuckets(siteCount, 6)
	// Up to six that have a picture, newest first.
	sort.Slice(previews, func(i, j int) bool {
		a, b := &e.docs[previews[i]], &e.docs[previews[j]]
		if a.createdUnix != b.createdUnix {
			return a.createdUnix > b.createdUnix
		}
		return a.asset.ID > b.asset.ID
	})
	for _, ord := range previews {
		if len(out.PreviewAssetIDs) == 6 {
			break
		}
		out.PreviewAssetIDs = append(out.PreviewAssetIDs, e.docs[ord].asset.ID)
	}
	elapsed := time.Since(start)
	e.lastQueryNS.Store(elapsed.Nanoseconds())
	return out
}

// topShares sorts by count, largest first, and cuts at limit (all when limit is 0).
func topShares(count map[string]int, size map[string]int64, limit int) []apitypes.PlaceShareDTO {
	out := make([]apitypes.PlaceShareDTO, 0, len(count))
	for k, n := range count {
		out = append(out, apitypes.PlaceShareDTO{Value: k, Count: n, SizeBytes: size[k]})
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Count != out[j].Count {
			return out[i].Count > out[j].Count
		}
		return out[i].Value < out[j].Value
	})
	if limit > 0 && len(out) > limit {
		out = out[:limit]
	}
	return out
}

// topKeys names the most frequent keys, ties by name.
func topKeys(count map[string]int, limit int) []string {
	list := make([]string, 0, len(count))
	for k := range count {
		list = append(list, k)
	}
	sort.Slice(list, func(i, j int) bool {
		if count[list[i]] != count[list[j]] {
			return count[list[i]] > count[list[j]]
		}
		return list[i] < list[j]
	})
	if len(list) > limit {
		list = list[:limit]
	}
	return list
}

func topBuckets(count map[string]int, limit int) []apitypes.FacetBucketDTO {
	out := make([]apitypes.FacetBucketDTO, 0, len(count))
	for k, n := range count {
		out = append(out, apitypes.FacetBucketDTO{Value: k, Count: n})
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Count != out[j].Count {
			return out[i].Count > out[j].Count
		}
		return out[i].Value < out[j].Value
	})
	if len(out) > limit {
		out = out[:limit]
	}
	return out
}

func (e *Engine) EvalCount(queryExpr string) int {
	e.mu.RLock()
	defer e.mu.RUnlock()
	return e.evalCountLocked(queryExpr)
}

func (e *Engine) evalCountLocked(queryExpr string) int {
	expr, _ := ParseQuery(queryExpr)
	if expr == nil {
		return e.allActive.count()
	}
	bs := e.evalExprLocked(expr, len(e.allActive.words))
	bs.andWith(e.allActive)
	return bs.count()
}

func (e *Engine) evalExprLocked(expr *queryExpr, words int) *bitset {
	switch expr.kind {
	case exprAnd:
		l := e.evalExprLocked(expr.left, words)
		l.andWith(e.evalExprLocked(expr.right, words))
		return l
	case exprOr:
		l := e.evalExprLocked(expr.left, words)
		l.orWith(e.evalExprLocked(expr.right, words))
		return l
	case exprNot:
		out := e.allActive.clone(words)
		out.andNotWith(e.evalExprLocked(expr.left, words))
		return out
	case exprPred:
		return e.evalPredLocked(expr.field, expr.value, words)
	case exprText:
		out := e.evalTextLocked(expr.value, words)
		out.orWith(e.matchFiles(expr.value, words))
		return out
	default:
		return e.allActive.clone(words)
	}
}

func (e *Engine) matchFiles(term string, words int) *bitset {
	out := &bitset{words: make([]uint64, words)}
	if e.fileMatches != nil {
		for _, id := range e.fileMatches(term) {
			if ord, ok := e.idToOrd[id]; ok {
				out.set(ord)
			}
		}
	}
	return out
}

func (e *Engine) evalPredLocked(field, value string, words int) *bitset {
	if field != "text" && strings.Contains(value, ",") {
		out := &bitset{words: make([]uint64, words)}
		for _, part := range strings.Split(value, ",") {
			if part = strings.TrimSpace(part); part != "" {
				out.orWith(e.evalSinglePredLocked(field, part, words))
			}
		}
		return out
	}
	return e.evalSinglePredLocked(field, value, words)
}

func (e *Engine) evalSinglePredLocked(field, val string, words int) *bitset {
	empty := func() *bitset { return &bitset{words: make([]uint64, words)} }
	clone := func(bs *bitset) *bitset {
		if bs == nil {
			return empty()
		}
		return bs.clone(words)
	}
	switch field {
	case "tag":
		if strings.HasSuffix(val, "*") {
			pref, out := strings.TrimSuffix(val, "*"), empty()
			for k, bs := range e.byTag {
				if strings.HasPrefix(k, pref) {
					out.orWith(bs)
				}
			}
			for v, bs := range e.byTagValue {
				if strings.HasPrefix(v, pref) {
					out.orWith(bs)
				}
			}
			return out
		}
		if strings.Contains(val, ":") {
			return clone(e.byTag[val])
		}
		out := clone(e.byTag[val])
		out.orWith(e.byTagValue[val])
		return out
	case "stage":
		return clone(e.byStage[val])
	case "type":
		out := clone(e.byMediaKind[val])
		out.orWith(e.byFamily[val])
		return out
	case "text":
		return e.matchFiles(val, words)
	case "format":
		val = strings.TrimPrefix(val, ".")
		if f, ok := format.ForName("x." + val); ok {
			val = f.ID
		}
		out := clone(e.byExt[val])
		if f, ok := format.ByID(val); ok {
			for _, ext := range f.Exts {
				out.orWith(e.byExt[ext[1:]])
			}
		}
		return out
	case "lang":
		return clone(e.byLang[val])
	case "source":
		return clone(e.bySourceType[val])
	case "aspect", "shape":
		return clone(e.byAspect[val])
	case "qa":
		return clone(e.byQA[val])
	case "folder":
		if id, ok := e.colNameToID[val]; ok {
			return clone(e.byCollection[id])
		}
		return clone(e.byCollection[val])
	case "project":
		if id, ok := e.projNameToID[val]; ok {
			return clone(e.byProject[id])
		}
		return clone(e.byProject[val])
	case "has":
		switch val {
		case "text":
			return clone(e.hasText)
		case "preview":
			return clone(e.hasPreview)
		case "tag", "tags":
			return clone(e.hasTag)
		case "note", "notes":
			return clone(e.hasNote)
		case "url":
			return clone(e.hasURL)
		case "summary":
			return clone(e.hasSummary)
		case "folder", "folders":
			return clone(e.hasFolder)
		default:
			return empty()
		}
	case "rating":
		lo, hi, ok := parseIntRange(val)
		if !ok {
			return empty()
		}
		out := empty()
		for r := max(int64(0), lo); r <= min(int64(5), hi); r++ {
			out.orWith(e.byRating[r])
		}
		return out
	case "size":
		lo, hi, ok := parseIntRange(val)
		if !ok {
			return empty()
		}
		out := empty()
		e.allActive.forEach(func(ord uint32) {
			if sz := e.docs[ord].size; sz >= lo && sz <= hi {
				out.set(ord)
			}
		})
		return out
	case "added":
		lo, hi, ok := parseDateRange(val, time.Now().UTC())
		if !ok {
			return empty()
		}
		out := empty()
		e.allActive.forEach(func(ord uint32) {
			if ts := e.docs[ord].createdUnix; ts >= lo && ts <= hi {
				out.set(ord)
			}
		})
		return out
	case "color":
		return e.evalColorLocked(val, words)
	case "title":
		return e.evalFieldTextLocked(val, words, func(d *assetDoc) string { return d.titleLower })
	case "note":
		return e.evalFieldTextLocked(val, words, func(d *assetDoc) string { return d.noteLower })
	case "url":
		return e.evalFieldTextLocked(val, words, func(d *assetDoc) string { return d.urlLower })
	default:
		return e.evalTextLocked(val, words)
	}
}

func (e *Engine) evalColorLocked(val string, words int) *bitset {
	out := &bitset{words: make([]uint64, words)}
	if toneBS, ok := e.byColorTone[val]; ok {
		return toneBS.clone(words)
	}
	target, ok := parseHexRGB(val)
	if !ok {
		return out
	}
	cand := &bitset{words: make([]uint64, words)}
	for b := 0; b < 64; b++ {
		if bucketWithinDist(b, target, 72) {
			cand.orWith(e.byColorBucket[b])
		}
	}
	cand.forEach(func(ord uint32) {
		for _, sw := range e.docs[ord].paletteRGB {
			if rgbDistSq(sw, target) <= colorMatchMaxDistSq {
				out.set(ord)
				return
			}
		}
	})
	return out
}

func (e *Engine) evalTextLocked(term string, words int) *bitset {
	term = strings.ToLower(strings.TrimSpace(term))
	if term == "" {
		return e.allActive.clone(words)
	}
	if strings.ContainsAny(term, " \t\n\r") {
		parts := strings.Fields(term)
		if len(parts) == 0 {
			return e.allActive.clone(words)
		}
		cand := e.evalSingleTermLocked(parts[0], words)
		for _, part := range parts[1:] {
			cand.andWith(e.evalSingleTermLocked(part, words))
		}
		out := &bitset{words: make([]uint64, words)}
		cand.forEach(func(ord uint32) {
			if strings.Contains(e.docs[ord].fullLower, term) {
				out.set(ord)
			}
		})
		return out
	}
	return e.evalSingleTermLocked(term, words)
}

func (e *Engine) evalSingleTermLocked(term string, words int) *bitset {
	runes := []rune(term)
	switch len(runes) {
	case 0:
		return e.allActive.clone(words)
	case 1:
		return e.byRune1[runes[0]].toBitset(words)
	case 2:
		return e.byGram2[packGram2(runes[0], runes[1])].toBitset(words)
	case 3:
		return e.byGram3[term].toBitset(words)
	default:
		cand := e.byGram3[string(runes[0:3])].toBitset(words)
		for i := 1; i+3 <= len(runes); i++ {
			e.byGram3[string(runes[i:i+3])].intersectInto(cand)
		}
		out := &bitset{words: make([]uint64, words)}
		cand.forEach(func(ord uint32) {
			if strings.Contains(e.docs[ord].fullLower, term) {
				out.set(ord)
			}
		})
		return out
	}
}

func (e *Engine) evalFieldTextLocked(term string, words int, getter func(*assetDoc) string) *bitset {
	cand, out := e.evalTextLocked(term, words), &bitset{words: make([]uint64, words)}
	cand.forEach(func(ord uint32) {
		if strings.Contains(getter(&e.docs[ord]), term) {
			out.set(ord)
		}
	})
	return out
}

func buildAssetDoc(a domain.Asset) assetDoc {
	doc := assetDoc{
		active: true, asset: a, mediaKind: "document",
		titleLower: strings.ToLower(a.Title), noteLower: strings.ToLower(a.Note),
		summaryLower: strings.ToLower(a.Summary), excerptLower: strings.ToLower(a.Excerpt),
		urlLower: strings.ToLower(a.SourceURL), createdUnix: a.CreatedAt.Unix(), updatedUnix: a.UpdatedAt.Unix(),
	}
	if a.LastUsedAt != nil {
		doc.lastUsedUnix = a.LastUsedAt.Unix()
	}
	if a.Blob != nil {
		doc.size, doc.ext, doc.aspect = a.Blob.Size, extForMIME(a.Blob.MIME, a.Title), computeAspect(a.Blob.Width, a.Blob.Height)
		if a.Blob.Format != "" {
			doc.ext = a.Blob.Format
		}
		if a.Blob.MediaKind != "" {
			doc.mediaKind = a.Blob.MediaKind
		}
		seenB, seenT := make(map[uint8]struct{}, len(a.Blob.Palette)), make(map[string]struct{}, 3)
		for _, hx := range a.Blob.Palette {
			if c, ok := parseHexRGB(hx); ok {
				doc.paletteRGB = append(doc.paletteRGB, c)
				if b := rgbBucket(c); true {
					if _, dup := seenB[b]; !dup {
						seenB[b] = struct{}{}
						doc.colorBuckets = append(doc.colorBuckets, b)
					}
				}
				if tone := rgbTone(c); true {
					if _, dup := seenT[tone]; !dup {
						seenT[tone] = struct{}{}
						doc.colorTones = append(doc.colorTones, tone)
					}
				}
			}
		}
	}
	var sb strings.Builder
	sb.WriteString(doc.titleLower + " " + doc.noteLower + " " + doc.summaryLower + " " + doc.excerptLower + " " + doc.urlLower)
	seenK, seenV := make(map[string]struct{}, len(a.Tags)*2), make(map[string]struct{}, len(a.Tags))
	for _, t := range a.Tags {
		k, full, v := strings.ToLower(t.Key()), strings.ToLower(t.NS+":"+t.Value), strings.ToLower(t.Value)
		for _, kk := range []string{k, full} {
			if _, ok := seenK[kk]; !ok {
				seenK[kk] = struct{}{}
				doc.tagKeys = append(doc.tagKeys, kk)
			}
		}
		if _, ok := seenV[v]; !ok {
			seenV[v] = struct{}{}
			doc.tagValues = append(doc.tagValues, v)
		}
		sb.WriteString(" " + k)
		if full != k {
			sb.WriteString(" " + full)
		}
	}
	doc.fullLower = sb.String()
	doc.runes1, doc.grams2, doc.grams3 = extractGrams(doc.fullLower)
	return doc
}

func packGram2(r0, r1 rune) uint64 { return (uint64(uint32(r0)) << 32) | uint64(uint32(r1)) }

func extractGrams(s string) (r1 []rune, g2 []uint64, g3 []string) {
	runes := []rune(s)
	r1S, g2S, g3S := make(map[rune]struct{}, min(len(runes), 64)), make(map[uint64]struct{}, min(len(runes), 128)), make(map[string]struct{}, min(len(runes), 128))
	for i, r := range runes {
		if r == ' ' || r == '\t' || r == '\n' || r == '\r' {
			continue
		}
		if _, ok := r1S[r]; !ok {
			r1S[r] = struct{}{}
			r1 = append(r1, r)
		}
		if i+1 < len(runes) {
			if k2 := packGram2(r, runes[i+1]); true {
				if _, ok := g2S[k2]; !ok {
					g2S[k2] = struct{}{}
					g2 = append(g2, k2)
				}
			}
		}
		if i+2 < len(runes) {
			var buf [12]byte
			n := utf8.EncodeRune(buf[:], r)
			n += utf8.EncodeRune(buf[n:], runes[i+1])
			n += utf8.EncodeRune(buf[n:], runes[i+2])
			if k3 := string(buf[:n]); true {
				if _, ok := g3S[k3]; !ok {
					g3S[k3] = struct{}{}
					g3 = append(g3, k3)
				}
			}
		}
	}
	return
}

var mimeToExt = map[string]string{
	"image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif", "image/svg+xml": "svg",
	"video/mp4": "mp4", "video/webm": "webm", "audio/mpeg": "mp3", "audio/wav": "wav", "audio/ogg": "ogg",
	"audio/mp4": "m4a", "application/pdf": "pdf", "text/markdown": "md", "text/html": "html", "application/json": "json",
}

func extForMIME(mime, title string) string {
	if e, ok := mimeToExt[mime]; ok {
		return e
	}
	if e := strings.TrimPrefix(strings.ToLower(filepath.Ext(title)), "."); e != "" {
		return e
	}
	return "txt"
}

func computeAspect(w, h int) string {
	if w <= 0 || h <= 0 {
		return ""
	}
	switch r := float64(w) / float64(h); {
	case r >= 1.55:
		return "wide"
	case r >= 1.15:
		return "landscape"
	case r <= 0.85:
		return "portrait"
	default:
		return "square"
	}
}

func parseHexRGB(raw string) (rgb, bool) {
	s := strings.TrimPrefix(strings.TrimSpace(raw), "#")
	if len(s) != 6 {
		return rgb{}, false
	}
	v, err := strconv.ParseUint(s, 16, 32)
	return rgb{uint8(v >> 16), uint8((v >> 8) & 0xff), uint8(v & 0xff)}, err == nil
}

func rgbBucket(c rgb) uint8 { return ((c[0] >> 6) << 4) | ((c[1] >> 6) << 2) | (c[2] >> 6) }

func bucketWithinDist(b int, t rgb, maxD int) bool {
	axis := func(v, lo int) int {
		if v < lo {
			return lo - v
		}
		if v > lo+63 {
			return v - (lo + 63)
		}
		return 0
	}
	dr, dg, db := axis(int(t[0]), ((b>>4)&3)*64), axis(int(t[1]), ((b>>2)&3)*64), axis(int(t[2]), (b&3)*64)
	return dr*dr+dg*dg+db*db <= maxD*maxD
}

func rgbDistSq(a, b rgb) int {
	dr, dg, db := int(a[0])-int(b[0]), int(a[1])-int(b[1]), int(a[2])-int(b[2])
	return dr*dr + dg*dg + db*db
}

func rgbTone(c rgb) string {
	r, g, b := int(c[0]), int(c[1]), int(c[2])
	if max(r, max(g, b))-min(r, min(g, b)) < 22 {
		return "mono"
	}
	if r >= b+18 {
		return "warm"
	}
	return "cool"
}

func marshalCompact(v any) []byte { b, _ := json.Marshal(v); return b }
