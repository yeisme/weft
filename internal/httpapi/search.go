package httpapi

import (
	"context"
	"fmt"
	"net/http"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/cas"
	"github.com/yeisme/weft/internal/vault/index"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/internal/webpage"
	"github.com/yeisme/weft/pkg/apitypes"
)

// UnifiedSearchOptions parameterizes cross-entity search for both HTTP and CLI callers.
type UnifiedSearchOptions struct {
	Query     string
	Scope     string
	Stage     string
	MediaKind string
	Source    string
	MinRating int
	Color     string
	Tag       string
	Limit     int
}

func (s *Server) handleUnifiedSearch(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	q := r.URL.Query()
	mediaKind := strings.TrimSpace(q.Get("media_kind"))
	if mediaKind == "" {
		mediaKind = strings.TrimSpace(q.Get("type"))
	}
	minRating, _ := strconv.Atoi(strings.TrimSpace(q.Get("min_rating")))
	if minRating == 0 {
		minRating, _ = strconv.Atoi(strings.TrimSpace(q.Get("rating_min")))
	}
	limit, _ := strconv.Atoi(strings.TrimSpace(q.Get("limit")))
	resp, err := ExecuteUnifiedSearch(r.Context(), st, s.index, UnifiedSearchOptions{
		Query:     q.Get("q"),
		Scope:     q.Get("scope"),
		Stage:     q.Get("stage"),
		MediaKind: mediaKind,
		Source:    q.Get("source"),
		MinRating: minRating,
		Color:     q.Get("color"),
		Tag:       q.Get("tag"),
		Limit:     limit,
	})
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, resp)
}

