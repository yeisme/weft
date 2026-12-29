package httpapi

import (
	"bytes"
	"context"
	_ "embed"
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
	"github.com/yeisme/weft/internal/vault/analyze"
	"github.com/yeisme/weft/internal/vault/ingest"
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

	locale := starterLocale(r)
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

	seed := starterWorkspace{vault: s.vaultSvc, st: st, isZH: isZH, counterLocale: counterLocale}
	if err := seed.addMedia(ctx); err != nil {
		WriteError(w, err)
		return
	}
	seed.addReferences(ctx)
	seed.addCatalog(ctx)
	seed.addBrandProject(ctx)
	seed.addKitProject(ctx)
	topicCount, moduleCount, taskCount := seed.addTopicsAndTasks(ctx)
	seed.addAudioLibrary(ctx)
	canvasNodes, canvasEdges, researchWatches, researchDigests := seed.addResearchBoard(ctx)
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
		"translations_seeded": seed.translationsSeeded, "topic_count": topicCount, "module_count": moduleCount, "task_count": taskCount,
		"canvas_node_count": canvasNodes, "canvas_edge_count": canvasEdges,
		"research_watch_count": researchWatches, "research_digest_count": researchDigests,
	})
}

func starterLocale(r *http.Request) string {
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
	return locale
}

// One request owns its newly created IDs. Optional samples may be unavailable,
// so subsequent stages retain the original empty-ID and partial-seed behavior.
type starterWorkspace struct {
	vault                                     *ingest.Service
	st                                        *store.Store
	isZH                                      bool
	counterLocale                             string
	translationsSeeded                        int
	grid, gradient, mark, chord, pulse, drift string
	note, code, web, prompt, specimen         string
	wav1, wav2, wav3                          []byte
	brandProject, kitProject                  string
}

func (seed *starterWorkspace) pick(zh, en string) string {
	if seed.isZH {
		return zh
	}
	return en
}

func (seed *starterWorkspace) addAsset(ctx context.Context, spec bilingualStarterAsset) (string, error) {
	pTitle, pNote, pSum := spec.enTitle, spec.enNote, spec.enSummary
	cTitle, cNote, cSum := spec.zhTitle, spec.zhNote, spec.zhSummary
	if seed.isZH {
		pTitle, pNote, pSum = spec.zhTitle, spec.zhNote, spec.zhSummary
		cTitle, cNote, cSum = spec.enTitle, spec.enNote, spec.enSummary
	}
	parsed, _ := parseTagStrings(spec.tags)
	a, _, err := seed.vault.IngestAsset(ctx, kernel.IngestAssetInput{
		FilenameHint: spec.filename, Reader: bytes.NewReader(spec.data), Title: pTitle, Note: pNote, Summary: pSum,
		Language: spec.lang, Stage: spec.stage, Rating: spec.rating, SourceType: spec.src, SourceURL: spec.srcURL, SourceLabel: "starter",
		Rights: spec.rights, Sensitivity: domain.SensitivityNormal, Tags: parsed,
	})
	if err != nil {
		return "", err
	}
	if _, tErr := seed.st.UpsertTranslation(ctx, domain.ContentTranslation{
		EntityType: "asset", EntityID: a.ID, Locale: seed.counterLocale,
		Title: cTitle, Summary: cSum, Note: cNote,
		SourceHash: translate.ComputeSourceHash(pTitle, pSum, pNote, ""), ProviderMode: "starter_seed",
	}); tErr == nil {
		seed.translationsSeeded++
	}
	return a.ID, nil
}

