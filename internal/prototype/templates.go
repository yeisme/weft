package prototype

import (
	"encoding/json"
	"fmt"
	"html"
	"strings"

	"github.com/yeisme/weft/internal/domain"
)

type starterScreenSpec struct {
	Slug       string
	Title      string
	DeviceType domain.DeviceType
	HTML       string
	States     []string
}

// BuildStarterScreens returns crisp, token-driven, interactive offline starter screens for each ArtifactKind.
func BuildStarterScreens(title, prompt string, kind domain.ArtifactKind, device domain.DeviceType, locale string) ([]starterScreenSpec, []domain.PrototypeFlowEdge) {
	isZH := strings.HasPrefix(strings.ToLower(locale), "zh")
	// Callers other than CreatePrototype (AddScreen, tests) may still pass text that carries a
	// fenced card; both calls are no-ops on clean input.
	rawTitle := firstNonEmpty(proseTitle(title, prompt), untitledPrototype)
	safeTitle := html.EscapeString(rawTitle)
	safeBrief := html.EscapeString(firstNonEmpty(stripFencedBlocks(prompt), defaultBrief(kind, isZH)))
	if !device.Valid() {
		device = domain.DeviceDesktop
	}

	switch kind {
	case domain.ArtifactDeck:
		return buildDeckStarter(safeTitle, safeBrief, isZH), nil
	case domain.ArtifactDecisionRoom:
		return buildDecisionRoomStarter(safeTitle, safeBrief, isZH), nil
	case domain.ArtifactVisualKit:
		return buildVisualKitStarter(safeTitle, safeBrief, device, isZH), nil
	case domain.ArtifactMicroTool:
		return buildMicroToolStarter(safeTitle, safeBrief, isZH), nil
	default:
		return buildProductPrototypeStarter(rawTitle, safeTitle, safeBrief, device, isZH)
	}
}

func defaultBrief(kind domain.ArtifactKind, isZH bool) string {
	if isZH {
		switch kind {
		case domain.ArtifactDeck:
			return "围绕核心洞察、产品架构与关键指标构建可交互演示文稿。"
		case domain.ArtifactDecisionRoom:
			return "聚合多源调研与竞品对比指标，辅助团队在一页内达成决策。"
		case domain.ArtifactVisualKit:
			return "基于统一 DESIGN.md 令牌生成高质感发版海报与社媒视觉卡。"
		case domain.ArtifactMicroTool:
			return "纯本地可交互计算器与场景模拟微工具。"
		default:
			return "简洁、克制、具备真实业务状态与多屏流转的产品原型。"
		}
	}
	return "Calm, token-driven interactive product artifact with real states and clickable navigation."
}

