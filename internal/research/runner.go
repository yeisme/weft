package research

import (
	"bytes"
	"context"
	"fmt"
	"strings"
	"sync"
	"time"

	"github.com/yeisme/weft/internal/acp"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/events"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/index"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/internal/vault/store"
)

const maxFetchConcurrency = 2

// RunnerConfig wires Vault, Store, Index, ACP Manager, EventHub, and Fetcher for watch runs.
type RunnerConfig struct {
	Store   *store.Store
	Vault   *ingest.Service
	Index   *index.Engine
	ACP     *acp.Manager
	Hub     events.Publisher
	Fetcher *Fetcher
}

// RunResult holds the updated watch, generated digest, and newly attached Vault assets.
type RunResult struct {
	Watch          domain.ResearchWatch
	Digest         domain.ResearchDigest
	AttachedAssets []domain.Asset
}

// Runner executes ResearchWatch runs: SSRF-safe URL fetch, diff calculation,
// Vault asset capture & target linking, optional Agent synthesis, and SSE notifications.
type Runner struct {
	store   *store.Store
	vault   *ingest.Service
	index   *index.Engine
	acpMgr  *acp.Manager
	hub     events.Publisher
	fetcher *Fetcher
}

func NewRunner(cfg RunnerConfig) *Runner {
	f := cfg.Fetcher
	if f == nil {
		f = NewFetcher()
	}
	return &Runner{
		store:   cfg.Store,
		vault:   cfg.Vault,
		index:   cfg.Index,
		acpMgr:  cfg.ACP,
		hub:     cfg.Hub,
		fetcher: f,
	}
}

// RunWatch executes one ResearchWatch immediately (or as scheduled) and persists a ResearchDigest.
func (r *Runner) RunWatch(ctx context.Context, watchID string, force bool) (RunResult, error) {
	if r == nil || r.store == nil {
		return RunResult{}, domain.NewError(domain.ErrDaemonRequired, "research store unavailable")
	}
	watch, err := r.store.GetResearchWatch(ctx, watchID)
	if err != nil {
		return RunResult{}, err
	}
	if !force && !watch.Enabled {
		return RunResult{}, domain.NewError(domain.ErrInvalidArgument, "research watch is disabled (pass force=true to run manually)")
	}

	started := time.Now().UTC()
	_ = r.store.MarkResearchWatchStatus(ctx, watch.ID, domain.ResearchStatusRunning, "", "", "", 0)

	// 1. Fetch watch URLs with bounded concurrency <= 2.
	sources, fetchedPages := r.fetchAllURLs(ctx, watch.URLs)

	// 2. Load previous digest for diff highlights.
	prevDigest, hasPrev, _ := r.store.GetLatestResearchDigest(ctx, watch.ID)
	diffs := computeDiffHighlights(watch, sources, fetchedPages, prevDigest, hasPrev)

	// 3. Persist fetched sources as deduplicated Vault assets and link to target Topic/Asset.
	attachedAssets := r.captureAndLinkAssets(ctx, watch, fetchedPages)
	attachedIDs := make([]string, 0, len(attachedAssets))
	for _, a := range attachedAssets {
		attachedIDs = append(attachedIDs, a.ID)
	}

	// 4. Invoke bound Agent (if configured & available) or synthesize structured offline_digest.
	summaryMD, providerMode := r.synthesizeDigest(ctx, watch, sources, fetchedPages, diffs, attachedAssets)
	digestTitle := fmt.Sprintf("%s — %s", watch.Name, started.Format("2006-01-02 15:04 UTC"))

	digest, err := r.store.CreateResearchDigest(ctx, domain.ResearchDigest{
		WatchID:          watch.ID,
		TargetKind:       string(watch.TargetKind),
		TargetID:         watch.TargetID,
		Title:            digestTitle,
		SummaryMD:        summaryMD,
		DiffHighlights:   diffs,
		Sources:          sources,
		AttachedAssetIDs: attachedIDs,
		ProviderMode:     providerMode,
		DurationMS:       time.Since(started).Milliseconds(),
		CreatedAt:        time.Now().UTC(),
	})
	if err != nil {
		_ = r.store.MarkResearchWatchStatus(ctx, watch.ID, domain.ResearchStatusFailed, domain.RedactSensitiveText(err.Error()), started.Format(time.RFC3339Nano), store.ComputeNextResearchRun(watch.Schedule, time.Now().UTC()), 0)
		return RunResult{}, err
	}

	finished := time.Now().UTC()
	nextRun := store.ComputeNextResearchRun(watch.Schedule, finished)
	_ = r.store.MarkResearchWatchStatus(ctx, watch.ID, domain.ResearchStatusSucceeded, "", finished.Format(time.RFC3339Nano), nextRun, 1)
	updatedWatch, _ := r.store.GetResearchWatch(ctx, watch.ID)

	if r.hub != nil {
		_, _ = r.hub.Publish(ctx, domain.EventResearchDigest, map[string]any{
			"watch_id":       updatedWatch.ID,
			"digest_id":      digest.ID,
			"target_kind":    digest.TargetKind,
			"target_id":      digest.TargetID,
			"title":          digest.Title,
			"unread_count":   updatedWatch.UnreadCount,
			"attached_count": len(attachedIDs),
			"provider_mode":  digest.ProviderMode,
		})
	}
	return RunResult{
		Watch:          updatedWatch,
		Digest:         digest,
		AttachedAssets: attachedAssets,
	}, nil
}