func (seed *starterWorkspace) addMedia(ctx context.Context) error {
	var err error
	seed.grid, err = seed.addAsset(ctx, bilingualStarterAsset{
		filename: "swiss-editorial-grid.png", stage: domain.StageMonetized, rating: 5, src: domain.SourceLocal, rights: domain.RightsLicensed,
		tags: []string{"design", "swiss", "editorial", "layout"}, data: makeSwissPosterPNG(),
		enTitle: "Swiss Editorial Paper Grid", enNote: "A poster study on twelve columns: warm paper and one block of terracotta.", enSummary: "How margins and thin lines keep a page in order.",
		zhTitle: "瑞士暖纸十二栏版面网格", zhNote: "十二栏的海报练习：暖白的纸，一块陶土红。", zhSummary: "看留白和细线怎样把一页排整齐。",
	})
	if err != nil {
		return err
	}
	seed.gradient, _ = seed.addAsset(ctx, bilingualStarterAsset{
		filename: "obsidian-horizon-study.png", stage: domain.StageCurated, rating: 5, src: domain.SourceLocal, rights: domain.RightsLicensed,
		tags: []string{"color", "gradient", "dark-ui", "design"}, data: makeObsidianHorizonPNG(),
		enTitle: "Obsidian Horizon Gradient", enNote: "A line of amber light on near-black, as a background for something dark.", enSummary: "For checking the contrast of a dark theme, or as a cover.",
		zhTitle: "黑曜石暖琥珀地平线渐变", zhNote: "墨黑的底上一道琥珀色的光，可以做深色界面的背景。", zhSummary: "用来看深色主题的对比够不够，也能当封面。",
	})
	seed.mark, _ = seed.addAsset(ctx, bilingualStarterAsset{
		filename: "bauhaus-precision-mark.svg", stage: domain.StageRealized, rating: 5, src: domain.SourceLocal, rights: domain.RightsLicensed,
		tags:    []string{"vector", "svg", "brand", "swiss"},
		data:    []byte(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 160"><rect width="240" height="160" fill="#F6F3EE"/><g stroke="#D8D2C8" stroke-width="1"><line x1="60" y1="0" x2="60" y2="160"/><line x1="120" y1="0" x2="120" y2="160"/><line x1="180" y1="0" x2="180" y2="160"/><line x1="0" y1="80" x2="240" y2="80"/></g><circle cx="90" cy="80" r="42" fill="#161616"/><rect x="120" y="38" width="60" height="84" fill="#D95D39"/><circle cx="150" cy="80" r="16" fill="#F6F3EE"/></svg>`),
		enTitle: "Bauhaus Precision Mark", enNote: "A geometric mark drawn on squares of 24px, as a vector.", enSummary: "Works as an app icon, on a cover or as a stamp.",
		zhTitle: "包豪斯几何模数印记", zhNote: "按 24px 的方格画的几何标志，矢量。", zhSummary: "能做应用图标、放在封面上，也能当落款。",
	})
	seed.wav1 = makeHiResMusicalWAV(48000, 24, 3.0, []float64{261.63, 329.63, 392.00, 493.88, 587.33}, 1.2)
	seed.wav2 = makeHiResMusicalWAV(48000, 24, 3.2, []float64{220.00, 261.63, 329.63, 440.00}, 2.4)
	seed.wav3 = makeHiResMusicalWAV(48000, 24, 3.4, []float64{293.66, 369.99, 440.00, 554.37}, 0.8)

	seed.chord, _ = seed.addAsset(ctx, bilingualStarterAsset{
		filename: "warm-rhodes-chord.wav", stage: domain.StageBuilding, rating: 5, src: domain.SourceLocal, rights: domain.RightsLicensed,
		tags: []string{"audio", "ambient", "sound-design", "hires"}, data: seed.wav1,
		enTitle: "Warm Rhodes Chord Bed", enNote: "A synthesized Cmaj9 chord, 3 seconds, 48 kHz/24-bit.", enSummary: "Starts softly and fades slowly, for the opening of a short film.",
		zhTitle: "温暖电钢和弦铺底音色", zhNote: "合成的 Cmaj9 和弦，3 秒，48kHz/24-bit。", zhSummary: "进得轻，收得慢，适合放在短片开头。",
	})
	seed.pulse, _ = seed.addAsset(ctx, bilingualStarterAsset{
		filename: "midnight-tape-rain-pulse.wav", stage: domain.StageCurated, rating: 5, src: domain.SourceLocal, rights: domain.RightsLicensed,
		tags: []string{"audio", "ambient", "tape", "hires"}, data: seed.wav2,
		enTitle: "Midnight Tape Rain Pulse", enNote: "A low pulse with the warmth of tape, 3.2 seconds, 48 kHz/24-bit.", enSummary: "Something quiet for working late.",
		zhTitle: "午夜胶片雨声脉冲", zhNote: "带点磁带味的低沉脉冲，3.2 秒，48kHz/24-bit。", zhSummary: "深夜做事时放在背后的声音。",
	})
	seed.drift, _ = seed.addAsset(ctx, bilingualStarterAsset{
		filename: "morning-mist-synth-drift.wav", stage: domain.StageRealized, rating: 5, src: domain.SourceLocal, rights: domain.RightsLicensed,
		tags: []string{"audio", "synth", "ambient", "hires"}, data: seed.wav3,
		enTitle: "Morning Mist Synth Drift", enNote: "A Dmaj9 synth chord that opens slowly, 3.4 seconds, 48 kHz/24-bit.", enSummary: "Light and airy, for a film about a book.",
		zhTitle: "晨雾合成器渐进和声", zhNote: "慢慢打开的 Dmaj9 合成器和声，3.4 秒，48kHz/24-bit。", zhSummary: "轻，透气，适合给画册短片配乐。",
	})
	return nil
}

func (seed *starterWorkspace) addReferences(ctx context.Context) {
	noteData := []byte("# Creator Workbench Manifesto\n\n1. **Be fast.** Ten thousand references, and the results come while you type.\n2. **Lines, not shadows.** Size, space and the pictures themselves say what matters.\n3. **Nothing behind your back.** Whatever an Agent changes is listed, and each step can be undone.\n4. **It is yours.** The files are on your own computer, and one `.weftpack` takes them along.\n")
	if seed.isZH {
		noteData = []byte("# 创作工作台工艺准则\n\n1. **要快。** 一万条参考，边打字边出结果。\n2. **用细线，不用阴影。** 主次靠字号、留白和画面本身分出来。\n3. **改了什么都看得见。** Agent 动过的地方都列出来，每一步都能撤销。\n4. **东西是你的。** 文件都在自己电脑上，打成一个 `.weftpack` 就能带走。\n")
	}
	webURL := starterWebURL(seed.isZH)
	webData := []byte("# International Typographic Style\n\nSource: " + webURL + "\n\n- Layouts are asymmetric, and still everything sits on a grid.\n- Sans-serif faces such as Akzidenz-Grotesk and Helvetica, set flush left and ragged right.\n- Photographs rather than illustrations or drawings.\n")
	if seed.isZH {
		webData = []byte("# 国际主义平面网格比例笔记\n\n来源：" + webURL + "\n\n- 用固定的格子安排版面，重视比例、秩序和连续感。\n- 留白也要规划，它是版面的一部分。\n- 20 世纪 50 年代在前西德与瑞士成形，所以也叫瑞士平面设计风格。\n")
	}
	promptData := []byte("You are an art director who cares about proportion and detail.\nLook at the layout I selected and tell me:\n1. Order: what does the eye see first, second, third?\n2. Lines and space: which boxes are not needed, and where is it too tight?\n3. Legibility: is the text clear in both the light and the dark theme?\nShort remarks I can act on, nothing else.\n")
	if seed.isZH {
		promptData = []byte("你是一位在意比例和细节的艺术指导。\n看一下我选中的版面，告诉我：\n1. 主次：眼睛第一、第二、第三眼落在哪里？\n2. 细线和留白：哪些框是多余的，哪里太挤？\n3. 清楚不清楚：浅色和深色主题下，字都看得清吗？\n只给简短的、能直接照着改的意见。\n")
	}
	seed.note, _ = seed.addAsset(ctx, bilingualStarterAsset{
		filename: "creator-workbench-manifesto.md", lang: "markdown", stage: domain.StageCurated, rating: 5, src: domain.SourceLocal, rights: domain.RightsLicensed,
		tags: []string{"editorial", "design-system", "notes"}, data: noteData,
		enTitle: "Creator Workbench Manifesto", enNote: "The four rules this tool is made by.", enSummary: "Fast, lines instead of shadows, nothing behind your back, and it is yours.",
		zhTitle: "创作工作台工艺准则", zhNote: "做这个工具时定下的四条。", zhSummary: "要快，用细线，改了什么都看得见，东西是你的。",
	})
	seed.code, _ = seed.addAsset(ctx, bilingualStarterAsset{
		filename: "contrast-ratio.ts", lang: "typescript", stage: domain.StageBuilding, rating: 4, src: domain.SourceLocal, rights: domain.RightsLicensed,
		tags:    []string{"code", "typescript", "color", "design-system"},
		data:    []byte("export function luminance(r: number, g: number, b: number): number {\n  const [rl, gl, bl] = [r, g, b].map((v) => {\n    const s = v / 255;\n    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);\n  });\n  return 0.2126 * rl + 0.7152 * gl + 0.0722 * bl;\n}\n\nexport function contrastRatio(a: [number, number, number], b: [number, number, number]): number {\n  const l1 = luminance(...a), l2 = luminance(...b);\n  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);\n}\n"),
		enTitle: "WCAG Contrast Ratio Helper", enNote: "Two TypeScript functions that give the contrast of two colours. Nothing to install.", enSummary: "Body text needs 4.5, large text 3.",
		zhTitle: "WCAG 对比度校验工具函数", zhNote: "两个 TypeScript 函数，算出两种颜色的对比度，不用装别的库。", zhSummary: "正文要到 4.5，大字要到 3。",
	})
	seed.web, _ = seed.addAsset(ctx, bilingualStarterAsset{
		filename: "swiss-grid-reference.md", lang: "markdown", srcURL: webURL, stage: domain.StageSpark, rating: 4, src: domain.SourceWeb, rights: domain.RightsPublicEval,
		tags: []string{"web", "typography", "swiss", "reference"}, data: webData,
		enTitle: "International Typographic Style — Grid Proportions", enNote: "Notes from the web on asymmetric grids, sans-serif type and photographs.", enSummary: "What the Swiss style is made of, in three points.",
		zhTitle: "国际主义平面风格——网格比例参考", zhNote: "整理自网页的格子、比例与留白笔记。", zhSummary: "瑞士平面设计风格的三个要点。",
	})
	seed.prompt, _ = seed.addAsset(ctx, bilingualStarterAsset{
		filename: "art-director-critique-prompt.md", lang: "markdown", stage: domain.StageSpark, rating: 5, src: domain.SourceAIChat, rights: domain.RightsUserPrivate,
		tags: []string{"ai", "prompt", "critique", "editorial"}, data: promptData,
		enTitle: "Editorial Art Director Critique Prompt", enNote: "Before something goes out, let an Agent look at the layout with these three questions.", enSummary: "Order, space and legibility, one remark at a time.",
		zhTitle: "艺术指导版面评审提示词", zhNote: "发出去之前，让 Agent 按这三条看一遍版面。", zhSummary: "主次、留白、看不看得清，一条一条给意见。",
	})
	seed.specimen, _ = seed.addAsset(ctx, bilingualStarterAsset{
		filename: "swiss-type-specimen.html", lang: "html", stage: domain.StageRealized, rating: 5, src: domain.SourceLocal, rights: domain.RightsLicensed,
		tags:    []string{"interactive", "html", "design-system", "color"},
		data:    starterSpecimen(seed.isZH),
		enTitle: "Interactive Color & Type Specimen", enNote: "A small page to click: choose a colour and see how text stands on it.", enSummary: "Paper, ink and terracotta, and what each is for.",
		zhTitle: "交互式色彩与字体样张", zhNote: "一个能点的小网页：点一种颜色，看字放在上面清不清楚。", zhSummary: "纸、墨、陶土红，各用在哪里。",
	})
}

func (seed *starterWorkspace) addCatalog(ctx context.Context) {
	g1Name, g2Name := "Visual Craft", "Code & AI"
	sf1Name, sf2Name := "Visual References", "Code & Prompts"
	if seed.isZH {
		g1Name, g2Name = "视觉工艺", "代码与提示词"
		sf1Name, sf2Name = "视觉参考", "代码与提示词"
	}
	if g1, err := seed.st.CreateTagGroup(ctx, g1Name, "#D95D39"); err == nil {
		pin := true
		_, _ = seed.st.UpsertTagMeta(ctx, "tag:design", &g1.ID, strPtr("#D95D39"), &pin)
		_, _ = seed.st.UpsertTagMeta(ctx, "tag:swiss", &g1.ID, strPtr("#161616"), &pin)
		_, _ = seed.st.UpsertTagMeta(ctx, "tag:color", &g1.ID, strPtr("#E89D4C"), nil)
	}
	if g2, err := seed.st.CreateTagGroup(ctx, g2Name, "#2B6CB0"); err == nil {
		pin := true
		_, _ = seed.st.UpsertTagMeta(ctx, "tag:ai", &g2.ID, strPtr("#2B6CB0"), &pin)
		_, _ = seed.st.UpsertTagMeta(ctx, "tag:code", &g2.ID, strPtr("#2F855A"), nil)
	}
	existingCols, _ := seed.st.ListCollections(ctx, domain.CollectionSmart)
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
		_, _ = seed.st.CreateCollection(ctx, sf)
	}
}