func buildProductPrototypeStarter(rawTitle, title, brief string, device domain.DeviceType, isZH bool) ([]starterScreenSpec, []domain.PrototypeFlowEdge) {
	navHome, navPricing := "Overview", "Plans & Upgrade"
	ctaLabel, badgeLabel := "Explore Plans", "Live Workspace"
	if isZH {
		navHome, navPricing = "工作台总览", "方案与升级"
		ctaLabel, badgeLabel = "查看升级方案", "实时工作区"
	}
	jsonTitleBytes, _ := json.Marshal(rawTitle)
	jsonTitle := string(jsonTitleBytes)

	overviewHTML := fmt.Sprintf(`<!-- weft-tweaks: [
  {"key":"radius","label":"Corner Radius","kind":"range","css_var":"--ds-radius-md","default":10,"min":2,"max":24,"step":2,"unit":"px"},
  {"key":"accent","label":"Accent Color","kind":"color","css_var":"--ds-accent","default":"#A8482A"},
  {"key":"hero_title","label":"Headline","kind":"text","default":%s}
] -->
<!doctype html>
<html lang="en">
<head>
<style>
  .shell{min-height:100vh;padding:28px;max-width:1040px;margin:0 auto;display:flex;flex-direction:column;gap:20px}
  .topbar{display:flex;align-items:center;justify-content:space-between;padding-bottom:16px;border-bottom:1px solid var(--ds-line)}
  .brand{display:flex;align-items:center;gap:10px;font-weight:600;font-size:15px}
  .dot{width:10px;height:10px;border-radius:999px;background:var(--ds-accent)}
  .pill{font-size:11px;padding:4px 10px;border-radius:var(--ds-radius-pill,999px);border:1px solid var(--ds-line);background:var(--ds-surface);color:var(--ds-ink-muted)}
  .btn{display:inline-flex;align-items:center;gap:8px;padding:9px 16px;border-radius:var(--ds-radius-md,10px);border:1px solid var(--ds-primary);background:var(--ds-primary);color:var(--ds-primary-fg);font-size:13px;font-weight:500;cursor:pointer}
  .btn-ghost{background:var(--ds-surface);color:var(--ds-ink);border-color:var(--ds-line)}
  .hero{background:var(--ds-surface);border:1px solid var(--ds-line);border-radius:var(--ds-radius-lg,16px);padding:24px;display:flex;flex-direction:column;gap:12px}
  .hero h1{font-size:28px;line-height:1.2}
  .muted{color:var(--ds-ink-muted);font-size:14px;line-height:1.55;margin:0}
  .kpi-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px}
  .card{background:var(--ds-surface);border:1px solid var(--ds-line);border-radius:var(--ds-radius-md,10px);padding:16px}
  .kpi-val{font-size:24px;font-weight:700;font-variant-numeric:tabular-nums;margin-top:6px}
  .kpi-delta{font-size:12px;color:var(--ds-ok);margin-top:4px}
  .tabs{display:inline-flex;gap:4px;padding:4px;border-radius:var(--ds-radius-md,10px);background:var(--ds-surface-alt);border:1px solid var(--ds-line)}
  .tab{border:0;background:transparent;padding:6px 12px;border-radius:var(--ds-radius-sm,6px);font-size:12px;cursor:pointer;color:var(--ds-ink-muted)}
  .tab.active{background:var(--ds-surface);color:var(--ds-ink);font-weight:600}
  .state-box{padding:40px 24px;text-align:center;border:1px solid var(--ds-line);border-radius:var(--ds-radius-lg,16px);background:var(--ds-surface)}
</style>
</head>
<body>
  <div class="shell">
    <header class="topbar">
      <div class="brand"><span class="dot"></span><span data-weft-tweak="hero_title">%s</span><span class="pill">%s</span></div>
      <div style="display:flex;gap:8px;align-items:center">
        <div class="tabs" role="tablist">
          <button class="tab active" type="button" data-range="7d">7D</button>
          <button class="tab" type="button" data-range="30d">30D</button>
        </div>
        <button class="btn" type="button" data-weft-nav="pricing">%s →</button>
      </div>
    </header>

    <section data-state-only="default" style="display:flex;flex-direction:column;gap:16px">
      <div class="hero">
        <h1 data-weft-tweak="hero_title">%s</h1>
        <p class="muted">%s</p>
        <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:4px">
          <button class="btn" type="button" data-weft-nav="pricing">%s</button>
          <button class="btn btn-ghost" type="button" id="sim-action">Simulate Activity</button>
        </div>
      </div>

      <div class="kpi-grid">
        <div class="card"><div class="muted">Active Flows</div><div class="kpi-val" id="kpi-flows">24</div><div class="kpi-delta">+18%% vs last cycle</div></div>
        <div class="card"><div class="muted">Review Conversion</div><div class="kpi-val" id="kpi-conv">84.6%%</div><div class="kpi-delta">+6.2 pts</div></div>
        <div class="card"><div class="muted">Design Adherence</div><div class="kpi-val">98/100</div><div class="kpi-delta">WCAG AA Pass</div></div>
      </div>
    </section>

    <section class="state-box" data-state-only="loading">
      <h3>Loading workspace metrics…</h3>
      <p class="muted">Hydrating local CAS snapshot and linked design tokens.</p>
    </section>
    <section class="state-box" data-state-only="empty">
      <h3>No screens connected yet</h3>
      <p class="muted">Add a linked screen or import a DESIGN.md system to begin.</p>
    </section>
    <section class="state-box" data-state-only="error">
      <h3 style="color:var(--ds-danger)">Sync interrupted</h3>
      <p class="muted">Local draft is safely preserved. Retry when ready.</p>
    </section>
  </div>
  <script>
    document.querySelectorAll('.tab').forEach(function(btn){
      btn.addEventListener('click', function(){
        document.querySelectorAll('.tab').forEach(function(b){ b.classList.remove('active'); });
        btn.classList.add('active');
        var r = btn.getAttribute('data-range');
        document.getElementById('kpi-flows').textContent = r === '30d' ? '96' : '24';
        document.getElementById('kpi-conv').textContent = r === '30d' ? '89.1%%' : '84.6%%';
      });
    });
    var sim = document.getElementById('sim-action');
    if (sim) sim.addEventListener('click', function(){
      var el = document.getElementById('kpi-flows');
      el.textContent = String(Number(el.textContent || '24') + 1);
    });
  </script>
</body>
</html>`, jsonTitle, title, badgeLabel, ctaLabel, title, brief, ctaLabel)

	pricingHTML := fmt.Sprintf(`<!-- weft-tweaks: [
  {"key":"radius","label":"Card Radius","kind":"range","css_var":"--ds-radius-lg","default":16,"min":4,"max":28,"step":2,"unit":"px"},
  {"key":"accent","label":"Highlight Color","kind":"color","css_var":"--ds-accent","default":"#A8482A"}
] -->
<!doctype html>
<html lang="en">
<head>
<style>
  .wrap{min-height:100vh;padding:28px;max-width:980px;margin:0 auto;display:flex;flex-direction:column;gap:20px}
  .row{display:flex;align-items:center;justify-content:space-between;gap:12px}
  .btn{padding:9px 16px;border-radius:var(--ds-radius-md,10px);border:1px solid var(--ds-line);background:var(--ds-surface);color:var(--ds-ink);font-size:13px;cursor:pointer}
  .btn-primary{background:var(--ds-primary);color:var(--ds-primary-fg);border-color:var(--ds-primary)}
  .tiers{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:16px}
  .tier{background:var(--ds-surface);border:1px solid var(--ds-line);border-radius:var(--ds-radius-lg,16px);padding:20px;display:flex;flex-direction:column;gap:12px}
  .tier.featured{border-color:var(--ds-accent)}
  .price{font-size:32px;font-weight:700;font-variant-numeric:tabular-nums}
  .muted{color:var(--ds-ink-muted);font-size:13px;margin:0}
  ul{margin:0;padding-left:18px;display:flex;flex-direction:column;gap:6px;font-size:13px;color:var(--ds-ink-muted)}
</style>
</head>
<body>
  <div class="wrap">
    <div class="row">
      <button class="btn" type="button" data-weft-nav="overview">← %s</button>
      <button class="btn" type="button" id="billing-toggle">Billing: Annual (-20%%)</button>
    </div>
    <div>
      <h1 style="font-size:28px">%s · %s</h1>
      <p class="muted" style="margin-top:6px">Switch billing cadence to test live interactive pricing updates.</p>
    </div>
    <div class="tiers">
      <div class="tier">
        <strong>Solo Atelier</strong>
        <div class="price" data-month="$0" data-year="$0">$0</div>
        <p class="muted">Local-first core, Vault & DESIGN.md tokens.</p>
        <ul><li>Unlimited local prototypes</li><li>WCAG palette extraction</li><li>Engineering handoff export</li></ul>
        <button class="btn" type="button" data-weft-nav="overview">Start Free</button>
      </div>
      <div class="tier featured">
        <strong style="color:var(--ds-accent)">Studio Pro</strong>
        <div class="price" data-month="$24" data-year="$19">$19</div>
        <p class="muted">Multi-screen flows, Playbook compounding & sealed reviews.</p>
        <ul><li>Variant branching & critique</li><li>Taste Memory compounding</li><li>Sealed static review packs</li></ul>
        <button class="btn btn-primary" type="button" data-weft-nav="overview">Select Studio</button>
      </div>
      <div class="tier">
        <strong>Design Team</strong>
        <div class="price" data-month="$59" data-year="$48">$48</div>
        <p class="muted">Shared Designer Kits & cross-agent MCP workflows.</p>
        <ul><li>Portable Designer Kits</li><li>14-tool MCP agent bridge</li><li>Offline client feedback loops</li></ul>
        <button class="btn" type="button" data-weft-nav="overview">Contact</button>
      </div>
    </div>
  </div>
  <script>
    var annual = true;
    var btn = document.getElementById('billing-toggle');
    if (btn) btn.addEventListener('click', function(){
      annual = !annual;
      btn.textContent = annual ? 'Billing: Annual (-20%%)' : 'Billing: Monthly';
      document.querySelectorAll('.price').forEach(function(el){
        el.textContent = annual ? el.getAttribute('data-year') : el.getAttribute('data-month');
      });
    });
  </script>
</body>
</html>`, navHome, title, navPricing)

	screens := []starterScreenSpec{
		{Slug: "overview", Title: navHome, DeviceType: device, HTML: overviewHTML, States: []string{"default", "loading", "empty", "error"}},
		{Slug: "pricing", Title: navPricing, DeviceType: device, HTML: pricingHTML, States: []string{"default"}},
	}
	edges := []domain.PrototypeFlowEdge{
		{ID: "edge_1", FromScreenID: "overview", ToScreenID: "pricing", Trigger: "pricing", Label: ctaLabel},
		{ID: "edge_2", FromScreenID: "pricing", ToScreenID: "overview", Trigger: "overview", Label: navHome},
	}
	return screens, edges
}

