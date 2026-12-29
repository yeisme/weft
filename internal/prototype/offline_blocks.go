package prototype

import (
	"fmt"
	"html"
	"strings"

	"github.com/yeisme/weft/internal/domain"
)

// The parts an edit without a model can put into a screen. They say what to write in their place, or show plain
// examples that nobody takes for real figures.

const offlineBlockBaseCSS = `<style data-weft-blk-styles="2">
  /* A part that was put in: a line of ink begins it, hairlines part its entries, and nothing is in a box. */
  .weft-blk { display: flex; flex-direction: column; gap: 18px; margin-top: 44px; padding: 15px 0 0; border-top: 1px solid var(--ds-ink); color: var(--ds-ink); }
  .weft-blk-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 24px; }
  .weft-blk-tabs { display: flex; flex-wrap: wrap; align-items: center; gap: 0 20px; }
  .weft-blk-title { margin: 0; font-size: 1rem; font-weight: 600; color: var(--ds-ink); }
  .weft-blk-sub { margin: 0; font-size: 0.875rem; color: var(--ds-ink-muted); }
  .weft-blk-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 28px 40px; }
  .weft-blk-col, .weft-blk-card { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; }
  .weft-blk-val { font-size: 2.25rem; line-height: 1.15; font-weight: 500; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; color: var(--ds-ink); }
  .weft-blk-delta { font-size: 0.8125rem; color: var(--ds-ink-muted); font-variant-numeric: tabular-nums; }
  .weft-blk-pill { min-height: 44px; padding: 0; border: 0; background: none; color: var(--ds-ink-muted); font-size: 0.875rem; cursor: pointer; }
  .weft-blk-pill.active { color: var(--ds-ink); text-decoration: underline; text-decoration-thickness: 1.5px; text-underline-offset: 8px; }
  .weft-blk-btn { min-height: 44px; padding: 0 20px; border: 0; border-radius: var(--ds-radius-pill); background: var(--ds-primary); color: var(--ds-primary-fg); font-size: 0.875rem; font-weight: 600; cursor: pointer; }
  .weft-blk-btn.ghost { padding: 0; background: none; color: var(--ds-ink); }
  .weft-blk-input { width: 100%; height: 44px; padding: 0 12px; border-radius: var(--ds-radius-md); border: 1px solid var(--ds-line); background: var(--ds-surface); color: var(--ds-ink); font-size: 0.9375rem; }
  .weft-blk-label { display: block; margin-bottom: 6px; font-size: 0.8125rem; color: var(--ds-ink-muted); }
  .weft-blk-table { width: 100%; border-collapse: collapse; font-size: 0.9375rem; }
  .weft-blk-table th, .weft-blk-table td { text-align: left; padding: 13px 16px 13px 0; border-bottom: 1px solid var(--ds-line); }
  .weft-blk-table th { font-size: 0.8125rem; font-weight: 400; color: var(--ds-ink-muted); }
  .weft-blk-timeline { display: flex; flex-direction: column; }
  .weft-blk-step { display: flex; align-items: flex-start; gap: 14px; padding: 14px 0; border-top: 1px solid var(--ds-line); }
  .weft-blk-dot { display: inline-flex; flex-shrink: 0; align-items: center; justify-content: center; width: 26px; height: 26px; padding: 0; border: 1px solid var(--ds-line); border-radius: 50%; background: none; color: var(--ds-ink-muted); font-size: 0.8125rem; font-weight: 600; cursor: pointer; }
  .weft-blk-step.done .weft-blk-dot { background: var(--ds-primary); color: var(--ds-primary-fg); border-color: transparent; }
  .weft-blk-nav { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0 28px; min-height: 64px; border-bottom: 1px solid var(--ds-line); }
  .weft-blk-faq details { padding: 14px 0; border-top: 1px solid var(--ds-line); }
  .weft-blk-faq { gap: 0; }
  .weft-blk-faq .weft-blk-title { margin-bottom: 14px; }
  .weft-blk-faq summary { cursor: pointer; font-weight: 600; font-size: 0.9375rem; color: var(--ds-ink); }
  .weft-blk-faq p { max-width: 40em; margin: 8px 0 0; font-size: 0.9375rem; color: var(--ds-ink-muted); }
  .weft-blk-hero { display: flex; flex-direction: column; gap: 16px; margin-top: 44px; padding: 40px 0; border-top: 1px solid var(--ds-ink); }
  .weft-blk-hero h2 { max-width: 14em; font-size: clamp(1.75rem, 4vw, 2.75rem); line-height: 1.15; }
  .weft-blk-hero p { max-width: 36em; font-size: 1.0625rem; line-height: 1.6; }
  .weft-blk-feedback { min-height: 1.4em; color: var(--ds-ink-muted); font-size: 0.875rem; }
</style>`

