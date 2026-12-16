package prototype

import (
	"context"
	"fmt"
	"html"
	"regexp"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

// DiffRevisions computes a compact unified line-level diff between two revisions of a screen.
// If fromRevNo or toRevNo are 0, defaults to (previous -> latest).
func (s *Service) DiffRevisions(ctx context.Context, protoID, screenID string, fromRevNo, toRevNo int64) (domain.ScreenRevisionDiff, error) {
	p, err := s.store.GetPrototype(ctx, protoID)
	if err != nil {
		return domain.ScreenRevisionDiff{}, err
	}
	sc, err := s.store.GetPrototypeScreen(ctx, screenID)
	if err != nil || sc.PrototypeID != p.ID {
		return domain.ScreenRevisionDiff{}, domain.NewError(domain.ErrNotFound, "prototype screen not found")
	}
	revs, err := s.store.ListPrototypeRevisions(ctx, sc.ID, 100)
	if err != nil {
		return domain.ScreenRevisionDiff{}, err
	}
	if len(revs) == 0 {
		return domain.ScreenRevisionDiff{}, domain.NewError(domain.ErrNotFound, "no revisions found for screen")
	}
	byNo := map[int64]domain.PrototypeRevision{}
	for _, r := range revs {
		byNo[r.RevisionNo] = r
	}
	// ListPrototypeRevisions is ordered newest first (rev_no DESC)
	if toRevNo <= 0 {
		toRevNo = revs[0].RevisionNo
	}
	if fromRevNo <= 0 {
		if len(revs) > 1 {
			fromRevNo = revs[1].RevisionNo
		} else {
			fromRevNo = revs[0].RevisionNo
		}
	}
	fromRev, ok1 := byNo[fromRevNo]
	toRev, ok2 := byNo[toRevNo]
	if !ok1 || !ok2 {
		return domain.ScreenRevisionDiff{}, domain.NewError(domain.ErrNotFound, fmt.Sprintf("revision not found (from=%d, to=%d)", fromRevNo, toRevNo))
	}
	fromLines := splitLines(s.ReadHTMLBlob(fromRev.HTMLBlobSHA256))
	toLines := splitLines(s.ReadHTMLBlob(toRev.HTMLBlobSHA256))

	allOps := computeLineDiff(fromLines, toLines)
	added, removed := 0, 0
	for _, op := range allOps {
		switch op.Kind {
		case "add":
			added++
		case "del":
			removed++
		}
	}

	// Keep changed lines plus ±2 lines of surrounding context so diffs stay scannable.
	keep := make([]bool, len(allOps))
	for i, op := range allOps {
		if op.Kind != "context" {
			for k := max(0, i-2); k <= min(len(allOps)-1, i+2); k++ {
				keep[k] = true
			}
		}
	}
	const maxDiffRows = 160
	out := make([]domain.ScreenDiffLine, 0, min(maxDiffRows, len(allOps)))
	truncated := false
	for i, op := range allOps {
		if !keep[i] {
			continue
		}
		if len(out) >= maxDiffRows {
			truncated = true
			break
		}
		out = append(out, op)
	}
	return domain.ScreenRevisionDiff{
		PrototypeID:  p.ID,
		ScreenID:     sc.ID,
		FromRevNo:    fromRevNo,
		ToRevNo:      toRevNo,
		AddedLines:   added,
		RemovedLines: removed,
		Truncated:    truncated,
		Lines:        out,
	}, nil
}

func splitLines(raw string) []string {
	norm := strings.ReplaceAll(raw, "\r\n", "\n")
	if norm == "" {
		return nil
	}
	return strings.Split(norm, "\n")
}

// computeLineDiff computes an LCS line diff, falling back gracefully on very large files.
func computeLineDiff(a, b []string) []domain.ScreenDiffLine {
	if len(a)*len(b) > 250000 {
		// Bounded prefix/suffix trim + direct replacement for huge HTML blobs.
		p := 0
		for p < len(a) && p < len(b) && a[p] == b[p] {
			p++
		}
		sa, sb := len(a), len(b)
		for sa > p && sb > p && a[sa-1] == b[sb-1] {
			sa--
			sb--
		}
		var out []domain.ScreenDiffLine
		for i := 0; i < p; i++ {
			out = append(out, domain.ScreenDiffLine{Kind: "context", OldLine: i + 1, NewLine: i + 1, Text: a[i]})
		}
		for i := p; i < sa; i++ {
			out = append(out, domain.ScreenDiffLine{Kind: "del", OldLine: i + 1, Text: a[i]})
		}
		for j := p; j < sb; j++ {
			out = append(out, domain.ScreenDiffLine{Kind: "add", NewLine: j + 1, Text: b[j]})
		}
		for i := sa; i < len(a); i++ {
			out = append(out, domain.ScreenDiffLine{Kind: "context", OldLine: i + 1, NewLine: sb + (i - sa) + 1, Text: a[i]})
		}
		return out
	}

	n, m := len(a), len(b)
	dp := make([][]int, n+1)
	for i := range dp {
		dp[i] = make([]int, m+1)
	}
	for i := n - 1; i >= 0; i-- {
		for j := m - 1; j >= 0; j-- {
			if a[i] == b[j] {
				dp[i][j] = dp[i+1][j+1] + 1
			} else if dp[i+1][j] >= dp[i][j+1] {
				dp[i][j] = dp[i+1][j]
			} else {
				dp[i][j] = dp[i][j+1]
			}
		}
	}
	out := make([]domain.ScreenDiffLine, 0, n+m)
	i, j := 0, 0
	for i < n && j < m {
		if a[i] == b[j] {
			out = append(out, domain.ScreenDiffLine{Kind: "context", OldLine: i + 1, NewLine: j + 1, Text: a[i]})
			i++
			j++
		} else if dp[i+1][j] >= dp[i][j+1] {
			out = append(out, domain.ScreenDiffLine{Kind: "del", OldLine: i + 1, Text: a[i]})
			i++
		} else {
			out = append(out, domain.ScreenDiffLine{Kind: "add", NewLine: j + 1, Text: b[j]})
			j++
		}
	}
	for ; i < n; i++ {
		out = append(out, domain.ScreenDiffLine{Kind: "del", OldLine: i + 1, Text: a[i]})
	}
	for ; j < m; j++ {
		out = append(out, domain.ScreenDiffLine{Kind: "add", NewLine: j + 1, Text: b[j]})
	}
	return out
}

type prdSection struct {
	Title      string
	Slug       string
	Paragraphs []string
	Bullets    []string
	Checklist  []struct {
		Done bool
		Text string
	}
}

var (
	frontmatterStripRe = regexp.MustCompile(`(?s)^---[ \t]*\r?\n.*?\r?\n---[ \t]*(?:\r?\n|$)`)
	slugCleanRe        = regexp.MustCompile(`[^a-z0-9]+`)
)

// SynthesizeFromProject builds a real, multi-screen, token-driven interactive Prototype directly
// from a Build Project's Markdown specification, checklists, and linked Vault assets.
func (s *Service) SynthesizeFromProject(ctx context.Context, projectID string, req apitypes.SynthesizePrototypeFromProjectRequest) (domain.Prototype, error) {
	proj, err := s.store.GetProject(ctx, projectID)
	if err != nil {
		return domain.Prototype{}, err
	}
	sections := parsePRDSections(proj.Title, proj.Summary, proj.MarkdownDoc)
	if len(sections) == 0 {
		sections = []prdSection{{
			Title:      firstNonEmpty(proj.Title, "Overview"),
			Slug:       "overview",
			Paragraphs: []string{firstNonEmpty(proj.Summary, "Interactive workflow synthesized from creator project.")},
		}}
	}
	// Limit to 4 crisp navigable screens (Overview + up to 3 top sections)
	if len(sections) > 4 {
		sections = sections[:4]
	}

	assetIDs := make([]string, 0, len(proj.Assets))
	var heroAssetID string
	for _, a := range proj.Assets {
		assetIDs = append(assetIDs, a.AssetID)
		if heroAssetID == "" && a.AssetID != "" {
			heroAssetID = a.AssetID
		}
	}

	title := firstNonEmpty(strings.TrimSpace(req.Title), proj.Title+" Prototype")
	dev := firstNonEmpty(strings.TrimSpace(req.DeviceType), string(domain.DeviceDesktop))
	kind := firstNonEmpty(strings.TrimSpace(req.ArtifactKind), string(domain.ArtifactPrototype))
	seedFalse := false

	proto, err := s.CreatePrototype(ctx, apitypes.CreatePrototypeRequest{
		Title:          title,
		Summary:        firstNonEmpty(proj.Summary, fmt.Sprintf("Synthesized from Build project %q (%d screens)", proj.Title, len(sections))),
		ArtifactKind:   kind,
		DeviceType:     dev,
		DesignSystemID: req.DesignSystemID,
		ProjectID:      proj.ID,
		LinkedAssetIDs: assetIDs,
		Tags:           proj.Tags,
		Locale:         req.Locale,
		SeedStarter:    &seedFalse,
	})
	if err != nil {
		return domain.Prototype{}, err
	}

	createdScreens := make([]domain.PrototypeScreen, 0, len(sections))
	for idx, sec := range sections {
		nextSlug := sections[(idx+1)%len(sections)].Slug
		screenHTML := renderPRDSectionScreenHTML(proj.Title, sec, sections, nextSlug, heroAssetID, idx == 0)
		sc, aErr := s.AddScreen(ctx, proto.ID, apitypes.CreatePrototypeScreenRequest{
			Title:      sec.Title,
			Slug:       sec.Slug,
			DeviceType: dev,
			HTML:       screenHTML,
			Prompt:     fmt.Sprintf("Synthesized from Build project %s section %q", proj.ID, sec.Title),
		})
		if aErr != nil {
			return domain.Prototype{}, aErr
		}
		_, _ = s.CritiqueScreen(ctx, proto.ID, sc.ID)
		createdScreens = append(createdScreens, sc)
	}

	// Wire interactive flow edges sequentially + loop back to overview
	if len(createdScreens) > 1 {
		edges := make([]domain.PrototypeFlowEdge, 0, len(createdScreens))
		for i := 0; i < len(createdScreens)-1; i++ {
			edges = append(edges, domain.PrototypeFlowEdge{
				ID:           fmt.Sprintf("edge-%d", i+1),
				FromScreenID: createdScreens[i].ID,
				ToScreenID:   createdScreens[i+1].ID,
				Trigger:      fmt.Sprintf(`[data-weft-nav="%s"]`, createdScreens[i+1].Slug),
				Label:        createdScreens[i+1].Title,
			})
		}
		entryID := createdScreens[0].ID
		_, _ = s.store.UpdatePrototype(ctx, proto.ID, store.PrototypePatch{
			EntryScreenID: &entryID,
			Flow:          &edges,
		})
	} else if len(createdScreens) == 1 {
		entryID := createdScreens[0].ID
		_, _ = s.store.UpdatePrototype(ctx, proto.ID, store.PrototypePatch{EntryScreenID: &entryID})
	}

	full, err := s.store.GetPrototype(ctx, proto.ID)
	if err != nil {
		return domain.Prototype{}, err
	}
	s.HydratePrototypeHTML(&full)
	s.publish(ctx, domain.EventPrototypeUpdated, map[string]any{
		"op":         "synthesized_from_project",
		"id":         full.ID,
		"project_id": proj.ID,
		"screens":    len(full.Screens),
	})
	return full, nil
}

func parsePRDSections(projTitle, projSummary, md string) []prdSection {
	body := frontmatterStripRe.ReplaceAllString(strings.TrimSpace(md), "")
	lines := splitLines(body)
	usedSlugs := map[string]int{}
	makeSlug := func(raw string, idx int) string {
		s := slugCleanRe.ReplaceAllString(strings.ToLower(strings.TrimSpace(raw)), "-")
		s = strings.Trim(s, "-")
		if s == "" {
			s = fmt.Sprintf("screen-%d", idx+1)
		}
		if cnt := usedSlugs[s]; cnt > 0 {
			usedSlugs[s] = cnt + 1
			return fmt.Sprintf("%s-%d", s, cnt+1)
		}
		usedSlugs[s] = 1
		return s
	}

	var sections []prdSection
	current := prdSection{Title: firstNonEmpty(projTitle, "Overview"), Slug: makeSlug("overview", 0)}
	if strings.TrimSpace(projSummary) != "" {
		current.Paragraphs = append(current.Paragraphs, strings.TrimSpace(projSummary))
	}
	hasRootContent := len(current.Paragraphs) > 0

	for _, rawLine := range lines {
		ln := strings.TrimSpace(rawLine)
		if ln == "" || strings.HasPrefix(ln, "```") {
			continue
		}
		if strings.HasPrefix(ln, "# ") {
			h := strings.TrimSpace(strings.TrimPrefix(ln, "# "))
			if h != "" && len(sections) == 0 && !hasRootContent {
				current.Title = h
			}
			continue
		}
		if strings.HasPrefix(ln, "## ") {
			if hasRootContent || len(current.Bullets) > 0 || len(current.Checklist) > 0 || len(sections) == 0 {
				sections = append(sections, current)
			}
			h := strings.TrimSpace(strings.TrimPrefix(ln, "## "))
			current = prdSection{Title: firstNonEmpty(h, fmt.Sprintf("Step %d", len(sections)+1)), Slug: makeSlug(h, len(sections))}
			hasRootContent = true
			continue
		}
		if strings.HasPrefix(ln, "- [ ] ") || strings.HasPrefix(ln, "* [ ] ") {
			current.Checklist = append(current.Checklist, struct {
				Done bool
				Text string
			}{Done: false, Text: strings.TrimSpace(ln[6:])})
			hasRootContent = true
		} else if strings.HasPrefix(ln, "- [x] ") || strings.HasPrefix(ln, "- [X] ") || strings.HasPrefix(ln, "* [x] ") {
			current.Checklist = append(current.Checklist, struct {
				Done bool
				Text string
			}{Done: true, Text: strings.TrimSpace(ln[6:])})
			hasRootContent = true
		} else if strings.HasPrefix(ln, "- ") || strings.HasPrefix(ln, "* ") {
			current.Bullets = append(current.Bullets, strings.TrimSpace(ln[2:]))
			hasRootContent = true
		} else if !strings.HasPrefix(ln, "#") && !strings.HasPrefix(ln, "|") && len(current.Paragraphs) < 4 {
			current.Paragraphs = append(current.Paragraphs, ln)
			hasRootContent = true
		}
	}
	if hasRootContent || len(current.Bullets) > 0 || len(current.Checklist) > 0 || len(sections) == 0 {
		sections = append(sections, current)
	}
	return sections
}

func renderPRDSectionScreenHTML(projTitle string, sec prdSection, all []prdSection, nextSlug, heroAssetID string, isHero bool) string {
	var navBuf strings.Builder
	for _, item := range all {
		active := ""
		if item.Slug == sec.Slug {
			active = ` aria-current="page" style="background:var(--ds-accent,#18181b);color:var(--ds-primary-fg,#ffffff);border-color:transparent"`
		}
		navBuf.WriteString(fmt.Sprintf(`<button type="button" class="nav-pill" data-weft-nav="%s"%s>%s</button>`,
			html.EscapeString(item.Slug), active, html.EscapeString(item.Title)))
	}

	var bodyBuf strings.Builder
	if isHero && heroAssetID != "" {
		bodyBuf.WriteString(fmt.Sprintf(`<figure class="hero-media"><img src="weft://asset/%s" alt="%s visual reference" /></figure>`,
			html.EscapeString(heroAssetID), html.EscapeString(projTitle)))
	}
	for _, p := range sec.Paragraphs {
		bodyBuf.WriteString(fmt.Sprintf(`<p class="lead">%s</p>`, html.EscapeString(p)))
	}
	if len(sec.Bullets) > 0 {
		bodyBuf.WriteString(`<section class="card"><h2>Key Points</h2><ul class="bullet-list">`)
		for _, bl := range sec.Bullets {
			bodyBuf.WriteString(fmt.Sprintf(`<li>%s</li>`, html.EscapeString(bl)))
		}
		bodyBuf.WriteString(`</ul></section>`)
	}
	if len(sec.Checklist) > 0 {
		bodyBuf.WriteString(`<section class="card"><h2>Interactive Checklist</h2><div class="checklist">`)
		for i, item := range sec.Checklist {
			checked := ""
			if item.Done {
				checked = " checked"
			}
			bodyBuf.WriteString(fmt.Sprintf(`<label class="chk-row"><input type="checkbox" id="chk-%d"%s /><span>%s</span></label>`,
				i+1, checked, html.EscapeString(item.Text)))
		}
		bodyBuf.WriteString(`</div></section>`)
	}
	if len(sec.Paragraphs) == 0 && len(sec.Bullets) == 0 && len(sec.Checklist) == 0 {
		bodyBuf.WriteString(fmt.Sprintf(`<p class="lead">Interactive surface for %s within %s.</p>`,
			html.EscapeString(sec.Title), html.EscapeString(projTitle)))
	}

	return fmt.Sprintf(`<!-- weft-tweaks: [{"key":"radius","label":"Card Radius","kind":"range","css_var":"--ds-radius-md","default":12,"min":4,"max":24,"unit":"px"},{"key":"density","label":"Card Padding","kind":"range","css_var":"--card-pad","default":20,"min":12,"max":36,"unit":"px"}] -->
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>%s · %s</title>
  <style>
    :root { --card-pad: 20px; }
    *, *::before, *::after { box-sizing: border-box; }
    body { margin: 0; background: var(--ds-bg, #faf9f6); color: var(--ds-ink, #18181b); font-family: var(--ds-font-body, system-ui, -apple-system, sans-serif); line-height: 1.55; }
    .shell { max-width: 960px; margin: 0 auto; padding: 24px 20px 48px; display: flex; flex-direction: column; gap: 18px; }
    .topbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; padding-bottom: 14px; border-bottom: 1px solid var(--ds-line, rgba(24,24,27,0.12)); }
    .brand { font-size: 12px; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; color: var(--ds-ink-muted, #52525b); }
    .nav { display: flex; flex-wrap: wrap; gap: 8px; }
    .nav-pill { border: 1px solid var(--ds-line, rgba(24,24,27,0.14)); background: var(--ds-surface, #ffffff); color: var(--ds-ink, #18181b); padding: 6px 12px; border-radius: var(--ds-radius-pill, 999px); font-size: 12px; font-weight: 500; cursor: pointer; }
    h1 { margin: 0; font-size: clamp(1.5rem, 3vw, 2.1rem); line-height: 1.2; letter-spacing: -0.02em; color: var(--ds-ink, #18181b); }
    h2 { margin: 0 0 10px; font-size: 0.95rem; font-weight: 600; color: var(--ds-ink, #18181b); }
    .lead { margin: 0; font-size: 0.95rem; color: var(--ds-ink-muted, #3f3f46); }
    .card { background: var(--ds-surface, #ffffff); border: 1px solid var(--ds-line, rgba(24,24,27,0.10)); border-radius: var(--ds-radius-md, 12px); padding: var(--card-pad); }
    .hero-media { margin: 0; overflow: hidden; border-radius: var(--ds-radius-md, 12px); border: 1px solid var(--ds-line, rgba(24,24,27,0.10)); max-height: 260px; }
    .hero-media img { display: block; width: 100%%; height: 220px; object-fit: cover; }
    .bullet-list { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 6px; font-size: 0.92rem; }
    .checklist { display: flex; flex-direction: column; gap: 8px; }
    .chk-row { display: flex; align-items: flex-start; gap: 8px; font-size: 0.92rem; cursor: pointer; }
    .actions { display: flex; flex-wrap: wrap; gap: 10px; padding-top: 6px; }
    .btn-primary { border: 0; background: var(--ds-accent, #18181b); color: var(--ds-primary-fg, #ffffff); padding: 10px 18px; border-radius: var(--ds-radius-md, 12px); font-size: 0.9rem; font-weight: 600; cursor: pointer; }
    .state-banner { display: none; padding: 16px; border-radius: var(--ds-radius-md, 12px); border: 1px dashed var(--ds-line, rgba(24,24,27,0.2)); background: var(--ds-surface, #ffffff); font-size: 0.88rem; }
    :root[data-weft-state="loading"] [data-state-only="loading"],
    :root[data-weft-state="empty"] [data-state-only="empty"],
    :root[data-weft-state="error"] [data-state-only="error"] { display: block; }
  </style>
</head>
<body>
  <main class="shell">
    <header class="topbar">
      <span class="brand">%s</span>
      <nav class="nav" aria-label="Prototype screens">%s</nav>
    </header>
    <h1>%s</h1>
    <div class="state-banner" data-state-only="loading">Loading live workspace state…</div>
    <div class="state-banner" data-state-only="empty">No items configured for this step yet.</div>
    <div class="state-banner" data-state-only="error">Unable to sync changes. Retry or inspect diagnostics.</div>
    %s
    <div class="actions">
      <button type="button" class="btn-primary" data-weft-nav="%s">Continue →</button>
    </div>
  </main>
</body>
</html>`,
		html.EscapeString(sec.Title),
		html.EscapeString(projTitle),
		html.EscapeString(projTitle),
		navBuf.String(),
		html.EscapeString(sec.Title),
		bodyBuf.String(),
		html.EscapeString(nextSlug),
	)
}
