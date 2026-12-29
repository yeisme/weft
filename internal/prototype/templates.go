package prototype

import (
	"embed"
	"encoding/json"
	"html"
	"strings"

	"github.com/yeisme/weft/internal/domain"
)

// The first screens are pages of their own in starters/: what is between two @ is filled in here. They are
// stored as they are, edited by hand and handed over, so each of them carries its whole look with it.
//
//go:embed starters
var starterFiles embed.FS

type starterScreenSpec struct {
	Slug       string
	Title      string
	DeviceType domain.DeviceType
	HTML       string
	States     []string
}

// starterWords holds every sentence of the first screens: Chinese, then English. They are plain things that
// happen in any work, or say what to write in their place; no figures that somebody could take for real ones.
var starterWords = map[string][2]string{
	"lang":  {"zh-CN", "en"},
	"pages": {"页面", "Pages"},

	"tweak_title":  {"标题", "Title"},
	"tweak_size":   {"标题大小", "Title size"},
	"tweak_accent": {"强调色", "Accent"},
	"tweak_price":  {"价格大小", "Price size"},
	"tweak_result": {"结果大小", "Result size"},
	"tweak_field":  {"色块高度", "Height of the colour"},
	"tweak_radius": {"图片圆角", "Picture corners"},

	"home":      {"首页", "Home"},
	"plans":     {"方案", "Plans"},
	"see_plans": {"看看方案", "See the plans"},
	"week":      {"这周要做的", "This week"},
	"item_1":    {"定下首页的文字", "Settle the words on the home page"},
	"item_2":    {"把注册流程自己走一遍", "Sign up once, from start to end"},
	"item_3":    {"请三个人试用", "Let three people try it"},
	"item_4":    {"写好上线那天的说明", "Write the note for launch day"},
	"day_1":     {"周一", "Mon"},
	"day_2":     {"周三", "Wed"},
	"day_3":     {"周四", "Thu"},
	"day_4":     {"周五", "Fri"},

	"loading": {"正在取…", "Loading…"},
	"nothing": {"这里还没有内容。", "Nothing here yet."},
	"failed":  {"没取到。看看网络，再试一次。", "This did not load. Check the connection and try again."},
	"again":   {"再试一次", "Try again"},

	"no_plans":  {"现在没有可以选的方案。", "There are no plans to pick from just now."},
	"pick":      {"选一个合适的", "Pick what fits"},
	"pick_help": {"先用着，不够用了再换。随时可以改。", "Start small and move when you need more. You can change at any time."},
	"billing":   {"怎么付", "How to pay"},
	"monthly":   {"按月付", "Monthly"},
	"yearly":    {"按年付，省两成", "Yearly, a fifth less"},
	"a_month":   {"每月", "a month"},
	"best":      {"多数人选这个", "Most people pick this"},
	"plan_1":    {"个人", "Solo"},
	"plan_1a":   {"3 个作品", "3 projects"},
	"plan_1b":   {"自己一个人用", "For one person"},
	"plan_1c":   {"改动留 7 天", "Changes are kept for 7 days"},
	"price_1m":  {"¥0", "$0"},
	"price_1y":  {"¥0", "$0"},
	"take_1":    {"先用着", "Start with this"},
	"plan_2":    {"工作室", "Studio"},
	"plan_2a":   {"作品不限", "As many projects as you like"},
	"plan_2b":   {"5 个人一起用", "For 5 people"},
	"plan_2c":   {"改动留 90 天", "Changes are kept for 90 days"},
	"price_2m":  {"¥95", "$25"},
	"price_2y":  {"¥76", "$20"},
	"take_2":    {"选工作室", "Pick Studio"},
	"plan_3":    {"团队", "Team"},
	"plan_3a":   {"作品不限", "As many projects as you like"},
	"plan_3b":   {"20 个人一起用", "For 20 people"},
	"plan_3c":   {"改动一直留着", "Changes are kept for good"},
	"price_3m":  {"¥240", "$60"},
	"price_3y":  {"¥192", "$48"},
	"take_3":    {"选团队", "Pick Team"},

	"next":    {"下一页", "Next"},
	"cover":   {"封面", "Cover"},
	"three":   {"要说的三件事", "Three things to say"},
	"point_1": {"现在是什么样", "How it is now"},
	"hint_1":  {"说一个真实的场景，不用形容词。", "One real situation, without adjectives."},
	"point_2": {"我们改什么", "What we change"},
	"hint_2":  {"只说最要紧的一件。", "Only the one that matters most."},
	"point_3": {"接下来怎么做", "What comes next"},
	"hint_3":  {"谁来做，什么时候，第一步是什么。", "Who does it, by when, and the first step."},

	"way_a":  {"方案 A", "Option A"},
	"way_b":  {"方案 B", "Option B"},
	"ask_1":  {"多久能做完", "How long it takes"},
	"a_1":    {"两周", "Two weeks"},
	"b_1":    {"两个月", "Two months"},
	"ask_2":  {"能解决多少", "How much it solves"},
	"a_2":    {"最痛的一处", "The part that hurts most"},
	"b_2":    {"全部", "All of it"},
	"ask_3":  {"做错了好不好改", "If it turns out wrong"},
	"a_3":    {"随时能退回去", "Easy to go back"},
	"b_3":    {"很难退回去", "Hard to go back"},
	"ask_4":  {"要几个人", "How many people"},
	"a_4":    {"一个人", "One"},
	"b_4":    {"三个人", "Three"},
	"how":    {"每一行点更好的那一格，下面的结论跟着变。", "Press the better one in each row. The line below follows."},
	"win_a":  {"现在看，方案 A 更合适。", "So far option A fits better."},
	"win_b":  {"现在看，方案 B 更合适。", "So far option B fits better."},
	"even":   {"打平了，再加一条比比看。", "It is even. Add one more question."},
	"when":   {"1 月 20 日", "20 January"},
	"where":  {"线上发布", "Online"},
	"people": {"几个人", "People"},

	"people_unit": {" 人", ""},
	"hours":       {"每人每周省几小时", "Hours saved per person, each week"},
	"hours_unit":  {" 小时", " h"},
	"rate":        {"一小时值多少钱", "What an hour is worth"},
	"rate_value":  {"200", "80"},
	"money":       {"¥", "$"},
	"result":      {"每个月省下", "Saved every month"},
	"formula":     {"人数 × 每周小时数 × 一小时的钱 × 4 周", "People × hours a week × worth of an hour × 4 weeks"},
}