func (r *Runner) fetchAllURLs(ctx context.Context, urls []string) ([]domain.ResearchSource, []FetchedPage) {
	if len(urls) == 0 {
		return []domain.ResearchSource{}, nil
	}
	sources := make([]domain.ResearchSource, len(urls))
	pages := make([]FetchedPage, len(urls))
	okFlags := make([]bool, len(urls))

	sem := make(chan struct{}, maxFetchConcurrency)
	var wg sync.WaitGroup
	for i, raw := range urls {
		wg.Add(1)
		go func(idx int, target string) {
			defer wg.Done()
			select {
			case sem <- struct{}{}:
				defer func() { <-sem }()
			case <-ctx.Done():
				sources[idx] = domain.ResearchSource{URL: target, Title: target, Status: "error", Error: "cancelled"}
				return
			}
			page, err := r.fetcher.FetchURL(ctx, target)
			if err != nil {
				sources[idx] = domain.ResearchSource{
					URL:     target,
					Title:   target,
					Excerpt: "",
					Status:  "offline",
					Error:   domain.RedactSensitiveText(err.Error()),
				}
				return
			}
			pages[idx] = page
			okFlags[idx] = true
			sources[idx] = domain.ResearchSource{
				URL:     page.URL,
				Title:   page.Title,
				Excerpt: page.Excerpt,
				Status:  "ok",
			}
		}(i, raw)
	}
	wg.Wait()

	goodPages := make([]FetchedPage, 0, len(urls))
	for i, ok := range okFlags {
		if ok {
			goodPages = append(goodPages, pages[i])
		}
	}
	return sources, goodPages
}

func computeDiffHighlights(watch domain.ResearchWatch, sources []domain.ResearchSource, pages []FetchedPage, prev domain.ResearchDigest, hasPrev bool) []string {
	highlights := []string{}
	if !hasPrev {
		if len(pages) == 0 {
			highlights = append(highlights, "Initial baseline digest recorded (offline or no reachable URLs).")
		} else {
			highlights = append(highlights, fmt.Sprintf("Initial baseline captured across %d live source(s).", len(pages)))
			for _, p := range pages {
				if p.Title != "" {
					highlights = append(highlights, fmt.Sprintf("Indexed: %s", p.Title))
				}
			}
		}
		if len(watch.Keywords) > 0 {
			highlights = append(highlights, "Tracking keywords: "+strings.Join(watch.Keywords, ", "))
		}
		return highlights
	}

	prevByURL := map[string]domain.ResearchSource{}
	for _, s := range prev.Sources {
		prevByURL[s.URL] = s
	}
	for _, s := range sources {
		if s.Status != "ok" {
			continue
		}
		old, existed := prevByURL[s.URL]
		if !existed {
			highlights = append(highlights, fmt.Sprintf("New source tracked: %s", s.Title))
			continue
		}
		if old.Title != s.Title {
			highlights = append(highlights, fmt.Sprintf("Title changed: %q -> %q", old.Title, s.Title))
		}
		if old.Excerpt != s.Excerpt && s.Excerpt != "" {
			highlights = append(highlights, fmt.Sprintf("Content updated on %s: %s", s.Title, truncateRunes(s.Excerpt, 110)))
		}
	}
	// Highlight any keyword matches found in newly fetched excerpts that weren't in the prior summary.
	prevSummaryLower := strings.ToLower(prev.SummaryMD)
	for _, kw := range watch.Keywords {
		kwTrim := strings.TrimSpace(kw)
		if kwTrim == "" {
			continue
		}
		kwLow := strings.ToLower(kwTrim)
		for _, p := range pages {
			if strings.Contains(strings.ToLower(p.Title+" "+p.Excerpt), kwLow) && !strings.Contains(prevSummaryLower, kwLow) {
				highlights = append(highlights, fmt.Sprintf("New keyword match %q in %s", kwTrim, p.Title))
				break
			}
		}
	}
	if len(highlights) == 0 {
		highlights = append(highlights, "No significant content changes detected since previous digest.")
	}
	return highlights
}