func buildKPIBlock(uid string, isZH bool) string {
	return fmt.Sprintf(`<section class="weft-blk" data-weft-block="kpi" id="blk-kpi-%s">
  <div class="weft-blk-head">
    <h2 class="weft-blk-title">%s</h2>
    <div class="weft-blk-tabs" role="group" aria-label="%s">
      <button type="button" class="weft-blk-pill active" data-kpi-range="7d">%s</button>
      <button type="button" class="weft-blk-pill" data-kpi-range="30d">%s</button>
      <button type="button" class="weft-blk-pill" data-kpi-range="90d">%s</button>
    </div>
  </div>
  <div class="weft-blk-grid">
    <div class="weft-blk-col"><span class="weft-blk-sub">%s</span><div class="weft-blk-val" data-k="a">1,284</div><span class="weft-blk-delta" data-d="a">+18%%</span></div>
    <div class="weft-blk-col"><span class="weft-blk-sub">%s</span><div class="weft-blk-val" data-k="b">42%%</div><span class="weft-blk-delta" data-d="b">+4%%</span></div>
    <div class="weft-blk-col"><span class="weft-blk-sub">%s</span><div class="weft-blk-val" data-k="c">31%%</div><span class="weft-blk-delta" data-d="c">+2%%</span></div>
  </div>
  <p class="weft-blk-sub">%s</p>
  <script>(function () {
    var root = document.getElementById("blk-kpi-%s");
    if (!root || root.dataset.weftInit) return;
    root.dataset.weftInit = "1";
    var rows = { "7d": ["1,284", "+18%%", "42%%", "+4%%", "31%%", "+2%%"], "30d": ["4,920", "+24%%", "46%%", "+6%%", "34%%", "+3%%"], "90d": ["14,680", "+39%%", "48%%", "+9%%", "35%%", "+5%%"] };
    var ways = root.querySelectorAll("[data-kpi-range]");
    ways.forEach(function (way) {
      way.addEventListener("click", function () {
        ways.forEach(function (each) { each.classList.toggle("active", each === way); });
        ["a", "b", "c"].forEach(function (key, i) {
          root.querySelector('[data-k="' + key + '"]').textContent = rows[way.dataset.kpiRange][i * 2];
          root.querySelector('[data-d="' + key + '"]').textContent = rows[way.dataset.kpiRange][i * 2 + 1];
        });
      });
    });
  })();</script>
</section>`, uid, pickLocale(isZH, "几个数字", "Figures"), pickLocale(isZH, "看多久", "Range"),
		pickLocale(isZH, "7 天", "7 days"), pickLocale(isZH, "30 天", "30 days"), pickLocale(isZH, "90 天", "90 days"),
		pickLocale(isZH, "来的人", "Visitors"), pickLocale(isZH, "留下来的", "Stayed"), pickLocale(isZH, "推荐给别人的", "Told somebody"),
		pickLocale(isZH, "这些是示例，换成你自己的数字。", "These are examples. Put in your own figures."), uid)
}

func buildPricingBlock(uid string, isZH bool) string {
	word := func(key string) string {
		at := 1
		if isZH {
			at = 0
		}
		return html.EscapeString(starterWords[key][at])
	}
	plan := func(n, button string) string {
		return fmt.Sprintf(`
    <div class="weft-blk-col">
      <strong>%s</strong>
      <div class="weft-blk-val" data-month="%s" data-year="%s">%s</div>
      <p class="weft-blk-sub">%s<br>%s<br>%s</p>
      <button type="button" class="weft-blk-btn%s" data-plan-pick="%s">%s</button>
    </div>`, word("plan_"+n), word("price_"+n+"m"), word("price_"+n+"y"), word("price_"+n+"y"),
			word("plan_"+n+"a"), word("plan_"+n+"b"), word("plan_"+n+"c"), button, word("plan_"+n), word("take_"+n))
	}
	return fmt.Sprintf(`<section class="weft-blk" data-weft-block="pricing" id="blk-price-%s">
  <div class="weft-blk-head">
    <h2 class="weft-blk-title">%s</h2>
    <button type="button" class="weft-blk-pill active" data-billing-toggle="year" data-year="%s" data-month="%s">%s</button>
  </div>
  <div class="weft-blk-grid">%s%s%s
  </div>
  <div class="weft-blk-feedback" data-price-status data-said="%s" aria-live="polite"></div>
  <script>(function () {
    var root = document.getElementById("blk-price-%s");
    if (!root || root.dataset.weftInit) return;
    root.dataset.weftInit = "1";
    var way = root.querySelector("[data-billing-toggle]"), said = root.querySelector("[data-price-status]");
    way.addEventListener("click", function () {
      var next = way.dataset.billingToggle === "year" ? "month" : "year";
      way.dataset.billingToggle = next;
      way.textContent = way.dataset[next];
      root.querySelectorAll(".weft-blk-val").forEach(function (price) { price.textContent = price.dataset[next]; });
    });
    root.querySelectorAll("[data-plan-pick]").forEach(function (button) {
      button.addEventListener("click", function () { said.textContent = said.dataset.said + button.dataset.planPick; });
    });
  })();</script>
</section>`, uid, word("plans"), word("yearly"), word("monthly"), word("yearly"),
		plan("1", " ghost"), plan("2", ""), plan("3", " ghost"),
		pickLocale(isZH, "选了：", "Picked: "), uid)
}