// weftAccent is the accent of the design system every library begins with.
const weftAccent = "#A8482A"

// accentOf is the colour a tweak for the accent begins at: the one the screen really has.
func accentOf(ds *domain.DesignSystem) string {
	if ds != nil {
		if accent := normalizeHex(ds.Tokens.Colors["accent"]); accent != "" {
			return accent
		}
	}
	return weftAccent
}

// fillStarter puts the words into one of the pages of starters/. What is given in `more` is HTML already.
func fillStarter(page string, isZH bool, more map[string]string) string {
	read := func(name string) string {
		raw, err := starterFiles.ReadFile("starters/" + name)
		if err != nil {
			panic(err) // It is built into the program: a file that is missing is a mistake in this package.
		}
		return strings.TrimRight(string(raw), "\n")
	}
	at := 1
	if isZH {
		at = 0
	}
	pairs := []string{"@look@", read("look.css"), "@slide@", read("slide.css")}
	for key, words := range more {
		pairs = append(pairs, "@"+key+"@", words)
	}
	for key, words := range starterWords {
		if _, given := more[key]; !given {
			pairs = append(pairs, "@"+key+"@", html.EscapeString(words[at]))
		}
	}
	return strings.NewReplacer(pairs...).Replace(read(page))
}

// starterInChinese follows the language that was asked for, and otherwise the one somebody writes in.
func starterInChinese(locale string, written ...string) bool {
	if locale = strings.ToLower(strings.TrimSpace(locale)); locale != "" {
		return strings.HasPrefix(locale, "zh")
	}
	for _, text := range written {
		if hasCJK(text) {
			return true
		}
	}
	return false
}

