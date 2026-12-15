package httpapi

import (
	"bytes"
	"context"
	"encoding/binary"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"math"
	"net/http"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/translate"
	"github.com/yeisme/weft/internal/vault/analyze"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

const starterPackSlug = "editorial-design-kit-pack"

type bilingualStarterAsset struct {
	filename  string
	lang      string
	srcURL    string
	stage     domain.AssetStage
	rating    int
	src       domain.SourceType
	rights    domain.AssetRights
	tags      []string
	data      []byte
	enTitle   string
	enNote    string
	enSummary string
	zhTitle   string
	zhNote    string
	zhSummary string
}

func requestLocale(r *http.Request) string {
	if q := strings.TrimSpace(r.URL.Query().Get("locale")); q != "" {
		return translate.NormalizeLocale(q)
	}
	if al := strings.TrimSpace(r.Header.Get("Accept-Language")); al != "" {
		first, _, _ := strings.Cut(al, ",")
		first, _, _ = strings.Cut(first, ";")
		if strings.HasPrefix(strings.ToLower(strings.TrimSpace(first)), "zh") {
			return "zh-CN"
		}
	}
	return "en"
}

func (s *Server) handleStarterSeed(w http.ResponseWriter, r *http.Request) {
	if s.vaultSvc == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "vault unavailable", nil)
		return
	}
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	ctx := r.Context()

	var bodyReq struct {
		Locale string `json:"locale"`
	}
	_ = decodeJSONBody(r, &bodyReq)
	locale := "en"
	if q := strings.TrimSpace(r.URL.Query().Get("locale")); q != "" {
		locale = translate.NormalizeLocale(q)
	} else if strings.TrimSpace(bodyReq.Locale) != "" {
		locale = translate.NormalizeLocale(bodyReq.Locale)
	} else if al := strings.TrimSpace(r.Header.Get("Accept-Language")); strings.HasPrefix(strings.ToLower(al), "zh") {
		locale = "zh-CN"
	}
	isZH := locale == "zh-CN"
	counterLocale := "zh-CN"
	if isZH {
		counterLocale = "en"
	}

	existingProjects, err := st.ListProjects(ctx, "")
	if err != nil {
		WriteError(w, err)
		return
	}
	for _, p := range existingProjects {
		if p.Slug == starterPackSlug {
			cnt := 0
			if s.index != nil {
				cnt, _, _ = s.index.Stats()
			}
			topics, _ := st.ListTopics(ctx, "")
			tasks, _ := st.ListTasks(ctx, store.TaskFilter{})
			WriteJSON(w, http.StatusOK, map[string]any{
				"seeded": false, "locale": locale, "asset_count": cnt, "project_count": len(existingProjects),
				"topic_count": len(topics), "task_count": len(tasks),
			})
			return
		}
	}

	translationsSeeded := 0
	seedAsset := func(spec bilingualStarterAsset) (string, error) {
		pTitle, pNote, pSum := spec.enTitle, spec.enNote, spec.enSummary
		cTitle, cNote, cSum := spec.zhTitle, spec.zhNote, spec.zhSummary
		if isZH {
			pTitle, pNote, pSum = spec.zhTitle, spec.zhNote, spec.zhSummary
			cTitle, cNote, cSum = spec.enTitle, spec.enNote, spec.enSummary
		}
		parsed, _ := parseTagStrings(spec.tags)
		a, _, err := s.vaultSvc.IngestAsset(ctx, kernel.IngestAssetInput{
			FilenameHint: spec.filename, Reader: bytes.NewReader(spec.data), Title: pTitle, Note: pNote, Summary: pSum,
			Language: spec.lang, Stage: spec.stage, Rating: spec.rating, SourceType: spec.src, SourceURL: spec.srcURL, SourceLabel: "starter",
			Rights: spec.rights, Sensitivity: domain.SensitivityNormal, Tags: parsed,
		})
		if err != nil {
			return "", err
		}
		if _, tErr := st.UpsertTranslation(ctx, domain.ContentTranslation{
			EntityType: "asset", EntityID: a.ID, Locale: counterLocale,
			Title: cTitle, Summary: cSum, Note: cNote,
			SourceHash: translate.ComputeSourceHash(pTitle, pSum, pNote, ""), ProviderMode: "starter_seed",
		}); tErr == nil {
			translationsSeeded++
		}
		return a.ID, nil
	}

	noteData := []byte("# Creator Workbench Manifesto\n\n1. **Speed is taste.** Filtering 10,000 references should feel instantaneous.\n2. **Hairlines over shadows.** Let typography, rhythm, and real media carry hierarchy.\n3. **Approve before apply.** AI should propose clean diffs, never mutate silently.\n4. **Own your archive.** Content-addressed blobs, portable `.weftpack` kits, zero lock-in.\n")
	if isZH {
		noteData = []byte("# 创作工作台工艺准则\n\n1. **速度即手感。** 检索上万条参考素材应当即输即显。\n2. **细线优于重影。** 让排版、留白与真实画面建立信息层级。\n3. **先审后写。** 智能建议以差异卡片呈现，不静默修改本地资料库。\n4. **完全自主归档。** 内容寻址存储与可迁移 `.weftpack` 封装包，无平台锁定。\n")
	}
	webData := []byte("# International Typographic Style\n\nSource: https://swissgrid.design/principles\n\n- Anchor every element to an explicit 8px spatial rhythm.\n- Use tabular numerals (`tabular-nums`) for counts, sizes, and metrics.\n- Reserve saturated accent ink strictly for active focus and primary CTAs.\n")
	if isZH {
		webData = []byte("# 国际主义平面网格比例笔记\n\n来源：https://swissgrid.design/principles\n\n- 所有版面元素对齐到明确的 8px 空间韵律。\n- 数量、尺寸与指标统一使用等宽数字（`tabular-nums`）。\n- 高饱和强调色仅留给当前焦点与主操作按钮。\n")
	}
	promptData := []byte("You are a meticulous Swiss-trained editorial art director.\nReview the selected layout and report:\n1. Visual hierarchy: what draws the eye first, second, third?\n2. Hairline & spacing rhythm: identify redundant boxes or cramped margins.\n3. Typography & contrast: check legibility in both Warm Paper Light and Dark Obsidian.\nReturn concise, actionable edits only.\n")
	if isZH {
		promptData = []byte("你是一位注重排版比例与细节的平面艺术指导。\n请审阅当前界面版面并给出简洁、可执行的修改意见：\n1. 视觉层级：第一、第二、第三视觉落点是否清晰？\n2. 细线与留白：指出冗余边框或过于局促的间距。\n3. 字体与对比度：核查暖纸白与黑曜石暗房主题下的可读性。\n")
	}

	idGrid, err := seedAsset(bilingualStarterAsset{
		filename: "swiss-editorial-grid.png", stage: domain.StageMonetized, rating: 5, src: domain.SourceLocal, rights: domain.RightsLicensed,
		tags: []string{"design", "swiss", "editorial", "layout"}, data: makeSwissPosterPNG(),
		enTitle: "Swiss Editorial Paper Grid", enNote: "Warm paper 12-column poster study with terracotta focal rule.", enSummary: "Architectural print composition balancing generous margins and hairline grid rhythm.",
		zhTitle: "瑞士暖纸十二栏版面网格", zhNote: "暖白纸感底色配合陶土红焦点的十二栏印刷海报研究。", zhSummary: "以克制留白与细线网格建立秩序感的印刷构图参考。",
	})
	if err != nil {
		WriteError(w, err)
		return
	}
	idGrad, _ := seedAsset(bilingualStarterAsset{
		filename: "obsidian-horizon-study.png", stage: domain.StageCurated, rating: 5, src: domain.SourceLocal, rights: domain.RightsLicensed,
		tags: []string{"color", "gradient", "dark-ui", "design"}, data: makeObsidianHorizonPNG(),
		enTitle: "Obsidian Horizon Gradient", enNote: "Dark Obsidian palette study with warm amber horizon line for hero backdrops.", enSummary: "High-contrast twilight surface calibration for dark-mode interfaces.",
		zhTitle: "黑曜石暖琥珀地平线渐变", zhNote: "深邃墨黑基调叠加低饱和暖琥珀光带的深色界面背景参考。", zhSummary: "面向暗房工作台与主视觉头图的高对比色阶校准样本。",
	})
	idSVG, _ := seedAsset(bilingualStarterAsset{
		filename: "bauhaus-precision-mark.svg", stage: domain.StageRealized, rating: 5, src: domain.SourceLocal, rights: domain.RightsLicensed,
		tags:    []string{"vector", "svg", "brand", "swiss"},
		data:    []byte(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 160"><rect width="240" height="160" fill="#F6F3EE"/><g stroke="#D8D2C8" stroke-width="1"><line x1="60" y1="0" x2="60" y2="160"/><line x1="120" y1="0" x2="120" y2="160"/><line x1="180" y1="0" x2="180" y2="160"/><line x1="0" y1="80" x2="240" y2="80"/></g><circle cx="90" cy="80" r="42" fill="#161616"/><rect x="120" y="38" width="60" height="84" fill="#D95D39"/><circle cx="150" cy="80" r="16" fill="#F6F3EE"/></svg>`),
		enTitle: "Bauhaus Precision Mark", enNote: "Geometric vector emblem built on a 24px modular square.", enSummary: "Clean geometric brand mark ready for favicons, stamps, and cover cards.",
		zhTitle: "包豪斯几何模数印记", zhNote: "基于 24px 方形模数绘制的极简矢量几何标志。", zhSummary: "可直接用于应用图标、封面徽章与版面印记的矢量原型。",
	})
	wav1 := makeHiResMusicalWAV(48000, 24, 3.0, []float64{261.63, 329.63, 392.00, 493.88, 587.33}, 1.2)
	wav2 := makeHiResMusicalWAV(48000, 24, 3.2, []float64{220.00, 261.63, 329.63, 440.00}, 2.4)
	wav3 := makeHiResMusicalWAV(48000, 24, 3.4, []float64{293.66, 369.99, 440.00, 554.37}, 0.8)

	idAudio, _ := seedAsset(bilingualStarterAsset{
		filename: "warm-rhodes-chord.wav", stage: domain.StageBuilding, rating: 5, src: domain.SourceLocal, rights: domain.RightsLicensed,
		tags: []string{"audio", "ambient", "sound-design", "hires"}, data: wav1,
		enTitle: "Warm Rhodes Chord Bed", enNote: "Synthesized Cmaj9 harmonic pad (3.0s, 48kHz/24-bit PCM) for subtle UI feedback & reel intros.", enSummary: "Gentle harmonic chord texture with smooth attack/release envelope.",
		zhTitle: "温暖电钢和弦铺底音色", zhNote: "合成 Cmaj9 泛音和弦（3.0 秒，48kHz/24-bit PCM），适合界面轻反馈与短片片头。", zhSummary: "起音柔和、尾音克制的环境铺底和弦素材。",
	})
	idAudio2, _ := seedAsset(bilingualStarterAsset{
		filename: "midnight-tape-rain-pulse.wav", stage: domain.StageCurated, rating: 5, src: domain.SourceLocal, rights: domain.RightsLicensed,
		tags: []string{"audio", "ambient", "tape", "hires"}, data: wav2,
		enTitle: "Midnight Tape Rain Pulse", enNote: "Warm analog pulse bed (3.2s, 48kHz/24-bit PCM) for late-night studio focus.", enSummary: "Soft rhythmic harmonic pulse with tape warmth.",
		zhTitle: "午夜胶片雨声脉冲", zhNote: "温暖磁带脉冲铺底（3.2 秒，48kHz/24-bit PCM），适合深夜工作室专注。", zhSummary: "柔和的磁带质感和声脉冲素材。",
	})
	idAudio3, _ := seedAsset(bilingualStarterAsset{
		filename: "morning-mist-synth-drift.wav", stage: domain.StageRealized, rating: 5, src: domain.SourceLocal, rights: domain.RightsLicensed,
		tags: []string{"audio", "synth", "ambient", "hires"}, data: wav3,
		enTitle: "Morning Mist Synth Drift", enNote: "Slow-blooming Dmaj9 synth drift (3.4s, 48kHz/24-bit PCM) for editorial reels.", enSummary: "Airy analog synthesizer drift with gentle shimmer.",
		zhTitle: "晨雾合成器渐进和声", zhNote: "舒展的 Dmaj9 合成器渐进和声（3.4 秒，48kHz/24-bit PCM），适合画册短片配乐。", zhSummary: "通透轻盈的模拟合成器渐进和声。",
	})
	idNote, _ := seedAsset(bilingualStarterAsset{
		filename: "creator-workbench-manifesto.md", lang: "markdown", stage: domain.StageCurated, rating: 5, src: domain.SourceLocal, rights: domain.RightsLicensed,
		tags: []string{"editorial", "design-system", "notes"}, data: noteData,
		enTitle: "Creator Workbench Manifesto", enNote: "Core craft principles: warm paper clarity, hairline dividers, zero clutter, local-first ownership.", enSummary: "A short manifesto on calm creative tools that get out of the way.",
		zhTitle: "创作工作台工艺准则", zhNote: "核心取舍：暖纸清晰感、1px 细线分隔、减少视觉干扰与本地自主归档。", zhSummary: "一份关于安静、顺手的桌面创作工具的设计备忘录。",
	})
	idCode, _ := seedAsset(bilingualStarterAsset{
		filename: "contrast-ratio.ts", lang: "typescript", stage: domain.StageBuilding, rating: 4, src: domain.SourceLocal, rights: domain.RightsLicensed,
		tags:    []string{"code", "typescript", "color", "design-system"},
		data:    []byte("export function luminance(r: number, g: number, b: number): number {\n  const [rl, gl, bl] = [r, g, b].map((v) => {\n    const s = v / 255;\n    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);\n  });\n  return 0.2126 * rl + 0.7152 * gl + 0.0722 * bl;\n}\n\nexport function contrastRatio(a: [number, number, number], b: [number, number, number]): number {\n  const l1 = luminance(...a), l2 = luminance(...b);\n  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);\n}\n"),
		enTitle: "WCAG Contrast Ratio Helper", enNote: "Zero-dependency TypeScript utility for verifying AA/AAA ink contrast on warm paper and dark obsidian surfaces.", enSummary: "Pure relative-luminance calculator for design-token validation.",
		zhTitle: "WCAG 对比度校验工具函数", zhNote: "零依赖 TypeScript 函数，用于验证浅纸与暗房主题下的文字对比度。", zhSummary: "用于设计色板 AA/AAA 达标检测的相对亮度计算模块。",
	})
	idWeb, _ := seedAsset(bilingualStarterAsset{
		filename: "swiss-grid-reference.md", lang: "markdown", srcURL: "https://swissgrid.design/principles", stage: domain.StageSpark, rating: 4, src: domain.SourceWeb, rights: domain.RightsPublicEval,
		tags: []string{"web", "typography", "swiss", "reference"}, data: webData,
		enTitle: "International Typographic Style — Grid Proportions", enNote: "Reference notes on asymmetric grids, optical baseline alignment, and modular type scales.", enSummary: "Curated web study on Swiss typographic proportion systems.",
		zhTitle: "国际主义平面风格——网格比例参考", zhNote: "整理自网页的非对称网格、基线对齐与模数字阶笔记。", zhSummary: "关于瑞士排版比例体系的网页参考摘录。",
	})
	idPrompt, _ := seedAsset(bilingualStarterAsset{
		filename: "art-director-critique-prompt.md", lang: "markdown", stage: domain.StageSpark, rating: 5, src: domain.SourceAIChat, rights: domain.RightsUserPrivate,
		tags: []string{"ai", "prompt", "critique", "editorial"}, data: promptData,
		enTitle: "Editorial Art Director Critique Prompt", enNote: "Structured review prompt for auditing layout hierarchy, spacing, and visual contrast before shipping.", enSummary: "Reusable AI critique prompt tailored for product & editorial reviews.",
		zhTitle: "艺术指导版面评审提示词", zhNote: "发布前检查视觉层级、留白韵律与明暗对比度的结构化评审提示词。", zhSummary: "适用于界面与画册交付前自检的可复用评审模板。",
	})
	idHTML, _ := seedAsset(bilingualStarterAsset{
		filename: "swiss-type-specimen.html", lang: "html", stage: domain.StageRealized, rating: 5, src: domain.SourceLocal, rights: domain.RightsLicensed,
		tags:    []string{"interactive", "html", "design-system", "color"},
		data:    []byte(`<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;padding:24px;font:14px/1.5 -apple-system,BlinkMacSystemFont,sans-serif;background:#F7F5F1;color:#171717}h1{margin:0 0 8px;font-size:20px;letter-spacing:-.02em}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-top:16px}.sw{border:1px solid #DDD8CE;border-radius:6px;padding:12px;cursor:pointer;background:#FFF}.dot{height:36px;border-radius:4px;margin-bottom:8px}code{font-size:12px;color:#666}</style></head><body><h1>Weft Paper &amp; Ink Specimen</h1><div id="out">Click any swatch to inspect its role.</div><div class="grid"><div class="sw" onclick="pick('Warm Paper','#F7F5F1','Primary canvas')"><div class="dot" style="background:#F7F5F1;border:1px solid #E2DDD5"></div><b>Warm Paper</b><br><code>#F7F5F1</code></div><div class="sw" onclick="pick('Obsidian Ink','#161616','Primary typography')"><div class="dot" style="background:#161616"></div><b>Obsidian Ink</b><br><code>#161616</code></div><div class="sw" onclick="pick('Terracotta','#D95D39','Editorial accent')"><div class="dot" style="background:#D95D39"></div><b>Terracotta</b><br><code>#D95D39</code></div></div><script>function pick(n,h,r){document.getElementById('out').textContent=n+' ('+h+') — '+r;}</script></body></html>`),
		enTitle: "Interactive Color & Type Specimen", enNote: "Self-contained HTML specimen card for previewing paper/obsidian swatches inside Weft's strict sandbox.", enSummary: "Interactive Swiss palette & typography swatch card.",
		zhTitle: "交互式色彩与字体样张卡", zhNote: "可在严格沙箱内独立预览暖纸白与墨黑主色板的 HTML 样张。", zhSummary: "点击即可查看色值与用途的交互式瑞士色板卡片。",
	})

	g1Name, g2Name := "Visual Craft", "Code & AI"
	sf1Name, sf2Name := "Visual References", "Code & Prompts"
	if isZH {
		g1Name, g2Name = "视觉工艺", "代码与提示词"
		sf1Name, sf2Name = "视觉参考", "代码与提示词"
	}
	if g1, err := st.CreateTagGroup(ctx, g1Name, "#D95D39"); err == nil {
		pin := true
		_, _ = st.UpsertTagMeta(ctx, "tag:design", &g1.ID, strPtr("#D95D39"), &pin)
		_, _ = st.UpsertTagMeta(ctx, "tag:swiss", &g1.ID, strPtr("#161616"), &pin)
		_, _ = st.UpsertTagMeta(ctx, "tag:color", &g1.ID, strPtr("#E89D4C"), nil)
	}
	if g2, err := st.CreateTagGroup(ctx, g2Name, "#2B6CB0"); err == nil {
		pin := true
		_, _ = st.UpsertTagMeta(ctx, "tag:ai", &g2.ID, strPtr("#2B6CB0"), &pin)
		_, _ = st.UpsertTagMeta(ctx, "tag:code", &g2.ID, strPtr("#2F855A"), nil)
	}
	existingCols, _ := st.ListCollections(ctx, domain.CollectionSmart)
	seenNames, seenExprs := make(map[string]bool, len(existingCols)), make(map[string]bool, len(existingCols))
	for _, c := range existingCols {
		seenNames[strings.ToLower(strings.TrimSpace(c.Name))] = true
		seenExprs[strings.ToLower(strings.TrimSpace(c.QueryExpr))] = true
	}
	for _, sf := range []domain.Collection{
		{Kind: domain.CollectionSmart, Name: sf1Name, QueryExpr: "type:image", Icon: "image", Color: "#D95D39"},
		{Kind: domain.CollectionSmart, Name: sf2Name, QueryExpr: "tag:code OR tag:prompt", Icon: "code", Color: "#2B6CB0"},
	} {
		if seenNames[strings.ToLower(sf.Name)] || seenExprs[strings.ToLower(sf.QueryExpr)] {
			continue
		}
		_, _ = st.CreateCollection(ctx, sf)
	}

	p1TitleEN, p1SumEN := "Autumn Brand Refresh", "Active studio sprint aligning editorial typography, dark-surface palettes, and interactive tokens."
	p1DocEN := fmt.Sprintf("# Autumn Brand Refresh\n\nWorking composition combining paper geometry, dark-mode surfaces, and audio texture.\n\n- Hero Grid: %s\n- Dark Surface: %s\n- Brand Mark: %s\n- Sound Texture: %s\n\n## Sprint Checklist\n- [x] Collect core visual swatches\n- [ ] Verify WCAG AA contrast across 4 themes\n",
		domain.FormatAssetRef("Swiss Editorial Paper Grid", idGrid),
		domain.FormatAssetRef("Obsidian Horizon Gradient", idGrad),
		domain.FormatAssetRef("Bauhaus Precision Mark", idSVG),
		domain.FormatAssetRef("Warm Rhodes Chord Bed", idAudio),
	)

	p1TitleZH, p1SumZH := "秋季品牌视觉焕新", "围绕编辑排版、深色界面色板与交互色阶展开的视觉升级冲刺。"
	p1DocZH := fmt.Sprintf("# 秋季品牌视觉焕新\n\n结合暖纸几何网格、深色界面基底与环境音效的综合方案。\n\n- 主视觉网格：%s\n- 暗房渐变底色：%s\n- 几何印记：%s\n- 铺底和弦音色：%s\n\n## 推进清单\n- [x] 完成核心视觉色板收集\n- [ ] 校验四套纸感主题的 WCAG AA 对比度\n",
		domain.FormatAssetRef("瑞士暖纸十二栏版面网格", idGrid),
		domain.FormatAssetRef("黑曜石暖琥珀地平线渐变", idGrad),
		domain.FormatAssetRef("包豪斯几何模数印记", idSVG),
		domain.FormatAssetRef("温暖电钢和弦铺底音色", idAudio),
	)

	p1T, p1S, p1D := p1TitleEN, p1SumEN, p1DocEN
	p1CT, p1CS, p1CD := p1TitleZH, p1SumZH, p1DocZH
	if isZH {
		p1T, p1S, p1D = p1TitleZH, p1SumZH, p1DocZH
		p1CT, p1CS, p1CD = p1TitleEN, p1SumEN, p1DocEN
	}
	var p1ID string
	if p1, err := st.CreateProject(ctx, domain.CreatorProject{
		Title: p1T, Summary: p1S,
		Stage: domain.ProjectBuilding, MarkdownDoc: p1D, CoverAssetID: idGrad, LicenseTier: domain.LicensePrivate, Tags: []string{"brand", "sprint", "design-system"},
	}, nil); err == nil {
		p1ID = p1.ID
		_, _ = st.LinkProjectAsset(ctx, p1.ID, idWeb, domain.RoleInspiration, 0)
		_, _ = st.LinkProjectAsset(ctx, p1.ID, idPrompt, domain.RoleInspiration, 1)
		_, _ = st.LinkProjectAsset(ctx, p1.ID, idAudio, domain.RolePrototype, 2)
		_, _ = st.LinkProjectAsset(ctx, p1.ID, idCode, domain.RolePrototype, 3)
		_, _ = st.LinkProjectAsset(ctx, p1.ID, idGrad, domain.RoleDeliverable, 4)
		if _, tErr := st.UpsertTranslation(ctx, domain.ContentTranslation{
			EntityType: "project", EntityID: p1.ID, Locale: counterLocale,
			Title: p1CT, Summary: p1CS, MarkdownDoc: p1CD,
			SourceHash: translate.ComputeSourceHash(p1T, p1S, "", p1D), ProviderMode: "starter_seed",
		}); tErr == nil {
			translationsSeeded++
		}
	}

	p2TitleEN, p2SumEN := "Editorial Design Kit Pack", "Ready-to-ship Swiss paper grids, dark obsidian surfaces, vector emblems, interactive specimens, and WCAG code helpers."
	p2DocEN := fmt.Sprintf("# Editorial Design Kit Pack\n\nA curated, commercial-ready starter pack of Swiss grid layouts, dark obsidian gradients, vector marks, interactive HTML specimens, and WCAG contrast utilities.\n\n## Included Highlights\n- Poster System: %s\n- Vector Emblem: %s\n- Interactive Specimen: %s\n- Manifesto & Guidelines: %s\n",
		domain.FormatAssetRef("Swiss Editorial Paper Grid", idGrid),
		domain.FormatAssetRef("Bauhaus Precision Mark", idSVG),
		domain.FormatAssetRef("Interactive Color & Type Specimen", idHTML),
		domain.FormatAssetRef("Creator Workbench Manifesto", idNote),
	)

	p2TitleZH, p2SumZH := "瑞士编辑设计工具包", "开箱即用的暖纸网格海报、黑曜石深色基底、几何矢量印记、交互色板样张与 WCAG 对比度脚本。"
	p2DocZH := fmt.Sprintf("# 瑞士编辑设计工具包\n\n整理完备、可直接交付复用的编辑风设计作品包，涵盖网格版式、深色背景、矢量图形、交互样张与对比度校验代码。\n\n## 核心交付内容\n- 版面海报系统：%s\n- 矢量几何印记：%s\n- 交互色板样张：%s\n- 工艺准则文档：%s\n",
		domain.FormatAssetRef("瑞士暖纸十二栏版面网格", idGrid),
		domain.FormatAssetRef("包豪斯几何模数印记", idSVG),
		domain.FormatAssetRef("交互式色彩与字体样张卡", idHTML),
		domain.FormatAssetRef("创作工作台工艺准则", idNote),
	)

	p2T, p2S, p2D := p2TitleEN, p2SumEN, p2DocEN
	p2CT, p2CS, p2CD := p2TitleZH, p2SumZH, p2DocZH
	if isZH {
		p2T, p2S, p2D = p2TitleZH, p2SumZH, p2DocZH
		p2CT, p2CS, p2CD = p2TitleEN, p2SumEN, p2DocEN
	}
	var p2ID string
	if p2, err := st.CreateProject(ctx, domain.CreatorProject{
		Slug: starterPackSlug, Title: p2T, Summary: p2S,
		Stage: domain.ProjectMonetized, MarkdownDoc: p2D, CoverAssetID: idGrid,
		LicenseTier: domain.LicenseCommercial, PriceCents: 4900, Currency: "USD", Tags: []string{"swiss", "design-kit", "editorial", "commercial"},
	}, nil); err == nil {
		p2ID = p2.ID
		sales, rev := int64(14), int64(68600)
		_, _ = st.UpdateProject(ctx, p2.ID, store.ProjectPatch{SalesCount: &sales, RevenueCents: &rev})
		for i, aid := range []string{idGrid, idGrad, idSVG, idHTML, idNote, idCode} {
			if aid != "" {
				_, _ = st.LinkProjectAsset(ctx, p2.ID, aid, domain.RolePackItem, float64(i))
			}
		}
		if _, tErr := st.UpsertTranslation(ctx, domain.ContentTranslation{
			EntityType: "project", EntityID: p2.ID, Locale: counterLocale,
			Title: p2CT, Summary: p2CS, MarkdownDoc: p2CD,
			SourceHash: translate.ComputeSourceHash(p2T, p2S, "", p2D), ProviderMode: "starter_seed",
		}); tErr == nil {
			translationsSeeded++
		}
	}

	// M12 Starter Topics (2), Modules (6), and Tasks (6, incl. synced checklist + Agent task)
	topicCount, moduleCount, taskCount := seedStarterM12(ctx, st, isZH, p1ID, p2ID, idGrid, idGrad, idSVG, idAudio, idNote, idCode, idWeb, idPrompt, idHTML)
	seedStarterAudioLibrary(ctx, st, isZH, idAudio, idAudio2, idAudio3, idGrid, idGrad, wav1, wav2, wav3)
	// M13 Starter Spatial Canvas Board (2 topic frames, linked task & asset cards, digest card, 4+ edges) + Sample Research Watch & Digest
	canvasNodes, canvasEdges, researchWatches, researchDigests := seedStarterM13(ctx, st, isZH, idGrid, idGrad, idSVG, idWeb)

	if s.index != nil {
		_ = s.index.Hydrate(ctx, st)
	}
	projects, _ := st.ListProjects(ctx, "")
	assetCnt := 0
	if s.index != nil {
		assetCnt, _, _ = s.index.Stats()
	}
	s.publishEvent(ctx, domain.EventCreatorProject, map[string]any{"op": "starter_seeded", "assets": assetCnt, "locale": locale})
	s.publishEvent(ctx, domain.EventCreatorTopic, map[string]any{"op": "starter_seeded", "topics": topicCount, "modules": moduleCount})
	s.publishEvent(ctx, domain.EventCreatorTask, map[string]any{"op": "starter_seeded", "tasks": taskCount})
	s.publishEvent(ctx, domain.EventCanvasUpdated, map[string]any{"op": "starter_seeded", "board_id": "default", "nodes": canvasNodes, "edges": canvasEdges})
	s.publishEvent(ctx, domain.EventResearchDigest, map[string]any{"op": "starter_seeded", "watches": researchWatches, "digests": researchDigests})
	WriteJSON(w, http.StatusOK, map[string]any{
		"seeded": true, "locale": locale, "asset_count": assetCnt, "project_count": len(projects),
		"translations_seeded": translationsSeeded, "topic_count": topicCount, "module_count": moduleCount, "task_count": taskCount,
		"canvas_node_count": canvasNodes, "canvas_edge_count": canvasEdges,
		"research_watch_count": researchWatches, "research_digest_count": researchDigests,
	})
}