func (r *Runner) captureAndLinkAssets(ctx context.Context, watch domain.ResearchWatch, pages []FetchedPage) []domain.Asset {
	if r.vault == nil || len(pages) == 0 {
		return []domain.Asset{}
	}
	existingByURL := map[string]domain.Asset{}
	if r.index != nil {
		res := r.index.Search(index.SearchRequest{Limit: 200, IncludeRestricted: true, IncludeUserPrivate: true})
		for _, a := range res.Items {
			if u := strings.TrimSpace(a.SourceURL); u != "" {
				existingByURL[u] = a
			}
		}
	}

	tags := []domain.AssetTag{{NS: "tag", Value: "research"}}
	for _, kw := range watch.Keywords {
		if t, err := domain.ParseTag(kw); err == nil {
			tags = append(tags, t)
		}
	}
	if watch.TargetKind == domain.ResearchTargetAsset && watch.TargetID != "" {
		if t, err := domain.ParseTag("related:" + watch.TargetID); err == nil {
			tags = append(tags, t)
		}
	}

	var topic *domain.Topic
	if watch.TargetKind == domain.ResearchTargetTopic && watch.TargetID != "" && r.store != nil {
		if tp, err := r.store.GetTopic(ctx, watch.TargetID); err == nil {
			topic = &tp
			if t, tErr := domain.ParseTag(tp.Slug); tErr == nil {
				tags = append(tags, t)
			}
		}
	}

	attached := make([]domain.Asset, 0, len(pages))
	seenAssetIDs := map[string]bool{}
	for _, p := range pages {
		var md strings.Builder
		md.WriteString("# " + p.Title + "\n\n")
		md.WriteString("Source: " + p.URL + "\n\n")
		if p.MetaDescription != "" {
			md.WriteString("> " + p.MetaDescription + "\n\n")
		}
		if p.Excerpt != "" {
			md.WriteString(p.Excerpt + "\n\n")
		}
		if len(p.KeyLinks) > 0 {
			md.WriteString("## Key Links\n")
			for _, lnk := range p.KeyLinks {
				md.WriteString("- " + lnk + "\n")
			}
		}
		content := md.String()

		// Deduplicate if an existing Vault asset with the exact URL and excerpt already exists.
		if prev, ok := existingByURL[p.URL]; ok && strings.TrimSpace(prev.Note) == strings.TrimSpace(p.MetaDescription) && strings.Contains(prev.Summary, truncateRunes(p.Excerpt, 60)) {
			if !seenAssetIDs[prev.ID] {
				seenAssetIDs[prev.ID] = true
				attached = append(attached, prev)
			}
			continue
		}

		filename := fmt.Sprintf("research-%s.md", sanitizeFileSlug(p.Title))
		asset, _, err := r.vault.IngestAsset(ctx, kernel.IngestAssetInput{
			FilenameHint: filename,
			Reader:       bytes.NewReader([]byte(content)),
			Title:        p.Title,
			Note:         p.MetaDescription,
			Summary:      truncateRunes(p.Excerpt, 220),
			Language:     "markdown",
			Stage:        domain.StageSpark,
			SourceType:   domain.SourceWeb,
			SourceURL:    p.URL,
			SourceLabel:  "research_watch",
			Rights:       domain.RightsPublicEval,
			Sensitivity:  domain.SensitivityNormal,
			Tags:         tags,
		})
		if err != nil {
			continue
		}
		if !seenAssetIDs[asset.ID] {
			seenAssetIDs[asset.ID] = true
			attached = append(attached, asset)
		}
	}

	// Link attached assets into the target Topic's research module (creating one if none exist).
	if topic != nil && len(attached) > 0 && r.store != nil {
		newIDs := make([]string, 0, len(attached))
		for _, a := range attached {
			newIDs = append(newIDs, a.ID)
		}
		var targetMod *domain.TopicModule
		for i := range topic.Modules {
			if topic.Modules[i].Kind == domain.ModuleResearch {
				targetMod = &topic.Modules[i]
				break
			}
		}
		if targetMod == nil && len(topic.Modules) > 0 {
			targetMod = &topic.Modules[0]
		}
		if targetMod != nil {
			merged := append([]string{}, targetMod.AssetIDs...)
			merged = append(merged, newIDs...)
			_, _ = r.store.UpdateModule(ctx, targetMod.ID, store.ModulePatch{AssetIDs: &merged})
		} else {
			_, _ = r.store.CreateModule(ctx, domain.TopicModule{
				TopicID:  topic.ID,
				Name:     "Research Captures",
				Summary:  "Automatically attached references from scheduled research watches.",
				Kind:     domain.ModuleResearch,
				Status:   domain.ModuleActive,
				AssetIDs: newIDs,
				Tags:     []string{"research"},
			})
		}
	}
	return attached
}

