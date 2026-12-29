package playbook

import (
	"cmp"
	"context"
	"encoding/json"
	"fmt"
	"slices"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

// oftenTogether is how many tags the chart at the end of a gathered document shows.
const oftenTogether = 8

// SynthesizePlaybook lists the patterns and assets of a tag, or of a search, in one document.
func (s *Service) SynthesizePlaybook(ctx context.Context, req apitypes.SynthesizePlaybookRequest) (apitypes.SynthesizePlaybookResponse, error) {
	_ = s.EnsureDefaults(ctx)
	q := strings.TrimSpace(req.Query)
	if q == "" && strings.TrimSpace(req.Tag) != "" {
		q = "tag:" + s.store.ResolveTagAlias(ctx, req.Tag)
	}
	assets := s.gatherAssets(ctx, req.AssetIDs, q)
	patterns, _ := s.store.ListPatternCards(ctx, store.PlaybookFilter{Tag: req.Tag, Query: req.Query, IncludePrivate: true})
	tags := map[string]int{}
	assetIDs := make([]string, 0, len(assets))
	for _, a := range assets {
		assetIDs = append(assetIDs, a.ID)
		for _, tag := range a.Tags {
			tags[s.store.ResolveTagAlias(ctx, tag.Key())]++
		}
	}
	zh := strings.HasPrefix(strings.ToLower(req.Locale), "zh")
	title := strings.TrimSpace(req.Title)
	if title == "" {
		about := firstNonEmpty(req.Tag, req.Query)
		if _, value, spaced := strings.Cut(about, ":"); spaced && value != "" {
			about = value
		}
		title = gatheredTitle(about, zh)
	}
	doc := gatheredDoc(title, patterns, assets, tags, zh)

	var projID string
	if req.SaveAsBuild && !s.store.ReadOnly() {
		if proj, err := s.store.CreateProject(ctx, domain.CreatorProject{Title: title, Stage: domain.ProjectBuilding, MarkdownDoc: doc}, assetIDs); err == nil {
			projID = proj.ID
			if s.index != nil {
				s.index.SyncProjects(ctx, s.store)
			}
		}
	}
	return apitypes.SynthesizePlaybookResponse{Title: title, Markdown: doc, AssetCount: len(assets), PatternCount: len(patterns), ProjectID: projID}, nil
}

func gatheredTitle(about string, zh bool) string {
	switch {
	case zh && about == "":
		return "合集"
	case zh:
		return about + " 合集"
	case about == "":
		return "Gathered"
	default:
		return about + ", gathered"
	}
}

func gatheredDoc(title string, patterns []domain.PatternCard, assets []domain.Asset, tags map[string]int, zh bool) string {
	say := func(han, latin string) string {
		if zh {
			return han
		}
		return latin
	}
	var md strings.Builder
	md.WriteString("# " + title + "\n")
	if len(patterns)+len(assets) == 0 {
		md.WriteString("\n" + say("现在还没有相关的素材和模式卡。\n", "There are no assets or patterns for this yet.\n"))
		return md.String()
	}
	if len(patterns) > 0 {
		md.WriteString("\n## " + say("模式", "Patterns") + "\n")
		for _, p := range patterns {
			md.WriteString("\n### " + p.Title + "\n\n" + p.Summary + "\n")
			for i, step := range p.UserFlow {
				if i == 0 {
					md.WriteByte('\n')
				}
				md.WriteString(fmt.Sprintf("%d. %s\n", i+1, step))
			}
		}
	}
	if len(assets) > 0 {
		md.WriteString("\n## " + say("素材", "Assets") + "\n\n")
		for _, a := range assets {
			md.WriteString("- " + domain.FormatAssetRef(a.Title, a.ID))
			if about := oneLine(firstNonEmpty(a.Summary, a.Note), 120); about != "" {
				md.WriteString(say("：", ": ") + about)
			}
			md.WriteByte('\n')
		}
	}
	// With one or two tags there is nothing to compare.
	if len(tags) > 2 {
		type bar struct {
			Label string `json:"label"`
			Value int    `json:"value"`
		}
		bars := make([]bar, 0, len(tags))
		for tag, n := range tags {
			bars = append(bars, bar{tag, n})
		}
		slices.SortFunc(bars, func(a, b bar) int { return cmp.Or(cmp.Compare(b.Value, a.Value), cmp.Compare(a.Label, b.Label)) })
		chart, _ := json.Marshal(map[string]any{"kind": "bar-chart", "items": bars[:min(len(bars), oftenTogether)]})
		md.WriteString("\n## " + say("常一起出现的标签", "Tags that come with it") + "\n\n```weft-ui\n" + string(chart) + "\n```\n")
	}
	return md.String()
}

func oneLine(text string, most int) string {
	runes := []rune(strings.Join(strings.Fields(text), " "))
	if len(runes) <= most {
		return string(runes)
	}
	return strings.TrimSpace(string(runes[:most])) + "…"
}