func seedStarterM12(
	ctx context.Context,
	st *store.Store,
	isZH bool,
	p1ID, p2ID, idGrid, idGrad, idSVG, idAudio, idNote, idCode, idWeb, idPrompt, idHTML string,
) (int, int, int) {
	pick := func(zh, en string) string {
		if isZH {
			return zh
		}
		return en
	}
	dueSoon := time.Now().UTC().AddDate(0, 0, 2).Format("2006-01-02")
	dueWeek := time.Now().UTC().AddDate(0, 0, 5).Format("2006-01-02")

	t1, err1 := st.CreateTopic(ctx, domain.Topic{
		Slug:         "swiss-warm-paper-system",
		Name:         pick("瑞士暖纸设计系统", "Swiss Warm Paper System"),
		Description:  pick("沉淀暖纸网格、深色暗房色阶与 WCAG 对比度工具的核心视觉规范体系。", "Core visual design language uniting warm-paper grids, obsidian surfaces, and WCAG contrast utilities."),
		Color:        "#D95D39",
		Icon:         "layout",
		Status:       domain.TopicActive,
		CoverAssetID: idGrid,
		Tags:         []string{"design", "swiss", "design-system", "editorial"},
		SortOrder:    1,
	})
	t2, err2 := st.CreateTopic(ctx, domain.Topic{
		Slug:         "pack-launch-cloud-deploy",
		Name:         pick("作品包发布与云端上线", "Pack Launch & Cloud Deploy"),
		Description:  pick("整理双语商品说明、音效封面与 Vercel / Cloudflare 一键部署发布链路。", "Bilingual pack documentation, polish assets, and 1-click Vercel & Cloudflare Pages release workflow."),
		Color:        "#2B6CB0",
		Icon:         "rocket",
		Status:       domain.TopicActive,
		CoverAssetID: idGrad,
		Tags:         []string{"commercial", "editorial", "design", "ai"},
		SortOrder:    2,
	})
	if err1 != nil || err2 != nil {
		return 0, 0, 0
	}

	m1, _ := st.CreateModule(ctx, domain.TopicModule{
		TopicID: t1.ID, ProjectID: p1ID,
		Name:    pick("版式网格与色板校准", "Grid & Palette Calibration"),
		Summary: pick("建立十二栏暖纸网格与黑曜石深色基底的视觉基准。", "Anchor 12-column warm paper grids and obsidian horizon swatches."),
		Kind:    domain.ModuleDesign, Status: domain.ModuleDone, SortOrder: 1,
		AssetIDs: []string{idGrid, idGrad, idSVG},
		Tags:     []string{"design", "swiss", "color"},
	})
	m2, _ := st.CreateModule(ctx, domain.TopicModule{
		TopicID: t1.ID, ProjectID: p1ID,
		Name:    pick("对比度与无障碍代码工具", "Contrast & Accessibility Code"),
		Summary: pick("维护 TypeScript 亮度计算函数与交互式色板样张。", "Maintain TypeScript luminance helpers and interactive swatch specimens."),
		Kind:    domain.ModuleCode, Status: domain.ModuleActive, SortOrder: 2,
		AssetIDs: []string{idCode, idHTML},
		Tags:     []string{"code", "color", "design-system"},
	})
	_, _ = st.CreateModule(ctx, domain.TopicModule{
		TopicID: t1.ID, ProjectID: p1ID,
		Name:    pick("国际主义排版调研摘录", "Swiss Typography Research"),
		Summary: pick("整理非对称网格、基线对齐与工作台工艺准则参考。", "Curate asymmetric grid proportions and workbench craft manifesto."),
		Kind:    domain.ModuleResearch, Status: domain.ModuleDone, SortOrder: 3,
		AssetIDs: []string{idWeb, idNote},
		Tags:     []string{"swiss", "editorial", "reference"},
	})
	m4, _ := st.CreateModule(ctx, domain.TopicModule{
		TopicID: t2.ID, ProjectID: p2ID,
		Name:    pick("双语作品说明与评审提示词", "Bilingual Pack Copy & Critique"),
		Summary: pick("对齐中英双语作品包简介、术语表与艺术指导评审模板。", "Align bilingual storefront copy, locked glossary terms, and art director critique prompt."),
		Kind:    domain.ModuleContent, Status: domain.ModuleActive, SortOrder: 1,
		AssetIDs: []string{idNote, idHTML, idPrompt},
		Tags:     []string{"editorial", "ai", "design"},
	})
	m5, _ := st.CreateModule(ctx, domain.TopicModule{
		TopicID: t2.ID, ProjectID: p2ID,
		Name:    pick("视觉印记与音效质感精修", "Brand Mark & Sound Texture"),
		Summary: pick("统一矢量几何印记与温暖电钢铺底音效的交付规格。", "Finalize geometric SVG emblem and warm Rhodes chord bed for pack previews."),
		Kind:    domain.ModuleDesign, Status: domain.ModuleActive, SortOrder: 2,
		AssetIDs: []string{idSVG, idAudio, idGrid},
		Tags:     []string{"design", "brand", "audio"},
	})
	m6, _ := st.CreateModule(ctx, domain.TopicModule{
		TopicID: t2.ID, ProjectID: p2ID,
		Name:    pick("Vercel / Cloudflare 一键上线", "Vercel & Cloudflare Release"),
		Summary: pick("导出双语作品集静态部署包并验证 Vercel / Cloudflare Pages 线上链接。", "Build bilingual portfolio deploy bundle and verify live Vercel / Cloudflare Pages URLs."),
		Kind:    domain.ModuleRelease, Status: domain.ModuleTodo, SortOrder: 3,
		AssetIDs: []string{idGrid, idHTML},
		Tags:     []string{"commercial", "editorial", "design-kit"},
	})

	// Sync Project 1 checklist items into first-class tasks (creates 2 tasks), then link to topic/modules.
	if p1ID != "" {
		if syncRes, sErr := st.SyncProjectChecklistTasks(ctx, p1ID, false); sErr == nil {
			for i, tsk := range syncRes.Items {
				modID := m1.ID
				prio := domain.PriorityP2
				if i == 1 {
					modID = m2.ID
					prio = domain.PriorityP1
				}
				tid := t1.ID
				tags := []string{"design", "swiss", "color"}
				_, _ = st.UpdateTask(ctx, tsk.ID, store.TaskPatch{
					TopicID:  &tid,
					ModuleID: &modID,
					Priority: &prio,
					DueAt:    &dueSoon,
					Tags:     &tags,
				})
			}
		}
	}

	// Add 4 additional rich tasks across topics/modules (total 6 tasks, including Agent-assigned task).
	_, _ = st.CreateTask(ctx, domain.CreatorTask{
		Title:         pick("使用对比度函数自动校验暗房主题色阶", "Audit Dark Obsidian token pairs with contrast helper"),
		DescriptionMD: pick("参考 "+domain.FormatAssetRef("WCAG 对比度校验工具函数", idCode)+" 与 "+domain.FormatAssetRef("黑曜石暖琥珀地平线渐变", idGrad)+"，确保正文对比度达到 AA 标准。", "Verify ink contrast using "+domain.FormatAssetRef("WCAG Contrast Ratio Helper", idCode)+" against "+domain.FormatAssetRef("Obsidian Horizon Gradient", idGrad)+"."),
		Status:        domain.TaskInProgress,
		Priority:      domain.PriorityP1,
		DueAt:         dueSoon,
		TopicID:       t1.ID,
		ModuleID:      m2.ID,
		ProjectID:     p1ID,
		AssetIDs:      []string{idCode, idGrad},
		Tags:          []string{"code", "color", "design-system"},
		AssigneeKind:  domain.AssigneeUser,
		SortOrder:     3,
	})
	_, _ = st.CreateTask(ctx, domain.CreatorTask{
		Title:           pick("由 Weft Agent 审阅双语作品包文案与交付清单", "Run Weft Agent critique on bilingual pack copy & deliverables"),
		DescriptionMD:   pick("结合 "+domain.FormatAssetRef("艺术指导版面评审提示词", idPrompt)+" 和 "+domain.FormatAssetRef("创作工作台工艺准则", idNote)+"，检查中英双语展示页是否有术语漂移。", "Use "+domain.FormatAssetRef("Editorial Art Director Critique Prompt", idPrompt)+" and "+domain.FormatAssetRef("Creator Workbench Manifesto", idNote)+" to audit bilingual pack terminology."),
		Status:          domain.TaskTodo,
		Priority:        domain.PriorityP0,
		DueAt:           dueSoon,
		TopicID:         t2.ID,
		ModuleID:        m4.ID,
		ProjectID:       p2ID,
		AssetIDs:        []string{idPrompt, idNote, idHTML},
		Tags:            []string{"ai", "editorial", "design"},
		AssigneeKind:    domain.AssigneeAgent,
		AssigneeAgentID: "weft-byok",
		SortOrder:       4,
	})
	_, _ = st.CreateTask(ctx, domain.CreatorTask{
		Title:         pick("审阅包豪斯几何印记与电钢片头和弦搭配", "Review Bauhaus emblem pairing with warm Rhodes chord bed"),
		DescriptionMD: pick("确认 "+domain.FormatAssetRef("包豪斯几何模数印记", idSVG)+" 与 "+domain.FormatAssetRef("温暖电钢和弦铺底音色", idAudio)+" 在作品包封面与预览中的节奏一致。", "Check visual and audio cohesion between "+domain.FormatAssetRef("Bauhaus Precision Mark", idSVG)+" and "+domain.FormatAssetRef("Warm Rhodes Chord Bed", idAudio)+"."),
		Status:        domain.TaskReview,
		Priority:      domain.PriorityP2,
		DueAt:         dueWeek,
		TopicID:       t2.ID,
		ModuleID:      m5.ID,
		ProjectID:     p2ID,
		AssetIDs:      []string{idSVG, idAudio},
		Tags:          []string{"design", "brand", "audio"},
		AssigneeKind:  domain.AssigneeUser,
		SortOrder:     5,
	})
	_, _ = st.CreateTask(ctx, domain.CreatorTask{
		Title:         pick("生成双语静态部署包并发布到 Vercel / Cloudflare Pages", "Build bilingual deploy bundle and ship to Vercel or Cloudflare"),
		DescriptionMD: pick("在「打包变现 → 云端部署」验证离线 ZIP（含 `vercel.json` 与 `wrangler.toml`）并一键发布 "+domain.FormatAssetRef("瑞士暖纸十二栏版面网格", idGrid)+" 所属作品包。", "Verify the static ZIP bundle (`vercel.json` + `wrangler.toml`) and deploy the pack featuring "+domain.FormatAssetRef("Swiss Editorial Paper Grid", idGrid)+"."),
		Status:        domain.TaskTodo,
		Priority:      domain.PriorityP1,
		DueAt:         dueWeek,
		TopicID:       t2.ID,
		ModuleID:      m6.ID,
		ProjectID:     p2ID,
		AssetIDs:      []string{idGrid, idHTML},
		Tags:          []string{"commercial", "editorial", "design-kit"},
		AssigneeKind:  domain.AssigneeUser,
		SortOrder:     6,
	})

	topics, _ := st.ListTopics(ctx, "")
	tasks, _ := st.ListTasks(ctx, store.TaskFilter{})
	modTotal := 0
	for _, tp := range topics {
		modTotal += len(tp.Modules)
	}
	return len(topics), modTotal, len(tasks)
}

