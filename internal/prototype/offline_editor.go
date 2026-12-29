package prototype

import (
	"fmt"
	"html"
	"regexp"
	"strings"
	"unicode"

	"github.com/yeisme/weft/internal/domain"
)

var (
	firstH1Re       = regexp.MustCompile(`(?is)(<h1\b[^>]*>)(.*?)(</h1>)`)
	headlineZHRe    = regexp.MustCompile(`(?:主?标题改为|把标题改成|改标题为|标题改成)[：:\s]*["“”'‘’]?([^"“”'‘’\n；;，,。！？!?]+)`)
	headlineENRe    = regexp.MustCompile(`(?i)(?:\btitle\s*:\s*|\brename\s+(?:title\s+)?to\s+)["']?([^"'\n;,.!?]+)`)
	bodyCloseRe     = regexp.MustCompile(`(?i)</body>`)
	mainCloseRe     = regexp.MustCompile(`(?i)</main>`)
	shellOpenRe     = regexp.MustCompile(`(?i)<(?:main\b[^>]*|div\b[^>]*class=["'][^"']*\b(?:shell|wrap)\b[^"']*["'][^>]*|body\b[^>]*)>`)
	defaultSecRe    = regexp.MustCompile(`(?is)(<section\b[^>]*data-state-only=["']default["'][^>]*>[\s\S]*?)(</section>)`)
	themeOverrideRe = regexp.MustCompile(`(?is)<style\b[^>]*data-weft-theme-override=["'][^"']*["'][^>]*>[\s\S]*?</style>`)
	densityStyleRe  = regexp.MustCompile(`(?is)<style\b[^>]*data-weft-density=["'][^"']*["'][^>]*>[\s\S]*?</style>`)
	blockStyleRe    = regexp.MustCompile(`(?is)<style\b[^>]*data-weft-blk-styles=["'][^"']*["'][^>]*>[\s\S]*?</style>\n?`)
	radiusStyleRe   = regexp.MustCompile(`(?is)<style\b[^>]*data-weft-radius=["'][^"']*["'][^>]*>[\s\S]*?</style>`)
	revisionNoteRe  = regexp.MustCompile(`(?s)\n?<!--\s*weft-revision-note:[\s\S]*?-->\n?`)
)