func (r *Runner) synthesizeDigest(ctx context.Context, watch domain.ResearchWatch, sources []domain.ResearchSource, pages []FetchedPage, diffs []string, attached []domain.Asset) (string, string) {
	if r.acpMgr != nil && strings.TrimSpace(watch.AgentID) != "" {
		sys := "You are Weft's autonomous research analyst. Summarize source updates, highlight deltas concisely in Markdown, and cite URLs."
		var prompt strings.Builder
		prompt.WriteString("Watch: " + watch.Name + "\n")
		if strings.TrimSpace(watch.Prompt) != "" {
			prompt.WriteString("Focus: " + watch.Prompt + "\n")
		}
		if len(watch.Keywords) > 0 {
			prompt.WriteString("Keywords: " + strings.Join(watch.Keywords, ", ") + "\n")
		}
		prompt.WriteString("\nDiff Highlights:\n")
		for _, d := range diffs {
			prompt.WriteString("- " + d + "\n")
		}
		prompt.WriteString("\nSources:\n")
		for _, s := range sources {
			prompt.WriteString(fmt.Sprintf("- %s (%s): %s\n", s.Title, s.URL, truncateRunes(s.Excerpt, 300)))
		}
		if out, mode, err := r.acpMgr.CompleteWithAgent(ctx, watch.AgentID, sys, prompt.String()); err == nil && strings.TrimSpace(out) != "" && mode != "offline_fallback" {
			return domain.RedactSensitiveText(out), mode
		}
	}

	var b strings.Builder
	b.WriteString(fmt.Sprintf("## %s\n\n", watch.Name))
	if strings.TrimSpace(watch.Prompt) != "" {
		b.WriteString(fmt.Sprintf("**Focus:** %s\n\n", watch.Prompt))
	}
	if len(diffs) > 0 {
		b.WriteString("### Diff Highlights\n")
		for _, d := range diffs {
			b.WriteString("- " + d + "\n")
		}
		b.WriteString("\n")
	}
	if len(sources) > 0 {
		b.WriteString("### Sources Checked\n")
		for _, s := range sources {
			if s.Status == "ok" {
				b.WriteString(fmt.Sprintf("- **%s** (%s) — %s\n", s.Title, s.URL, truncateRunes(s.Excerpt, 180)))
			} else {
				b.WriteString(fmt.Sprintf("- %s — *unavailable offline (%s)*\n", s.URL, s.Error))
			}
		}
		b.WriteString("\n")
	} else {
		b.WriteString("No URLs configured yet; add reference URLs to monitor live updates.\n\n")
	}
	if len(attached) > 0 {
		b.WriteString("### Attached Vault Assets\n")
		for _, a := range attached {
			b.WriteString("- " + domain.FormatAssetRef(a.Title, a.ID) + "\n")
		}
		b.WriteString("\n")
	}
	return b.String(), "offline_digest"
}

func sanitizeFileSlug(s string) string {
	var b strings.Builder
	for _, r := range strings.ToLower(strings.TrimSpace(s)) {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') {
			b.WriteRune(r)
		} else if r == ' ' || r == '-' || r == '_' {
			if b.Len() > 0 {
				b.WriteByte('-')
			}
		}
		if b.Len() >= 32 {
			break
		}
	}
	out := strings.Trim(b.String(), "-")
	if out == "" {
		return "source"
	}
	return out
}
