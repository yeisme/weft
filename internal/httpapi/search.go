package httpapi

import (
	"context"
	"errors"
	"net/http"
	"regexp"
	"sort"
	"strconv"
	"strings"

	"github.com/yeisme/weft/internal/domain"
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

type scoredHit struct {
	score int
	hit   apitypes.SearchHitDTO
}

type searchGroups struct {
	assetHits, taskHits, topicHits, projectHits, prototypeHits, digestHits, tagHits []scoredHit
	assetTotal                                                                      int
}

func searchScore(base int, terms []string, title string) int {
	if hasAnyTitleMatch(terms, title) {
		return base + 40
	}
	return base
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

	if err := ctx.Err(); err != nil {
		return apitypes.UnifiedSearchResponse{}, err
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

	var groups searchGroups
	if idx != nil {
		groups.assetHits, groups.assetTotal = indexedAssetHits(idx, terms, index.SearchRequest{
			Query: query, Stage: stage, MediaKind: mediaKind, SourceType: source,
			Tag: tagFilter, Color: color, RatingMin: minRating,
			Sort: "newest", Limit: limit, IncludeRestricted: true, IncludeUserPrivate: true,
		})
	}
	// Scope selects the returned hits. Counts still cover every eligible group,
	// and an unavailable secondary source must not discard the other groups.
	readErrors := make(map[string]error)
	if !assetOnlyFilters {
		if stage == "" {
			groups.taskHits, readErrors["tasks"] = taskSearchHits(ctx, st, terms, tagFilter)
			groups.topicHits, readErrors["topics"] = topicSearchHits(ctx, st, terms, tagFilter)
		}
		groups.projectHits, readErrors["projects"] = projectSearchHits(ctx, st, terms, tagFilter, stage)
		if stage == "" {
			groups.prototypeHits, readErrors["prototypes"] = prototypeSearchHits(ctx, st, terms, tagFilter)
			if tagFilter == "" {
				groups.digestHits, readErrors["digests"] = digestSearchHits(ctx, st, terms)
			}
			if idx != nil {
				groups.tagHits, readErrors["tags"] = tagSearchHits(ctx, st, idx, terms, tagFilter)
			}
		}
	}
	if err := ctx.Err(); err != nil {
		return apitypes.UnifiedSearchResponse{}, err
	}
	page := groups.response(query, scope, limit)
	// An empty combined page is only conclusive when all eligible reads succeeded.
	// For a selected source its own read must succeed, even for a partial page.
	if scope == "all" && page.Total == 0 {
		readErrors[scope] = errors.Join(readErrors["tasks"], readErrors["topics"], readErrors["projects"],
			readErrors["prototypes"], readErrors["digests"], readErrors["tags"])
	}
	if err := readErrors[scope]; err != nil {
		return apitypes.UnifiedSearchResponse{}, domain.WrapError(domain.ErrInternal, "could not read search results", err).WithRetryable(true)
	}
	return page, nil
}

func (g searchGroups) response(query, scope string, limit int) apitypes.UnifiedSearchResponse {
	counts := apitypes.SearchCountsDTO{
		Assets: g.assetTotal, Tasks: len(g.taskHits), Topics: len(g.topicHits), Projects: len(g.projectHits),
		Prototypes: len(g.prototypeHits), Digests: len(g.digestHits), Tags: len(g.tagHits),
	}
	var combined []scoredHit
	var total int
	switch scope {
	case "assets":
		combined, total = g.assetHits, counts.Assets
	case "tasks":
		combined, total = g.taskHits, counts.Tasks
	case "topics":
		combined, total = g.topicHits, counts.Topics
	case "projects":
		combined, total = g.projectHits, counts.Projects
	case "prototypes":
		combined, total = g.prototypeHits, counts.Prototypes
	case "digests":
		combined, total = g.digestHits, counts.Digests
	case "tags":
		combined, total = g.tagHits, counts.Tags
	default:
		combined = make([]scoredHit, 0, len(g.assetHits)+len(g.taskHits)+len(g.topicHits)+len(g.projectHits)+len(g.prototypeHits)+len(g.digestHits)+len(g.tagHits))
		combined = append(combined, g.assetHits...)
		combined = append(combined, g.prototypeHits...)
		combined = append(combined, g.topicHits...)
		combined = append(combined, g.projectHits...)
		combined = append(combined, g.taskHits...)
		combined = append(combined, g.digestHits...)
		combined = append(combined, g.tagHits...)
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
	}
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