func seedStarterM13(
	ctx context.Context,
	st *store.Store,
	isZH bool,
	idGrid, idGrad, idSVG, idWeb string,
) (int, int, int, int) {
	pick := func(zh, en string) string {
		if isZH {
			return zh
		}
		return en
	}
	topics, _ := st.ListTopics(ctx, "")
	tasks, _ := st.ListTasks(ctx, store.TaskFilter{})
	var t1, t2 domain.Topic
	if len(topics) >= 1 {
		t1 = topics[0]
	}
	if len(topics) >= 2 {
		t2 = topics[1]
	}

	// 1. Seed 1 enabled sample Research Watch + 1 readable Research Digest
	watchCount, digestCount := 0, 0
	var seededDigest domain.ResearchDigest
	if t1.ID != "" {
		now := time.Now().UTC()
		watch, wErr := st.CreateResearchWatch(ctx, domain.ResearchWatch{
			TargetKind:  domain.ResearchTargetTopic,
			TargetID:    t1.ID,
			Name:        pick("瑞士排版趋势监测", "Swiss Editorial Trends Watch"),
			URLs:        []string{"https://swissgrid.design/principles"},
			Keywords:    []string{pick("瑞士", "swiss"), pick("网格", "grid"), pick("排版", "typography"), pick("对比度", "contrast")},
			Prompt:      pick("追踪国际主义网格、暖纸对比度规范与桌面创意工具排版演进，提炼可执行改动。", "Track International Typographic Style proportions, warm-paper contrast ratios, and editorial desktop layout patterns."),
			Schedule:    domain.ResearchScheduleDaily,
			AgentID:     "weft-byok",
			Enabled:     true,
			LastRunAt:   now.Add(-2 * time.Hour).Format(time.RFC3339Nano),
			NextRunAt:   store.ComputeNextResearchRun(domain.ResearchScheduleDaily, now),
			LastStatus:  domain.ResearchStatusSucceeded,
			UnreadCount: 1,
		})
		if wErr == nil {
			watchCount = 1
			attIDs := []string{}
			for _, id := range []string{idWeb, idGrid} {
				if id != "" {
					attIDs = append(attIDs, id)
				}
			}
			digest, dErr := st.CreateResearchDigest(ctx, domain.ResearchDigest{
				WatchID:    watch.ID,
				TargetKind: string(domain.ResearchTargetTopic),
				TargetID:   t1.ID,
				Title:      pick("瑞士排版趋势简报 · 基线观察", "Swiss Editorial Trends Digest · Baseline"),
				SummaryMD: pick(
					"## 瑞士排版趋势观察\n\n- **8px 空间韵律与细线分隔**：新一代桌面创意工具趋向以 1px 低对比细线取代多层阴影，让内容与画面本身成为焦点。\n- **等宽数字与高可读暖纸底色**：在列表计数、尺寸与对比度指标上统一采用 `tabular-nums`，同时保证暖纸白与暗房黑曜石主题均达 WCAG AA 标准。\n- **已关联本地参考**："+domain.FormatAssetRef("国际主义平面风格——网格比例参考", idWeb)+"、"+domain.FormatAssetRef("瑞士暖纸十二栏版面网格", idGrid)+"。\n",
					"## Swiss Editorial Trends Summary\n\n- **8px rhythm & hairline clarity**: Modern desktop craft tools favor crisp 1px hairlines over heavy drop shadows so real media leads visual hierarchy.\n- **Tabular numerals & calm contrast**: Apply `tabular-nums` on dimensions, counts, and audit metrics while verifying WCAG AA contrast across Warm Paper and Obsidian themes.\n- **Attached Vault References**: "+domain.FormatAssetRef("International Typographic Style — Grid Proportions", idWeb)+", "+domain.FormatAssetRef("Swiss Editorial Paper Grid", idGrid)+".\n",
				),
				DiffHighlights: []string{
					pick("新增网格比例基准：12 栏非对称留白与 1px 细线规范", "Baseline captured: 12-column asymmetric margins and 1px hairline discipline"),
					pick("对比度校验建议覆盖暖纸白与黑曜石暗房四套主题", "Contrast audit expanded across all 4 Warm Paper & Obsidian themes"),
					pick("已自动归档 2 项关联参考素材至「瑞士暖纸设计系统」话题", "Auto-attached 2 reference Vault assets to Swiss Warm Paper System topic"),
				},
				Sources: []domain.ResearchSource{
					{
						URL:     "https://swissgrid.design/principles",
						Title:   pick("国际主义平面网格比例原则", "International Typographic Style — Principles"),
						Excerpt: pick("以明确的 8px 空间韵律与克制留白建立持久的阅读秩序。", "Anchor visual hierarchy to explicit 8px spacing rhythm and disciplined margins."),
						Status:  "ok",
					},
				},
				AttachedAssetIDs: attIDs,
				ProviderMode:     "offline_digest",
				DurationMS:       142,
			})
			if dErr == nil {
				digestCount = 1
				seededDigest = digest
			}
		}
	}

	// 2. Seed Default Spatial Canvas Board (`default`) with 2 topic frames, linked tasks, asset cards, digest card, and 4+ edges
	frame1, _ := st.CreateCanvasNode(ctx, domain.CanvasNode{
		BoardID: "default", Kind: domain.CanvasNodeFrame, RefID: t1.ID,
		Title: pick("瑞士暖纸设计系统", "Swiss Warm Paper System"),
		X:     40, Y: 40, W: 720, H: 472, Color: "#D95D39", ZIndex: 0,
		Meta: map[string]any{"topic_slug": t1.Slug},
	})
	frame2, _ := st.CreateCanvasNode(ctx, domain.CanvasNode{
		BoardID: "default", Kind: domain.CanvasNodeFrame, RefID: t2.ID,
		Title: pick("作品包发布与云端上线", "Pack Launch & Cloud Deploy"),
		X:     868, Y: 40, W: 720, H: 472, Color: "#2B6CB0", ZIndex: 0,
		Meta: map[string]any{"topic_slug": t2.Slug},
	})

	var taskNode1, taskNode2, taskNode3 domain.CanvasNode
	for i, tsk := range tasks {
		if i == 0 {
			taskNode1, _ = st.CreateCanvasNode(ctx, domain.CanvasNode{
				BoardID: "default", Kind: domain.CanvasNodeTask, RefID: tsk.ID,
				Title: tsk.Title, BodyMD: tsk.DescriptionMD,
				X: 68, Y: 108, W: 276, H: 156, ZIndex: 2,
				Meta: map[string]any{"status": string(tsk.Status), "priority": string(tsk.Priority)},
			})
		} else if i == 2 {
			taskNode2, _ = st.CreateCanvasNode(ctx, domain.CanvasNode{
				BoardID: "default", Kind: domain.CanvasNodeTask, RefID: tsk.ID,
				Title: tsk.Title, BodyMD: tsk.DescriptionMD,
				X: 68, Y: 300, W: 276, H: 164, ZIndex: 2,
				Meta: map[string]any{"status": string(tsk.Status), "priority": string(tsk.Priority)},
			})
		} else if i == 3 {
			taskNode3, _ = st.CreateCanvasNode(ctx, domain.CanvasNode{
				BoardID: "default", Kind: domain.CanvasNodeTask, RefID: tsk.ID,
				Title: tsk.Title, BodyMD: tsk.DescriptionMD,
				X: 896, Y: 108, W: 276, H: 168, ZIndex: 2,
				Meta: map[string]any{"status": string(tsk.Status), "priority": string(tsk.Priority), "assignee_kind": string(tsk.AssigneeKind)},
			})
		}
	}

	assetNode1, _ := st.CreateCanvasNode(ctx, domain.CanvasNode{
		BoardID: "default", Kind: domain.CanvasNodeAsset, RefID: idGrid,
		Title: pick("瑞士暖纸十二栏版面网格", "Swiss Editorial Paper Grid"),
		X:     452, Y: 108, W: 276, H: 196, ZIndex: 3,
	})
	assetNode2, _ := st.CreateCanvasNode(ctx, domain.CanvasNode{
		BoardID: "default", Kind: domain.CanvasNodeAsset, RefID: idGrad,
		Title: pick("黑曜石暖琥珀地平线渐变", "Obsidian Horizon Gradient"),
		X:     1280, Y: 108, W: 276, H: 196, ZIndex: 3,
	})
	assetNode3, _ := st.CreateCanvasNode(ctx, domain.CanvasNode{
		BoardID: "default", Kind: domain.CanvasNodeAsset, RefID: idSVG,
		Title: pick("包豪斯几何模数印记", "Bauhaus Precision Mark"),
		X:     1280, Y: 328, W: 276, H: 152, ZIndex: 3,
	})
	noteNode, _ := st.CreateCanvasNode(ctx, domain.CanvasNode{
		BoardID: "default", Kind: domain.CanvasNodeNote,
		Title:  pick("空间排布备忘", "Canvas Layout Note"),
		BodyMD: pick("拖拽卡片右侧圆点即可连线；按 `Alt+N` 可随时新建任务、灵感或定时调研。", "Drag from any node port to connect cards; press `Alt+N` anytime for quick create."),
		X:      896, Y: 316, W: 276, H: 152, Color: "#F5EAD6", ZIndex: 3,
	})

	var digestNode domain.CanvasNode
	if seededDigest.ID != "" {
		digestNode, _ = st.CreateCanvasNode(ctx, domain.CanvasNode{
			BoardID: "default", Kind: domain.CanvasNodeDigest, RefID: seededDigest.ID,
			Title:  seededDigest.Title,
			BodyMD: strings.Join(seededDigest.DiffHighlights, "\n- "),
			X:      452, Y: 328, W: 276, H: 156, Color: "#2F855A", ZIndex: 4,
			Meta: map[string]any{"watch_id": seededDigest.WatchID, "provider_mode": seededDigest.ProviderMode},
		})
	}

	// Create 4+ smooth semantic edges connecting cards across the board
	if taskNode1.ID != "" && assetNode1.ID != "" {
		_, _ = st.CreateCanvasEdge(ctx, domain.CanvasEdge{
			BoardID: "default", SourceNodeID: assetNode1.ID, TargetNodeID: taskNode1.ID,
			Label: pick("参考基准", "reference"), Style: domain.CanvasEdgeSolid,
		})
	}
	if digestNode.ID != "" && taskNode2.ID != "" {
		_, _ = st.CreateCanvasEdge(ctx, domain.CanvasEdge{
			BoardID: "default", SourceNodeID: digestNode.ID, TargetNodeID: taskNode2.ID,
			Label: pick("调研驱动", "informs"), Style: domain.CanvasEdgeDashed,
		})
	}
	if taskNode2.ID != "" && taskNode3.ID != "" {
		_, _ = st.CreateCanvasEdge(ctx, domain.CanvasEdge{
			BoardID: "default", SourceNodeID: taskNode2.ID, TargetNodeID: taskNode3.ID,
			Label: pick("交付衔接", "handoff"), Style: domain.CanvasEdgeSolid,
		})
	}
	if taskNode3.ID != "" && assetNode2.ID != "" {
		_, _ = st.CreateCanvasEdge(ctx, domain.CanvasEdge{
			BoardID: "default", SourceNodeID: taskNode3.ID, TargetNodeID: assetNode2.ID,
			Label: pick("封面物料", "cover"), Style: domain.CanvasEdgeSolid,
		})
	}
	if noteNode.ID != "" && assetNode3.ID != "" {
		_, _ = st.CreateCanvasEdge(ctx, domain.CanvasEdge{
			BoardID: "default", SourceNodeID: noteNode.ID, TargetNodeID: assetNode3.ID,
			Label: pick("印记校准", "mark"), Style: domain.CanvasEdgeDashed,
		})
	}
	_ = frame1
	_ = frame2

	nodes, edges, _ := st.GetCanvasBoard(ctx, "default")
	return len(nodes), len(edges), watchCount, digestCount
}

