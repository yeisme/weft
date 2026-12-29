package httpapi

import (
	"context"
	"fmt"
	"net/url"
	"sort"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/cas"
	"github.com/yeisme/weft/internal/vault/index"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

func indexedAssetHits(idx *index.Engine, terms []string, req index.SearchRequest) ([]scoredHit, int) {
	var assetHits []scoredHit
	res := idx.Search(req)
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
		score := searchScore(100, terms, title)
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
	return assetHits, res.Total
}

func taskSearchHits(ctx context.Context, st *store.Store, terms []string, tagFilter string) []scoredHit {
	var taskHits []scoredHit
	if tasks, err := st.ListTasks(ctx, store.TaskFilter{Tag: tagFilter}); err == nil {
		for _, tsk := range tasks {
			title := SanitizeString(tsk.Title)
			haystack := title + " " + tsk.DescriptionMD + " " + strings.Join(tsk.Tags, " ") + " " + string(tsk.Status) + " " + string(tsk.Priority)
			matched, ok := matchTermsAll(terms, haystack)
			if !ok {
				continue
			}

			score := searchScore(90, terms, title)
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
	return taskHits
}

func topicSearchHits(ctx context.Context, st *store.Store, terms []string, tagFilter string) []scoredHit {
	var topicHits []scoredHit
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

			score := searchScore(95, terms, title)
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
	return topicHits
}

func projectSearchHits(ctx context.Context, st *store.Store, terms []string, tagFilter, stage string) []scoredHit {
	var projectHits []scoredHit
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

			score := searchScore(92, terms, title)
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
	return projectHits
}

func prototypeSearchHits(ctx context.Context, st *store.Store, terms []string, tagFilter string) []scoredHit {
	var prototypeHits []scoredHit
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

			score := searchScore(93, terms, title)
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
	return prototypeHits
}

func digestSearchHits(ctx context.Context, st *store.Store, terms []string) []scoredHit {
	var digestHits []scoredHit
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

			score := searchScore(88, terms, title)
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
	for _, hit := range researchReportHits(ctx, st, terms) {

		score := searchScore(88, terms, hit.Title)
		digestHits = append(digestHits, scoredHit{score: score, hit: hit})
	}
	return digestHits
}

func tagSearchHits(ctx context.Context, st *store.Store, idx *index.Engine, terms []string, tagFilter string) []scoredHit {
	var tagHits []scoredHit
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
	return tagHits
}
