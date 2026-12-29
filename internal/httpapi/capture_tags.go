package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"regexp"
	"sort"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/skills"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

func (s *Server) syncColAfterCapture(r *http.Request, colID string) {
	if s.index != nil && colID != "" {
		if st, err := s.metadataStore(); err == nil {
			s.index.SyncCollections(r.Context(), st)
		}
	}
}

func (s *Server) handleCaptureSnippet(w http.ResponseWriter, r *http.Request) {
	if s.capture == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "capture service unavailable", nil)
		return
	}
	started := time.Now()
	var req apitypes.CaptureSnippetRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	res, err := s.capture.CaptureSnippet(r.Context(), req)
	if err != nil {
		WriteError(w, err)
		return
	}
	s.syncColAfterCapture(r, req.CollectionID)
	s.invalidateCacheDomains(assetMutationDomains...)
	s.recordTelemetry(r.Context(), "capture", "snippet", "ok", time.Since(started))
	WriteJSON(w, http.StatusCreated, apitypes.CaptureSnippetResponse{Asset: s.assetDTO(res.Asset), Deduplicated: res.Deduplicated, AutoTags: res.AutoTags})
}

func (s *Server) handleCaptureURL(w http.ResponseWriter, r *http.Request) {
	if s.capture == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "capture service unavailable", nil)
		return
	}
	started := time.Now()
	var req apitypes.CaptureURLRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	res, err := s.capture.CaptureURL(r.Context(), req)
	if err != nil {
		WriteError(w, err)
		return
	}
	s.syncColAfterCapture(r, req.CollectionID)
	s.invalidateCacheDomains(assetMutationDomains...)
	s.recordTelemetry(r.Context(), "capture", "web_url", "ok", time.Since(started))
	WriteJSON(w, http.StatusCreated, apitypes.CaptureURLResponse{
		Asset: s.assetDTO(res.Asset), Deduplicated: res.Deduplicated, Fetched: res.Fetched, FetchNote: res.FetchNote, AutoTags: res.AutoTags,
	})
}

func (s *Server) handleCaptureThought(w http.ResponseWriter, r *http.Request) {
	if s.capture == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "capture service unavailable", nil)
		return
	}
	started := time.Now()
	var req apitypes.CaptureThoughtRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	res, err := s.capture.CaptureThought(r.Context(), req)
	if err != nil {
		WriteError(w, err)
		return
	}
	s.syncColAfterCapture(r, req.CollectionID)
	s.invalidateCacheDomains(assetMutationDomains...)
	s.recordTelemetry(r.Context(), "capture", "ai_thought", "ok", time.Since(started))
	WriteJSON(w, http.StatusCreated, apitypes.CaptureThoughtResponse{
		Asset: s.assetDTO(res.Asset), Deduplicated: res.Deduplicated, AutoTags: res.AutoTags, Summary: res.Summary,
	})
}

func (s *Server) handleListTags(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	// Tag lists join index counts with store-side tag meta and preview palettes;
	// cache the serialised response so the Tags page and every drawer that
	// renders a tag list collapse to a 304 on revisit.
	entry, hit := s.readThroughHotCache(cacheDomainTags, func() []byte {
		raw, err := s.renderListTags(r, st)
		if err != nil {
			WriteError(w, err)
			return nil
		}
		return raw
	})
	if !hit {
		return
	}
	writeCachedJSON(w, r, entry)
}