// ExecuteUnifiedSearch evaluates cross-entity search across assets, tasks, topics,
// projects, research digests, and tags for HTTP API and offline CLI parity.
func ExecuteUnifiedSearch(ctx context.Context, st *store.Store, idx *index.Engine, opts UnifiedSearchOptions) (apitypes.UnifiedSearchResponse, error) {
	query := strings.TrimSpace(opts.Query)
	scope := strings.ToLower(strings.TrimSpace(opts.Scope))
	switch scope {
	case "", "all", "assets", "tasks", "topics", "projects", "prototypes", "digests", "tags":
		if scope == "" {
			scope = "all"
		}
	default:
		return apitypes.UnifiedSearchResponse{}, domain.NewError(domain.ErrInvalidArgument, "scope must be one of all, assets, tasks, topics, projects, prototypes, digests, tags")
	}

	stage := strings.TrimSpace(opts.Stage)
	mediaKind := strings.TrimSpace(opts.MediaKind)
	source := strings.TrimSpace(opts.Source)
	minRating := opts.MinRating
	color := strings.TrimSpace(opts.Color)
	tagFilter := strings.TrimSpace(opts.Tag)
	limit := opts.Limit
	if limit <= 0 {
		limit = 40
	}
	if limit > 200 {
		limit = 200
	}

	terms := splitSearchTerms(query)
	assetOnlyFilters := mediaKind != "" || source != "" || minRating > 0 || color != ""

	type scoredHit struct {
		score int
		hit   apitypes.SearchHitDTO
	}
	var (
		assetHits     []scoredHit
		taskHits      []scoredHit
		topicHits     []scoredHit
		projectHits   []scoredHit
		prototypeHits []scoredHit
		digestHits    []scoredHit
		tagHits       []scoredHit
	)
	var counts apitypes.SearchCountsDTO

	// 1. Assets (via RAM bitset index)
	if idx != nil {
		res := idx.Search(index.SearchRequest{
			Query: query, Stage: stage, MediaKind: mediaKind, SourceType: source,
			Tag: tagFilter, Color: color, RatingMin: minRating,
			Sort: "newest", Limit: limit, IncludeRestricted: true, IncludeUserPrivate: true,
		})
		counts.Assets = res.Total
		for _, a := range res.Items {
			title := SanitizeString(a.Title)
			body := firstNonEmptyStr(SanitizeString(a.Summary), SanitizeString(a.Note), SanitizeString(a.Excerpt))
			matched := collectMatchedTerms(terms, title+" "+body+" "+joinAssetTags(a.Tags))
			if len(matched) == 0 && len(terms) > 0 {
				matched = append([]string{}, terms...)
			}
			meta := map[string]any{
				"stage":       string(a.Stage),
				"rating":      a.Rating,
				"source_type": string(a.SourceType),
				"tags":        assetTagStrings(a.Tags),
			}
			if a.Blob != nil {
				meta["media_kind"] = a.Blob.MediaKind
				meta["mime"] = a.Blob.MIME
				if cas.HasPicture(a.Blob) {
					meta["thumb_url"] = store.DerivedURL(a.ID, "preview1024")
				}
			}
			score := 100
			if hasAnyTitleMatch(terms, title) {
				score += 40
			}
			assetHits = append(assetHits, scoredHit{
				score: score,
				hit: apitypes.SearchHitDTO{
					EntityKind:   "asset",
					ID:           a.ID,
					Title:        title,
					Snippet:      makeSearchSnippet(body, terms, 160),
					MatchedTerms: matched,
					Meta:         meta,
					Route:        "/library?asset=" + url.QueryEscape(a.ID),
				},
			})
		}
	}

	// 2. Tasks
	if !assetOnlyFilters && stage == "" {
		if tasks, err := st.ListTasks(ctx, store.TaskFilter{Tag: tagFilter}); err == nil {
			for _, tsk := range tasks {
				title := SanitizeString(tsk.Title)
				haystack := title + " " + tsk.DescriptionMD + " " + strings.Join(tsk.Tags, " ") + " " + string(tsk.Status) + " " + string(tsk.Priority)
				matched, ok := matchTermsAll(terms, haystack)
				if !ok {
					continue
				}
				counts.Tasks++
				score := 90
				if hasAnyTitleMatch(terms, title) {
					score += 40
				}
				taskHits = append(taskHits, scoredHit{
					score: score,
					hit: apitypes.SearchHitDTO{
						EntityKind:   "task",
						ID:           tsk.ID,
						Title:        title,
						Snippet:      makeSearchSnippet(tsk.DescriptionMD, terms, 160),
						MatchedTerms: matched,
						Meta: map[string]any{
							"status":        string(tsk.Status),
							"priority":      string(tsk.Priority),
							"assignee_kind": string(tsk.AssigneeKind),
							"topic_id":      tsk.TopicID,
							"tags":          nonNilStrs(tsk.Tags),
						},
						Route: "/tasks?task=" + url.QueryEscape(tsk.ID),
					},
				})
			}
		}
	}

	// 3. Topics
	if !assetOnlyFilters && stage == "" {
		if topics, err := st.ListTopics(ctx, ""); err == nil {
			for _, tp := range topics {
				if tagFilter != "" && !sliceHasTag(tp.Tags, tagFilter) {
					continue
				}
				var modText strings.Builder
				for _, m := range tp.Modules {
					modText.WriteString(" " + m.Name + " " + m.Summary)
				}
				title := SanitizeString(tp.Name)
				haystack := title + " " + tp.Slug + " " + tp.Description + " " + strings.Join(tp.Tags, " ") + modText.String()
				matched, ok := matchTermsAll(terms, haystack)
				if !ok {
					continue
				}
				counts.Topics++
				score := 95
				if hasAnyTitleMatch(terms, title) {
					score += 40
				}
				meta := map[string]any{
					"slug":             tp.Slug,
					"status":           string(tp.Status),
					"color":            tp.Color,
					"module_count":     len(tp.Modules),
					"open_task_count":  tp.OpenTaskCount,
					"total_task_count": tp.TotalTaskCount,
					"tags":             nonNilStrs(tp.Tags),
				}
				if tp.CoverAssetID != "" {
					meta["cover_url"] = store.DerivedURL(tp.CoverAssetID, "preview1024")
				}
				topicHits = append(topicHits, scoredHit{
					score: score,
					hit: apitypes.SearchHitDTO{
						EntityKind:   "topic",
						ID:           tp.ID,
						Title:        title,
						Snippet:      makeSearchSnippet(tp.Description, terms, 160),
						MatchedTerms: matched,
						Meta:         meta,
						Route:        "/topics?topic=" + url.QueryEscape(tp.ID),
					},
				})
			}
		}
	}

	// 4. Projects
	if !assetOnlyFilters {
		if projects, err := st.ListProjects(ctx, domain.ProjectStage(stage)); err == nil {
			for _, p := range projects {
				if tagFilter != "" && !sliceHasTag(p.Tags, tagFilter) {
					continue
				}
				title := SanitizeString(p.Title)
				haystack := title + " " + p.Slug + " " + p.Summary + " " + p.MarkdownDoc + " " + strings.Join(p.Tags, " ")
				matched, ok := matchTermsAll(terms, haystack)
				if !ok {
					continue
				}
				counts.Projects++
				score := 92
				if hasAnyTitleMatch(terms, title) {
					score += 40
				}
				projectHits = append(projectHits, scoredHit{
					score: score,
					hit: apitypes.SearchHitDTO{
						EntityKind:   "project",
						ID:           p.ID,
						Title:        title,
						Snippet:      makeSearchSnippet(firstNonEmptyStr(p.Summary, p.MarkdownDoc), terms, 160),
						MatchedTerms: matched,
						Meta: map[string]any{
							"slug":         p.Slug,
							"stage":        string(p.Stage),
							"license_tier": string(p.LicenseTier),
							"tags":         nonNilStrs(p.Tags),
						},
						Route: "/build?project=" + url.QueryEscape(p.ID),
					},
				})
			}
		}
	}

	// 4b. Prototypes
	if !assetOnlyFilters && stage == "" {
		if protos, err := st.ListPrototypes(ctx, store.PrototypeFilter{Tag: tagFilter}); err == nil {
			for _, pr := range protos {
				title := SanitizeString(pr.Title)
				var scText strings.Builder
				for _, sc := range pr.Screens {
					scText.WriteString(" " + sc.Title + " " + sc.Slug)
				}
				haystack := title + " " + pr.Slug + " " + pr.Summary + " " + string(pr.ArtifactKind) + " " + strings.Join(pr.Tags, " ") + scText.String()
				matched, ok := matchTermsAll(terms, haystack)
				if !ok {
					continue
				}
				counts.Prototypes++
				score := 93
				if hasAnyTitleMatch(terms, title) {
					score += 40
				}
				prototypeHits = append(prototypeHits, scoredHit{
					score: score,
					hit: apitypes.SearchHitDTO{
						EntityKind:   "prototype",
						ID:           pr.ID,
						Title:        title,
						Snippet:      makeSearchSnippet(firstNonEmptyStr(pr.Summary, fmt.Sprintf("%s · %d screens", pr.ArtifactKind, len(pr.Screens))), terms, 160),
						MatchedTerms: matched,
						Meta: map[string]any{
							"slug":          pr.Slug,
							"artifact_kind": string(pr.ArtifactKind),
							"device_type":   string(pr.DeviceType),
							"screen_count":  len(pr.Screens),
							"project_id":    pr.ProjectID,
							"tags":          nonNilStrs(pr.Tags),
						},
						Route: "/prototypes/" + url.PathEscape(pr.ID),
					},
				})
			}
		}
	}

	// 5. Research Digests
	if !assetOnlyFilters && stage == "" && tagFilter == "" {
		if digests, _, err := st.ListResearchDigests(ctx, store.ResearchDigestFilter{Limit: 200}); err == nil {
			for _, d := range digests {
				var srcText strings.Builder
				for _, src := range d.Sources {
					srcText.WriteString(" " + src.Title + " " + src.Excerpt + " " + src.URL)
				}
				title := SanitizeString(d.Title)
				haystack := title + " " + d.SummaryMD + " " + strings.Join(d.DiffHighlights, " ") + srcText.String()
				matched, ok := matchTermsAll(terms, haystack)
				if !ok {
					continue
				}
				counts.Digests++
				score := 88
				if hasAnyTitleMatch(terms, title) {
					score += 40
				}
				route := "/topics?topic=" + url.QueryEscape(d.TargetID) + "&digest=" + url.QueryEscape(d.ID)
				if d.TargetKind == "asset" {
					route = "/library?asset=" + url.QueryEscape(d.TargetID) + "&digest=" + url.QueryEscape(d.ID)
				}
				digestHits = append(digestHits, scoredHit{
					score: score,
					hit: apitypes.SearchHitDTO{
						EntityKind:   "digest",
						ID:           d.ID,
						Title:        title,
						Snippet:      makeSearchSnippet(firstNonEmptyStr(strings.Join(d.DiffHighlights, " · "), d.SummaryMD), terms, 160),
						MatchedTerms: matched,
						Meta: map[string]any{
							"watch_id":           d.WatchID,
							"target_kind":        d.TargetKind,
							"target_id":          d.TargetID,
							"provider_mode":      d.ProviderMode,
							"unread":             d.ReadAt == "",
							"attached_asset_ids": nonNilStrs(d.AttachedAssetIDs),
						},
						Route: route,
					},
				})
			}
		}
	}

	// 5b. Reports of research from links, found in the same scope.
	if !assetOnlyFilters && stage == "" && tagFilter == "" {
		for _, hit := range researchReportHits(ctx, st, terms) {
			counts.Digests++
			score := 88
			if hasAnyTitleMatch(terms, hit.Title) {
				score += 40
			}
			digestHits = append(digestHits, scoredHit{score: score, hit: hit})
		}
	}

	// 6. Tags
	if !assetOnlyFilters && stage == "" && idx != nil {
		tagCounts, _ := idx.TagCounts()
		metaMap, _ := st.TagMetaMap(ctx)
		keys := make([]string, 0, len(tagCounts))
		for k := range tagCounts {
			keys = append(keys, k)
		}
		sort.Strings(keys)
		for _, k := range keys {
			if tagFilter != "" && !strings.EqualFold(k, tagFilter) && !strings.EqualFold(strings.TrimPrefix(k, "tag:"), strings.TrimPrefix(tagFilter, "tag:")) {
				continue
			}
			val := strings.TrimPrefix(k, "tag:")
			matched, ok := matchTermsAll(terms, k+" "+val)
			if !ok {
				continue
			}
			counts.Tags++
			m := metaMap[k]
			tagHits = append(tagHits, scoredHit{
				score: 85 + min(tagCounts[k], 25),
				hit: apitypes.SearchHitDTO{
					EntityKind:   "tag",
					ID:           k,
					Title:        "#" + val,
					Snippet:      fmt.Sprintf("%d assets tagged with %s", tagCounts[k], k),
					MatchedTerms: matched,
					Meta: map[string]any{
						"key":    k,
						"count":  tagCounts[k],
						"color":  m.Color,
						"pinned": m.Pinned,
					},
					Route: "/tags?tag=" + url.QueryEscape(k),
				},
			})
		}
	}

	var combined []scoredHit
	var total int
	switch scope {
	case "assets":
		combined, total = assetHits, counts.Assets
	case "tasks":
		combined, total = taskHits, counts.Tasks
	case "topics":
		combined, total = topicHits, counts.Topics
	case "projects":
		combined, total = projectHits, counts.Projects
	case "prototypes":
		combined, total = prototypeHits, counts.Prototypes
	case "digests":
		combined, total = digestHits, counts.Digests
	case "tags":
		combined, total = tagHits, counts.Tags
	default:
		combined = make([]scoredHit, 0, len(assetHits)+len(taskHits)+len(topicHits)+len(projectHits)+len(prototypeHits)+len(digestHits)+len(tagHits))
		combined = append(combined, assetHits...)
		combined = append(combined, prototypeHits...)
		combined = append(combined, topicHits...)
		combined = append(combined, projectHits...)
		combined = append(combined, taskHits...)
		combined = append(combined, digestHits...)
		combined = append(combined, tagHits...)
		total = counts.Assets + counts.Tasks + counts.Topics + counts.Projects + counts.Prototypes + counts.Digests + counts.Tags
	}

	sort.SliceStable(combined, func(i, j int) bool {
		if combined[i].score != combined[j].score {
			return combined[i].score > combined[j].score
		}
		return combined[i].hit.Title < combined[j].hit.Title
	})
	if len(combined) > limit {
		combined = combined[:limit]
	}
	hits := make([]apitypes.SearchHitDTO, len(combined))
	for i, sh := range combined {
		if sh.hit.MatchedTerms == nil {
			sh.hit.MatchedTerms = []string{}
		}
		if sh.hit.Meta == nil {
			sh.hit.Meta = map[string]any{}
		}
		hits[i] = sh.hit
	}

	return apitypes.UnifiedSearchResponse{
		Query:  query,
		Scope:  scope,
		Total:  total,
		Counts: counts,
		Hits:   hits,
	}, nil
}