// ApplyOfflineStructuralEdit parses Chinese and English edit instructions and performs real,
// visible, token-driven HTML/CSS transformations inside the screen while preserving weft-tweaks
// declarations and data-weft-nav attributes.
func ApplyOfflineStructuralEdit(curHTML, prompt string, queued []domain.PrototypeAnnotation) (newHTML string, summary string) {
	trimmed := strings.TrimSpace(prompt)
	if trimmed == "" && len(queued) == 0 {
		return curHTML, "No changes requested"
	}

	out := curHTML
	isZH := hasCJK(trimmed)
	if !isZH && len(queued) > 0 {
		isZH = hasCJK(queued[0].Body)
	}
	lower := strings.ToLower(trimmed)
	uid := fmt.Sprintf("w%d", len(curHTML)%9973+100)

	var changes []string
	needsBlockCSS := false
	matchedStructural := false

	// 1. Headline / Copy update
	if newHeadline := extractHeadlineUpdate(trimmed); newHeadline != "" {
		esc := html.EscapeString(newHeadline)
		if firstH1Re.MatchString(out) {
			replaced := false
			out = firstH1Re.ReplaceAllStringFunc(out, func(m string) string {
				if replaced {
					return m
				}
				replaced = true
				sub := firstH1Re.FindStringSubmatch(m)
				return sub[1] + esc + sub[3]
			})
		} else {
			out = injectAtBodyTop(out, fmt.Sprintf("<h1>%s</h1>", esc))
		}
		matchedStructural = true
		if isZH {
			changes = append(changes, fmt.Sprintf("标题改成「%s」", newHeadline))
		} else {
			changes = append(changes, fmt.Sprintf("Title changed to %q", newHeadline))
		}
	}

	// 2. Style & Theme adjustments
	if matchesAny(lower, "暗色", "深色", "暗黑", "黑夜", "夜间", "dark", "midnight", "night") &&
		!matchesAny(lower, "浅色", "亮色", "日间", "light mode", "light surface") {
		darkCSS := `<style data-weft-theme-override="dark">
  :root {
    --ds-bg: #101216;
    --ds-surface: #181B22;
    --ds-surface-alt: #212630;
    --ds-ink: #F4F4F5;
    --ds-ink-muted: #A1A1AA;
    --ds-line: rgba(255,255,255,0.12);
    --ds-primary: #F4F4F5;
    --ds-primary-fg: #101216;
    --ds-accent: #E07A5F;
    --ds-ok: #34D399;
  }
  body { background: var(--ds-bg); color: var(--ds-ink); }
</style>`
		out = themeOverrideRe.ReplaceAllString(out, "")
		out = injectIntoHead(out, darkCSS)
		matchedStructural = true
		changes = append(changes, pickLocale(isZH, "换成深色", "Switched to dark"))
	} else if matchesAny(lower, "浅色", "亮色", "日间", "light mode", "light surface") {
		out = themeOverrideRe.ReplaceAllString(out, "")
		lightCSS := `<style data-weft-theme-override="light">
  :root {
    --ds-bg: #FAF9F6;
    --ds-surface: #FFFFFF;
    --ds-surface-alt: #F3F1EC;
    --ds-ink: #18181B;
    --ds-ink-muted: #52525B;
    --ds-line: rgba(24,24,27,0.12);
    --ds-primary: #18181B;
    --ds-primary-fg: #FFFFFF;
  }
  body { background: var(--ds-bg); color: var(--ds-ink); }
</style>`
		out = injectIntoHead(out, lightCSS)
		matchedStructural = true
		changes = append(changes, pickLocale(isZH, "换成浅色", "Switched to light"))
	}

	if matchesAny(lower, "紧凑", "compact", "dense") {
		out = densityStyleRe.ReplaceAllString(out, "")
		out = injectIntoHead(out, `<style data-weft-density="compact">
  :root { --card-pad: 12px; }
  .shell, .wrap { padding: 14px 16px 28px; gap: 10px; }
  .card, .tier { padding: 12px; gap: 10px; }
  .open { padding: 36px 0 28px; }
  .line { min-height: 44px; padding: 2px 0; }
  .part + .part, .weft-blk { margin-top: 24px; }
</style>`)
		matchedStructural = true
		changes = append(changes, pickLocale(isZH, "排得紧一些", "Set closer together"))
	} else if matchesAny(lower, "宽松", "spacious", "airy", "呼吸感") {
		out = densityStyleRe.ReplaceAllString(out, "")
		out = injectIntoHead(out, `<style data-weft-density="spacious">
  :root { --card-pad: 28px; }
  .shell, .wrap { padding: 36px 28px 64px; gap: 26px; }
  .card, .tier { padding: 28px; gap: 18px; }
  .open { padding: 112px 0 96px; }
  .line { min-height: 72px; padding: 14px 0; }
  .part + .part, .weft-blk { margin-top: 72px; }
</style>`)
		matchedStructural = true
		changes = append(changes, pickLocale(isZH, "排得松一些", "Set further apart"))
	}

	if matchesAny(lower, "圆角", "rounded", "柔和") {
		out = radiusStyleRe.ReplaceAllString(out, "")
		out = injectIntoHead(out, `<style data-weft-radius="rounded">
  :root { --ds-radius-sm: 10px; --ds-radius-md: 16px; --ds-radius-lg: 24px; }
</style>`)
		matchedStructural = true
		changes = append(changes, pickLocale(isZH, "圆角大一些", "Rounder corners"))
	} else if matchesAny(lower, "直角", "锋利", "sharp", "square") {
		out = radiusStyleRe.ReplaceAllString(out, "")
		out = injectIntoHead(out, `<style data-weft-radius="sharp">
  :root { --ds-radius-sm: 2px; --ds-radius-md: 4px; --ds-radius-lg: 6px; }
</style>`)
		matchedStructural = true
		changes = append(changes, pickLocale(isZH, "换成直角", "Square corners"))
	}

	// 3. Structural section insertions
	if matchesAny(lower, "导航", "顶部", "navbar", "header") {
		needsBlockCSS = true
		matchedStructural = true
		out = injectAtBodyTop(out, buildNavbarBlock(uid, isZH))
		changes = append(changes, pickLocale(isZH, "加了顶栏", "Added a top bar"))
	}
	if matchesAny(lower, "首屏", "banner", "hero", "行动召唤", "cta", "横幅") {
		needsBlockCSS = true
		matchedStructural = true
		out = injectIntoMainOrBody(out, buildHeroBannerBlock(uid, isZH))
		changes = append(changes, pickLocale(isZH, "加了一段开场", "Added an opening"))
	}
	if matchesAny(lower, "指标", "kpi", "数据", "stats", "dashboard", "看板") {
		needsBlockCSS = true
		matchedStructural = true
		out = injectIntoMainOrBody(out, buildKPIBlock(uid, isZH))
		changes = append(changes, pickLocale(isZH, "加了一排数字", "Added a row of figures"))
	}
	if matchesAny(lower, "定价", "价格", "pricing", "套餐", "tier", "计费") {
		needsBlockCSS = true
		matchedStructural = true
		out = injectIntoMainOrBody(out, buildPricingBlock(uid, isZH))
		changes = append(changes, pickLocale(isZH, "加了三档价格", "Added three plans"))
	}
	if matchesAny(lower, "表单", "登录", "注册", "支付", "form", "checkout", "input", "login") {
		needsBlockCSS = true
		matchedStructural = true
		out = injectIntoMainOrBody(out, buildFormBlock(uid, isZH))
		changes = append(changes, pickLocale(isZH, "加了一张表单", "Added a form"))
	}
	if matchesAny(lower, "表格", "列表", "table", "list", "订单", "明细") {
		needsBlockCSS = true
		matchedStructural = true
		out = injectIntoMainOrBody(out, buildTableBlock(uid, isZH))
		changes = append(changes, pickLocale(isZH, "加了一张能筛选的表", "Added a table with a filter"))
	}
	if matchesAny(lower, "时间线", "步骤", "流程", "timeline", "roadmap", "onboarding", "路线图") {
		needsBlockCSS = true
		matchedStructural = true
		out = injectIntoMainOrBody(out, buildTimelineBlock(uid, isZH))
		changes = append(changes, pickLocale(isZH, "加了几个步骤", "Added steps"))
	}
	if matchesAny(lower, "问答", "faq", "折叠", "accordion", "常见问题") {
		needsBlockCSS = true
		matchedStructural = true
		out = injectIntoMainOrBody(out, buildFAQBlock(uid, isZH))
		changes = append(changes, pickLocale(isZH, "加了常见问题", "Added questions and answers"))
	}

	// 4. Queued element-pinned annotations rendered visibly as applied updates
	if len(queued) > 0 {
		needsBlockCSS = true
		matchedStructural = true
		out = injectIntoMainOrBody(out, buildQueuedAnnotationsBlock(uid, queued, isZH))
		if isZH {
			changes = append(changes, fmt.Sprintf("把 %d 条批注写进了页面", len(queued)))
		} else {
			changes = append(changes, fmt.Sprintf("Wrote %d of the notes into the page", len(queued)))
		}
	}

	// 5. Without a model nothing else can be read out of the words: a part holds the place for what was asked.
	if !matchedStructural && trimmed != "" {
		needsBlockCSS = true
		out = injectIntoMainOrBody(out, buildCustomFeatureBlock(uid, trimmed, isZH))
		changes = append(changes, pickLocale(isZH, "加了一块新内容", "Added a new part"))
	}

	if needsBlockCSS {
		// One look for all parts of a screen, also for those that were put in before it changed.
		out = injectIntoHead(blockStyleRe.ReplaceAllString(out, ""), offlineBlockBaseCSS)
	}

	// Preserve revision metadata comment cleanly while guaranteeing visible DOM diff above.
	note := trimmed
	if note == "" && len(queued) > 0 {
		note = queued[0].Body
	}
	if note != "" {
		out = revisionNoteRe.ReplaceAllString(out, "\n")
		out = strings.TrimRight(out, "\n") + fmt.Sprintf("\n<!-- weft-revision-note: %s -->\n", strings.ReplaceAll(note, "-->", "--"))
	}

	out = preserveTweaksDeclaration(curHTML, out)
	if len(changes) == 0 {
		summary = pickLocale(isZH, "改了结构", "Changed the structure")
	} else {
		sep := "; "
		if isZH {
			sep = "、"
		}
		summary = strings.Join(changes, sep)
	}
	return out, summary
}