// renderListTags builds the ListTagsResponse JSON. It is the uncached body of
// handleListTags; errors from the store are returned rather than written so
// the caller can decide between a cache miss and a 500.
func (s *Server) renderListTags(r *http.Request, st *store.Store) ([]byte, error) {
	groups, err := st.ListTagGroups(r.Context())
	if err != nil {
		return nil, err
	}
	metaMap, err := st.TagMetaMap(r.Context())
	if err != nil {
		return nil, err
	}
	previewMap, _ := st.TagPreviews(r.Context())
	var counts map[string]int
	var untagged int
	if s.index != nil {
		counts, untagged = s.index.TagCounts()
	}
	items := make([]apitypes.TagItemDTO, 0, len(counts))
	for key, cnt := range counts {
		ns, val := "tag", key
		if p, rest, ok := strings.Cut(key, ":"); ok {
			ns, val = p, rest
		}
		m := metaMap[key]
		item := apitypes.TagItemDTO{Key: key, NS: ns, Value: val, Count: cnt, GroupID: m.GroupID, Color: m.Color, Pinned: m.Pinned}
		if prev, ok := previewMap[strings.ToLower(key)]; ok {
			item.Palette = prev.Palette
			paDTOs := make([]apitypes.TagPreviewAssetDTO, 0, len(prev.Assets))
			for _, a := range prev.Assets {
				thumbURL := ""
				if a.HasPicture {
					thumbURL = store.DerivedURL(a.ID, "thumb256")
				}
				paDTOs = append(paDTOs, apitypes.TagPreviewAssetDTO{
					ID: a.ID, Title: SanitizeString(a.Title), MediaKind: a.MediaKind, MIMEType: a.MIMEType,
					ThumbURL: thumbURL, Palette: a.Palette,
				})
			}
			item.PreviewAssets = paDTOs
		}
		items = append(items, item)
	}
	sort.Slice(items, func(i, j int) bool {
		if items[i].Pinned != items[j].Pinned {
			return items[i].Pinned
		}
		if items[i].Count != items[j].Count {
			return items[i].Count > items[j].Count
		}
		return items[i].Key < items[j].Key
	})
	groupDTOs := make([]apitypes.TagGroupDTO, len(groups))
	for i, g := range groups {
		groupDTOs[i] = apitypes.TagGroupDTO{ID: g.ID, Name: g.Name, Color: g.Color, Position: g.Position, CreatedAt: g.CreatedAt}
	}
	// Marshal explicitly (instead of WriteJSON) so the cache owns the exact bytes
	// the ETag is derived from. The shape is identical to WriteJSON's output.
	raw, err := json.Marshal(apitypes.ListTagsResponse{Items: items, Groups: groupDTOs, UntaggedCount: untagged})
	if err != nil {
		return nil, err
	}
	return append(raw, '\n'), nil
}

func (s *Server) handleRenameTag(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.RenameTagRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	aff, chgID, ids, err := st.RenameTag(r.Context(), req.From, req.To, "user")
	if err != nil {
		WriteError(w, err)
		return
	}
	s.syncIndexAssets(r.Context(), st, ids)
	s.publishEvent(r.Context(), domain.EventCreatorTags, map[string]any{"op": "rename", "from": req.From, "to": req.To})
	s.invalidateCacheDomains(tagMutationDomains...)
	WriteJSON(w, http.StatusOK, apitypes.TagMutateResponse{Affected: aff, ChangeID: chgID})
}

func (s *Server) handleMergeTags(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.MergeTagsRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	aff, chgID, ids, err := st.MergeTags(r.Context(), req.Sources, req.Target, "user")
	if err != nil {
		WriteError(w, err)
		return
	}
	s.syncIndexAssets(r.Context(), st, ids)
	s.publishEvent(r.Context(), domain.EventCreatorTags, map[string]any{"op": "merge", "target": req.Target})
	s.invalidateCacheDomains(tagMutationDomains...)
	WriteJSON(w, http.StatusOK, apitypes.TagMutateResponse{Affected: aff, ChangeID: chgID})
}

func (s *Server) handlePatchTagMeta(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.PatchTagMetaRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	m, err := st.UpsertTagMeta(r.Context(), r.PathValue("key"), req.GroupID, req.Color, req.Pinned)
	if err != nil {
		WriteError(w, err)
		return
	}
	s.invalidateCacheDomains(cacheDomainTags)
	WriteJSON(w, http.StatusOK, apitypes.TagMetaDTO{TagKey: m.TagKey, GroupID: m.GroupID, Color: m.Color, Pinned: m.Pinned, UpdatedAt: m.UpdatedAt})
}

func (s *Server) handleDeleteTag(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	key := r.PathValue("key")
	aff, chgID, ids, err := st.DeleteTag(r.Context(), key, "user")
	if err != nil {
		WriteError(w, err)
		return
	}
	s.syncIndexAssets(r.Context(), st, ids)
	s.invalidateCacheDomains(tagMutationDomains...)
	WriteJSON(w, http.StatusOK, map[string]any{"deleted": key, "affected": aff, "change_id": chgID})
}

func (s *Server) handleCreateTagGroup(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.CreateTagGroupRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	g, err := st.CreateTagGroup(r.Context(), req.Name, req.Color)
	if err != nil {
		WriteError(w, err)
		return
	}
	s.invalidateCacheDomains(cacheDomainTags)
	WriteJSON(w, http.StatusCreated, apitypes.TagGroupDTO{ID: g.ID, Name: g.Name, Color: g.Color, Position: g.Position, CreatedAt: g.CreatedAt})
}