func (seed *starterWorkspace) addBrandProject(ctx context.Context) {
	p1TitleEN, p1SumEN := "Autumn Brand Refresh", "A new look for autumn: the layout, a dark ground and a sound to open with."
	p1DocEN := fmt.Sprintf("# Autumn Brand Refresh\n\nWhat the new look is made of. Point at a name to see it, click to open it.\n\n- Layout: %s\n- Dark ground: %s\n- Mark: %s\n- Opening sound: %s\n\n## To do\n- [x] Gather the colours\n- [ ] Check that the text is clear enough in all five themes\n",
		domain.FormatAssetRef("Swiss Editorial Paper Grid", seed.grid),
		domain.FormatAssetRef("Obsidian Horizon Gradient", seed.gradient),
		domain.FormatAssetRef("Bauhaus Precision Mark", seed.mark),
		domain.FormatAssetRef("Warm Rhodes Chord Bed", seed.chord),
	)

	p1TitleZH, p1SumZH := "秋季品牌视觉焕新", "给品牌换一套秋天的样子：版面、深色的底，还有一段开场的声音。"
	p1DocZH := fmt.Sprintf("# 秋季品牌视觉焕新\n\n新样子由这几样东西组成。指着名字就能看，点一下打开。\n\n- 版面：%s\n- 深色的底：%s\n- 标志：%s\n- 开场的声音：%s\n\n## 要做的\n- [x] 把颜色收齐\n- [ ] 五套主题下的字都看得清\n",
		domain.FormatAssetRef("瑞士暖纸十二栏版面网格", seed.grid),
		domain.FormatAssetRef("黑曜石暖琥珀地平线渐变", seed.gradient),
		domain.FormatAssetRef("包豪斯几何模数印记", seed.mark),
		domain.FormatAssetRef("温暖电钢和弦铺底音色", seed.chord),
	)

	p1T, p1S, p1D := p1TitleEN, p1SumEN, p1DocEN
	p1CT, p1CS, p1CD := p1TitleZH, p1SumZH, p1DocZH
	if seed.isZH {
		p1T, p1S, p1D = p1TitleZH, p1SumZH, p1DocZH
		p1CT, p1CS, p1CD = p1TitleEN, p1SumEN, p1DocEN
	}
	if p1, err := seed.st.CreateProject(ctx, domain.CreatorProject{
		Title: p1T, Summary: p1S,
		Stage: domain.ProjectBuilding, MarkdownDoc: p1D, CoverAssetID: seed.gradient, LicenseTier: domain.LicensePrivate, Tags: []string{"brand", "sprint", "design-system"},
	}, nil); err == nil {
		seed.brandProject = p1.ID
		_, _ = seed.st.LinkProjectAsset(ctx, p1.ID, seed.web, domain.RoleInspiration, 0)
		_, _ = seed.st.LinkProjectAsset(ctx, p1.ID, seed.prompt, domain.RoleInspiration, 1)
		_, _ = seed.st.LinkProjectAsset(ctx, p1.ID, seed.chord, domain.RolePrototype, 2)
		_, _ = seed.st.LinkProjectAsset(ctx, p1.ID, seed.code, domain.RolePrototype, 3)
		_, _ = seed.st.LinkProjectAsset(ctx, p1.ID, seed.gradient, domain.RoleDeliverable, 4)
		if _, tErr := seed.st.UpsertTranslation(ctx, domain.ContentTranslation{
			EntityType: "project", EntityID: p1.ID, Locale: seed.counterLocale,
			Title: p1CT, Summary: p1CS, MarkdownDoc: p1CD,
			SourceHash: translate.ComputeSourceHash(p1T, p1S, "", p1D), ProviderMode: "starter_seed",
		}); tErr == nil {
			seed.translationsSeeded++
		}
	}
}

