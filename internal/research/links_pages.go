package research

import (
	"net/url"
	"path"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"unicode"

	"github.com/yeisme/weft/internal/webpage"
)

const (
	pageBudget   = 12_000 // characters of one page in one prompt
	promptBudget = 60_000 // characters of one prompt
	listShown    = 120    // unread links offered in one prompt
)

// knownLink is one address the run knows. Its number never changes while the run lives: the pasted ones come first, then
// the links found on pages, then search results. The Agent only ever names numbers.
type knownLink struct {
	n     int
	url   string
	text  string // what the link says
	host  string // without www.
	from  string // given, linked, searched
	page  int    // the page it was found on, 0 for a pasted or searched one
	query string // the search that found it
	tried bool   // read, or on its way
}

type linkList struct {
	all   []*knownLink // by number; a retry may leave holes
	byKey map[string]*knownLink
}

func newLinkList() *linkList { return &linkList{byKey: map[string]*knownLink{}} }

// put keeps a link under a number it already has.
func (l *linkList) put(n int, k *knownLink) {
	for len(l.all) < n {
		l.all = append(l.all, nil)
	}
	k.n = n
	l.all[n-1] = k
	l.byKey[webpage.Key(k.url)] = k
}

// add gives an address the next number, unless it has one.
func (l *linkList) add(k knownLink) *knownLink {
	if have := l.byKey[webpage.Key(k.url)]; have != nil {
		if have.text == "" {
			have.text = k.text
		}
		return have
	}
	added := k
	l.put(len(l.all)+1, &added)
	return &added
}

// alias makes another spelling of an address, such as where it redirected to, the same link.
func (l *linkList) alias(k *knownLink, address string) {
	if key := webpage.Key(address); l.byKey[key] == nil {
		l.byKey[key] = k
	}
}

func (l *linkList) get(n int) *knownLink {
	if n < 1 || n > len(l.all) {
		return nil
	}
	return l.all[n-1]
}

func (l *linkList) numberOf(address string) (int, bool) {
	k := l.byKey[webpage.Key(address)]
	if k == nil {
		return 0, false
	}
	return k.n, true
}

// gather adds what a page links to. Sign-in, account and legal pages and files that cannot be read are left out.
func (l *linkList) gather(page int, links []webpage.Link) {
	for _, link := range links {
		u, err := url.Parse(link.URL)
		if err != nil || notWorthOpening(u, link.Text) {
			continue
		}
		l.add(knownLink{url: link.URL, text: link.Text, host: strings.TrimPrefix(u.Hostname(), "www."), from: "linked", page: page})
	}
}

// offer is the unread part of the list for one prompt: overview pages and links that fit the question first, those of
// the same sites before others, then in the order they were found. hidden counts the rest.
func (l *linkList) offer(want []string, sites []string, limit int) (shown []*knownLink, hidden int) {
	type ranked struct {
		k     *knownLink
		first bool
		same  bool
		score int
	}
	var all []ranked
	for _, k := range l.all {
		if k == nil || k.tried {
			continue
		}
		u, err := url.Parse(k.url)
		if err != nil {
			continue
		}
		score := matched(k.said(), want)
		overview := isOverview(k.text, u)
		if overview {
			score += 2
		}
		all = append(all, ranked{k: k, first: overview || score > 0, same: sameSite(k.host, sites), score: score})
	}
	slices.SortStableFunc(all, func(a, b ranked) int {
		for _, c := range []int{boolOrder(b.first, a.first), boolOrder(b.same, a.same), b.score - a.score} {
			if c != 0 {
				return c
			}
		}
		return a.k.n - b.k.n
	})
	for i, r := range all {
		if i == limit {
			return shown, len(all) - limit
		}
		shown = append(shown, r.k)
	}
	return shown, 0
}

func boolOrder(a, b bool) int {
	switch {
	case a == b:
		return 0
	case a:
		return 1
	}
	return -1
}

// said is what a link tells about where it goes: its words and the words of its path.
func (k *knownLink) said() string {
	u, err := url.Parse(k.url)
	if err != nil {
		return k.text
	}
	return k.text + " " + pathWords(u)
}

// line is one link as the Agent sees it.
func (k *knownLink) line(zh bool) string {
	found := strconv.Itoa(k.page)
	switch {
	case k.query != "":
		found = pickLang(zh, "搜索「"+k.query+"」", "search “"+k.query+"”")
	case k.page == 0:
		found = pickLang(zh, "贴进来的", "pasted")
	}
	return strconv.Itoa(k.n) + " | " + material(clipRunes(oneLine(k.text), 90)) + " | " + material(k.host) + " | " + material(found)
}

var (
	overviewWords = []string{"all", "a-z", "index", "archive", "archives", "directory", "catalog", "catalogue", "browse", "sitemap", "overview", "list"}
	overviewHan   = []string{"全部", "目录", "归档", "索引", "清单", "大全", "总览", "所有", "合集"}
)

