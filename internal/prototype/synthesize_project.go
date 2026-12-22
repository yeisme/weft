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
	// A pasted ```weft-ui / ```json block is machine data, not prose: keep it out of every screen
	// and out of the prototype summary, even when the summary itself opens with a fence.
	summary := stripFencedBlocks(proj.Summary)
	sections := parsePRDSections(proj.Title, summary, proj.MarkdownDoc)
	if len(sections) == 0 {
		sections = []prdSection{{
			Title:      firstNonEmpty(proj.Title, "Overview"),
			Slug:       "overview",
			Paragraphs: []string{firstNonEmpty(summary, "Interactive workflow synthesized from creator project.")},
		}}
	}
	// Limit to 4 crisp navigable screens (Overview + up to 3 top sections)
	if len(sections) > 4 {
		sections = sections[:4]
	}

	assetIDs := make([]string, 0, len(proj.Assets)+1)
	linkedAssets := make([]linkedAssetRef, 0, len(proj.Assets)+1)
	seenAsset := map[string]bool{}
	if strings.TrimSpace(proj.CoverAssetID) != "" {
		seenAsset[proj.CoverAssetID] = true
		assetIDs = append(assetIDs, proj.CoverAssetID)
		linkedAssets = append(linkedAssets, linkedAssetRef{
			AssetID: proj.CoverAssetID,
			Role:    "cover",
			Label:   proj.Title + " Cover",
		})
	}
	for _, a := range proj.Assets {
		if a.AssetID == "" || seenAsset[a.AssetID] {
			continue
		}
		seenAsset[a.AssetID] = true
		assetIDs = append(assetIDs, a.AssetID)
		lbl := proj.Title
		if a.Asset != nil && strings.TrimSpace(a.Asset.Title) != "" {
			lbl = a.Asset.Title
		}
		role := string(a.Role)
		if role == "" {
			role = "reference"
		}
		linkedAssets = append(linkedAssets, linkedAssetRef{
			AssetID: a.AssetID,
			Role:    role,
			Label:   lbl,
		})
	}

	isZH := strings.HasPrefix(strings.ToLower(strings.TrimSpace(req.Locale)), "zh") ||
		hasCJK(proj.Title) || hasCJK(stripFencedBlocks(proj.MarkdownDoc))

	title := firstNonEmpty(strings.TrimSpace(req.Title), proj.Title+" Prototype")
	dev := firstNonEmpty(strings.TrimSpace(req.DeviceType), string(domain.DeviceDesktop))
	kind := firstNonEmpty(strings.TrimSpace(req.ArtifactKind), string(domain.ArtifactPrototype))
	seedFalse := false

	proto, err := s.CreatePrototype(ctx, apitypes.CreatePrototypeRequest{
		Title:          title,
		Summary:        firstNonEmpty(summary, fmt.Sprintf("Synthesized from Build project %q (%d screens)", proj.Title, len(sections))),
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
		nextSec := sections[(idx+1)%len(sections)]
		screenHTML := renderPRDSectionScreenHTML(proj.Title, sec, sections, idx, nextSec, linkedAssets, isZH)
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

// fenceScanner tracks fenced code blocks (``` or ~~~, any info string such as weft-ui, weft-svg
// or json) while Markdown is walked line by line. Fenced bodies are machine data, never prose.
type fenceScanner struct {
	ch byte // fence character while inside a block, 0 outside
	n  int  // length of the opening fence; a closing fence must be at least as long
}

// skip reports whether line belongs to a fenced block, markers included, and so must not be
// read as a heading, bullet or paragraph.
func (f *fenceScanner) skip(line string) bool {
	t := strings.TrimSpace(line)
	if f.ch != 0 {
		if run := fenceRun(t, f.ch); run >= f.n && run == len(t) {
			f.ch, f.n = 0, 0
		}
		return true
	}
	for _, ch := range []byte{'`', '~'} {
		run := fenceRun(t, ch)
		if run < 3 {
			continue
		}
		// A backtick fence's info string cannot contain a backtick: "```x```" is inline code.
		if ch == '`' && strings.Contains(t[run:], "`") {
			continue
		}
		f.ch, f.n = ch, run
		return true
	}
	// Stray line that merely starts with a triple backtick: keep it out of the prose, as before.
	return strings.HasPrefix(t, "```")
}

// fenceRun returns the length of the leading run of ch in s.
func fenceRun(s string, ch byte) int {
	n := 0
	for n < len(s) && s[n] == ch {
		n++
	}
	return n
}

// stripFencedBlocks removes fenced code blocks from Markdown that is about to be shown as prose,
// such as a project summary that was pasted together with a ```weft-ui card.
func stripFencedBlocks(md string) string {
	if !strings.Contains(md, "```") && !strings.Contains(md, "~~~") {
		return strings.TrimSpace(md)
	}
	var fence fenceScanner
	kept := make([]string, 0, 8)
	for _, line := range splitLines(md) {
		if !fence.skip(line) {
			kept = append(kept, line)
		}
	}
	return strings.TrimSpace(strings.Join(kept, "\n"))
}

func parsePRDSections(projTitle, projSummary, md string) []prdSection {
	projSummary = stripFencedBlocks(projSummary)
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

	var fence fenceScanner
	for _, rawLine := range lines {
		if fence.skip(rawLine) {
			continue
		}
		ln := strings.TrimSpace(rawLine)
		if ln == "" {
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

type linkedAssetRef struct {
	AssetID string
	Role    string
	Label   string
}

func renderPRDSectionScreenHTML(projTitle string, sec prdSection, all []prdSection, idx int, nextSec prdSection, linkedAssets []linkedAssetRef, isZH bool) string {
	var navBuf strings.Builder
	for _, item := range all {
		active := ""
		if item.Slug == sec.Slug {
			active = ` aria-current="page" class="nav-pill active"`
		} else {
			active = ` class="nav-pill"`
		}
		navBuf.WriteString(fmt.Sprintf(`<button type="button" data-weft-nav="%s"%s>%s</button>`,
			html.EscapeString(item.Slug), active, html.EscapeString(item.Title)))
	}

	// Derive workspace KPI summary counts from PRD sections
	totalPoints := 0
	for _, s := range all {
		totalPoints += len(s.Bullets) + len(s.Checklist)
	}
	if totalPoints == 0 {
		totalPoints = len(all) * 3
	}

	// Build checklist items (use PRD checklist when present; otherwise contextual readiness steps)
	type chkItem struct {
		Done bool
		Text string
	}
	checklist := make([]chkItem, 0, max(3, len(sec.Checklist)))
	for _, c := range sec.Checklist {
		checklist = append(checklist, chkItem{Done: c.Done, Text: c.Text})
	}
	if len(checklist) == 0 {
		checklist = []chkItem{
			{Done: true, Text: pickLocale(isZH, "确认本屏核心信息层级与设计令牌绑定", "Verify primary visual hierarchy & DESIGN.md token alignment")},
			{Done: false, Text: pickLocale(isZH, "检查交互跳转与边界状态（加载/空/错误）", "Walk through interactive flow links and loading/empty/error states")},
			{Done: false, Text: pickLocale(isZH, "完成团队评审并导出工程交接 HTML", "Complete stakeholder review and export engineering handoff HTML")},
		}
	}
	doneCount := 0
	for _, c := range checklist {
		if c.Done {
			doneCount++
		}
	}
	readinessPct := (doneCount * 100) / len(checklist)

	// Lead paragraphs
	var leadBuf strings.Builder
	if len(sec.Paragraphs) > 0 {
		for _, p := range sec.Paragraphs {
			leadBuf.WriteString(fmt.Sprintf(`<p class="lead">%s</p>`, html.EscapeString(p)))
		}
	} else {
		leadBuf.WriteString(fmt.Sprintf(`<p class="lead">%s</p>`,
			html.EscapeString(pickLocale(isZH,
				fmt.Sprintf("围绕「%s」构建的可交互产品工作台页面，支持即时状态切换与多屏流转。", sec.Title),
				fmt.Sprintf("Interactive workspace screen for %s inside %s with live state controls and flow navigation.", sec.Title, projTitle),
			))))
	}

	// Structured Feature Cards (preserving every PRD bullet verbatim & uniquely)
	var bodyBuf strings.Builder
	if len(sec.Bullets) > 0 {
		statusInit := pickLocale(isZH, "进行中", "In Progress")
		bodyBuf.WriteString(fmt.Sprintf(`<section class="panel" data-panel="highlights">
      <div class="panel-head">
        <h2>%s</h2>
        <span class="badge">%d %s</span>
      </div>
      <div class="feature-grid">`,
			pickLocale(isZH, "核心功能与规格要点", "Core Requirements & Highlights"),
			len(sec.Bullets), pickLocale(isZH, "项要点", "items"),
		))
		for i, bl := range sec.Bullets {
			bodyBuf.WriteString(fmt.Sprintf(`
        <article class="feature-card">
          <div class="feature-top">
            <span class="step-idx">%02d</span>
            <button type="button" class="status-chip" data-cycle-status="1">%s</button>
          </div>
          <p class="feature-copy">%s</p>
        </article>`, i+1, statusInit, html.EscapeString(bl)))
		}
		bodyBuf.WriteString(`
      </div>
    </section>`)
	} else if len(all) > 1 {
		// On overview screens with no direct bullets, render clickable Journey Map cards to sibling screens
		bodyBuf.WriteString(fmt.Sprintf(`<section class="panel" data-panel="highlights">
      <div class="panel-head">
        <h2>%s</h2>
        <span class="badge">%d %s</span>
      </div>
      <div class="feature-grid">`,
			pickLocale(isZH, "核心页面流转地图", "Product Flow Map"),
			len(all), pickLocale(isZH, "屏流程", "screens"),
		))
		for i, item := range all {
			sub := pickLocale(isZH, "点击进入对应交互视图", "Jump to interactive screen")
			if len(item.Paragraphs) > 0 {
				sub = item.Paragraphs[0]
			}
			bodyBuf.WriteString(fmt.Sprintf(`
        <article class="feature-card">
          <div class="feature-top">
            <span class="step-idx">%02d</span>
            <button type="button" class="status-chip" data-weft-nav="%s">%s →</button>
          </div>
          <h3>%s</h3>
          <p class="feature-copy">%s</p>
        </article>`,
				i+1, html.EscapeString(item.Slug), pickLocale(isZH, "前往", "Open"),
				html.EscapeString(item.Title), html.EscapeString(sub),
			))
		}
		bodyBuf.WriteString(`
      </div>
    </section>`)
	}

	// Interactive Checklist Panel with live progress bar
	bodyBuf.WriteString(fmt.Sprintf(`<section class="panel" data-panel="checklist">
      <div class="panel-head">
        <h2>%s</h2>
        <span class="badge" id="chk-summary">%d / %d (%d%%)</span>
      </div>
      <div class="progress-track" role="progressbar" aria-label="Checklist readiness" aria-valuenow="%d" aria-valuemin="0" aria-valuemax="100">
        <div class="progress-fill" id="chk-bar" style="width:%d%%"></div>
      </div>
      <div class="checklist">`,
		pickLocale(isZH, "交互验收清单", "Interactive Readiness Checklist"),
		doneCount, len(checklist), readinessPct, readinessPct, readinessPct,
	))
	for i, item := range checklist {
		checked := ""
		doneCls := ""
		if item.Done {
			checked = " checked"
			doneCls = " is-done"
		}
		bodyBuf.WriteString(fmt.Sprintf(`
        <label class="chk-row%s" for="chk-%d">
          <input type="checkbox" id="chk-%d" data-prd-chk="1"%s />
          <span>%s</span>
        </label>`,
			doneCls, i+1, i+1, checked, html.EscapeString(item.Text),
		))
	}
	bodyBuf.WriteString(`
      </div>
    </section>`)

	// Visual Asset Gallery Cards when linkedAssets exist
	if len(linkedAssets) > 0 {
		limit := min(4, len(linkedAssets))
		bodyBuf.WriteString(fmt.Sprintf(`<section class="panel" data-panel="assets">
      <div class="panel-head">
        <h2>%s</h2>
        <span class="badge">%d %s</span>
      </div>
      <div class="asset-grid">`,
			pickLocale(isZH, "关联视觉参考素材", "Linked Visual References"),
			limit, pickLocale(isZH, "张素材", "assets"),
		))
		for i := 0; i < limit; i++ {
			a := linkedAssets[i]
			bodyBuf.WriteString(fmt.Sprintf(`
        <figure class="asset-card">
          <img src="weft://asset/%s" alt="%s visual reference" />
          <figcaption>
            <span class="asset-role">%s</span>
            <span class="asset-label">%s</span>
          </figcaption>
        </figure>`,
				html.EscapeString(a.AssetID),
				html.EscapeString(firstNonEmpty(a.Label, projTitle)),
				html.EscapeString(a.Role),
				html.EscapeString(firstNonEmpty(a.Label, a.AssetID)),
			))
		}
		bodyBuf.WriteString(`
      </div>
    </section>`)
	}

	tabAll := pickLocale(isZH, "全部视图", "All Views")
	tabHi := pickLocale(isZH, "核心要点", "Highlights")
	tabChk := pickLocale(isZH, "验收清单", "Checklist")
	ctaNext := pickLocale(isZH, fmt.Sprintf("继续前往：%s →", nextSec.Title), fmt.Sprintf("Continue to %s →", nextSec.Title))
	btnReview := pickLocale(isZH, "标记本屏已评审", "Mark Reviewed")
	btnReviewed := pickLocale(isZH, "✓ 已通过本屏评审", "✓ Marked Reviewed")
	stepLabel := fmt.Sprintf("%s %d / %d", pickLocale(isZH, "阶段", "Step"), idx+1, len(all))
	kpi1Title := pickLocale(isZH, "多屏覆盖", "Flow Coverage")
	kpi1Sub := pickLocale(isZH, fmt.Sprintf("当前位于第 %d/%d 屏", idx+1, len(all)), fmt.Sprintf("Screen %d of %d", idx+1, len(all)))
	kpi2Title := pickLocale(isZH, "规格条目", "Spec Coverage")
	kpi2Sub := pickLocale(isZH, "源自关联文档要点", "Derived from PRD")
	kpi3Title := pickLocale(isZH, "验收完成度", "Readiness")
	kpi3Sub := pickLocale(isZH, "勾选清单实时更新", "Updates live on toggle")
	statusCycle := `["Planned","In Progress","Ready"]`
	if isZH {
		statusCycle = `["待开始","进行中","已就绪"]`
	}

	return fmt.Sprintf(`<!-- weft-tweaks: [{"key":"radius","label":"Card Radius","kind":"range","css_var":"--ds-radius-md","default":12,"min":4,"max":24,"unit":"px"},{"key":"density","label":"Card Padding","kind":"range","css_var":"--card-pad","default":20,"min":12,"max":36,"unit":"px"},{"key":"accent","label":"Accent Color","kind":"color","css_var":"--ds-accent","default":"#A8482A"}] -->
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
    .shell { max-width: 1040px; margin: 0 auto; padding: 24px 20px 56px; display: flex; flex-direction: column; gap: 18px; }
    .topbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; padding-bottom: 14px; border-bottom: 1px solid var(--ds-line, rgba(24,24,27,0.12)); }
    .brand-group { display: flex; align-items: center; gap: 8px; }
    .brand-dot { width: 9px; height: 9px; border-radius: 999px; background: var(--ds-accent, #A8482A); }
    .brand { font-size: 13px; font-weight: 600; color: var(--ds-ink, #18181b); }
    .step-pill { font-size: 11px; padding: 2px 8px; border-radius: 999px; background: var(--ds-surface-alt, #f3f1ec); border: 1px solid var(--ds-line, rgba(24,24,27,0.12)); color: var(--ds-ink-muted, #52525b); }
    .nav { display: flex; flex-wrap: wrap; gap: 6px; }
    .nav-pill { border: 1px solid var(--ds-line, rgba(24,24,27,0.14)); background: var(--ds-surface, #ffffff); color: var(--ds-ink, #18181b); padding: 6px 12px; border-radius: var(--ds-radius-pill, 999px); font-size: 12px; font-weight: 500; cursor: pointer; }
    .nav-pill.active { background: var(--ds-primary, #18181b); color: var(--ds-primary-fg, #ffffff); border-color: transparent; }
    .hero { background: var(--ds-surface, #ffffff); border: 1px solid var(--ds-line, rgba(24,24,27,0.10)); border-radius: var(--ds-radius-lg, 16px); padding: var(--card-pad); display: flex; flex-direction: column; gap: 14px; }
    .hero-top { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 12px; }
    h1 { margin: 0; font-size: clamp(1.45rem, 2.8vw, 2rem); line-height: 1.2; letter-spacing: -0.02em; color: var(--ds-ink, #18181b); }
    h2 { margin: 0; font-size: 0.96rem; font-weight: 600; color: var(--ds-ink, #18181b); }
    h3 { margin: 0; font-size: 0.9rem; font-weight: 600; color: var(--ds-ink, #18181b); }
    .lead { margin: 0; font-size: 0.94rem; color: var(--ds-ink-muted, #3f3f46); }
    .tabs { display: inline-flex; gap: 4px; padding: 3px; border-radius: var(--ds-radius-md, 10px); background: var(--ds-surface-alt, #f3f1ec); border: 1px solid var(--ds-line, rgba(24,24,27,0.10)); }
    .tab-btn { border: 0; background: transparent; padding: 5px 11px; border-radius: var(--ds-radius-sm, 7px); font-size: 12px; font-weight: 500; color: var(--ds-ink-muted, #52525b); cursor: pointer; }
    .tab-btn.active { background: var(--ds-surface, #ffffff); color: var(--ds-ink, #18181b); font-weight: 600; }
    .kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; }
    .kpi-card { background: var(--ds-surface, #ffffff); border: 1px solid var(--ds-line, rgba(24,24,27,0.10)); border-radius: var(--ds-radius-md, 12px); padding: 14px 16px; display: flex; flex-direction: column; gap: 4px; }
    .kpi-label { font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; color: var(--ds-ink-muted, #52525b); }
    .kpi-val { font-size: 1.5rem; font-weight: 700; font-variant-numeric: tabular-nums; color: var(--ds-ink, #18181b); }
    .kpi-sub { font-size: 12px; color: var(--ds-ink-muted, #52525b); }
    .panel { background: var(--ds-surface, #ffffff); border: 1px solid var(--ds-line, rgba(24,24,27,0.10)); border-radius: var(--ds-radius-md, 12px); padding: var(--card-pad); display: flex; flex-direction: column; gap: 12px; }
    .panel-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
    .badge { font-size: 11px; font-weight: 600; padding: 3px 9px; border-radius: 999px; background: var(--ds-surface-alt, #f3f1ec); color: var(--ds-ink-muted, #52525b); border: 1px solid var(--ds-line, rgba(24,24,27,0.10)); }
    .feature-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 12px; }
    .feature-card { background: var(--ds-surface-alt, #f7f5f0); border: 1px solid var(--ds-line, rgba(24,24,27,0.10)); border-radius: var(--ds-radius-md, 10px); padding: 14px; display: flex; flex-direction: column; gap: 8px; }
    .feature-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .step-idx { font-family: ui-monospace, monospace; font-size: 11px; font-weight: 700; color: var(--ds-accent, #A8482A); }
    .status-chip { border: 1px solid var(--ds-line, rgba(24,24,27,0.14)); background: var(--ds-surface, #ffffff); color: var(--ds-ink, #18181b); border-radius: 999px; padding: 3px 9px; font-size: 11px; font-weight: 500; cursor: pointer; }
    .feature-copy { margin: 0; font-size: 0.9rem; color: var(--ds-ink, #18181b); }
    .progress-track { height: 7px; border-radius: 999px; background: var(--ds-surface-alt, #f3f1ec); overflow: hidden; }
    .progress-fill { height: 100%%; border-radius: 999px; background: var(--ds-accent, #A8482A); transition: width 160ms ease; }
    .checklist { display: flex; flex-direction: column; gap: 8px; }
    .chk-row { display: flex; align-items: center; gap: 10px; padding: 9px 12px; border-radius: var(--ds-radius-sm, 8px); border: 1px solid var(--ds-line, rgba(24,24,27,0.08)); background: var(--ds-surface-alt, #f7f5f0); font-size: 0.9rem; cursor: pointer; }
    .chk-row.is-done span { text-decoration: line-through; color: var(--ds-ink-muted, #52525b); }
    .asset-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; }
    .asset-card { margin: 0; overflow: hidden; border-radius: var(--ds-radius-md, 10px); border: 1px solid var(--ds-line, rgba(24,24,27,0.10)); background: var(--ds-surface-alt, #f7f5f0); }
    .asset-card img { display: block; width: 100%%; height: 150px; object-fit: cover; }
    .asset-card figcaption { padding: 8px 10px; display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 11px; }
    .asset-role { text-transform: uppercase; font-weight: 600; color: var(--ds-accent, #A8482A); }
    .asset-label { color: var(--ds-ink-muted, #52525b); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .actions { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding-top: 2px; }
    .btn-primary { border: 1px solid var(--ds-primary, #18181b); background: var(--ds-primary, #18181b); color: var(--ds-primary-fg, #ffffff); padding: 9px 16px; border-radius: var(--ds-radius-md, 10px); font-size: 0.88rem; font-weight: 600; cursor: pointer; }
    .btn-secondary { border: 1px solid var(--ds-line, rgba(24,24,27,0.16)); background: var(--ds-surface, #ffffff); color: var(--ds-ink, #18181b); padding: 9px 14px; border-radius: var(--ds-radius-md, 10px); font-size: 0.88rem; font-weight: 500; cursor: pointer; }
    .state-banner { display: none; padding: 18px; border-radius: var(--ds-radius-md, 12px); border: 1px solid var(--ds-line, rgba(24,24,27,0.16)); background: var(--ds-surface, #ffffff); font-size: 0.9rem; }
    :root[data-weft-state="loading"] [data-state-only="loading"],
    :root[data-weft-state="empty"] [data-state-only="empty"],
    :root[data-weft-state="error"] [data-state-only="error"] { display: block; }
  </style>
</head>
<body>
  <main class="shell">
    <header class="topbar">
      <div class="brand-group">
        <span class="brand-dot" aria-hidden="true"></span>
        <span class="brand">%s</span>
        <span class="step-pill">%s</span>
      </div>
      <nav class="nav" aria-label="Prototype screens">%s</nav>
    </header>

    <div class="state-banner" data-state-only="loading">Loading live workspace state…</div>
    <div class="state-banner" data-state-only="empty">No items configured for this step yet.</div>
    <div class="state-banner" data-state-only="error">Unable to sync changes. Retry or inspect diagnostics.</div>

    <section class="hero">
      <div class="hero-top">
        <h1>%s</h1>
        <div class="tabs" role="tablist" aria-label="Workspace filter">
          <button type="button" class="tab-btn active" data-tab-filter="all">%s</button>
          <button type="button" class="tab-btn" data-tab-filter="highlights">%s</button>
          <button type="button" class="tab-btn" data-tab-filter="checklist">%s</button>
        </div>
      </div>
      %s
      <div class="actions">
        <button type="button" class="btn-primary" data-weft-nav="%s">%s</button>
        <button type="button" class="btn-secondary" id="review-toggle-btn">%s</button>
      </div>
    </section>

    <section class="kpi-grid" aria-label="Screen metrics">
      <div class="kpi-card">
        <span class="kpi-label">%s</span>
        <div class="kpi-val">%d</div>
        <span class="kpi-sub">%s</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">%s</span>
        <div class="kpi-val">%d</div>
        <span class="kpi-sub">%s</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">%s</span>
        <div class="kpi-val" id="kpi-readiness">%d%%</div>
        <span class="kpi-sub">%s</span>
      </div>
    </section>

    %s
  </main>
  <script>
    (function () {
      var tabs = document.querySelectorAll('[data-tab-filter]');
      var panels = document.querySelectorAll('[data-panel]');
      tabs.forEach(function (btn) {
        btn.addEventListener('click', function () {
          tabs.forEach(function (b) { b.classList.remove('active'); });
          btn.classList.add('active');
          var target = btn.getAttribute('data-tab-filter');
          panels.forEach(function (p) {
            p.style.display = (target === 'all' || p.getAttribute('data-panel') === target) ? '' : 'none';
          });
        });
      });

      var checks = document.querySelectorAll('input[data-prd-chk="1"]');
      var bar = document.getElementById('chk-bar');
      var sum = document.getElementById('chk-summary');
      var kpi = document.getElementById('kpi-readiness');
      function updateChecklist() {
        var total = checks.length || 1;
        var done = 0;
        checks.forEach(function (c) {
          if (c.checked) done++;
          if (c.parentElement) c.parentElement.classList.toggle('is-done', c.checked);
        });
        var pct = Math.round((done / total) * 100);
        if (bar) bar.style.width = pct + '%%';
        if (sum) sum.textContent = done + ' / ' + total + ' (' + pct + '%%)';
        if (kpi) kpi.textContent = pct + '%%';
      }
      checks.forEach(function (c) { c.addEventListener('change', updateChecklist); });

      var states = %s;
      document.querySelectorAll('[data-cycle-status="1"]').forEach(function (btn) {
        var idx = 1;
        btn.addEventListener('click', function () {
          idx = (idx + 1) %% states.length;
          btn.textContent = states[idx];
        });
      });

      var revBtn = document.getElementById('review-toggle-btn');
      if (revBtn) {
        var reviewed = false;
        revBtn.addEventListener('click', function () {
          reviewed = !reviewed;
          revBtn.textContent = reviewed ? %q : %q;
        });
      }
    })();
  </script>
</body>
</html>`,
		html.EscapeString(sec.Title), html.EscapeString(projTitle),
		html.EscapeString(projTitle), html.EscapeString(stepLabel), navBuf.String(),
		html.EscapeString(sec.Title), tabAll, tabHi, tabChk,
		leadBuf.String(), html.EscapeString(nextSec.Slug), html.EscapeString(ctaNext), html.EscapeString(btnReview),
		kpi1Title, len(all), kpi1Sub,
		kpi2Title, totalPoints, kpi2Sub,
		kpi3Title, readinessPct, kpi3Sub,
		bodyBuf.String(),
		statusCycle, btnReviewed, btnReview,
	)
}