func hasCJK(s string) bool {
	for _, r := range s {
		if unicode.Is(unicode.Han, r) {
			return true
		}
	}
	return false
}

func pickLocale(isZH bool, zh, en string) string {
	if isZH {
		return zh
	}
	return en
}

func matchesAny(lower string, needles ...string) bool {
	for _, n := range needles {
		if strings.Contains(lower, n) {
			return true
		}
	}
	return false
}

func extractHeadlineUpdate(prompt string) string {
	if m := headlineZHRe.FindStringSubmatch(prompt); len(m) == 2 {
		return strings.TrimSpace(m[1])
	}
	if m := headlineENRe.FindStringSubmatch(prompt); len(m) == 2 {
		return strings.TrimSpace(m[1])
	}
	return ""
}

func injectAtBodyTop(rawHTML, block string) string {
	if loc := shellOpenRe.FindStringIndex(rawHTML); loc != nil {
		return rawHTML[:loc[1]] + "\n" + block + "\n" + rawHTML[loc[1]:]
	}
	return block + "\n" + rawHTML
}

func injectIntoMainOrBody(rawHTML, block string) string {
	if locs := mainCloseRe.FindAllStringIndex(rawHTML, -1); len(locs) > 0 {
		last := locs[len(locs)-1]
		return rawHTML[:last[0]] + "\n" + block + "\n" + rawHTML[last[0]:]
	}
	if loc := defaultSecRe.FindStringSubmatchIndex(rawHTML); len(loc) >= 6 {
		// loc[4]:loc[5] is the closing </section> of data-state-only="default"
		return rawHTML[:loc[4]] + "\n" + block + "\n" + rawHTML[loc[4]:]
	}
	if locs := bodyCloseRe.FindAllStringIndex(rawHTML, -1); len(locs) > 0 {
		last := locs[len(locs)-1]
		return rawHTML[:last[0]] + "\n" + block + "\n" + rawHTML[last[0]:]
	}
	return rawHTML + "\n" + block + "\n"
}