// isOverview says a link looks like the page that lists everything.
func isOverview(text string, u *url.URL) bool {
	said := strings.ToLower(text + " " + u.Path)
	said = strings.NewReplacer("a–z", "a-z", "a—z", "a-z", "a to z", "a-z", "a_z", "a-z").Replace(said)
	for _, w := range strings.FieldsFunc(said, func(r rune) bool { return !unicode.IsLetter(r) && !unicode.IsDigit(r) && r != '-' }) {
		if slices.Contains(overviewWords, w) {
			return true
		}
	}
	return slices.ContainsFunc(overviewHan, func(w string) bool { return strings.Contains(said, w) })
}

var (
	// The first part of a path, after a language, that names a site's account and legal pages.
	legalPaths = wordSet("login log-in signin sign-in signup sign-up register logout account accounts settings password privacy privacy-policy terms tos legal cookies cookie-policy imprint impressum dmca checkout cart unsubscribe sso oauth auth")
	// The last part of a path that signs somebody in or up, wherever it is.
	signInPaths = wordSet("login log-in signin sign-in sign_in signup sign-up sign_up register logout")
	// A link that says exactly this leads to such a page. Longer texts are kept: "登录页设计" is not a sign-in page.
	legalText    = wordSet("login register privacy terms cookies legal imprint impressum 登录 注册 退出 隐私政策 服务条款 使用条款 法律声明 用户协议 我的账户 账号设置")
	legalPhrases = []string{"log in", "sign in", "sign up", "privacy policy", "terms of service", "terms of use", "cookie policy", "cookie settings", "my account", "登录 / 注册", "登录/注册"}
	language     = regexp.MustCompile(`^[a-z]{2}(-[a-z]{2,4})?$`)
	unreadable   = wordSet(".png .jpg .jpeg .gif .webp .svg .ico .avif .zip .gz .tar .bz2 .xz .7z .rar .dmg .exe .msi .pkg .apk .iso .mp3 .wav .ogg .mp4 .mov .webm .avi .woff .woff2 .ttf .otf .css .js .mjs .map .wasm")
)

func wordSet(s string) map[string]bool {
	out := map[string]bool{}
	for _, w := range strings.Fields(s) {
		out[w] = true
	}
	return out
}

func notWorthOpening(u *url.URL, text string) bool {
	if unreadable[strings.ToLower(path.Ext(u.Path))] {
		return true
	}
	segs := strings.Split(strings.Trim(strings.ToLower(u.Path), "/"), "/")
	if signInPaths[segs[len(segs)-1]] {
		return true
	}
	if len(segs) > 1 && language.MatchString(segs[0]) {
		segs = segs[1:]
	}
	if legalPaths[segs[0]] {
		return true
	}
	said := strings.ToLower(oneLine(text))
	return legalText[said] || slices.Contains(legalPhrases, said)
}

func isASCII(s string) bool {
	return !strings.ContainsFunc(s, func(r rune) bool { return r > unicode.MaxASCII })
}

// sameSite says a host belongs to one of the sites, a subdomain included.
func sameSite(host string, sites []string) bool {
	return slices.ContainsFunc(sites, func(s string) bool {
		return host == s || strings.HasSuffix(host, "."+s) || strings.HasSuffix(s, "."+host)
	})
}

func pathWords(u *url.URL) string {
	p, err := url.PathUnescape(u.Path)
	if err != nil {
		p = u.Path
	}
	return strings.NewReplacer("/", " ", "-", " ", "_", " ", ".", " ").Replace(p)
}

var stopWords = wordSet("the and for with that this from your you are can will not all any but use using into its their has have more about also how what which when where who why was were been being they them there here then than some such only other each just like get one two new see our out may might should would could of to in on is it an as at be by or we my me do if so up no 一个 可以 我们 这个 那个 这些 那些 什么 怎么 如何 哪些 看看 帮我 一下 进行 以及 或者 还有 没有 就是 不是 有什")

// terms are the words of a text that say what it is about: Latin words and pairs of Chinese characters, in order, once
// each.
func terms(s string) []string {
	var out []string
	seen := map[string]bool{}
	add := func(w string) {
		if !stopWords[w] && !seen[w] {
			seen[w] = true
			out = append(out, w)
		}
	}
	var latin, han []rune
	flush := func() {
		if len(latin) >= 2 {
			add(string(latin))
		}
		for i := 0; i+1 < len(han); i++ {
			add(string(han[i : i+2]))
		}
		latin, han = latin[:0], han[:0]
	}
	for _, r := range strings.ToLower(s) {
		switch {
		case unicode.In(r, unicode.Han, unicode.Hiragana, unicode.Katakana, unicode.Hangul):
			if len(latin) > 0 {
				flush()
			}
			han = append(han, r)
		case unicode.IsLetter(r) || unicode.IsDigit(r):
			if len(han) > 0 {
				flush()
			}
			latin = append(latin, r)
		default:
			flush()
		}
	}
	flush()
	return out
}