func buildDeckStarter(title, brief string, _ bool) []starterScreenSpec {
	slide1 := fmt.Sprintf(`<!-- weft-tweaks: [{"key":"accent","label":"Accent","kind":"color","css_var":"--ds-accent","default":"#A8482A"}] -->
<!doctype html><html><head><style>
  .slide{min-height:100vh;padding:48px 56px;display:flex;flex-direction:column;justify-content:space-between;background:var(--ds-bg)}
  .kicker{font-family:var(--ds-font-mono);font-size:12px;letter-spacing:.12em;text-transform:uppercase;color:var(--ds-accent)}
  h1{font-size:48px;line-height:1.1;max-width:16ch;margin-top:16px}
  .lead{font-size:18px;color:var(--ds-ink-muted);max-width:56ch;line-height:1.6}
  .foot{display:flex;justify-content:space-between;border-top:1px solid var(--ds-line);padding-top:16px;font-size:12px;color:var(--ds-ink-muted)}
</style></head><body><main class="slide">
  <div><div class="kicker">01 · Interactive Magazine Deck</div><h1>%s</h1><p class="lead">%s</p></div>
  <div class="foot"><span>Weft Prototype Studio</span><button type="button" data-weft-nav="slide-2" style="background:var(--ds-primary);color:var(--ds-primary-fg);border:0;padding:8px 14px;border-radius:var(--ds-radius-md);cursor:pointer">Next Slide →</button></div>
</main></body></html>`, title, brief)

	slide2 := fmt.Sprintf(`<!doctype html><html><head><style>
  .slide{min-height:100vh;padding:48px 56px;display:flex;flex-direction:column;justify-content:space-between}
  .grid{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;margin-top:24px}
  .card{background:var(--ds-surface);border:1px solid var(--ds-line);border-radius:var(--ds-radius-lg);padding:20px}
  .num{font-size:32px;font-weight:700;color:var(--ds-accent);font-variant-numeric:tabular-nums}
</style></head><body><main class="slide">
  <div><div style="font-size:12px;color:var(--ds-ink-muted)">02 · Key Findings</div><h1 style="font-size:34px;margin-top:8px">%s — Evidence & Impact</h1>
  <div class="grid">
    <div class="card"><div class="num">4.8×</div><p>Faster PRD-to-clickable prototype validation</p></div>
    <div class="card"><div class="num">0ms</div><p>Live DESIGN.md token switch across screens</p></div>
    <div class="card"><div class="num">100%%</div><p>Local-first offline durability & privacy</p></div>
  </div></div>
  <div style="display:flex;justify-content:space-between;border-top:1px solid var(--ds-line);padding-top:16px">
    <button type="button" data-weft-nav="slide-1" style="border:1px solid var(--ds-line);background:var(--ds-surface);padding:8px 14px;border-radius:var(--ds-radius-md);cursor:pointer">← Cover</button>
    <span style="font-size:12px;color:var(--ds-ink-muted)">Slide 2 / 2</span>
  </div>
</main></body></html>`, title)

	return []starterScreenSpec{
		{Slug: "slide-1", Title: "Cover Slide", DeviceType: domain.DeviceSlide16x9, HTML: slide1, States: []string{"default"}},
		{Slug: "slide-2", Title: "Evidence & Metrics", DeviceType: domain.DeviceSlide16x9, HTML: slide2, States: []string{"default"}},
	}
}

