package webpage

import (
	"encoding/json"
	"net/url"
	"regexp"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"

	"golang.org/x/net/html"
	"golang.org/x/net/html/atom"
)

const (
	shortBesideForm = 600 // characters of text beside a password field on a page that is nothing but a sign-in
	shortWall       = 400 // and on a page that only says to sign in
	almostEmpty     = 200 // a page with less text than this has nothing to show without its scripts
)

// signInAddress says that an address is a site's sign-in page, going by whole parts of its path and its host.
func signInAddress(u *url.URL) bool {
	first, _, _ := strings.Cut(strings.ToLower(u.Hostname()), ".")
	if slices.Contains([]string{"login", "signin", "passport", "accounts", "auth", "sso"}, first) {
		return true
	}
	parts := strings.Split(strings.ToLower(u.Path), "/")
	for i, part := range parts {
		for _, ending := range []string{".html", ".htm", ".php", ".aspx", ".jsp", ".do"} {
			part = strings.TrimSuffix(part, ending)
		}
		switch part {
		case "login", "log-in", "log_in", "signin", "sign-in", "sign_in", "sso", "authorize", "authenticate", "wp-login":
			return true
		case "session", "sessions":
			if i+1 < len(parts) && parts[i+1] == "new" {
				return true
			}
		}
	}
	return false
}

// hasSignInForm looks for a password field that is part of the page itself: not in its header, side column or a dialog.
func (s *sifter) hasSignInForm(doc *html.Node) bool {
	return find(doc, func(n *html.Node) bool {
		if n.DataAtom != atom.Input || !strings.EqualFold(attr(n, "type"), "password") {
			return false
		}
		for p := n.Parent; p != nil && p.DataAtom != atom.Body; p = p.Parent {
			if p.DataAtom != atom.Form && s.drop(p) {
				return false
			}
		}
		return !isHidden(n)
	}) != nil
}

var signInWall = regexp.MustCompile(`(?i)\b(sign|log)[ -]?in to (continue|view|read|see|access)\b|\bplease (sign|log)[ -]?in\b|` +
	`\byou (must|need to) be (signed|logged)[ -]in\b|\bmembers only\b|请(先)?登录|登录后(查看|可见|继续|阅读|即可)|請(先)?登入|ログインしてください`)

// isSignIn says that a page asks for a sign-in instead of showing something. text is what the page says beside its forms.
func (s *sifter) isSignIn(doc *html.Node, text string) bool {
	n := utf8.RuneCountInString(text)
	return n < shortBesideForm && s.hasSignInForm(doc) || n < shortWall && signInWall.MatchString(text)
}

var (
	asksForScripts = regexp.MustCompile(`(?i)(enable|turn on|allow|requires?|needs?|without|disabled?|support).{0,60}javascript|` +
		`javascript.{0,60}(enabled?|required|disabled|turned off|support|to run|to view|to continue)|` +
		`(启用|开启|打开|支持|需要|允许)[^。\n]{0,20}(javascript|脚本)|(javascript|脚本)[^。\n]{0,20}(启用|开启|打开|禁用|关闭|支持)|` +
		`javascript[^。\n]{0,20}(有効|オン)`)
	tags = regexp.MustCompile(`<[^>]*>`)
)

// emptyShells are the places scripts fill: the roots of the common application frameworks.
var emptyShells = []string{"root", "app", "__next", "__nuxt", "___gatsby", "svelte", "app-root", "react-root", "main-app"}

// needsScripts says that a browser would show much more than the text: the page asks for JavaScript, or is an empty frame
// that scripts fill in.
func needsScripts(doc *html.Node, text string) bool {
	length := utf8.RuneCountInString(text)
	scripts, asks, shell := 0, false, false
	walk(doc, func(n *html.Node) bool {
		switch {
		case n.DataAtom == atom.Script && !strings.Contains(attr(n, "type"), "json"):
			scripts++
		case n.DataAtom == atom.Noscript:
			// Its content is kept as raw markup. A tracking picture leaves nothing once the tags are gone.
			asks = asks || asksForScripts.MatchString(oneLine(tags.ReplaceAllString(textContent(n), " ")))
		case n.Type == html.ElementNode && (n.Data == "app-root" || slices.Contains(emptyShells, attr(n, "id"))):
			shell = true
		}
		return true
	})
	return scripts >= 2 && length == 0 || scripts > 0 && (shell && length < almostEmpty || asks && length < shortBesideForm)
}

// carriedText finds the writing a page holds as data for its scripts to draw: an article body in JSON-LD, or long texts in
// the data of a Next.js page.
func carriedText(doc *html.Node, ld []map[string]any) []string {
	var texts []string
	for _, o := range ld {
		if body := ldString(o, "articleBody"); body != "" {
			texts = append(texts, body)
		}
	}
	if len(texts) > 0 {
		return texts
	}
	data := find(doc, func(n *html.Node) bool { return n.DataAtom == atom.Script && attr(n, "id") == "__NEXT_DATA__" })
	if data == nil || data.FirstChild == nil {
		return nil
	}
	var v any
	if json.Unmarshal([]byte(data.FirstChild.Data), &v) != nil {
		return nil
	}
	length := 0
	var visit func(key string, v any, depth int)
	visit = func(key string, v any, depth int) {
		if depth > 40 || length > MaxText {
			return
		}
		switch v := v.(type) {
		case string:
			if bodyKeys[strings.ToLower(key)] && isWriting(v) && !slices.Contains(texts, v) {
				texts = append(texts, v)
				length += utf8.RuneCountInString(v)
			}
		case []any:
			for _, item := range v {
				visit(key, item, depth+1)
			}
		case map[string]any:
			keys := make([]string, 0, len(v))
			for k := range v {
				keys = append(keys, k)
			}
			slices.Sort(keys)
			for _, k := range keys {
				visit(k, v[k], depth+1)
			}
		}
	}
	visit("", v, 0)
	return texts
}

var bodyKeys = wordSet("body content articlebody text markdown html richtext bodyhtml contenthtml")

// isWriting tells prose from the codes, addresses and settings that data is mostly made of.
func isWriting(s string) bool {
	n := utf8.RuneCountInString(s)
	if n < 100 || strings.HasPrefix(s, "http") || strings.HasPrefix(s, "data:") || strings.HasPrefix(s, "{") {
		return false
	}
	spaces, han := 0, 0
	for _, r := range s {
		switch {
		case unicode.IsSpace(r):
			spaces++
		case unicode.In(r, unicode.Han, unicode.Hiragana, unicode.Katakana, unicode.Hangul):
			han++
		}
	}
	return spaces > n/12 || han > n/3
}

var startsAsMarkup = regexp.MustCompile(`(?i)<(p|div|h[1-6]|ul|ol|article|section|blockquote|pre|br)\b`)