func splitSearchTerms(q string) []string {
	fields := strings.Fields(strings.TrimSpace(q))
	out := make([]string, 0, len(fields))
	seen := map[string]bool{}
	for _, f := range fields {
		low := strings.ToLower(strings.TrimPrefix(f, "#"))
		if low == "" || seen[low] {
			continue
		}
		seen[low] = true
		out = append(out, f)
	}
	return out
}

func matchTermsAll(terms []string, haystack string) ([]string, bool) {
	if len(terms) == 0 {
		return []string{}, true
	}
	low := strings.ToLower(haystack)
	matched := make([]string, 0, len(terms))
	for _, t := range terms {
		needle := strings.ToLower(strings.TrimPrefix(t, "#"))
		if needle == "" {
			continue
		}
		if !strings.Contains(low, needle) {
			return nil, false
		}
		matched = append(matched, t)
	}
	return matched, true
}

func collectMatchedTerms(terms []string, haystack string) []string {
	low := strings.ToLower(haystack)
	out := make([]string, 0, len(terms))
	for _, t := range terms {
		needle := strings.ToLower(strings.TrimPrefix(t, "#"))
		if needle != "" && strings.Contains(low, needle) {
			out = append(out, t)
		}
	}
	return out
}

func hasAnyTitleMatch(terms []string, title string) bool {
	if len(terms) == 0 {
		return false
	}
	low := strings.ToLower(title)
	for _, t := range terms {
		needle := strings.ToLower(strings.TrimPrefix(t, "#"))
		if needle != "" && strings.Contains(low, needle) {
			return true
		}
	}
	return false
}