func (s *Server) handleDeleteTagGroup(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	id := r.PathValue("id")
	if err := st.DeleteTagGroup(r.Context(), id); err != nil {
		WriteError(w, err)
		return
	}
	s.invalidateCacheDomains(cacheDomainTags)
	WriteJSON(w, http.StatusOK, map[string]string{"deleted": id})
}

// --- M19 Lane C: AI auto-classify & semantic group management ---------------------

// ApplyTagClassifyRequest carries the user-selected subset of a classify proposal.
// It is intentionally stateless: the client echoes back exactly what it showed, so
// no server-side proposal cache can go stale between preview and apply.
type ApplyTagClassifyRequest struct {
	Groups []struct {
		Name    string   `json:"name"`
		Color   string   `json:"color,omitempty"`
		TagKeys []string `json:"tag_keys"`
	} `json:"groups,omitempty"`
	Merges []struct {
		Sources []string `json:"sources"`
		Target  string   `json:"target"`
	} `json:"merges,omitempty"`
	AssetTags []struct {
		AssetID string   `json:"asset_id"`
		Tags    []string `json:"tags"`
	} `json:"asset_tags,omitempty"`
	Actor string `json:"actor,omitempty"`
}

type ApplyTagClassifyGroupResult struct {
	GroupID string `json:"group_id"`
	Name    string `json:"name"`
	Color   string `json:"color"`
	Created bool   `json:"created"`
	Tags    int    `json:"tags"`
}

type ApplyTagClassifyMergeResult struct {
	Target   string   `json:"target"`
	Sources  []string `json:"sources"`
	Affected int      `json:"affected"`
	ChangeID string   `json:"change_id,omitempty"`
}

type ApplyTagClassifyResponse struct {
	Applied struct {
		Groups       int `json:"groups"`
		GroupTags    int `json:"group_tags"`
		Merges       int `json:"merges"`
		AssetTags    int `json:"asset_tags"`
		TaggedAssets int `json:"tagged_assets"`
	} `json:"applied"`
	Groups    []ApplyTagClassifyGroupResult `json:"groups"`
	Merges    []ApplyTagClassifyMergeResult `json:"merges"`
	ChangeID  string                        `json:"change_id,omitempty"`
	ChangeIDs []string                      `json:"change_ids"`
	Warnings  []string                      `json:"warnings"`
}

var hexColorRe = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)

// handleAutoClassifyTags inspects the live tag graph and returns a bilingual,
// deterministic proposal set (groups / merges / asset tags). It never fails on
// provider errors: the engine silently falls back to offline heuristics.
func (s *Server) handleAutoClassifyTags(w http.ResponseWriter, r *http.Request) {
	if s.skills == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "tag classification unavailable", nil)
		return
	}
	var req struct {
		Locale        string `json:"locale,omitempty"`
		ProviderID    string `json:"provider_id,omitempty"`
		Model         string `json:"model,omitempty"`
		MaxUntagged   int    `json:"max_untagged,omitempty"`
		IncludeTagged bool   `json:"include_tagged,omitempty"`
		SkipLLM       bool   `json:"skip_llm,omitempty"`
	}
	if r.ContentLength > 0 && !decodeOrErr(w, r, &req) {
		return
	}
	if strings.TrimSpace(req.Locale) == "" {
		req.Locale = r.URL.Query().Get("locale")
	}
	started := time.Now()
	res, err := s.skills.ClassifyTags(r.Context(), skills.TagClassifyRequest{
		Locale: req.Locale, ProviderID: req.ProviderID, Model: req.Model, MaxUntagged: req.MaxUntagged,
		IncludeTagged: req.IncludeTagged, SkipLLM: req.SkipLLM,
	})
	if err != nil {
		WriteError(w, err)
		return
	}
	s.recordTelemetry(r.Context(), "tags", "auto_classify", res.Summary.Mode, time.Since(started))
	WriteJSON(w, http.StatusOK, res)
}

const maxApplyClassifyGroups = 24