func buildFormBlock(uid string, isZH bool) string {
	return fmt.Sprintf(`<section class="weft-blk" data-weft-block="form" id="blk-form-%s">
  <h2 class="weft-blk-title">%s</h2>
  <form data-weft-form novalidate style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:16px 24px;align-items:end">
    <div>
      <label class="weft-blk-label" for="wf-name-%s">%s</label>
      <input class="weft-blk-input" id="wf-name-%s" name="name" type="text" autocomplete="name">
    </div>
    <div>
      <label class="weft-blk-label" for="wf-email-%s">%s</label>
      <input class="weft-blk-input" id="wf-email-%s" name="email" type="email" autocomplete="email" placeholder="you@example.com">
    </div>
    <div><button type="submit" class="weft-blk-btn">%s</button></div>
  </form>
  <div class="weft-blk-feedback" data-form-msg data-wrong="%s" data-sent="%s" aria-live="polite"></div>
  <script>(function () {
    var root = document.getElementById("blk-form-%s");
    if (!root || root.dataset.weftInit) return;
    root.dataset.weftInit = "1";
    var form = root.querySelector("[data-weft-form]"), said = root.querySelector("[data-form-msg]");
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var fine = /^[^\s@]+@[^\s@]+$/.test(form.elements.email.value.trim());
      said.style.color = fine ? "" : "var(--ds-danger)";
      said.textContent = fine ? said.dataset.sent : said.dataset.wrong;
    });
  })();</script>
</section>`, uid, pickLocale(isZH, "留个联系方式", "Leave your details"),
		uid, pickLocale(isZH, "怎么称呼你", "Your name"), uid,
		uid, pickLocale(isZH, "邮箱", "Email"), uid,
		pickLocale(isZH, "发送", "Send"),
		pickLocale(isZH, "邮箱写得不对，再看一眼。", "That email does not look right."), pickLocale(isZH, "收到了。", "Got it."), uid)
}

func buildTableBlock(uid string, isZH bool) string {
	doing, done := pickLocale(isZH, "在做", "Under way"), pickLocale(isZH, "做好了", "Done")
	find := pickLocale(isZH, "找一条…", "Find one…")
	return fmt.Sprintf(`<section class="weft-blk" data-weft-block="table" id="blk-tbl-%s">
  <div class="weft-blk-head">
    <h2 class="weft-blk-title">%s</h2>
    <div class="weft-blk-tabs">
      <button type="button" class="weft-blk-pill active" data-tbl-st="all">%s</button>
      <button type="button" class="weft-blk-pill" data-tbl-st="active">%s</button>
      <button type="button" class="weft-blk-pill" data-tbl-st="done">%s</button>
      <input class="weft-blk-input" style="width:180px" type="search" aria-label="%s" placeholder="%s" data-tbl-q>
    </div>
  </div>
  <div style="overflow-x:auto">
    <table class="weft-blk-table">
      <thead><tr><th>%s</th><th>%s</th><th>%s</th></tr></thead>
      <tbody>
        <tr data-st="active"><td>%s</td><td>%s</td><td>%s</td></tr>
        <tr data-st="done"><td>%s</td><td>%s</td><td>%s</td></tr>
        <tr data-st="active"><td>%s</td><td>%s</td><td>%s</td></tr>
      </tbody>
    </table>
  </div>
  <script>(function () {
    var root = document.getElementById("blk-tbl-%s");
    if (!root || root.dataset.weftInit) return;
    root.dataset.weftInit = "1";
    var state = "all", field = root.querySelector("[data-tbl-q]"), ways = root.querySelectorAll("[data-tbl-st]");
    function show() {
      var words = field.value.trim().toLowerCase();
      root.querySelectorAll("tbody tr").forEach(function (row) {
        row.hidden = !((state === "all" || row.dataset.st === state) && (!words || row.textContent.toLowerCase().indexOf(words) !== -1));
      });
    }
    field.addEventListener("input", show);
    ways.forEach(function (way) {
      way.addEventListener("click", function () {
        ways.forEach(function (each) { each.classList.toggle("active", each === way); });
        state = way.dataset.tblSt;
        show();
      });
    });
  })();</script>
</section>`, uid, pickLocale(isZH, "清单", "List"), pickLocale(isZH, "全部", "All"), doing, done, find, find,
		pickLocale(isZH, "是什么", "What"), pickLocale(isZH, "谁在做", "Who"), pickLocale(isZH, "到哪了", "Where it is"),
		pickLocale(isZH, "首页的文字", "Words on the home page"), pickLocale(isZH, "林", "Lin"), doing,
		pickLocale(isZH, "注册流程", "Signing up"), pickLocale(isZH, "周", "Zhou"), done,
		pickLocale(isZH, "手机上的样子", "How it looks on a phone"), pickLocale(isZH, "陈", "Chen"), doing, uid)
}