var (
	bareRefs  = regexp.MustCompile(`weft://[a-z]+/[\w-]+`)
	docLinks  = regexp.MustCompile(`!?\[\[(?:[^\]|]*\|)?([^\]|]*)\]\]`)
	tickBoxes = regexp.MustCompile(`(?m)^([ \t]*[-*+][ \t]+)\[[ xX]\][ \t]+`)
)

// readableWords is Markdown the way somebody reads it: names without the addresses behind them, and no marks.
func readableWords(markdown string) string {
	named := docLinks.ReplaceAllString(strings.ReplaceAll(tickBoxes.ReplaceAllString(markdown, "$1"), "@[", "["), "$1")
	return bareRefs.ReplaceAllString(webpage.PlainText(named), "")
}

// makeSearchSnippet cuts the words around the first hit. It cuts what is read, so that no half of an address is left over.
func makeSearchSnippet(text string, terms []string, maxRunes int) string {
	clean := strings.Join(strings.Fields(readableWords(text)), " ")
	if clean == "" {
		return ""
	}
	runes := []rune(clean)
	if len(runes) <= maxRunes {
		return clean
	}
	lowClean := strings.ToLower(clean)
	for _, t := range terms {
		needle := strings.ToLower(strings.TrimPrefix(t, "#"))
		if idx := strings.Index(lowClean, needle); idx >= 0 {
			runePos := len([]rune(clean[:idx]))
			start := max(0, runePos-40)
			end := min(len(runes), start+maxRunes)
			prefix, suffix := "", ""
			if start > 0 {
				prefix = "…"
			}
			if end < len(runes) {
				suffix = "…"
			}
			return prefix + string(runes[start:end]) + suffix
		}
	}
	return string(runes[:maxRunes]) + "…"
}

func sliceHasTag(tags []string, filter string) bool {
	want := strings.ToLower(strings.TrimPrefix(strings.TrimSpace(filter), "#"))
	want = strings.TrimPrefix(want, "tag:")
	for _, t := range tags {
		got := strings.ToLower(strings.TrimPrefix(strings.TrimSpace(t), "#"))
		got = strings.TrimPrefix(got, "tag:")
		if got == want {
			return true
		}
	}
	return false
}

func joinAssetTags(tags []domain.AssetTag) string {
	parts := make([]string, len(tags))
	for i, t := range tags {
		parts[i] = t.Key() + " " + t.Value
	}
	return strings.Join(parts, " ")
}

func assetTagStrings(tags []domain.AssetTag) []string {
	out := make([]string, len(tags))
	for i, t := range tags {
		out[i] = t.Key()
	}
	return out
}

func firstNonEmptyStr(vals ...string) string {
	for _, v := range vals {
		if s := strings.TrimSpace(v); s != "" {
			return s
		}
	}
	return ""
}