// handleApplyTagClassify applies the user-approved subset: merges first (so group
// membership is remapped through the merge graph), then groups + tag meta, then
// per-asset tag additions. Every undoable mutation records its own change log
// entry; ChangeIDs lists them all and ChangeID is the primary one for the undo banner.
func (s *Server) handleApplyTagClassify(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req ApplyTagClassifyRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	if len(req.Groups) == 0 && len(req.Merges) == 0 && len(req.AssetTags) == 0 {
		writeErrorCode(w, domain.ErrInvalidArgument, "select at least one proposal to apply", nil)
		return
	}
	if len(req.Groups) > maxApplyClassifyGroups || len(req.Merges) > maxApplyClassifyGroups || len(req.AssetTags) > 200 {
		writeErrorCode(w, domain.ErrInvalidArgument, "too many proposals in one request", nil)
		return
	}
	actor := strings.TrimSpace(req.Actor)
	if actor == "" {
		actor = "user"
	}
	ctx := r.Context()
	batch := tagClassification{
		req:           req,
		resp:          ApplyTagClassifyResponse{ChangeIDs: []string{}, Warnings: []string{}},
		changedAssets: map[string]bool{}, remap: map[string]string{},
	}
	batch.merge(ctx, st, actor)
	batch.assignGroups(ctx, st)
	batch.tagAssets(ctx, st)
	resp := batch.resp
	ids := make([]string, 0, len(batch.changedAssets))
	for id := range batch.changedAssets {
		ids = append(ids, id)
	}
	sort.Strings(ids)
	s.syncIndexAssets(ctx, st, ids)
	if len(ids) > 0 || len(resp.Groups) > 0 {
		s.publishEvent(ctx, domain.EventCreatorTags, map[string]any{
			"op": "auto_classify", "groups": resp.Applied.Groups, "merges": resp.Applied.Merges, "tagged_assets": resp.Applied.TaggedAssets,
		})
	}
	if n := len(resp.ChangeIDs); n > 0 {
		resp.ChangeID = resp.ChangeIDs[n-1]
	}
	if resp.ChangeID != "" {
		s.recordTelemetry(ctx, "tags", "apply_classify", "ok", 0)
	}
	s.invalidateCacheDomains(tagMutationDomains...)
	WriteJSON(w, http.StatusOK, resp)
}

// One batch is confined to a request. Only applied merges affect later group
// membership. Preserve change order so the UI can undo the last change first.
type tagClassification struct {
	req           ApplyTagClassifyRequest
	resp          ApplyTagClassifyResponse
	changedAssets map[string]bool
	remap         map[string]string
}

func (batch *tagClassification) merge(ctx context.Context, st *store.Store, actor string) {
	resp := &batch.resp
	for _, m := range batch.req.Merges {
		if len(m.Sources) == 0 || strings.TrimSpace(m.Target) == "" {
			resp.Warnings = append(resp.Warnings, "skipped a merge with missing sources or target")
			continue
		}
		aff, chgID, ids, err := st.MergeTags(ctx, m.Sources, m.Target, actor)
		if err != nil {
			resp.Warnings = append(resp.Warnings, fmt.Sprintf("merge into #%s skipped: %v", m.Target, err))
			continue
		}
		for _, src := range m.Sources {
			if t, perr := domain.ParseTag(src); perr == nil && t.Key() != strings.TrimSpace(m.Target) {
				batch.remap[t.Key()] = strings.TrimSpace(m.Target)
			}
		}
		for _, id := range ids {
			batch.changedAssets[id] = true
		}
		if chgID != "" {
			resp.ChangeIDs = append(resp.ChangeIDs, chgID)
		}
		resp.Applied.Merges++
		resp.Merges = append(resp.Merges, ApplyTagClassifyMergeResult{Target: m.Target, Sources: m.Sources, Affected: aff, ChangeID: chgID})
	}
}