func strPtr(v string) *string { return &v }

func makeSwissPosterPNG() []byte {
	const w, h = 640, 480
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	paper, rule, ink, accent, sand := color.NRGBA{247, 245, 241, 255}, color.NRGBA{224, 219, 210, 255}, color.NRGBA{22, 22, 22, 255}, color.NRGBA{217, 93, 57, 255}, color.NRGBA{235, 230, 221, 255}
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			c := paper
			if x%80 == 0 || y%80 == 0 {
				c = rule
			}
			if x >= 48 && x < 296 && y >= 56 && y < 340 {
				c = ink
			}
			if x >= 320 && x < 592 && y >= 56 && y < 196 {
				c = accent
			}
			if x >= 320 && x < 592 && y >= 220 && y < 340 {
				c = sand
			}
			if x >= 48 && x < 592 && y >= 384 && y < 390 {
				c = ink
			}
			img.SetNRGBA(x, y, c)
		}
	}
	var buf bytes.Buffer
	_ = png.Encode(&buf, img)
	return buf.Bytes()
}

func makeObsidianHorizonPNG() []byte {
	const w, h = 640, 480
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		t := float64(y) / float64(h-1)
		r, g, b := uint8(16+28*t), uint8(18+34*t), uint8(22+48*t)
		if d := math.Abs(t - 0.68); d < 0.09 {
			k := 1 - d/0.09
			r, g, b = uint8(float64(r)*(1-k)+232*k), uint8(float64(g)*(1-k)+157*k), uint8(float64(b)*(1-k)+76*k)
		}
		for x := 0; x < w; x++ {
			img.SetNRGBA(x, y, color.NRGBA{r, g, b, 255})
		}
	}
	var buf bytes.Buffer
	_ = png.Encode(&buf, img)
	return buf.Bytes()
}