func buildDecisionRoomStarter(title, brief string, _ bool) []starterScreenSpec {
	body := fmt.Sprintf(`<!-- weft-tweaks: [{"key":"accent","label":"Signal Color","kind":"color","css_var":"--ds-accent","default":"#A8482A"}] -->
<!doctype html><html><head><style>
  .room{padding:28px;max-width:1040px;margin:0 auto;display:flex;flex-direction:column;gap:18px}
  table{width:100%%;border-collapse:collapse;background:var(--ds-surface);border:1px solid var(--ds-line);border-radius:var(--ds-radius-md);overflow:hidden}
  th,td{padding:12px 14px;text-align:left;border-bottom:1px solid var(--ds-line);font-size:13px}
  th{background:var(--ds-surface-alt);color:var(--ds-ink-muted);font-weight:600}
  .badge{padding:3px 8px;border-radius:999px;font-size:11px;background:var(--ds-surface-alt);border:1px solid var(--ds-line)}
</style></head><body><main class="room">
  <div><span class="badge">Decision Room</span><h1 style="font-size:26px;margin-top:8px">%s</h1><p style="color:var(--ds-ink-muted);margin-top:6px">%s</p></div>
  <table>
    <thead><tr><th>Dimension</th><th>Option A (Local-First)</th><th>Option B (Cloud SaaS)</th><th>Recommendation</th></tr></thead>
    <tbody>
      <tr><td>Data Ownership</td><td>100%% SQLite + CAS</td><td>Vendor hosted</td><td><strong style="color:var(--ds-ok)">Option A</strong></td></tr>
      <tr><td>Design Consistency</td><td>DESIGN.md + TASTE.md</td><td>Per-prompt drift</td><td><strong style="color:var(--ds-ok)">Option A</strong></td></tr>
      <tr><td>Stakeholder Review</td><td>Sealed static export</td><td>Account login required</td><td><strong style="color:var(--ds-ok)">Option A</strong></td></tr>
    </tbody>
  </table>
</main></body></html>`, title, brief)
	return []starterScreenSpec{{Slug: "briefing", Title: "Decision Briefing", DeviceType: domain.DeviceDesktop, HTML: body, States: []string{"default"}}}
}

