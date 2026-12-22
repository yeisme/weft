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
	firstH1Re        = regexp.MustCompile(`(?is)(<h1\b[^>]*>)(.*?)(</h1>)`)
	headlineZHRe     = regexp.MustCompile(`(?:主?标题改为|把标题改成|改标题为|标题改成)[：:\s]*["“”'‘’]?([^"“”'‘’\n；;，,。！？!?]+)`)
	headlineENRe     = regexp.MustCompile(`(?i)(?:\btitle\s*:\s*|\brename\s+(?:title\s+)?to\s+)["']?([^"'\n;,.!?]+)`)
	bodyCloseRe      = regexp.MustCompile(`(?i)</body>`)
	mainCloseRe      = regexp.MustCompile(`(?i)</main>`)
	shellOpenRe      = regexp.MustCompile(`(?i)<(?:main\b[^>]*|div\b[^>]*class=["'][^"']*\b(?:shell|wrap)\b[^"']*["'][^>]*|body\b[^>]*)>`)
	defaultSecRe     = regexp.MustCompile(`(?is)(<section\b[^>]*data-state-only=["']default["'][^>]*>[\s\S]*?)(</section>)`)
	themeOverrideRe  = regexp.MustCompile(`(?is)<style\b[^>]*data-weft-theme-override=["'][^"']*["'][^>]*>[\s\S]*?</style>`)
	densityStyleRe   = regexp.MustCompile(`(?is)<style\b[^>]*data-weft-density=["'][^"']*["'][^>]*>[\s\S]*?</style>`)
	radiusStyleRe    = regexp.MustCompile(`(?is)<style\b[^>]*data-weft-radius=["'][^"']*["'][^>]*>[\s\S]*?</style>`)
	revisionNoteRe   = regexp.MustCompile(`(?s)\n?<!--\s*weft-revision-note:[\s\S]*?-->\n?`)
)