func buildTimelineBlock(uid string, isZH bool) string {
	steps := [][2]string{
		{pickLocale(isZH, "先画出来", "Draw it"), pickLocale(isZH, "把主要的几屏摆好。", "Set out the main screens.")},
		{pickLocale(isZH, "再试一试", "Try it"), pickLocale(isZH, "请几个人自己走一遍。", "Let a few people walk through it by themselves.")},
		{pickLocale(isZH, "最后交出去", "Hand it over"), pickLocale(isZH, "文件和说明一起给。", "Give the files and the notes together.")},
	}
	var rows strings.Builder
	for i, step := range steps {
		done := ""
		if i == 0 {
			done = " done"
		}
		rows.WriteString(fmt.Sprintf(`
    <div class="weft-blk-step%s"><button type="button" class="weft-blk-dot" aria-label="%s">%d</button><div><strong>%s</strong><p class="weft-blk-sub">%s</p></div></div>`,
			done, pickLocale(isZH, "标成做好了："+step[0], "Mark as done: "+step[0]), i+1, step[0], step[1]))
	}
	return fmt.Sprintf(`<section class="weft-blk" data-weft-block="timeline" id="blk-tl-%s">
  <h2 class="weft-blk-title">%s</h2>
  <div class="weft-blk-timeline">%s
  </div>
  <script>(function () {
    var root = document.getElementById("blk-tl-%s");
    if (!root || root.dataset.weftInit) return;
    root.dataset.weftInit = "1";
    root.querySelectorAll(".weft-blk-dot").forEach(function (dot) {
      dot.addEventListener("click", function () { dot.parentElement.classList.toggle("done"); });
    });
  })();</script>
</section>`, uid, pickLocale(isZH, "步骤", "Steps"), rows.String(), uid)
}

func buildNavbarBlock(uid string, isZH bool) string {
	return fmt.Sprintf(`<nav class="weft-blk-nav" data-weft-block="navbar" aria-label="%s" id="blk-nav-%s">
  <div class="weft-blk-tabs">
    <button type="button" class="weft-blk-pill active">%s</button>
    <button type="button" class="weft-blk-pill">%s</button>
    <button type="button" class="weft-blk-pill">%s</button>
  </div>
  <button type="button" class="weft-blk-btn">%s</button>
</nav>`, pickLocale(isZH, "顶栏", "Top bar"), uid, pickLocale(isZH, "首页", "Home"), pickLocale(isZH, "能做什么", "What it does"),
		pickLocale(isZH, "价格", "Prices"), pickLocale(isZH, "开始用", "Start"))
}

func buildFAQBlock(uid string, isZH bool) string {
	return fmt.Sprintf(`<section class="weft-blk weft-blk-faq" data-weft-block="faq" id="blk-faq-%s">
  <h2 class="weft-blk-title">%s</h2>
  <details open><summary>%s</summary><p>%s</p></details>
  <details><summary>%s</summary><p>%s</p></details>
  <details><summary>%s</summary><p>%s</p></details>
</section>`, uid, pickLocale(isZH, "常见问题", "Questions"),
		pickLocale(isZH, "要付钱吗？", "Does it cost anything?"), pickLocale(isZH, "先用着不收钱，不够用了再选方案。", "It is free to start. Pick a plan when you need more."),
		pickLocale(isZH, "能把自己的东西带走吗？", "Can I take my things with me?"), pickLocale(isZH, "可以，随时能全部导出。", "Yes. Everything can be exported at any time."),
		pickLocale(isZH, "出了问题找谁？", "Whom do I ask when something goes wrong?"), pickLocale(isZH, "写封邮件来，两天内会回。", "Write to us. We answer within two days."))
}