func seedStarterAudioLibrary(ctx context.Context, st *store.Store, isZH bool, id1, id2, id3, cover1, cover2 string, wav1, wav2, wav3 []byte) {
	type trackSpec struct {
		id, artist, album, albumArtist, genre, coverID, accent, lyrics string
		trackNum, year                                                 int
		data                                                           []byte
	}
	specs := []trackSpec{
		{
			id: id1, artist: "Weft Studio Collective", album: "Late Night Paper & Tape", albumArtist: "Weft Studio Collective",
			genre: "Ambient Rhodes", coverID: cover1, accent: "#D95D39", trackNum: 1, year: 2026, data: wav1,
			lyrics: "[00:00.00]Warm paper desk under tungsten light\n[00:01.00]暖纸桌面与钨丝灯下的深夜草图\n[00:02.00]Cmaj9 Rhodes chords drifting through the room",
		},
		{
			id: id2, artist: "Weft Studio Collective", album: "Late Night Paper & Tape", albumArtist: "Weft Studio Collective",
			genre: "Tape Ambient", coverID: cover2, accent: "#C88A4B", trackNum: 2, year: 2026, data: wav2,
			lyrics: "[00:00.00]Midnight rain against the studio glass\n[00:01.20]窗外细雨与磁带轻微的机械底噪\n[00:02.40]Steady pulse for deep focus",
		},
		{
			id: id3, artist: "Kuro & Lin", album: "Swiss Paper Sessions", albumArtist: "Kuro & Lin",
			genre: "Modular Synth", coverID: cover1, accent: "#5E7466", trackNum: 1, year: 2026, data: wav3,
			lyrics: "[00:00.00]First morning light across the 12-column grid\n[00:01.50]晨雾漫过十二栏网格的留白\n[00:02.80]Analog drift in quiet 24-bit air",
		},
	}
	for _, sp := range specs {
		if sp.id == "" {
			continue
		}
		a := analyze.AnalyzeAudio(sp.data, "audio/wav", "track.wav")
		_ = st.UpsertAudioAnalysis(ctx, sp.id, "", a.DurationMS, a.Palette, analyze.AnalysisVersion, domain.AudioTrack{
			AssetID:       sp.id,
			Artist:        sp.artist,
			Album:         sp.album,
			AlbumArtist:   sp.albumArtist,
			Genre:         sp.genre,
			Codec:         a.Codec,
			CoverAssetID:  sp.coverID,
			AccentColor:   sp.accent,
			LyricsLRC:     sp.lyrics,
			TrackNum:      sp.trackNum,
			DiscNum:       1,
			ReleaseYear:   sp.year,
			SampleRate:    a.SampleRate,
			BitDepth:      a.BitDepth,
			BitrateKbps:   a.BitrateKbps,
			Channels:      a.Channels,
			IsHiRes:       true,
			DurationMS:    a.DurationMS,
			WaveformPeaks: a.WaveformPeaks,
		})
	}
	plName := "Late Night Focus"
	plDesc := "Curated Hi-Res ambient & Rhodes beds for calm late-night studio sessions."
	if isZH {
		plName = "深夜创作专注"
		plDesc = "精选高解析度电钢与环境声景，适合深夜画册排版与深度创作。"
	}
	_, _ = st.CreateAudioPlaylist(ctx, apitypes.CreateAudioPlaylistRequest{
		Name:         plName,
		Description:  plDesc,
		CoverAssetID: cover1,
		AccentColor:  "#D95D39",
		TrackIDs:     []string{id1, id2, id3},
	})
}