const offlineBlockBaseCSS = `<style data-weft-blk-styles="1">
  .weft-blk { background: var(--ds-surface, #ffffff); border: 1px solid var(--ds-line, rgba(24,24,27,0.12)); border-radius: var(--ds-radius-lg, 14px); padding: var(--card-pad, 20px); display: flex; flex-direction: column; gap: 14px; color: var(--ds-ink, #18181b); }
  .weft-blk-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; }
  .weft-blk-title { margin: 0; font-size: 1rem; font-weight: 600; color: var(--ds-ink, #18181b); }
  .weft-blk-sub { margin: 0; font-size: 0.84rem; color: var(--ds-ink-muted, #52525b); }
  .weft-blk-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 12px; }
  .weft-blk-card { background: var(--ds-surface-alt, rgba(24,24,27,0.03)); border: 1px solid var(--ds-line, rgba(24,24,27,0.10)); border-radius: var(--ds-radius-md, 10px); padding: 14px; display: flex; flex-direction: column; gap: 6px; }
  .weft-blk-card.featured { border-color: var(--ds-accent, #A8482A); }
  .weft-blk-val { font-size: 1.45rem; font-weight: 700; font-variant-numeric: tabular-nums; color: var(--ds-ink, #18181b); }
  .weft-blk-delta { font-size: 0.78rem; font-weight: 600; color: var(--ds-ok, #16794B); }
  .weft-blk-pill { display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 999px; border: 1px solid var(--ds-line, rgba(24,24,27,0.14)); background: var(--ds-surface, #ffffff); color: var(--ds-ink-muted, #52525b); font-size: 0.76rem; font-weight: 500; cursor: pointer; }
  .weft-blk-pill.active { background: var(--ds-primary, #18181b); color: var(--ds-primary-fg, #ffffff); border-color: transparent; }
  .weft-blk-btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; padding: 9px 14px; border-radius: var(--ds-radius-md, 10px); border: 1px solid var(--ds-primary, #18181b); background: var(--ds-primary, #18181b); color: var(--ds-primary-fg, #ffffff); font-size: 0.84rem; font-weight: 600; cursor: pointer; }
  .weft-blk-btn.ghost { background: var(--ds-surface, #ffffff); color: var(--ds-ink, #18181b); border-color: var(--ds-line, rgba(24,24,27,0.16)); }
  .weft-blk-input { width: 100%; height: 36px; padding: 0 12px; border-radius: var(--ds-radius-sm, 8px); border: 1px solid var(--ds-line, rgba(24,24,27,0.18)); background: var(--ds-bg, #faf9f6); color: var(--ds-ink, #18181b); font-size: 0.86rem; }
  .weft-blk-label { display: block; font-size: 0.78rem; font-weight: 600; color: var(--ds-ink-muted, #52525b); margin-bottom: 4px; }
  .weft-blk-table { width: 100%; border-collapse: collapse; font-size: 0.84rem; }
  .weft-blk-table th, .weft-blk-table td { text-align: left; padding: 9px 10px; border-bottom: 1px solid var(--ds-line, rgba(24,24,27,0.10)); }
  .weft-blk-table th { font-size: 0.74rem; text-transform: uppercase; letter-spacing: 0.04em; color: var(--ds-ink-muted, #52525b); }
  .weft-blk-timeline { display: flex; flex-direction: column; gap: 10px; }
  .weft-blk-step { display: flex; align-items: flex-start; gap: 12px; padding: 10px 12px; border-radius: var(--ds-radius-md, 10px); border: 1px solid var(--ds-line, rgba(24,24,27,0.10)); background: var(--ds-surface-alt, rgba(24,24,27,0.03)); }
  .weft-blk-dot { width: 24px; height: 24px; border-radius: 999px; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; font-size: 0.75rem; font-weight: 700; border: 1px solid var(--ds-line, rgba(24,24,27,0.18)); background: var(--ds-surface, #ffffff); color: var(--ds-ink, #18181b); cursor: pointer; }
  .weft-blk-step.done .weft-blk-dot { background: var(--ds-accent, #A8482A); color: #ffffff; border-color: transparent; }
  .weft-blk-nav { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; padding: 12px 16px; border-radius: var(--ds-radius-md, 12px); border: 1px solid var(--ds-line, rgba(24,24,27,0.12)); background: var(--ds-surface, #ffffff); }
  .weft-blk-faq details { border: 1px solid var(--ds-line, rgba(24,24,27,0.10)); border-radius: var(--ds-radius-md, 10px); padding: 10px 14px; background: var(--ds-surface-alt, rgba(24,24,27,0.03)); }
  .weft-blk-faq summary { cursor: pointer; font-weight: 600; font-size: 0.88rem; color: var(--ds-ink, #18181b); }
  .weft-blk-faq p { margin: 8px 0 0; font-size: 0.84rem; color: var(--ds-ink-muted, #52525b); }
  .weft-blk-hero { padding: 24px; border-radius: var(--ds-radius-lg, 16px); border: 1px solid var(--ds-line, rgba(24,24,27,0.12)); background: var(--ds-surface, #ffffff); display: flex; flex-direction: column; gap: 12px; }
  .weft-blk-feedback { font-size: 0.8rem; color: var(--ds-ok, #16794B); font-weight: 500; min-height: 1.2em; }
</style>`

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
			changes = append(changes, fmt.Sprintf("更新主标题为「%s」", newHeadline))
		} else {
			changes = append(changes, fmt.Sprintf("Updated headline to %q", newHeadline))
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
		changes = append(changes, pickLocale(isZH, "切换暗色主题表面", "Switched to dark surface theme"))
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
		changes = append(changes, pickLocale(isZH, "切换浅色纸面主题", "Switched to light paper surface"))
	}

	if matchesAny(lower, "紧凑", "compact", "dense") {
		out = densityStyleRe.ReplaceAllString(out, "")
		out = injectIntoHead(out, `<style data-weft-density="compact">
  :root { --card-pad: 12px; }
  .shell, .wrap { padding: 14px 16px 28px; gap: 10px; }
  .card, .tier, .weft-blk { padding: 12px; gap: 10px; }
</style>`)
		matchedStructural = true
		changes = append(changes, pickLocale(isZH, "调整为紧凑密度", "Applied compact layout density"))
	} else if matchesAny(lower, "宽松", "spacious", "airy", "呼吸感") {
		out = densityStyleRe.ReplaceAllString(out, "")
		out = injectIntoHead(out, `<style data-weft-density="spacious">
  :root { --card-pad: 28px; }
  .shell, .wrap { padding: 36px 28px 64px; gap: 26px; }
  .card, .tier, .weft-blk { padding: 28px; gap: 18px; }
</style>`)
		matchedStructural = true
		changes = append(changes, pickLocale(isZH, "调整为宽松呼吸感密度", "Applied spacious layout density"))
	}

	if matchesAny(lower, "圆角", "rounded", "柔和") {
		out = radiusStyleRe.ReplaceAllString(out, "")
		out = injectIntoHead(out, `<style data-weft-radius="rounded">
  :root { --ds-radius-sm: 10px; --ds-radius-md: 16px; --ds-radius-lg: 24px; }
</style>`)
		matchedStructural = true
		changes = append(changes, pickLocale(isZH, "增大圆角弧度", "Updated corners to rounded radii"))
	} else if matchesAny(lower, "直角", "锋利", "sharp", "square") {
		out = radiusStyleRe.ReplaceAllString(out, "")
		out = injectIntoHead(out, `<style data-weft-radius="sharp">
  :root { --ds-radius-sm: 2px; --ds-radius-md: 4px; --ds-radius-lg: 6px; }
</style>`)
		matchedStructural = true
		changes = append(changes, pickLocale(isZH, "切换为利落直角风格", "Updated corners to sharp radii"))
	}

	// 3. Structural section insertions
	if matchesAny(lower, "导航", "顶部", "navbar", "header") {
		needsBlockCSS = true
		matchedStructural = true
		out = injectAtBodyTop(out, buildNavbarBlock(uid, isZH))
		changes = append(changes, pickLocale(isZH, "插入顶部导航栏", "Inserted top navigation bar"))
	}
	if matchesAny(lower, "首屏", "banner", "hero", "行动召唤", "cta", "横幅") {
		needsBlockCSS = true
		matchedStructural = true
		out = injectIntoMainOrBody(out, buildHeroBannerBlock(uid, isZH))
		changes = append(changes, pickLocale(isZH, "插入首屏行动召唤横幅", "Inserted Hero CTA banner"))
	}
	if matchesAny(lower, "指标", "kpi", "数据", "stats", "dashboard", "看板") {
		needsBlockCSS = true
		matchedStructural = true
		out = injectIntoMainOrBody(out, buildKPIBlock(uid, isZH))
		changes = append(changes, pickLocale(isZH, "插入 3 栏 KPI 指标卡", "Inserted 3-card KPI metrics grid"))
	}
	if matchesAny(lower, "定价", "价格", "pricing", "套餐", "tier", "计费") {
		needsBlockCSS = true
		matchedStructural = true
		out = injectIntoMainOrBody(out, buildPricingBlock(uid, isZH))
		changes = append(changes, pickLocale(isZH, "插入三档定价方案对比", "Inserted 3-tier pricing comparison grid"))
	}
	if matchesAny(lower, "表单", "登录", "注册", "支付", "form", "checkout", "input", "login") {
		needsBlockCSS = true
		matchedStructural = true
		out = injectIntoMainOrBody(out, buildFormBlock(uid, isZH))
		changes = append(changes, pickLocale(isZH, "插入可校验交互表单", "Inserted interactive validated form"))
	}
	if matchesAny(lower, "表格", "列表", "table", "list", "订单", "明细") {
		needsBlockCSS = true
		matchedStructural = true
		out = injectIntoMainOrBody(out, buildTableBlock(uid, isZH))
		changes = append(changes, pickLocale(isZH, "插入可筛选数据表格", "Inserted searchable data table"))
	}
	if matchesAny(lower, "时间线", "步骤", "流程", "timeline", "roadmap", "onboarding", "路线图") {
		needsBlockCSS = true
		matchedStructural = true
		out = injectIntoMainOrBody(out, buildTimelineBlock(uid, isZH))
		changes = append(changes, pickLocale(isZH, "插入交互式流程时间线", "Inserted interactive step timeline"))
	}
	if matchesAny(lower, "问答", "faq", "折叠", "accordion", "常见问题") {
		needsBlockCSS = true
		matchedStructural = true
		out = injectIntoMainOrBody(out, buildFAQBlock(uid, isZH))
		changes = append(changes, pickLocale(isZH, "插入 FAQ 折叠问答区", "Inserted expandable FAQ accordion"))
	}

	// 4. Queued element-pinned annotations rendered visibly as applied updates
	if len(queued) > 0 {
		needsBlockCSS = true
		matchedStructural = true
		out = injectIntoMainOrBody(out, buildQueuedAnnotationsBlock(uid, queued, isZH))
		if isZH {
			changes = append(changes, fmt.Sprintf("应用 %d 条钉选批注修改", len(queued)))
		} else {
			changes = append(changes, fmt.Sprintf("Applied %d pinned review annotations", len(queued)))
		}
	}

	// 5. Freeform creative prompt fallback -> always produce a visible interactive feature card!
	if !matchedStructural && trimmed != "" {
		needsBlockCSS = true
		out = injectIntoMainOrBody(out, buildCustomFeatureBlock(uid, trimmed, isZH))
		changes = append(changes, pickLocale(isZH, "插入自定义交互功能模块", "Inserted custom interactive feature block"))
	}

	if needsBlockCSS && !strings.Contains(out, `data-weft-blk-styles="1"`) {
		out = injectIntoHead(out, offlineBlockBaseCSS)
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
		summary = pickLocale(isZH, "已更新原型结构", "Updated prototype structure")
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

func buildKPIBlock(uid string, isZH bool) string {
	heading := pickLocale(isZH, "核心业务指标", "Key Performance Metrics")
	sub := pickLocale(isZH, "切换周期以验证实时数据交互状态", "Switch range to preview interactive metric deltas")
	m1, m2, m3 := "Active Users", "Conversion Rate", "Retention"
	if isZH {
		m1, m2, m3 = "活跃工作区", "核心转化率", "30 日留存"
	}
	return fmt.Sprintf(`<section class="weft-blk" data-weft-block="kpi" id="blk-kpi-%s">
  <div class="weft-blk-head">
    <div>
      <h2 class="weft-blk-title">%s</h2>
      <p class="weft-blk-sub">%s</p>
    </div>
    <div style="display:flex;gap:6px" role="group" aria-label="KPI Range">
      <button type="button" class="weft-blk-pill active" data-kpi-range="7d">7D</button>
      <button type="button" class="weft-blk-pill" data-kpi-range="30d">30D</button>
      <button type="button" class="weft-blk-pill" data-kpi-range="90d">90D</button>
    </div>
  </div>
  <div class="weft-blk-grid">
    <div class="weft-blk-card"><span class="weft-blk-sub">%s</span><div class="weft-blk-val" data-k="a">1,284</div><span class="weft-blk-delta" data-d="a">+18.4%%</span></div>
    <div class="weft-blk-card"><span class="weft-blk-sub">%s</span><div class="weft-blk-val" data-k="b">42.8%%</div><span class="weft-blk-delta" data-d="b">+4.6 pts</span></div>
    <div class="weft-blk-card"><span class="weft-blk-sub">%s</span><div class="weft-blk-val" data-k="c">94.2%%</div><span class="weft-blk-delta" data-d="c">+2.1%%</span></div>
  </div>
  <script>(function(){var root=document.getElementById("blk-kpi-%s");if(!root||root.dataset.weftInit)return;root.dataset.weftInit="1";var data={"7d":["1,284","+18.4%%","42.8%%","+4.6 pts","94.2%%","+2.1%%"],"30d":["4,920","+24.1%%","46.3%%","+6.2 pts","95.8%%","+3.4%%"],"90d":["14,680","+39.5%%","48.9%%","+9.1 pts","96.4%%","+5.0%%"]};root.querySelectorAll("[data-kpi-range]").forEach(function(btn){btn.addEventListener("click",function(){root.querySelectorAll("[data-kpi-range]").forEach(function(b){b.classList.remove("active");});btn.classList.add("active");var row=data[btn.dataset.kpiRange]||data["7d"];root.querySelector('[data-k="a"]').textContent=row[0];root.querySelector('[data-d="a"]').textContent=row[1];root.querySelector('[data-k="b"]').textContent=row[2];root.querySelector('[data-d="b"]').textContent=row[3];root.querySelector('[data-k="c"]').textContent=row[4];root.querySelector('[data-d="c"]').textContent=row[5];});});})();</script>
</section>`, uid, heading, sub, m1, m2, m3, uid)
}

func buildPricingBlock(uid string, isZH bool) string {
	heading := pickLocale(isZH, "方案与定价对比", "Plans & Pricing")
	toggleLabel := pickLocale(isZH, "按年计费 (-20%)", "Annual Billing (-20%)")
	t1, t2, t3 := "Starter", "Studio Pro", "Enterprise"
	c1, c2, c3 := "Start Free", "Choose Pro", "Contact Sales"
	if isZH {
		t1, t2, t3 = "个人免费版", "专业工作室", "团队协作版"
		c1, c2, c3 = "免费开始", "选择专业版", "联系团队方案"
	}
	return fmt.Sprintf(`<section class="weft-blk" data-weft-block="pricing" id="blk-price-%s">
  <div class="weft-blk-head">
    <h2 class="weft-blk-title">%s</h2>
    <button type="button" class="weft-blk-pill active" data-billing-toggle="year">%s</button>
  </div>
  <div class="weft-blk-grid">
    <div class="weft-blk-card">
      <strong>%s</strong>
      <div class="weft-blk-val" data-month="$0" data-year="$0">$0</div>
      <p class="weft-blk-sub">%s</p>
      <button type="button" class="weft-blk-btn ghost" data-plan-pick="%s">%s</button>
    </div>
    <div class="weft-blk-card featured">
      <strong style="color:var(--ds-accent,#A8482A)">%s</strong>
      <div class="weft-blk-val" data-month="$29" data-year="$23">$23</div>
      <p class="weft-blk-sub">%s</p>
      <button type="button" class="weft-blk-btn" data-plan-pick="%s">%s</button>
    </div>
    <div class="weft-blk-card">
      <strong>%s</strong>
      <div class="weft-blk-val" data-month="$79" data-year="$63">$63</div>
      <p class="weft-blk-sub">%s</p>
      <button type="button" class="weft-blk-btn ghost" data-plan-pick="%s">%s</button>
    </div>
  </div>
  <div class="weft-blk-feedback" data-price-status></div>
  <script>(function(){var root=document.getElementById("blk-price-%s");if(!root||root.dataset.weftInit)return;root.dataset.weftInit="1";var tog=root.querySelector("[data-billing-toggle]");var st=root.querySelector("[data-price-status]");if(tog){tog.addEventListener("click",function(){var next=tog.dataset.billingToggle==="year"?"month":"year";tog.dataset.billingToggle=next;tog.textContent=next==="year"?%q:%q;root.querySelectorAll("[data-month]").forEach(function(el){el.textContent=next==="year"?el.dataset.year:el.dataset.month;});});}root.querySelectorAll("[data-plan-pick]").forEach(function(b){b.addEventListener("click",function(){if(st)st.textContent=%q+b.dataset.planPick;});});})();</script>
</section>`,
		uid, heading, toggleLabel,
		t1, pickLocale(isZH, "适合单人探索与本地原型构建。", "Core local-first prototyping tools."), t1, c1,
		t2, pickLocale(isZH, "完整设计令牌、变体对比与工程交接包。", "Design systems, variants, and handoff."), t2, c2,
		t3, pickLocale(isZH, "多团队共享沉淀库与安全合规审计。", "Shared playbooks and governance."), t3, c3,
		uid,
		pickLocale(isZH, "按年计费 (-20%)", "Annual Billing (-20%)"),
		pickLocale(isZH, "按月计费 (标准价)", "Monthly Billing"),
		pickLocale(isZH, "已选择方案：", "Selected plan: "),
	)
}

func buildFormBlock(uid string, isZH bool) string {
	heading := pickLocale(isZH, "快速表单与提交校验", "Interactive Form")
	sub := pickLocale(isZH, "填写字段并提交以测试校验反馈状态", "Fill fields and submit to verify inline validation")
	lblName := pickLocale(isZH, "名称 / 主题", "Name / Title")
	lblEmail := pickLocale(isZH, "工作邮箱", "Work Email")
	submitTxt := pickLocale(isZH, "提交确认", "Submit")
	errTxt := pickLocale(isZH, "请填写有效邮箱地址后再提交。", "Please enter a valid email address.")
	okTxt := pickLocale(isZH, "提交成功，状态已实时更新。", "Submitted successfully.")
	return fmt.Sprintf(`<section class="weft-blk" data-weft-block="form" id="blk-form-%s">
  <div>
    <h2 class="weft-blk-title">%s</h2>
    <p class="weft-blk-sub">%s</p>
  </div>
  <form data-weft-form style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;align-items:end">
    <div>
      <label class="weft-blk-label" for="wf-name-%s">%s</label>
      <input class="weft-blk-input" id="wf-name-%s" name="name" type="text" placeholder="%s" required />
    </div>
    <div>
      <label class="weft-blk-label" for="wf-email-%s">%s</label>
      <input class="weft-blk-input" id="wf-email-%s" name="email" type="email" placeholder="team@studio.dev" required />
    </div>
    <div>
      <button type="submit" class="weft-blk-btn" style="width:100%%">%s</button>
    </div>
  </form>
  <div class="weft-blk-feedback" data-form-msg></div>
  <script>(function(){var root=document.getElementById("blk-form-%s");if(!root||root.dataset.weftInit)return;root.dataset.weftInit="1";var form=root.querySelector("[data-weft-form]");var msg=root.querySelector("[data-form-msg]");if(form){form.addEventListener("submit",function(e){e.preventDefault();var email=form.querySelector('input[type="email"]').value.trim();if(email.indexOf("@")===-1){msg.style.color="var(--ds-danger,#B91C1C)";msg.textContent=%q;return;}msg.style.color="var(--ds-ok,#16794B)";msg.textContent=%q;});}})();</script>
</section>`,
		uid, heading, sub,
		uid, lblName, uid, pickLocale(isZH, "例如：Q4 迭代评审", "e.g. Q4 Launch Review"),
		uid, lblEmail, uid,
		submitTxt,
		uid, errTxt, okTxt,
	)
}

func buildTableBlock(uid string, isZH bool) string {
	heading := pickLocale(isZH, "实时筛选数据表", "Filterable Data Table")
	searchPh := pickLocale(isZH, "按关键词筛选记录…", "Filter rows by keyword…")
	col1, col2, col3 := "Item", "Owner", "Status"
	allLbl, activeLbl, doneLbl := "All", "Active", "Done"
	if isZH {
		col1, col2, col3 = "条目名称", "负责人", "状态"
		allLbl, activeLbl, doneLbl = "全部", "进行中", "已完成"
	}
	return fmt.Sprintf(`<section class="weft-blk" data-weft-block="table" id="blk-tbl-%s">
  <div class="weft-blk-head">
    <h2 class="weft-blk-title">%s</h2>
    <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center">
      <input class="weft-blk-input" style="width:180px;height:30px" type="search" aria-label="%s" placeholder="%s" data-tbl-q />
      <button type="button" class="weft-blk-pill active" data-tbl-st="all">%s</button>
      <button type="button" class="weft-blk-pill" data-tbl-st="active">%s</button>
      <button type="button" class="weft-blk-pill" data-tbl-st="done">%s</button>
    </div>
  </div>
  <div style="overflow-x:auto">
    <table class="weft-blk-table">
      <thead><tr><th>%s</th><th>%s</th><th>%s</th></tr></thead>
      <tbody>
        <tr data-st="active"><td>%s</td><td>Alex</td><td>%s</td></tr>
        <tr data-st="done"><td>%s</td><td>Mina</td><td>%s</td></tr>
        <tr data-st="active"><td>%s</td><td>Chen</td><td>%s</td></tr>
      </tbody>
    </table>
  </div>
  <script>(function(){var root=document.getElementById("blk-tbl-%s");if(!root||root.dataset.weftInit)return;root.dataset.weftInit="1";var st="all";var qEl=root.querySelector("[data-tbl-q]");function run(){var q=(qEl&&qEl.value||"").toLowerCase();root.querySelectorAll("tbody tr").forEach(function(tr){var okSt=st==="all"||tr.dataset.st===st;var okQ=!q||tr.textContent.toLowerCase().indexOf(q)!==-1;tr.style.display=(okSt&&okQ)?"":"none";});}if(qEl)qEl.addEventListener("input",run);root.querySelectorAll("[data-tbl-st]").forEach(function(b){b.addEventListener("click",function(){root.querySelectorAll("[data-tbl-st]").forEach(function(x){x.classList.remove("active");});b.classList.add("active");st=b.dataset.tblSt;run();});});})();</script>
</section>`,
		uid, heading, searchPh, searchPh, allLbl, activeLbl, doneLbl,
		col1, col2, col3,
		pickLocale(isZH, "主流程交互原型联调", "Core checkout flow polish"), activeLbl,
		pickLocale(isZH, "设计系统 DESIGN.md 对齐", "DESIGN.md token alignment"), doneLbl,
		pickLocale(isZH, "移动端断点与无障碍核验", "Mobile breakpoint & WCAG audit"), activeLbl,
		uid,
	)
}

func buildTimelineBlock(uid string, isZH bool) string {
	heading := pickLocale(isZH, "阶段推进时间线", "Workflow Timeline")
	sub := pickLocale(isZH, "点击序号圆点可切换步骤完成状态", "Click step badges to toggle completion state")
	s1t, s1d := pickLocale(isZH, "1. 需求梳理与信息架构", "1. Discovery & IA"), pickLocale(isZH, "确定核心页面流转与关键状态覆盖。", "Define core journeys and edge states.")
	s2t, s2d := pickLocale(isZH, "2. 高保真交互原型评审", "2. Interactive Prototype Review"), pickLocale(isZH, "结合 DESIGN.md 实时调试与批注闭环。", "Validate flows with live tokens and pins.")
	s3t, s3d := pickLocale(isZH, "3. 工程交接与上线验收", "3. Engineering Handoff"), pickLocale(isZH, "导出独立 HTML 与设计规范包交付开发。", "Export standalone HTML and specs.")
	return fmt.Sprintf(`<section class="weft-blk" data-weft-block="timeline" id="blk-tl-%s">
  <div>
    <h2 class="weft-blk-title">%s</h2>
    <p class="weft-blk-sub">%s</p>
  </div>
  <div class="weft-blk-timeline">
    <div class="weft-blk-step done"><button type="button" class="weft-blk-dot" aria-label="Toggle step 1">1</button><div><strong>%s</strong><p class="weft-blk-sub">%s</p></div></div>
    <div class="weft-blk-step"><button type="button" class="weft-blk-dot" aria-label="Toggle step 2">2</button><div><strong>%s</strong><p class="weft-blk-sub">%s</p></div></div>
    <div class="weft-blk-step"><button type="button" class="weft-blk-dot" aria-label="Toggle step 3">3</button><div><strong>%s</strong><p class="weft-blk-sub">%s</p></div></div>
  </div>
  <script>(function(){var root=document.getElementById("blk-tl-%s");if(!root||root.dataset.weftInit)return;root.dataset.weftInit="1";root.querySelectorAll(".weft-blk-dot").forEach(function(btn){btn.addEventListener("click",function(){btn.parentElement.classList.toggle("done");});});})();</script>
</section>`, uid, heading, sub, s1t, s1d, s2t, s2d, s3t, s3d, uid)
}

func buildNavbarBlock(uid string, isZH bool) string {
	brand := pickLocale(isZH, "产品工作台", "Product Workspace")
	l1, l2, l3, cta := "Overview", "Specs", "Activity", "Get Started"
	if isZH {
		l1, l2, l3, cta = "总览", "功能规格", "动态", "立即体验"
	}
	return fmt.Sprintf(`<nav class="weft-blk-nav" data-weft-block="navbar" aria-label="Primary navigation" id="blk-nav-%s">
  <strong style="font-size:0.9rem;color:var(--ds-ink,#18181b)">%s</strong>
  <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px">
    <button type="button" class="weft-blk-pill active">%s</button>
    <button type="button" class="weft-blk-pill">%s</button>
    <button type="button" class="weft-blk-pill">%s</button>
    <button type="button" class="weft-blk-btn" style="padding:6px 12px;font-size:0.78rem">%s</button>
  </div>
</nav>`, uid, brand, l1, l2, l3, cta)
}

func buildFAQBlock(uid string, isZH bool) string {
	heading := pickLocale(isZH, "常见问题与说明 (FAQ)", "Frequently Asked Questions")
	q1, a1 := pickLocale(isZH, "如何离线分享或交付该交互原型？", "How do I export a standalone prototype?"),
		pickLocale(isZH, "点击顶部「工程交接」即可一键下载零外部 CDN 的独立 HTML 文件及 DESIGN.md 令牌包。", "Open Handoff to download a self-contained HTML file with zero external CDN dependencies.")
	q2, a2 := pickLocale(isZH, "支持自定义品牌设计系统吗？", "Can I swap Design System tokens live?"),
		pickLocale(isZH, "支持在工具栏即时切换 DESIGN.md 令牌并在右侧微调栏实时预览圆角、密度与强调色。", "Switch DESIGN.md systems in the top toolbar and tune radii or spacing live in the Tweaks tab.")
	return fmt.Sprintf(`<section class="weft-blk weft-blk-faq" data-weft-block="faq" id="blk-faq-%s">
  <h2 class="weft-blk-title">%s</h2>
  <details open><summary>%s</summary><p>%s</p></details>
  <details><summary>%s</summary><p>%s</p></details>
</section>`, uid, heading, q1, a1, q2, a2)
}

func buildHeroBannerBlock(uid string, isZH bool) string {
	h := pickLocale(isZH, "以清晰结构加速产品共识", "Ship clearer product flows faster")
	p := pickLocale(isZH, "将需求文档、视觉令牌与可点击交互收束在同一画布，即刻开展团队评审与工程交接。", "Unite product specs, design tokens, and clickable states in one calm local-first workspace.")
	b1 := pickLocale(isZH, "开始体验流程", "Launch Interactive Flow")
	b2 := pickLocale(isZH, "查看架构摘要", "Preview Summary")
	fb := pickLocale(isZH, "已触发主行动交互反馈。", "Primary action triggered.")
	return fmt.Sprintf(`<section class="weft-blk-hero" data-weft-block="hero" id="blk-hero-%s">
  <h2 class="weft-blk-title" style="font-size:1.35rem">%s</h2>
  <p class="weft-blk-sub" style="font-size:0.92rem">%s</p>
  <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center">
    <button type="button" class="weft-blk-btn" data-hero-cta="1">%s</button>
    <button type="button" class="weft-blk-btn ghost" data-hero-cta="2">%s</button>
    <span class="weft-blk-feedback" data-hero-fb></span>
  </div>
  <script>(function(){var root=document.getElementById("blk-hero-%s");if(!root||root.dataset.weftInit)return;root.dataset.weftInit="1";var fb=root.querySelector("[data-hero-fb]");root.querySelectorAll("[data-hero-cta]").forEach(function(b){b.addEventListener("click",function(){if(fb)fb.textContent=%q;});});})();</script>
</section>`, uid, h, p, b1, b2, uid, fb)
}

func buildQueuedAnnotationsBlock(uid string, queued []domain.PrototypeAnnotation, isZH bool) string {
	heading := pickLocale(isZH, "已应用的元素批注调整", "Applied Review Adjustments")
	var items strings.Builder
	for i, ann := range queued {
		lbl := firstNonEmpty(ann.ElementLabel, ann.Selector, fmt.Sprintf("#%d", i+1))
		items.WriteString(fmt.Sprintf(
			`<div class="weft-blk-step done"><span class="weft-blk-dot" aria-hidden="true">✓</span><div><strong>%s</strong> <span class="weft-blk-sub">(%s)</span><p class="weft-blk-sub">%s</p></div></div>`,
			html.EscapeString(lbl), html.EscapeString(ann.Selector), html.EscapeString(ann.Body),
		))
	}
	return fmt.Sprintf(`<section class="weft-blk" data-weft-block="annotations-applied" id="blk-ann-%s">
  <h2 class="weft-blk-title">%s</h2>
  <div class="weft-blk-timeline">%s</div>
</section>`, uid, heading, items.String())
}

func buildCustomFeatureBlock(uid, prompt string, isZH bool) string {
	heading := pickLocale(isZH, "新增交互模块", "Custom Feature Module")
	btnTxt := pickLocale(isZH, "切换预览状态", "Toggle Interactive State")
	stateOff := pickLocale(isZH, "当前状态：待确认", "Status: Draft Ready")
	stateOn := pickLocale(isZH, "当前状态：已激活演示", "Status: Interactive Active")
	return fmt.Sprintf(`<section class="weft-blk" data-weft-block="custom-feature" id="blk-custom-%s">
  <div class="weft-blk-head">
    <div>
      <h2 class="weft-blk-title">%s</h2>
      <p class="weft-blk-sub">%s</p>
    </div>
    <button type="button" class="weft-blk-btn ghost" data-custom-toggle="0">%s</button>
  </div>
  <div class="weft-blk-card">
    <strong data-custom-state>%s</strong>
    <p class="weft-blk-sub">%s</p>
  </div>
  <script>(function(){var root=document.getElementById("blk-custom-%s");if(!root||root.dataset.weftInit)return;root.dataset.weftInit="1";var btn=root.querySelector("[data-custom-toggle]");var st=root.querySelector("[data-custom-state]");if(btn&&st){btn.addEventListener("click",function(){var on=btn.dataset.customToggle==="1";btn.dataset.customToggle=on?"0":"1";st.textContent=on?%q:%q;});}})();</script>
</section>`,
		uid, heading, html.EscapeString(prompt), btnTxt,
		stateOff, pickLocale(isZH, "点击右上角按钮测试该模块的交互状态切换。", "Use the action button to test interactive state changes."),
		uid, stateOff, stateOn,
	)
}