// sameWord also takes plurals and other short endings: template and templates, plan and planning.
func sameWord(a, b string) bool {
	if len(a) > len(b) {
		a, b = b, a
	}
	return a == b || len(a) >= 4 && len(b)-len(a) <= 4 && strings.HasPrefix(b, a)
}

// matched counts the terms a text holds: a Latin term as a word, give or take an ending, Chinese anywhere.
func matched(text string, want []string) int {
	if len(want) == 0 {
		return 0
	}
	text = strings.ToLower(text)
	words := terms(text)
	n := 0
	for _, t := range want {
		if isASCII(t) {
			if slices.ContainsFunc(words, func(w string) bool { return sameWord(w, t) }) {
				n++
			}
		} else if strings.Contains(text, t) {
			n++
		}
	}
	return n
}

// material keeps text from the web from writing the markers that separate it from Weft's own words.
func material(s string) string { return strings.NewReplacer("⟦", "[", "⟧", "]").Replace(s) }

var markdownLink = regexp.MustCompile(`(!?)\[([^\]]*)\]\(([^)\s]*)\)`)

// compact replaces the addresses in a page's Markdown: a link the Agent is offered keeps its number as →7, others keep only
// their words. The Agent cannot use an address anyway, and they cost room.
func compact(text string, number func(address string) (int, bool)) string {
	return markdownLink.ReplaceAllStringFunc(text, func(m string) string {
		parts := markdownLink.FindStringSubmatch(m)
		label := parts[2]
		if parts[1] == "!" {
			return label
		}
		// The Markdown writes brackets in an address as escapes; the list may hold them as they are.
		if n, ok := number(parts[3]); ok {
			return label + " →" + strconv.Itoa(n)
		}
		if n, ok := number(strings.NewReplacer("%28", "(", "%29", ")").Replace(parts[3])); ok {
			return label + " →" + strconv.Itoa(n)
		}
		return label
	})
}

// fit cuts a long page down to budget: its beginning, then the parts that share words with the question, then what comes
// next. Gaps are marked. cut says that something was left out.
func fit(text string, want []string, budget int) (out string, cut bool) {
	if len([]rune(text)) <= budget {
		return text, false
	}
	blocks := splitBlocks(text, max(budget/6, 200))
	size := func(i int) int { return len([]rune(blocks[i])) + 4 } // the separator and a mark
	chosen := make([]bool, len(blocks))
	used := 0
	take := func(i int) bool {
		if chosen[i] || used+size(i) > budget {
			return chosen[i]
		}
		chosen[i], used = true, used+size(i)
		return true
	}
	for i := 0; i < len(blocks) && used+size(i) <= budget/3; i++ {
		take(i)
	}
	type scored struct{ i, n int }
	var fits []scored
	for i, b := range blocks {
		if n := matched(b, want); n > 0 {
			fits = append(fits, scored{i, n})
		}
	}
	slices.SortStableFunc(fits, func(a, b scored) int { return b.n - a.n })
	for _, f := range fits {
		take(f.i)
	}
	for i := range blocks {
		if !take(i) {
			break
		}
	}
	var b strings.Builder
	gap := false
	for i, block := range blocks {
		if !chosen[i] {
			gap = true
			continue
		}
		if gap {
			b.WriteString("[…]\n\n")
			gap = false
		}
		b.WriteString(block + "\n\n")
	}
	if gap {
		b.WriteString("[…]\n")
	}
	if used == 0 { // one enormous block
		return string([]rune(text)[:budget]) + " […]", true
	}
	return strings.TrimSpace(b.String()), true
}

// splitBlocks cuts Markdown into paragraphs, and paragraphs longer than size into lines.
func splitBlocks(text string, size int) []string {
	var out []string
	for _, p := range strings.Split(text, "\n\n") {
		if len([]rune(p)) <= size {
			out = append(out, p)
			continue
		}
		var part strings.Builder
		for _, line := range strings.SplitAfter(p, "\n") {
			if part.Len() > 0 && len([]rune(part.String()))+len([]rune(line)) > size {
				out = append(out, strings.TrimRight(part.String(), "\n"))
				part.Reset()
			}
			for r := []rune(line); len(r) > size; r = r[size:] {
				out = append(out, string(r[:size]))
				line = string(r[size:])
			}
			part.WriteString(line)
		}
		if part.Len() > 0 {
			out = append(out, strings.TrimRight(part.String(), "\n"))
		}
	}
	return slices.DeleteFunc(out, func(s string) bool { return strings.TrimSpace(s) == "" })
}

// pageWhat names a page in a few words: its site and the path.
func pageWhat(address string) string {
	u, err := url.Parse(address)
	if err != nil {
		return clipRunes(address, 40)
	}
	p, err := url.PathUnescape(u.Path)
	if err != nil {
		p = u.Path
	}
	return clipRunes(strings.TrimPrefix(u.Hostname(), "www.")+strings.TrimSuffix(p, "/"), 40)
}
