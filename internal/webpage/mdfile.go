package webpage

import (
	"regexp"
	"strings"
)

// Some sites answer with Markdown, and files on the web are often written in it. Their text is kept as it is; the links in
// it are followed like those of a page.

var (
	// A link or a picture, or an address in angle brackets. A link's words may hold a picture, its address brackets.
	writtenLink = regexp.MustCompile(`(!?)\[((?:!?\[[^\[\]]*\]\([^()\s]*\)|[^\[\]])*)\]\(\s*<?((?:\([^()\s]*\)|[^()\s<>])+)>?` +
		`(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)|<(https?://[^\s<>]+)>`)
	// "[name]: address" on a line of its own. Footnotes begin with ^ and are not links.
	linkDefinition = regexp.MustCompile(`^ {0,3}\[([^\]^][^\]]*)\]:\s+<?([^\s<>]+)>?`)
	codeInLine     = regexp.MustCompile("`[^`\n]*`")
	fenceLine      = regexp.MustCompile("^(`{3,}|~{3,})")
	notProse       = regexp.MustCompile(`^(#|>|\||[-*+] |\d+[.)] |!\[|\[!\[|<|---|===)`)
)

// readMarkdown notes the links of a Markdown text in the order it names them and gives its first paragraph. listing says
// that the links are what the text is about: most of its lines have one.
func readMarkdown(content string, links *pageLinks) (description string, listing bool) {
	var fence string
	var paragraph []string
	lines, linked, described := 0, 0, false
	for _, line := range strings.Split(content, "\n") {
		trimmed := strings.TrimSpace(line)
		switch mark := fenceLine.FindString(trimmed); {
		case fence != "":
			if strings.HasPrefix(trimmed, fence) {
				fence = ""
			}
			continue
		case mark != "":
			fence, described = mark, described || len(paragraph) > 0
			continue
		}
		definition := linkDefinition.FindStringSubmatch(line)
		if !described {
			if trimmed == "" || definition != nil || notProse.MatchString(trimmed) {
				described = len(paragraph) > 0
			} else {
				paragraph = append(paragraph, trimmed)
			}
		}
		if trimmed == "" || strings.HasPrefix(trimmed, "#") {
			continue
		}
		lines++
		if definition != nil {
			links.add(links.resolve(definition[2]), definition[1])
			linked++
			continue
		}
		found := false
		for _, m := range writtenLink.FindAllStringSubmatch(codeInLine.ReplaceAllString(line, " "), -1) {
			switch {
			case m[4] != "":
				links.add(links.resolve(m[4]), m[4])
				found = true
			case m[1] == "": // not a picture
				links.add(links.resolve(m[3]), plain(m[2]))
				found = true
			}
		}
		if found {
			linked++
		}
	}
	description = clip(oneLine(PlainText(strings.Join(paragraph, " "))), 600)
	return description, len(links.list) >= 8 && linked*2 > lines
}