func (seed *starterWorkspace) addKitProject(ctx context.Context) {
	p2TitleEN, p2SumEN := "Editorial Design Kit Pack", "What a layout needs, ready to use: a poster grid, a dark background, a mark, a page of colours to click, and code that checks contrast."
	p2DocEN := fmt.Sprintf("# Editorial Design Kit Pack\n\nThe things a layout keeps asking for. Take them as they are, or change them.\n\n## What is in it\n- Poster grid: %s\n- Mark: %s\n- Colours to click: %s\n- Four rules: %s\n",
		domain.FormatAssetRef("Swiss Editorial Paper Grid", seed.grid),
		domain.FormatAssetRef("Bauhaus Precision Mark", seed.mark),
		domain.FormatAssetRef("Interactive Color & Type Specimen", seed.specimen),
		domain.FormatAssetRef("Creator Workbench Manifesto", seed.note),
	)

	p2TitleZH, p2SumZH := "瑞士编辑设计工具包", "做版面常用的几样东西，拿来就能用：海报网格、深色背景、标志、能点的颜色样张，还有算对比度的代码。"
	p2DocZH := fmt.Sprintf("# 瑞士编辑设计工具包\n\n做版面总会用到的几样东西。直接用，或者改成自己的。\n\n## 里面有什么\n- 海报网格：%s\n- 标志：%s\n- 能点的颜色样张：%s\n- 四条准则：%s\n",
		domain.FormatAssetRef("瑞士暖纸十二栏版面网格", seed.grid),
		domain.FormatAssetRef("包豪斯几何模数印记", seed.mark),
		domain.FormatAssetRef("交互式色彩与字体样张", seed.specimen),
		domain.FormatAssetRef("创作工作台工艺准则", seed.note),
	)

	p2T, p2S, p2D := p2TitleEN, p2SumEN, p2DocEN
	p2CT, p2CS, p2CD := p2TitleZH, p2SumZH, p2DocZH
	if seed.isZH {
		p2T, p2S, p2D = p2TitleZH, p2SumZH, p2DocZH
		p2CT, p2CS, p2CD = p2TitleEN, p2SumEN, p2DocEN
	}
	if p2, err := seed.st.CreateProject(ctx, domain.CreatorProject{
		Slug: starterPackSlug, Title: p2T, Summary: p2S,
		Stage: domain.ProjectMonetized, MarkdownDoc: p2D, CoverAssetID: seed.grid,
		LicenseTier: domain.LicenseCommercial, PriceCents: 4900, Currency: "USD", Tags: []string{"swiss", "design-kit", "editorial", "commercial"},
	}, nil); err == nil {
		seed.kitProject = p2.ID
		sales, rev := int64(14), int64(68600)
		_, _ = seed.st.UpdateProject(ctx, p2.ID, store.ProjectPatch{SalesCount: &sales, RevenueCents: &rev})
		for i, aid := range []string{seed.grid, seed.gradient, seed.mark, seed.specimen, seed.note, seed.code} {
			if aid != "" {
				_, _ = seed.st.LinkProjectAsset(ctx, p2.ID, aid, domain.RolePackItem, float64(i))
			}
		}
		if _, tErr := seed.st.UpsertTranslation(ctx, domain.ContentTranslation{
			EntityType: "project", EntityID: p2.ID, Locale: seed.counterLocale,
			Title: p2CT, Summary: p2CS, MarkdownDoc: p2CD,
			SourceHash: translate.ComputeSourceHash(p2T, p2S, "", p2D), ProviderMode: "starter_seed",
		}); tErr == nil {
			seed.translationsSeeded++
		}
	}
}