func makeHiResMusicalWAV(sr, bitDepth int, durSec float64, freqs []float64, pulseHz float64) []byte {
	n := int(float64(sr) * durSec)
	bytesPerSample := bitDepth / 8
	dataSize := n * bytesPerSample
	var buf bytes.Buffer
	buf.Grow(44 + dataSize)
	buf.WriteString("RIFF")
	_ = binary.Write(&buf, binary.LittleEndian, uint32(36+dataSize))
	buf.WriteString("WAVEfmt ")
	_ = binary.Write(&buf, binary.LittleEndian, uint32(16))
	_ = binary.Write(&buf, binary.LittleEndian, uint16(1))
	_ = binary.Write(&buf, binary.LittleEndian, uint16(1))
	_ = binary.Write(&buf, binary.LittleEndian, uint32(sr))
	_ = binary.Write(&buf, binary.LittleEndian, uint32(sr*bytesPerSample))
	_ = binary.Write(&buf, binary.LittleEndian, uint16(bytesPerSample))
	_ = binary.Write(&buf, binary.LittleEndian, uint16(bitDepth))
	buf.WriteString("data")
	_ = binary.Write(&buf, binary.LittleEndian, uint32(dataSize))
	for i := 0; i < n; i++ {
		t := float64(i) / float64(sr)
		env := math.Min(1, t/0.12) * math.Exp(-t*0.55) * (0.7 + 0.3*math.Sin(2*math.Pi*pulseHz*t))
		var v float64
		for _, f := range freqs {
			v += math.Sin(2 * math.Pi * f * t)
		}
		sample := (v / float64(len(freqs))) * env
		if bitDepth == 24 {
			iv := int32(sample * 5500000)
			buf.WriteByte(byte(iv))
			buf.WriteByte(byte(iv >> 8))
			buf.WriteByte(byte(iv >> 16))
		} else {
			_ = binary.Write(&buf, binary.LittleEndian, int16(sample*22000))
		}
	}
	return buf.Bytes()
}

func makeWarmChordWAV() []byte {
	return makeHiResMusicalWAV(48000, 24, 3.0, []float64{261.63, 329.63, 392.00, 493.88, 587.33}, 1.2)
}