func buildVisualKitStarter(title, brief string, device domain.DeviceType, _ bool) []starterScreenSpec {
	if device == domain.DeviceDesktop {
		device = domain.DeviceSocial4x5
	}
	body := fmt.Sprintf(`<!-- weft-tweaks: [
  {"key":"accent","label":"Accent","kind":"color","css_var":"--ds-accent","default":"#A8482A"},
  {"key":"radius","label":"Card Radius","kind":"range","css_var":"--ds-radius-lg","default":20,"min":0,"max":32,"step":2,"unit":"px"}
] -->
<!doctype html><html><head><style>
  .poster{min-height:100vh;padding:36px;display:flex;align-items:center;justify-content:center;background:var(--ds-surface-alt)}
  .frame{width:100%%;max-width:520px;aspect-ratio:4/5;background:var(--ds-surface);border:1px solid var(--ds-line);border-radius:var(--ds-radius-lg,20px);padding:36px;display:flex;flex-direction:column;justify-content:space-between}
  .tag{display:inline-block;padding:5px 12px;border-radius:999px;background:var(--ds-primary);color:var(--ds-primary-fg);font-size:11px;font-weight:600;width:fit-content}
</style></head><body><div class="poster"><article class="frame">
  <div><span class="tag">LAUNCH KIT</span><h1 style="font-size:36px;line-height:1.15;margin-top:20px">%s</h1><p style="color:var(--ds-ink-muted);margin-top:14px;line-height:1.6">%s</p></div>
  <div style="display:flex;justify-content:space-between;align-items:center;border-top:1px solid var(--ds-line);padding-top:16px;font-size:12px;color:var(--ds-ink-muted)"><span>DESIGN.md Verified</span><strong style="color:var(--ds-accent)">weft.studio</strong></div>
</article></div></body></html>`, title, brief)
	return []starterScreenSpec{{Slug: "launch-card", Title: "Launch Card", DeviceType: device, HTML: body, States: []string{"default"}}}
}