func buildHeroBannerBlock(uid string, isZH bool) string {
	return fmt.Sprintf(`<section class="weft-blk-hero" data-weft-block="hero" id="blk-hero-%s">
  <h2 class="weft-blk-title">%s</h2>
  <p class="weft-blk-sub">%s</p>
  <div class="weft-blk-tabs">
    <button type="button" class="weft-blk-btn" data-hero-cta="1">%s</button>
    <button type="button" class="weft-blk-btn ghost" data-hero-cta="2">%s</button>
    <span class="weft-blk-feedback" data-hero-fb data-said="%s" aria-live="polite"></span>
  </div>
  <script>(function () {
    var root = document.getElementById("blk-hero-%s");
    if (!root || root.dataset.weftInit) return;
    root.dataset.weftInit = "1";
    var said = root.querySelector("[data-hero-fb]");
    root.querySelectorAll("[data-hero-cta]").forEach(function (button) {
      button.addEventListener("click", function () { said.textContent = said.dataset.said; });
    });
  })();</script>
</section>`, uid, pickLocale(isZH, "一句话说清楚它帮谁做什么", "Say in one line whom it helps, and how"),
		pickLocale(isZH, "再用一两句话说说为什么现在就值得用。", "Then a sentence or two on why it is worth using now."),
		pickLocale(isZH, "开始用", "Start"), pickLocale(isZH, "先看看", "Take a look"),
		pickLocale(isZH, "还没接到别的界面。", "It does not lead to a screen yet."), uid)
}

func buildQueuedAnnotationsBlock(uid string, queued []domain.PrototypeAnnotation, isZH bool) string {
	var items strings.Builder
	for i, ann := range queued {
		name := firstNonEmpty(ann.ElementLabel, ann.Selector, fmt.Sprintf("#%d", i+1))
		items.WriteString(fmt.Sprintf(`
    <div class="weft-blk-step done"><span class="weft-blk-dot" aria-hidden="true">%d</span><div><strong>%s</strong><p class="weft-blk-sub">%s</p></div></div>`,
			i+1, html.EscapeString(ann.Body), html.EscapeString(name)))
	}
	return fmt.Sprintf(`<section class="weft-blk" data-weft-block="annotations-applied" id="blk-ann-%s">
  <h2 class="weft-blk-title">%s</h2>
  <div class="weft-blk-timeline">%s
  </div>
</section>`, uid, pickLocale(isZH, "按批注要改的", "To change, from the notes"), items.String())
}

// buildCustomFeatureBlock holds the place for what was asked, and says that nothing was made of it yet.
func buildCustomFeatureBlock(uid, prompt string, isZH bool) string {
	return fmt.Sprintf(`<section class="weft-blk" data-weft-block="custom-feature" id="blk-custom-%s">
  <div class="weft-blk-head">
    <h2 class="weft-blk-title">%s</h2>
    <button type="button" class="weft-blk-btn ghost" data-custom-toggle="0">%s</button>
  </div>
  <strong data-custom-state data-off="%s" data-on="%s">%s</strong>
  <p class="weft-blk-sub">%s</p>
  <script>(function () {
    var root = document.getElementById("blk-custom-%s");
    if (!root || root.dataset.weftInit) return;
    root.dataset.weftInit = "1";
    var button = root.querySelector("[data-custom-toggle]"), said = root.querySelector("[data-custom-state]");
    button.addEventListener("click", function () {
      var on = button.dataset.customToggle !== "1";
      button.dataset.customToggle = on ? "1" : "0";
      said.textContent = on ? said.dataset.on : said.dataset.off;
    });
  })();</script>
</section>`, uid, html.EscapeString(prompt), pickLocale(isZH, "换个状态", "Switch state"),
		pickLocale(isZH, "第一种状态", "First state"), pickLocale(isZH, "第二种状态", "Second state"), pickLocale(isZH, "第一种状态", "First state"),
		pickLocale(isZH, "没有接模型，这里先占个位置，内容可以在源码里写。", "No model is connected, so this only holds the place. Write it in the source."), uid)
}
