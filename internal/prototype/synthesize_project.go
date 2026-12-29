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
	Assets []linkedAssetRef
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
			Paragraphs: []string{summary},
		}}
	}
	// Limit to 4 crisp navigable screens (Overview + up to 3 top sections)
	if len(sections) > 4 {
		sections = sections[:4]
	}

	// Only a picture can stand on a screen. Those that are written into a section stay there, the others of the
	// document, its cover first, are on the first screen.
	assetIDs := make([]string, 0, len(proj.Assets)+1)
	seenAsset := map[string]bool{}
	picture := func(ref linkedAssetRef) (linkedAssetRef, bool) {
		asset, err := s.store.GetAsset(ctx, ref.AssetID)
		if err != nil {
			return ref, false
		}
		if !seenAsset[asset.ID] {
			seenAsset[asset.ID] = true
			assetIDs = append(assetIDs, asset.ID)
		}
		ref.Label = firstNonEmpty(ref.Label, asset.Title)
		return ref, asset.Blob != nil && asset.Blob.MediaKind == "image"
	}
	for i := range sections {
		pictures := sections[i].Assets[:0]
		for _, ref := range sections[i].Assets {
			if shown, ok := picture(ref); ok {
				pictures = append(pictures, shown)
			}
		}
		sections[i].Assets = pictures
	}
	others := make([]linkedAssetRef, 0, len(proj.Assets)+1)
	if cover := strings.TrimSpace(proj.CoverAssetID); cover != "" {
		others = append(others, linkedAssetRef{AssetID: cover})
	}
	for _, a := range proj.Assets {
		others = append(others, linkedAssetRef{AssetID: a.AssetID})
	}
	for _, ref := range others {
		if ref.AssetID == "" || seenAsset[ref.AssetID] {
			continue
		}
		if shown, ok := picture(ref); ok {
			sections[0].Assets = append(sections[0].Assets, shown)
		}
	}

	isZH := strings.HasPrefix(strings.ToLower(strings.TrimSpace(req.Locale)), "zh") ||
		hasCJK(proj.Title) || hasCJK(stripFencedBlocks(proj.MarkdownDoc))

	title := firstNonEmpty(strings.TrimSpace(req.Title), proj.Title+pickLocale(isZH, " 原型", " prototype"))
	dev := firstNonEmpty(strings.TrimSpace(req.DeviceType), string(domain.DeviceDesktop))
	kind := firstNonEmpty(strings.TrimSpace(req.ArtifactKind), string(domain.ArtifactPrototype))
	seedFalse := false

	proto, err := s.CreatePrototype(ctx, apitypes.CreatePrototypeRequest{
		Title:          title,
		Summary:        firstNonEmpty(summary, pickLocale(isZH, fmt.Sprintf("由文档《%s》生成，共 %d 屏。", proj.Title, len(sections)), fmt.Sprintf("Made from the document %q, %d screens.", proj.Title, len(sections)))),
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

	ds := s.designSystemOf(ctx, proto)
	createdScreens := make([]domain.PrototypeScreen, 0, len(sections))
	for idx, sec := range sections {
		nextSec := sections[(idx+1)%len(sections)]
		screenHTML := renderPRDSectionScreenHTML(proj.Title, sec, sections, idx, nextSec, isZH, ds)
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
	inFormula := false
	for _, rawLine := range lines {
		if fence.skip(rawLine) {
			continue
		}
		ln := strings.TrimSpace(rawLine)
		if strings.HasPrefix(ln, "$$") {
			// A formula on lines of its own ends at the next pair of signs.
			inFormula = !inFormula && !(len(ln) > 4 && strings.HasSuffix(ln, "$$"))
			continue
		}
		if inFormula {
			continue
		}
		if m := assetLineRe.FindStringSubmatch(ln); m != nil {
			current.Assets = append(current.Assets, linkedAssetRef{AssetID: m[2], Label: strings.TrimSpace(m[1])})
			hasRootContent = true
			continue
		}
		if strings.HasPrefix(ln, "# ") {
			if h := proseWords(ln[2:]); h != "" && len(sections) == 0 && !hasRootContent {
				current.Title = h
			}
			continue
		}
		if strings.HasPrefix(ln, "## ") {
			if hasRootContent || len(current.Bullets) > 0 || len(current.Checklist) > 0 || len(sections) == 0 {
				sections = append(sections, current)
			}
			h := proseWords(ln[3:])
			current = prdSection{Title: firstNonEmpty(h, fmt.Sprintf("%d", len(sections)+1)), Slug: makeSlug(h, len(sections))}
			hasRootContent = true
			continue
		}
		if strings.HasPrefix(ln, "#") {
			continue
		}
		words, box, bullet := ln, "", false
		if strings.HasPrefix(ln, "- ") || strings.HasPrefix(ln, "* ") {
			words, bullet = strings.TrimSpace(ln[2:]), true
			if len(words) > 3 && words[0] == '[' && words[2] == ']' && strings.ContainsRune(" xX", rune(words[1])) {
				box, words = words[1:2], words[3:]
			}
		}
		if words = proseWords(words); words == "" {
			continue
		}
		switch {
		case box != "":
			current.Checklist = append(current.Checklist, struct {
				Done bool
				Text string
			}{Done: box != " ", Text: words})
		case bullet:
			current.Bullets = append(current.Bullets, words)
		case len(current.Paragraphs) < 4:
			current.Paragraphs = append(current.Paragraphs, words)
		}
		hasRootContent = true
	}
	if hasRootContent || len(current.Bullets) > 0 || len(current.Checklist) > 0 || len(sections) == 0 {
		sections = append(sections, current)
	}
	return sections
}

type linkedAssetRef struct {
	AssetID string
	Label   string
}

// renderPRDSectionScreenHTML makes one screen of one section: what is written there and nothing made up around it.
func renderPRDSectionScreenHTML(projTitle string, sec prdSection, all []prdSection, idx int, nextSec prdSection, isZH bool, ds *domain.DesignSystem) string {
	esc := html.EscapeString
	var nav strings.Builder
	for _, item := range all {
		here := fmt.Sprintf(` data-weft-nav="%s"`, esc(item.Slug))
		if item.Slug == sec.Slug {
			here = ` aria-current="page"`
		}
		nav.WriteString(fmt.Sprintf("\n      <button class=\"tab\" type=\"button\"%s>%s</button>", here, esc(item.Title)))
	}
	nav.WriteString("\n    ")

	lead := make([]string, 0, len(sec.Paragraphs))
	for _, p := range sec.Paragraphs {
		lead = append(lead, "<p>"+esc(p)+"</p>")
	}
	acts := ""
	if len(all) > 1 {
		acts = fmt.Sprintf(`<div class="acts"><button class="go" type="button" data-weft-nav="%s">%s</button></div>`,
			esc(nextSec.Slug), esc(pickLocale(isZH, "接着看："+nextSec.Title, "Go on to "+nextSec.Title)))
	}

	var parts strings.Builder
	part := func(name, beside, body string) {
		parts.WriteString("\n    <section class=\"part\">\n      <header><h2>" + esc(name) + "</h2>" + beside + "</header>\n      " + body + "\n    </section>")
	}
	if len(sec.Bullets) > 0 {
		turn := pickLocale(isZH, "还没开始|在做|做好了", "Not started|Under way|Done")
		var rows strings.Builder
		for i, text := range sec.Bullets {
			rows.WriteString(fmt.Sprintf("\n        <div class=\"line\"><span class=\"no\">%d</span><p>%s</p><button type=\"button\" data-turn=\"%s\">%s</button></div>",
				i+1, esc(text), esc(turn), esc(strings.SplitN(turn, "|", 2)[0])))
		}
		part(pickLocale(isZH, "要点", "Points"), "", "<div>"+rows.String()+"\n      </div>")
	} else if idx == 0 && len(all) > 1 {
		// The first screen has nothing of its own to list: then it says what the others hold.
		var rows strings.Builder
		for _, item := range all[1:] {
			about := ""
			if len(item.Paragraphs) > 0 {
				about = "<p>" + esc(item.Paragraphs[0]) + "</p>"
			}
			rows.WriteString(fmt.Sprintf("\n        <div class=\"line\"><div><p>%s</p>%s</div><button class=\"say\" type=\"button\" data-weft-nav=\"%s\">%s</button></div>",
				esc(item.Title), about, esc(item.Slug), esc(pickLocale(isZH, "打开", "Open"))))
		}
		part(pickLocale(isZH, "里面有什么", "What is inside"), "", "<div>"+rows.String()+"\n      </div>")
	}
	if len(sec.Checklist) > 0 {
		done := 0
		var rows strings.Builder
		for _, item := range sec.Checklist {
			ticked := ""
			if item.Done {
				done++
				ticked = " checked"
			}
			rows.WriteString(fmt.Sprintf("\n        <div class=\"line\"><label><input type=\"checkbox\"%s><span>%s</span></label></div>", ticked, esc(item.Text)))
		}
		part(pickLocale(isZH, "要做的", "To do"), fmt.Sprintf(`<p class="quiet"><span data-done>%d</span> / %d</p>`, done, len(sec.Checklist)), "<div>"+rows.String()+"\n      </div>")
	}
	if len(sec.Assets) > 0 {
		var figures strings.Builder
		for _, a := range sec.Assets[:min(4, len(sec.Assets))] {
			name := esc(firstNonEmpty(a.Label, projTitle))
			figures.WriteString(fmt.Sprintf("\n        <figure><img src=\"weft://asset/%s\" alt=\"%s\"><figcaption class=\"quiet\">%s</figcaption></figure>", esc(a.AssetID), name, name))
		}
		part(pickLocale(isZH, "图", "Pictures"), "", "<div class=\"pictures\">"+figures.String()+"\n      </div>")
	}

	return fillStarter("section.html", isZH, map[string]string{
		"accent":  accentOf(ds),
		"project": esc(projTitle),
		"title":   esc(sec.Title),
		"nav":     nav.String(),
		"step":    fmt.Sprintf("%d / %d", idx+1, len(all)),
		"lead":    strings.Join(lead, "\n    "),
		"acts":    acts,
		"parts":   parts.String() + "\n  ",
	})
}