func (batch *tagClassification) assignGroups(ctx context.Context, st *store.Store) {
	resp := &batch.resp
	existingGroups, _ := st.ListTagGroups(ctx)
	for _, g := range batch.req.Groups {
		name := strings.TrimSpace(g.Name)
		if name == "" {
			resp.Warnings = append(resp.Warnings, "skipped a group without a name")
			continue
		}
		color := strings.TrimSpace(g.Color)
		if !hexColorRe.MatchString(color) {
			color = "#6B7280"
		}
		keys := make([]string, 0, len(g.TagKeys))
		for _, raw := range g.TagKeys {
			t, err := domain.ParseTag(raw)
			if err != nil {
				continue
			}
			k := t.Key()
			if tgt, ok := batch.remap[k]; ok {
				k = tgt
			}
			keys = append(keys, k)
		}
		sort.Strings(keys)
		keys = dedupeSorted(keys)
		if len(keys) == 0 {
			resp.Warnings = append(resp.Warnings, fmt.Sprintf("skipped group %q with no valid tags", name))
			continue
		}
		var groupID string
		created := false
		for _, eg := range existingGroups {
			if strings.EqualFold(strings.TrimSpace(eg.Name), name) {
				groupID, color = eg.ID, eg.Color
				break
			}
		}
		if groupID == "" {
			ng, err := st.CreateTagGroup(ctx, name, color)
			if err != nil {
				resp.Warnings = append(resp.Warnings, fmt.Sprintf("group %q not created: %v", name, err))
				continue
			}
			groupID, color, created = ng.ID, ng.Color, true
			existingGroups = append(existingGroups, ng)
		}
		applied := 0
		for _, k := range keys {
			if _, err := st.UpsertTagMeta(ctx, k, &groupID, &color, nil); err != nil {
				resp.Warnings = append(resp.Warnings, fmt.Sprintf("#%s not assigned to %q: %v", k, name, err))
				continue
			}
			applied++
		}
		resp.Applied.Groups++
		resp.Applied.GroupTags += applied
		resp.Groups = append(resp.Groups, ApplyTagClassifyGroupResult{GroupID: groupID, Name: name, Color: color, Created: created, Tags: applied})
	}
}

// Identical tag sets share a single change log entry in first-seen order.
func (batch *tagClassification) tagAssets(ctx context.Context, st *store.Store) {
	resp := &batch.resp
	buckets := map[string]struct {
		tags  []domain.AssetTag
		added []string
	}{}
	bucketOrder := []string{}
	for _, at := range batch.req.AssetTags {
		assetID := strings.TrimSpace(at.AssetID)
		if assetID == "" {
			continue
		}
		var tags []domain.AssetTag
		for _, raw := range at.Tags {
			t, err := domain.ParseTag(raw)
			if err != nil {
				continue
			}
			tags = append(tags, t)
		}
		tags, err := validateTagSet(tags)
		if err != nil || len(tags) == 0 {
			resp.Warnings = append(resp.Warnings, fmt.Sprintf("asset %s skipped: no valid tags", assetID))
			continue
		}
		var kb strings.Builder
		for _, t := range tags {
			kb.WriteString(t.Key())
			kb.WriteByte('\x00')
		}
		key := kb.String()
		b, exists := buckets[key]
		if !exists {
			bucketOrder = append(bucketOrder, key)
			b.tags = tags
		}
		b.added = append(b.added, assetID)
		buckets[key] = b
	}
	for _, key := range bucketOrder {
		b := buckets[key]
		labels := make([]string, 0, len(b.tags))
		for _, t := range b.tags {
			labels = append(labels, "#"+t.Key())
		}
		// Actor "skill:auto-tagger" keeps AI-assisted rows distinguishable in the change log.
		res, err := st.BatchMutateAssets(ctx, store.BatchMutationSpec{
			Actor: "skill:auto-tagger", Summary: fmt.Sprintf("Auto-tagged %d assets with %s", len(b.added), strings.Join(labels, ", ")),
			AssetIDs: b.added, AddTags: b.tags,
		})
		if err != nil {
			resp.Warnings = append(resp.Warnings, fmt.Sprintf("tagging %d assets with %s skipped: %v", len(b.added), strings.Join(labels, " "), err))
			continue
		}
		if res.ChangeID != "" {
			resp.ChangeIDs = append(resp.ChangeIDs, res.ChangeID)
		}
		for _, id := range res.UpdatedIDs {
			batch.changedAssets[id] = true
			resp.Applied.TaggedAssets++
			resp.Applied.AssetTags += len(b.tags)
		}
	}
}

func dedupeSorted(keys []string) []string {
	out := keys[:0]
	for i, k := range keys {
		if i == 0 || keys[i-1] != k {
			out = append(out, k)
		}
	}
	return out
}

func validateTagSet(tags []domain.AssetTag) ([]domain.AssetTag, error) {
	seen := map[string]bool{}
	out := make([]domain.AssetTag, 0, len(tags))
	for _, t := range tags {
		if seen[t.Key()] {
			continue
		}
		seen[t.Key()] = true
		out = append(out, t)
	}
	return out, nil
}
