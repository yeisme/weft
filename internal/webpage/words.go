package webpage

import (
	"regexp"
	"strings"
)

var (
	markdownTargets = regexp.MustCompile(`!?\[([^\]]*)\]\([^)]*\)`)
	markdownLines   = regexp.MustCompile("(?m)^[ \t]*(```.*|~~~.*|\\|[ :|-]+\\||---)[ \t]*$")
	markdownStarts  = regexp.MustCompile(`(?m)^[ \t]*((#{1,6}|>|-|\*|\d+\.)[ \t]+)+`)
	markdownMarks   = strings.NewReplacer("**", "", "~~", "", "`", "", `\|`, "|", `\#`, "#", `\>`, ">", `\<`, "<", "| ", "", " |", "")
	blankLines      = regexp.MustCompile(`[ \t]*\n\s*\n`)
	// *stressed*, but not the stars of 2*3*4.
	stressed = regexp.MustCompile(`(^|[^\w*])\*([^*\s](?:[^*\n]*[^*\s])?)\*`)
	// The number of a footnote, right behind what it belongs to: "objectivity.[1]", "1957[a]".
	footnoteMark = regexp.MustCompile(`([^\s\[(])((?:\[(?:\d{1,3}|[a-z]|(?:note|注) ?\d{1,3})\])+)`)
)

// PlainText is the Markdown of a page as words only: what an excerpt shows and a summary is made of.
func PlainText(markdown string) string {
	markdown = markdownTargets.ReplaceAllString(markdown, "$1")
	markdown = markdownStarts.ReplaceAllString(markdownLines.ReplaceAllString(markdown, ""), "")
	markdown = stressed.ReplaceAllString(markdownMarks.Replace(markdown), "$1$2")
	return strings.TrimSpace(blankLines.ReplaceAllString(markdown, "\n"))
}

// lead is the first paragraph that says something, for a page that does not describe itself. What comes before it on many
// pages, such as the words under a picture, a date or a label, is short or no sentence.
func lead(blocks []block) string {
	for _, b := range blocks {
		if b.kind != paragraph {
			continue
		}
		words := footnoteMark.ReplaceAllString(oneLine(PlainText(b.md)), "$1")
		if n := visibleRunes(words); n >= 120 || n >= 30 && endsASentence.MatchString(words) {
			return clip(words, 600)
		}
	}
	return ""
}

var endsASentence = regexp.MustCompile(`[.!?…。！？]["'”’」』)）]*$`)

var reasons = map[string][2]string{
	NoticeLogin:       {"这个网页要登录后才能看到内容", "This page can only be read after signing in"},
	NoticeScript:      {"这个网页的内容要靠脚本加载", "This page builds its content with scripts"},
	NoticeMissing:     {"这个网页已经不存在了", "This page is no longer there"},
	NoticeBlocked:     {"网站拒绝了访问", "The site refused to show this page"},
	NoticeRobots:      {"网站不希望程序打开这个网页", "The site asks programs to stay away from this page"},
	NoticeTooLarge:    {"这个文件太大，读不下来", "This file is too large to read"},
	NoticeTimeout:     {"网页打开太慢，没有读到内容", "The page took too long to answer"},
	NoticeUnsupported: {"这个链接里没有可以读取的文字", "There is no text to read at this link"},
	NoticeCertificate: {"网站的安全证书有问题，没有打开", "The site's security certificate is not valid, so it was not opened"},
	NoticeUnreachable: {"暂时打不开这个网页", "This page could not be reached"},
}

// Why says a notice in words for a person, in Chinese and in English, without a full stop.
func Why(notice string) (chinese, english string) {
	words, ok := reasons[notice]
	if !ok {
		words = reasons[NoticeUnsupported]
	}
	return words[0], words[1]
}