//go:embed starter_specimen.html
var specimenPage string

// starterSpecimen is the sample page one can click: three colours, and how text stands on each. The file is in the
// language of the library, because whoever opens its source should find an ordinary page.
func starterSpecimen(isZH bool) []byte {
	words := []string{
		"[lang]", "en", "[title]", "Interactive Color &amp; Type Specimen", "[contrast]", "Contrast",
		"[ink]", "Ink", "[ink use]", "Text and headings",
		"[paper]", "Paper", "[paper use]", "The ground of the whole page",
		"[clay]", "Terracotta", "[clay use]", "One place on a page, no more",
	}
	if isZH {
		words = []string{
			"[lang]", "zh-CN", "[title]", "交互式色彩与字体样张", "[contrast]", "对比度",
			"[ink]", "墨", "[ink use]", "标题和正文",
			"[paper]", "纸", "[paper use]", "整页的底",
			"[clay]", "陶土红", "[clay use]", "一页只用一处",
		}
	}
	return []byte(strings.NewReplacer(words...).Replace(specimenPage))
}

// starterWebURL is the page the sample note is taken from and the sample watch reads every day. It has to be a page
// that exists on an address somebody looks after: every library with the samples opens it, and an Agent reads it.
func starterWebURL(isZH bool) string {
	if isZH {
		return "https://zh.wikipedia.org/zh-cn/栅格设计"
	}
	return "https://en.wikipedia.org/wiki/International_Typographic_Style"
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

func (seed *starterWorkspace) addAudioLibrary(ctx context.Context) {
	type trackSpec struct {
		id, artist, album, albumArtist, genre, coverID, accent, lyrics string
		trackNum, year                                                 int
		data                                                           []byte
	}
	specs := []trackSpec{
		{
			id: seed.chord, artist: "Weft Studio Collective", album: "Late Night Paper & Tape", albumArtist: "Weft Studio Collective",
			genre: "Ambient Rhodes", coverID: seed.grid, accent: "#D95D39", trackNum: 1, year: 2026, data: seed.wav1,
			lyrics: "[00:00.00]Warm paper desk under tungsten light\n[00:01.00]暖纸桌面与钨丝灯下的深夜草图\n[00:02.00]Cmaj9 Rhodes chords drifting through the room",
		},
		{
			id: seed.pulse, artist: "Weft Studio Collective", album: "Late Night Paper & Tape", albumArtist: "Weft Studio Collective",
			genre: "Tape Ambient", coverID: seed.gradient, accent: "#C88A4B", trackNum: 2, year: 2026, data: seed.wav2,
			lyrics: "[00:00.00]Midnight rain against the studio glass\n[00:01.20]窗外细雨与磁带轻微的机械底噪\n[00:02.40]Steady pulse for deep focus",
		},
		{
			id: seed.drift, artist: "Kuro & Lin", album: "Swiss Paper Sessions", albumArtist: "Kuro & Lin",
			genre: "Modular Synth", coverID: seed.grid, accent: "#5E7466", trackNum: 1, year: 2026, data: seed.wav3,
			lyrics: "[00:00.00]First morning light across the 12-column grid\n[00:01.50]晨雾漫过十二栏网格的留白\n[00:02.80]Analog drift in quiet 24-bit air",
		},
	}
	for _, sp := range specs {
		if sp.id == "" {
			continue
		}
		a := analyze.AnalyzeAudio(sp.data, "audio/wav", "track.wav")
		_ = seed.st.UpsertAudioAnalysis(ctx, sp.id, "", a.DurationMS, a.Palette, analyze.AnalysisVersion, domain.AudioTrack{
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
	plDesc := "Three quiet pieces for working late."
	if seed.isZH {
		plName = "深夜创作专注"
		plDesc = "三段安静的声音，深夜做事时放着。"
	}
	_, _ = seed.st.CreateAudioPlaylist(ctx, apitypes.CreateAudioPlaylistRequest{
		Name:         plName,
		Description:  plDesc,
		CoverAssetID: seed.grid,
		AccentColor:  "#D95D39",
		TrackIDs:     []string{seed.chord, seed.pulse, seed.drift},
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