func buildMicroToolStarter(title, brief string, _ bool) []starterScreenSpec {
	body := fmt.Sprintf(`<!-- weft-tweaks: [{"key":"accent","label":"Accent","kind":"color","css_var":"--ds-accent","default":"#A8482A"}] -->
<!doctype html><html><head><style>
  .tool{max-width:680px;margin:28px auto;padding:24px;background:var(--ds-surface);border:1px solid var(--ds-line);border-radius:var(--ds-radius-lg);display:flex;flex-direction:column;gap:16px}
  .out{padding:20px;border-radius:var(--ds-radius-md);background:var(--ds-surface-alt);display:flex;justify-content:space-between;align-items:baseline}
  .big{font-size:34px;font-weight:700;color:var(--ds-accent);font-variant-numeric:tabular-nums}
</style></head><body><main class="tool">
  <div><h1 style="font-size:24px">%s</h1><p style="color:var(--ds-ink-muted);margin-top:6px">%s</p></div>
  <label style="display:flex;flex-direction:column;gap:6px;font-size:13px">Team seats: <strong id="seats-val">8</strong><input id="seats" type="range" min="1" max="50" value="8"></label>
  <label style="display:flex;flex-direction:column;gap:6px;font-size:13px">Hours saved / week: <strong id="hrs-val">6</strong><input id="hrs" type="range" min="1" max="20" value="6"></label>
  <div class="out"><span>Estimated Monthly Value</span><span class="big" id="roi">$15,360</span></div>
</main><script>
  function recalc(){
    var s = Number(document.getElementById('seats').value);
    var h = Number(document.getElementById('hrs').value);
    document.getElementById('seats-val').textContent = String(s);
    document.getElementById('hrs-val').textContent = String(h);
    document.getElementById('roi').textContent = '$' + (s * h * 4 * 80).toLocaleString();
  }
  document.getElementById('seats').addEventListener('input', recalc);
  document.getElementById('hrs').addEventListener('input', recalc);
</script></body></html>`, title, brief)
	return []starterScreenSpec{{Slug: "calculator", Title: "Interactive Calculator", DeviceType: domain.DeviceDesktop, HTML: body, States: []string{"default"}}}
}
