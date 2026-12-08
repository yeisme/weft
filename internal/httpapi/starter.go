package httpapi

import (
	"bytes"
	"encoding/binary"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"math"
	"net/http"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/translate"
	"github.com/yeisme/weft/internal/vault/store"
)

const starterPackSlug = "editorial-design-kit-pack"

type bilingualStarterAsset struct {
	filename    string
	lang        string
	srcURL      string
	stage       domain.AssetStage
	rating      int
	src         domain.SourceType
	rights      domain.AssetRights
	tags        []string
	data        []byte
	enTitle     string
	enNote      string
	enSummary   string
	zhTitle     string
	zhNote      string
	zhSummary   string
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
			WriteJSON(w, http.StatusOK, map[string]any{"seeded": false, "locale": locale, "asset_count": cnt, "project_count": len(existingProjects)})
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
		tags: []string{"vector", "svg", "brand", "swiss"},
		data: []byte(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 160"><rect width="240" height="160" fill="#F6F3EE"/><g stroke="#D8D2C8" stroke-width="1"><line x1="60" y1="0" x2="60" y2="160"/><line x1="120" y1="0" x2="120" y2="160"/><line x1="180" y1="0" x2="180" y2="160"/><line x1="0" y1="80" x2="240" y2="80"/></g><circle cx="90" cy="80" r="42" fill="#161616"/><rect x="120" y="38" width="60" height="84" fill="#D95D39"/><circle cx="150" cy="80" r="16" fill="#F6F3EE"/></svg>`),
		enTitle: "Bauhaus Precision Mark", enNote: "Geometric vector emblem built on a 24px modular square.", enSummary: "Clean geometric brand mark ready for favicons, stamps, and cover cards.",
		zhTitle: "包豪斯几何模数印记", zhNote: "基于 24px 方形模数绘制的极简矢量几何标志。", zhSummary: "可直接用于应用图标、封面徽章与版面印记的矢量原型。",
	})
	idAudio, _ := seedAsset(bilingualStarterAsset{
		filename: "warm-rhodes-chord.wav", stage: domain.StageBuilding, rating: 4, src: domain.SourceLocal, rights: domain.RightsLicensed,
		tags: []string{"audio", "ambient", "sound-design"}, data: makeWarmChordWAV(),
		enTitle: "Warm Rhodes Chord Bed", enNote: "Synthesized Cmaj9 harmonic pad (1.6s, 22kHz PCM) for subtle UI feedback & reel intros.", enSummary: "Gentle harmonic chord texture with smooth attack/release envelope.",
		zhTitle: "温暖电钢和弦铺底音色", zhNote: "合成 Cmaj9 泛音和弦（1.6 秒，22kHz PCM），适合界面轻反馈与短片片头。", zhSummary: "起音柔和、尾音克制的环境铺底和弦素材。",
	})
	idNote, _ := seedAsset(bilingualStarterAsset{
		filename: "creator-workbench-manifesto.md", lang: "markdown", stage: domain.StageCurated, rating: 5, src: domain.SourceLocal, rights: domain.RightsLicensed,
		tags: []string{"editorial", "design-system", "notes"}, data: noteData,
		enTitle: "Creator Workbench Manifesto", enNote: "Core craft principles: warm paper clarity, hairline dividers, zero clutter, local-first ownership.", enSummary: "A short manifesto on calm creative tools that get out of the way.",
		zhTitle: "创作工作台工艺准则", zhNote: "核心取舍：暖纸清晰感、1px 细线分隔、减少视觉干扰与本地自主归档。", zhSummary: "一份关于安静、顺手的桌面创作工具的设计备忘录。",
	})
	idCode, _ := seedAsset(bilingualStarterAsset{
		filename: "contrast-ratio.ts", lang: "typescript", stage: domain.StageBuilding, rating: 4, src: domain.SourceLocal, rights: domain.RightsLicensed,
		tags: []string{"code", "typescript", "color", "design-system"},
		data: []byte("export function luminance(r: number, g: number, b: number): number {\n  const [rl, gl, bl] = [r, g, b].map((v) => {\n    const s = v / 255;\n    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);\n  });\n  return 0.2126 * rl + 0.7152 * gl + 0.0722 * bl;\n}\n\nexport function contrastRatio(a: [number, number, number], b: [number, number, number]): number {\n  const l1 = luminance(...a), l2 = luminance(...b);\n  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);\n}\n"),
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
		tags: []string{"interactive", "html", "design-system", "color"},
		data: []byte(`<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;padding:24px;font:14px/1.5 -apple-system,BlinkMacSystemFont,sans-serif;background:#F7F5F1;color:#171717}h1{margin:0 0 8px;font-size:20px;letter-spacing:-.02em}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-top:16px}.sw{border:1px solid #DDD8CE;border-radius:6px;padding:12px;cursor:pointer;background:#FFF}.dot{height:36px;border-radius:4px;margin-bottom:8px}code{font-size:12px;color:#666}</style></head><body><h1>Weft Paper &amp; Ink Specimen</h1><div id="out">Click any swatch to inspect its role.</div><div class="grid"><div class="sw" onclick="pick('Warm Paper','#F7F5F1','Primary canvas')"><div class="dot" style="background:#F7F5F1;border:1px solid #E2DDD5"></div><b>Warm Paper</b><br><code>#F7F5F1</code></div><div class="sw" onclick="pick('Obsidian Ink','#161616','Primary typography')"><div class="dot" style="background:#161616"></div><b>Obsidian Ink</b><br><code>#161616</code></div><div class="sw" onclick="pick('Terracotta','#D95D39','Editorial accent')"><div class="dot" style="background:#D95D39"></div><b>Terracotta</b><br><code>#D95D39</code></div></div><script>function pick(n,h,r){document.getElementById('out').textContent=n+' ('+h+') — '+r;}</script></body></html>`),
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
	p1DocEN := fmt.Sprintf("# Autumn Brand Refresh\n\nWorking composition combining paper geometry, dark-mode surfaces, and audio texture.\n\n- Hero Grid: weft://asset/%s\n- Dark Surface: weft://asset/%s\n- Brand Mark: weft://asset/%s\n- Sound Texture: weft://asset/%s\n\n## Sprint Checklist\n- [x] Collect core visual swatches\n- [ ] Verify WCAG AA contrast across 4 themes\n", idGrid, idGrad, idSVG, idAudio)

	p1TitleZH, p1SumZH := "秋季品牌视觉焕新", "围绕编辑排版、深色界面色板与交互色阶展开的视觉升级冲刺。"
	p1DocZH := fmt.Sprintf("# 秋季品牌视觉焕新\n\n结合暖纸几何网格、深色界面基底与环境音效的综合方案。\n\n- 主视觉网格：weft://asset/%s\n- 暗房渐变底色：weft://asset/%s\n- 几何印记：weft://asset/%s\n- 铺底和弦音色：weft://asset/%s\n\n## 推进清单\n- [x] 完成核心视觉色板收集\n- [ ] 校验四套纸感主题的 WCAG AA 对比度\n", idGrid, idGrad, idSVG, idAudio)

	p1T, p1S, p1D := p1TitleEN, p1SumEN, p1DocEN
	p1CT, p1CS, p1CD := p1TitleZH, p1SumZH, p1DocZH
	if isZH {
		p1T, p1S, p1D = p1TitleZH, p1SumZH, p1DocZH
		p1CT, p1CS, p1CD = p1TitleEN, p1SumEN, p1DocEN
	}
	if p1, err := st.CreateProject(ctx, domain.CreatorProject{
		Title: p1T, Summary: p1S,
		Stage: domain.ProjectBuilding, MarkdownDoc: p1D, CoverAssetID: idGrad, LicenseTier: domain.LicensePrivate, Tags: []string{"brand", "sprint", "design-system"},
	}, nil); err == nil {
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
	p2DocEN := fmt.Sprintf("# Editorial Design Kit Pack\n\nA curated, commercial-ready starter pack of Swiss grid layouts, dark obsidian gradients, vector marks, interactive HTML specimens, and WCAG contrast utilities.\n\n## Included Highlights\n- Poster System: weft://asset/%s\n- Vector Emblem: weft://asset/%s\n- Interactive Specimen: weft://asset/%s\n- Manifesto & Guidelines: weft://asset/%s\n", idGrid, idSVG, idHTML, idNote)

	p2TitleZH, p2SumZH := "瑞士编辑设计工具包", "开箱即用的暖纸网格海报、黑曜石深色基底、几何矢量印记、交互色板样张与 WCAG 对比度脚本。"
	p2DocZH := fmt.Sprintf("# 瑞士编辑设计工具包\n\n整理完备、可直接交付复用的编辑风设计作品包，涵盖网格版式、深色背景、矢量图形、交互样张与对比度校验代码。\n\n## 核心交付内容\n- 版面海报系统：weft://asset/%s\n- 矢量几何印记：weft://asset/%s\n- 交互色板样张：weft://asset/%s\n- 工艺准则文档：weft://asset/%s\n", idGrid, idSVG, idHTML, idNote)

	p2T, p2S, p2D := p2TitleEN, p2SumEN, p2DocEN
	p2CT, p2CS, p2CD := p2TitleZH, p2SumZH, p2DocZH
	if isZH {
		p2T, p2S, p2D = p2TitleZH, p2SumZH, p2DocZH
		p2CT, p2CS, p2CD = p2TitleEN, p2SumEN, p2DocEN
	}
	if p2, err := st.CreateProject(ctx, domain.CreatorProject{
		Slug: starterPackSlug, Title: p2T, Summary: p2S,
		Stage: domain.ProjectMonetized, MarkdownDoc: p2D, CoverAssetID: idGrid,
		LicenseTier: domain.LicenseCommercial, PriceCents: 4900, Currency: "USD", Tags: []string{"swiss", "design-kit", "editorial", "commercial"},
	}, nil); err == nil {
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

	if s.index != nil {
		_ = s.index.Hydrate(ctx, st)
	}
	projects, _ := st.ListProjects(ctx, "")
	assetCnt := 0
	if s.index != nil {
		assetCnt, _, _ = s.index.Stats()
	}
	s.publishEvent(ctx, domain.EventCreatorProject, map[string]any{"op": "starter_seeded", "assets": assetCnt, "locale": locale})
	WriteJSON(w, http.StatusOK, map[string]any{
		"seeded": true, "locale": locale, "asset_count": assetCnt, "project_count": len(projects), "translations_seeded": translationsSeeded,
	})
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

func makeWarmChordWAV() []byte {
	const sr, durSec = 22050, 1.6
	n := int(sr * durSec)
	dataSize := n * 2
	var buf bytes.Buffer
	buf.Grow(44 + dataSize)
	buf.WriteString("RIFF")
	_ = binary.Write(&buf, binary.LittleEndian, uint32(36+dataSize))
	buf.WriteString("WAVEfmt ")
	_ = binary.Write(&buf, binary.LittleEndian, uint32(16))
	_ = binary.Write(&buf, binary.LittleEndian, uint16(1))
	_ = binary.Write(&buf, binary.LittleEndian, uint16(1))
	_ = binary.Write(&buf, binary.LittleEndian, uint32(sr))
	_ = binary.Write(&buf, binary.LittleEndian, uint32(sr*2))
	_ = binary.Write(&buf, binary.LittleEndian, uint16(2))
	_ = binary.Write(&buf, binary.LittleEndian, uint16(16))
	buf.WriteString("data")
	_ = binary.Write(&buf, binary.LittleEndian, uint32(dataSize))
	freqs := []float64{261.63, 329.63, 392.00, 493.88, 587.33}
	for i := 0; i < n; i++ {
		t := float64(i) / sr
		env := math.Min(1, t/0.08) * math.Exp(-t*1.6)
		var v float64
		for _, f := range freqs {
			v += math.Sin(2 * math.Pi * f * t)
		}
		_ = binary.Write(&buf, binary.LittleEndian, int16(v/float64(len(freqs))*env*22000))
	}
	return buf.Bytes()
}
