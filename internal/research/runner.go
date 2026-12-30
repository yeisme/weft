package research

import (
	"bytes"
	"cmp"
	"context"
	"errors"
	"fmt"
	"net/url"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/yeisme/weft/internal/acp"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/events"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/index"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/internal/webpage"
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
	return r.RunWatchWithLocale(ctx, watchID, force, "")
}

// RunWatchWithLocale executes one ResearchWatch using the preferred locale (falling back to CJK detection on watch metadata).
func (r *Runner) RunWatchWithLocale(ctx context.Context, watchID string, force bool, locale string) (RunResult, error) {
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

	isZH := shouldUseChineseDigest(locale, watch)
	started := time.Now().UTC()
	// What a run finds out is kept even when whoever asked for it has gone away.
	wctx := context.WithoutCancel(ctx)
	_ = r.store.MarkResearchWatchStatus(wctx, watch.ID, domain.ResearchStatusRunning, "", "", "", 0)

	// 1. Fetch watch URLs with bounded concurrency <= 2.
	say := words{zh: isZH}
	sources, fetchedPages := r.fetchAllURLs(ctx, watch.URLs, say)
	if ctx.Err() != nil {
		return RunResult{}, r.cutOff(wctx, ctx.Err(), watch.ID, isZH)
	}
	if len(watch.URLs) > 0 && len(fetchedPages) == 0 {
		return r.readNothing(wctx, watch, sources, say)
	}

	// 2. Load previous digest for diff highlights.
	prevDigest, hasPrev, _ := r.store.GetLatestResearchDigest(ctx, watch.ID)
	hasPrev = hasPrev && prevDigest.ProviderMode != domain.ResearchDigestSample
	diffs := computeDiffHighlights(watch, sources, fetchedPages, prevDigest, hasPrev, isZH)

	// 3. Persist fetched sources as deduplicated Vault assets and link to target Topic/Asset.
	attachedAssets := r.captureAndLinkAssets(ctx, watch, fetchedPages)
	attachedIDs := make([]string, 0, len(attachedAssets))
	for _, a := range attachedAssets {
		attachedIDs = append(attachedIDs, a.ID)
	}

	// 4. Invoke bound Agent (if configured & available) or synthesize structured offline_digest.
	summaryMD, providerMode := r.synthesizeDigest(ctx, watch, sources, fetchedPages, diffs, attachedAssets, isZH)
	if ctx.Err() != nil {
		return RunResult{}, r.cutOff(wctx, ctx.Err(), watch.ID, isZH)
	}
	digestTitle := fmt.Sprintf("%s — %s", watch.Name, started.Format("2006-01-02 15:04 UTC"))

	digest, err := r.store.CreateResearchDigest(wctx, domain.ResearchDigest{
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
		_ = r.store.MarkResearchWatchStatus(wctx, watch.ID, domain.ResearchStatusFailed, domain.RedactSensitiveText(err.Error()), started.Format(time.RFC3339Nano), store.ComputeNextResearchRun(watch.Schedule, time.Now().UTC()), 0)
		return RunResult{}, err
	}

	_ = r.store.TriggerSkills(wctx, "research_digest", watch.ID, []string{digest.ID})
	finished := time.Now().UTC()
	nextRun := store.ComputeNextResearchRun(watch.Schedule, finished)
	_ = r.store.MarkResearchWatchStatus(wctx, watch.ID, domain.ResearchStatusSucceeded, "", finished.Format(time.RFC3339Nano), nextRun, 1)
	updatedWatch, _ := r.store.GetResearchWatch(wctx, watch.ID)

	if r.hub != nil {
		_, _ = r.hub.Publish(wctx, domain.EventResearchDigest, map[string]any{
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

// cutOff stores a run that was stopped as failed. Its next run stays where it was, so it is due again.
func (r *Runner) cutOff(ctx context.Context, cause error, watchID string, isZH bool) error {
	reason := "the run was cut off before it finished"
	if isZH {
		reason = "还没跑完就被中断了"
	}
	return errors.Join(cause, r.store.MarkResearchWatchStatus(ctx, watchID, domain.ResearchStatusFailed, reason, "", "", 0))
}

// readNothing stores a run in which no page could be read as failed. It makes no digest, so the last one stays and
// nothing new is unread. The next try is at the usual time.
func (r *Runner) readNothing(ctx context.Context, watch domain.ResearchWatch, sources []domain.ResearchSource, say words) (RunResult, error) {
	var why []string
	for _, s := range sources {
		if s.Error != "" && !slices.Contains(why, s.Error) {
			why = append(why, s.Error)
		}
	}
	reason := say.pick("监测的页面一个都没读到", "None of the watched pages could be read")
	if len(why) > 0 {
		reason += say.pick("：", ": ") + strings.Join(why[:min(len(why), 3)], say.pick("；", "; "))
	}
	now := time.Now().UTC()
	err := r.store.MarkResearchWatchStatus(ctx, watch.ID, domain.ResearchStatusFailed, reason, now.Format(time.RFC3339Nano),
		store.ComputeNextResearchRun(watch.Schedule, now), 0)
	if err != nil {
		return RunResult{}, err
	}
	updated, err := r.store.GetResearchWatch(ctx, watch.ID)
	if err != nil {
		return RunResult{}, err
	}
	return RunResult{Watch: updated}, domain.NewError(domain.ErrValidationFailed, reason)
}

func (r *Runner) fetchAllURLs(ctx context.Context, urls []string, say words) ([]domain.ResearchSource, []FetchedPage) {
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
					Error:   say.whyNot(err),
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

func shouldUseChineseDigest(locale string, watch domain.ResearchWatch) bool {
	loc := strings.ToLower(strings.TrimSpace(locale))
	if strings.HasPrefix(loc, "zh") {
		return true
	}
	if strings.HasPrefix(loc, "en") {
		return false
	}
	return containsCJK(watch.Name) || containsCJK(watch.Prompt) || containsCJK(strings.Join(watch.Keywords, " "))
}

func containsCJK(s string) bool {
	for _, r := range s {
		if (r >= 0x4E00 && r <= 0x9FFF) || (r >= 0x3400 && r <= 0x4DBF) {
			return true
		}
	}
	return false
}

func computeDiffHighlights(watch domain.ResearchWatch, sources []domain.ResearchSource, pages []FetchedPage, prev domain.ResearchDigest, hasPrev bool, isZH bool) []string {
	highlights := []string{}
	if !hasPrev {
		if len(pages) == 0 {
			if isZH {
				highlights = append(highlights, "已记录首次基线简报（当前离线或暂无可访问链接）。")
			} else {
				highlights = append(highlights, "Initial baseline digest recorded (offline or no reachable URLs).")
			}
		} else {
			if isZH {
				highlights = append(highlights, fmt.Sprintf("已完成首次基线抓取，共收录 %d 个实时来源。", len(pages)))
			} else {
				highlights = append(highlights, fmt.Sprintf("Initial baseline captured across %d live source(s).", len(pages)))
			}
			for _, p := range pages {
				if p.Title != "" {
					if isZH {
						highlights = append(highlights, fmt.Sprintf("已收录：%s", p.Title))
					} else {
						highlights = append(highlights, fmt.Sprintf("Indexed: %s", p.Title))
					}
				}
			}
		}
		if len(watch.Keywords) > 0 {
			if isZH {
				highlights = append(highlights, "关注关键词："+strings.Join(watch.Keywords, "、"))
			} else {
				highlights = append(highlights, "Tracking keywords: "+strings.Join(watch.Keywords, ", "))
			}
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
			if isZH {
				highlights = append(highlights, fmt.Sprintf("新增监测来源：%s", s.Title))
			} else {
				highlights = append(highlights, fmt.Sprintf("New source tracked: %s", s.Title))
			}
			continue
		}
		if old.Title != s.Title {
			if isZH {
				highlights = append(highlights, fmt.Sprintf("标题变化：「%s」→「%s」", old.Title, s.Title))
			} else {
				highlights = append(highlights, fmt.Sprintf("Title changed: %q -> %q", old.Title, s.Title))
			}
		}
		if old.Excerpt != s.Excerpt && s.Excerpt != "" {
			fresh := truncateRunes(whatIsNew(old.Excerpt, s.Excerpt), 110)
			switch {
			case isZH && fresh != "":
				highlights = append(highlights, fmt.Sprintf("「%s」内容已更新：%s", s.Title, fresh))
			case isZH:
				highlights = append(highlights, fmt.Sprintf("「%s」删掉了一些内容", s.Title))
			case fresh != "":
				highlights = append(highlights, fmt.Sprintf("Content updated on %s: %s", s.Title, fresh))
			default:
				highlights = append(highlights, fmt.Sprintf("Something was taken out of %s", s.Title))
			}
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
				if isZH {
					highlights = append(highlights, fmt.Sprintf("在「%s」中命中新关键词「%s」", p.Title, kwTrim))
				} else {
					highlights = append(highlights, fmt.Sprintf("New keyword match %q in %s", kwTrim, p.Title))
				}
				break
			}
		}
	}
	if len(highlights) == 0 {
		if isZH {
			highlights = append(highlights, "较上次简报未检测到实质内容变化。")
		} else {
			highlights = append(highlights, "No significant content changes detected since previous digest.")
		}
	}
	return highlights
}

var sentences = regexp.MustCompile(`[^.!?。！？]+[.!?。！？]*`)

// whatIsNew is the first sentence of a page that was not there the last time. Empty when words have only gone.
func whatIsNew(before, now string) string {
	for _, s := range sentences.FindAllString(now, -1) {
		if s = strings.TrimSpace(s); utf8.RuneCountInString(s) >= 8 && !strings.Contains(before, s) {
			return s
		}
	}
	return ""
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
		text := strings.TrimSpace(strings.TrimPrefix(p.Text, "# "+p.Title+"\n"))
		content := "# " + p.Title + "\n\nSource: " + p.URL + "\n\n" + text + "\n"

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
			SourceLabel:  siteOf(p.URL),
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

func (r *Runner) synthesizeDigest(ctx context.Context, watch domain.ResearchWatch, sources []domain.ResearchSource, pages []FetchedPage, diffs []string, attached []domain.Asset, isZH bool) (string, string) {
	if r.acpMgr != nil {
		agentID := strings.TrimSpace(watch.AgentID)
		if agentID == "" {
			agentID = "weft-byok"
		}
		sys := "You are Weft's autonomous research analyst. Summarize source updates, highlight deltas concisely in Markdown, and cite URLs."
		if isZH {
			sys = "你是 Weft 定期调研助手，请使用自然流畅的中文 Markdown 汇总来源动态、提炼关键变化，并保留来源链接引用。"
		}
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
			prompt.WriteString(fmt.Sprintf("- %s (%s): %s\n", s.Title, s.URL, truncateRunes(s.Excerpt, maxExcerptRunes)))
		}
		out, mode, err := r.acpMgr.CompleteWithAgent(ctx, agentID, sys, prompt.String())
		if err == nil && strings.TrimSpace(out) != "" && mode != "offline_fallback" {
			return domain.RedactSensitiveText(out), mode
		}
		if err != nil {
			note := domain.RedactSensitiveText(strings.TrimSpace(err.Error()))
			if len(note) > 180 {
				note = note[:180] + "…"
			}
			if note == "" {
				note = "the provider request failed"
			}
			if isZH {
				diffs = append(diffs, "**联网摘要未完成：** "+note+"，以下为离线整理结果。")
			} else {
				diffs = append(diffs, "**Live synthesis unavailable:** "+note+". The digest below uses offline synthesis.")
			}
		}
	}

	var b strings.Builder
	b.WriteString(fmt.Sprintf("## %s\n\n", watch.Name))
	if strings.TrimSpace(watch.Prompt) != "" {
		if isZH {
			b.WriteString(fmt.Sprintf("**关注方向：** %s\n\n", watch.Prompt))
		} else {
			b.WriteString(fmt.Sprintf("**Focus:** %s\n\n", watch.Prompt))
		}
	}
	if len(diffs) > 0 {
		if isZH {
			b.WriteString("### 较上次运行的关键变化\n")
		} else {
			b.WriteString("### Diff Highlights\n")
		}
		for _, d := range diffs {
			b.WriteString("- " + d + "\n")
		}
		b.WriteString("\n")
	}
	if len(sources) > 0 {
		about := map[string]string{} // what a page says about itself, by its address
		for _, p := range pages {
			about[p.URL] = p.MetaDescription
		}
		if isZH {
			b.WriteString("### 已核查来源\n")
		} else {
			b.WriteString("### Sources Checked\n")
		}
		for _, s := range sources {
			if s.Status == "ok" {
				b.WriteString(fmt.Sprintf("- **%s** — %s\n", webpage.MarkdownLink(s.Title, s.URL), truncateRunes(cmp.Or(about[s.URL], s.Excerpt), 180)))
			} else {
				b.WriteString(fmt.Sprintf("- %s — *%s*\n", webpage.MarkdownLink(siteOf(s.URL), s.URL), s.Error))
			}
		}
		b.WriteString("\n")
	} else if isZH {
		b.WriteString("尚未配置监测链接，添加目标 URL 后即可自动追踪实时更新。\n\n")
	} else {
		b.WriteString("No URLs configured yet; add reference URLs to monitor live updates.\n\n")
	}
	if len(attached) > 0 {
		if isZH {
			b.WriteString("### 自动沉淀素材\n")
		} else {
			b.WriteString("### Attached Vault Assets\n")
		}
		for _, a := range attached {
			b.WriteString("- " + domain.FormatAssetRef(a.Title, a.ID) + "\n")
		}
		b.WriteString("\n")
	}
	return b.String(), "offline_digest"
}

// siteOf names the site of an address, or gives the address back when it has none.
func siteOf(address string) string {
	u, err := url.Parse(address)
	if err != nil || u.Hostname() == "" {
		return address
	}
	return strings.TrimPrefix(strings.ToLower(u.Hostname()), "www.")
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