// BuildStarterScreens returns the first screens for each kind of prototype: they work without a network, take
// their colours and type from the design system, and speak the language that was asked for.
func BuildStarterScreens(title, prompt string, kind domain.ArtifactKind, device domain.DeviceType, locale string, ds *domain.DesignSystem) ([]starterScreenSpec, []domain.PrototypeFlowEdge) {
	isZH := starterInChinese(locale, title, prompt)
	word := func(key string) string {
		if isZH {
			return starterWords[key][0]
		}
		return starterWords[key][1]
	}
	// Callers other than CreatePrototype (AddScreen, tests) may still pass text that carries a
	// fenced card; both calls are no-ops on clean input.
	name := firstNonEmpty(proseTitle(title, prompt), untitledPrototype)
	nameJSON, _ := json.Marshal(name)
	own := map[string]string{
		"title":      html.EscapeString(name),
		"title_json": string(nameJSON),
		"accent":     accentOf(ds),
		"brief":      html.EscapeString(firstNonEmpty(stripFencedBlocks(prompt), defaultBrief(kind, isZH))),
	}
	if !device.Valid() {
		device = domain.DeviceDesktop
	}
	screen := func(slug, title string, device domain.DeviceType, page string, states ...string) starterScreenSpec {
		return starterScreenSpec{Slug: slug, Title: title, DeviceType: device, HTML: fillStarter(page, isZH, own), States: append([]string{"default"}, states...)}
	}

	switch kind {
	case domain.ArtifactDeck:
		return []starterScreenSpec{
			screen("slide-1", word("cover"), domain.DeviceSlide16x9, "slide-1.html"),
			screen("slide-2", word("three"), domain.DeviceSlide16x9, "slide-2.html"),
		}, nil
	case domain.ArtifactDecisionRoom:
		return []starterScreenSpec{screen("briefing", pickLocale(isZH, "比较", "Comparison"), domain.DeviceDesktop, "decision.html")}, nil
	case domain.ArtifactVisualKit:
		if device == domain.DeviceDesktop {
			device = domain.DeviceSocial4x5
		}
		return []starterScreenSpec{screen("launch-card", pickLocale(isZH, "海报", "Poster"), device, "poster.html")}, nil
	case domain.ArtifactMicroTool:
		return []starterScreenSpec{screen("calculator", pickLocale(isZH, "计算", "Calculator"), domain.DeviceDesktop, "calculator.html")}, nil
	default:
		return []starterScreenSpec{
			screen("overview", word("home"), device, "overview.html", "loading", "empty", "error"),
			screen("pricing", word("plans"), device, "pricing.html", "empty", "error"),
		}, []domain.PrototypeFlowEdge{
			{ID: "edge_1", FromScreenID: "overview", ToScreenID: "pricing", Trigger: "pricing", Label: word("see_plans")},
			{ID: "edge_2", FromScreenID: "pricing", ToScreenID: "overview", Trigger: "overview", Label: word("home")},
		}
	}
}

// defaultBrief says what to write where nothing was written.
func defaultBrief(kind domain.ArtifactKind, isZH bool) string {
	switch kind {
	case domain.ArtifactDeck:
		return pickLocale(isZH, "一句话说清楚这次要讲什么。", "Say in one line what this is about.")
	case domain.ArtifactDecisionRoom:
		return pickLocale(isZH, "写下要决定的事，再把两边的情况填进表里。", "Write down what has to be decided, then fill in both sides.")
	case domain.ArtifactVisualKit:
		return pickLocale(isZH, "一句话说清楚是什么、为什么值得看。", "One line on what it is and why it is worth a look.")
	case domain.ArtifactMicroTool:
		return pickLocale(isZH, "拖动三根滑杆，看看一个月能省下多少。", "Move the three sliders to see what a month comes to.")
	default:
		return pickLocale(isZH, "用一两句话写清楚：给谁用，帮他解决什么。", "Say in a sentence or two who this is for and what it solves.")
	}
}
