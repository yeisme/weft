package prototype

import (
	"encoding/json"
	"regexp"
	"strings"

	"github.com/yeisme/weft/internal/webpage"
)

// maxDerivedTitleRunes caps a title that had to be derived from free text. A title the caller
// typed on purpose is never shortened.
const maxDerivedTitleRunes = 80

const untitledPrototype = "Untitled Prototype"

var headingMarkerRe = regexp.MustCompile(`^#{1,6}(?:[ \t]+|$)`)

var (
	calloutMarkRe  = regexp.MustCompile(`^(?:>\s*)*\[![A-Za-z]+\][-+]?\s*`)
	docLinkRe      = regexp.MustCompile(`!?\[\[([^\]|]*)(?:\|([^\]]*))?\]\]`)
	footnoteRefRe  = regexp.MustCompile(`\[\^[^\]\s]+\]`)
	inlineMarkupRe = regexp.MustCompile(`</?[A-Za-z][^>]*>`)
	formulaRe      = regexp.MustCompile(`\$([^$\s](?:[^$]*[^$\s])?)\$(\D|$)`) // not the signs of "$20 or $30"
	// What only makes sense in a document: its contents, the text of a footnote, a rule, a formula or a block on lines of its own.
	notProseRe = regexp.MustCompile(`(?i)^(?:\[toc\]|\[\^[^\]]+\]:.*|[-*_]{3,}|\$\$.*|:::.*|</?[A-Za-z][^>]*>|\|.*)$`)
)

// A line that holds nothing but an asset is the asset itself, not a sentence with its name.
var assetLineRe = regexp.MustCompile(`^!?@?\[([^\]]*)\]\(weft://asset/([A-Za-z0-9_-]+)\)$`)

// proseWords is a line of a document as words only. The names of assets, tasks and other documents stay, what
// marks them in Markdown goes, and a line that is no prose is empty.
func proseWords(line string) string {
	line = strings.TrimSpace(line)
	if notProseRe.MatchString(line) {
		return ""
	}
	line = footnoteRefRe.ReplaceAllString(calloutMarkRe.ReplaceAllString(line, ""), "")
	line = docLinkRe.ReplaceAllStringFunc(line, func(link string) string {
		m := docLinkRe.FindStringSubmatch(link)
		return firstNonEmpty(m[2], m[1])
	})
	line = strings.NewReplacer("@[", "[", "==", "").Replace(formulaRe.ReplaceAllString(line, "$1$2"))
	return strings.TrimSpace(webpage.PlainText(inlineMarkupRe.ReplaceAllString(line, "")))
}

// firstProseLine returns the first non-blank line of md that sits outside every fenced block,
// without its Markdown heading marker. A reply that opens with a ```weft-ui card therefore yields
// the sentence after the card instead of the fence marker.
func firstProseLine(md string) string {
	var fence fenceScanner
	for _, line := range splitLines(md) {
		if fence.skip(line) {
			continue
		}
		t := strings.TrimSpace(headingMarkerRe.ReplaceAllString(strings.TrimSpace(line), ""))
		if t != "" {
			return t
		}
	}
	return ""
}

// proseTitle makes a prototype title safe to store and to print as the <h1> of a starter screen.
//
// Agent replies are saved to a prototype by their first line, which is the fence marker when the
// reply opens with a card. A title that holds a fence or a line break is therefore reduced to its
// first prose line, then to the first prose line of the prompt. Anything else is returned as
// typed, and a blank title stays blank so the store can still report "title is required".
func proseTitle(title, prompt string) string {
	typed := strings.TrimSpace(title)
	if typed == "" {
		return ""
	}
	if !strings.ContainsAny(typed, "\r\n") && !strings.Contains(typed, "```") && !strings.Contains(typed, "~~~") {
		return typed
	}
	derived := firstProseLine(typed)
	if derived == "" {
		derived = firstProseLine(prompt)
	}
	if derived == "" {
		return untitledPrototype
	}
	return clipRunes(derived, maxDerivedTitleRunes)
}

var mdxRootTagRe = regexp.MustCompile(`^<(?:MetricGrid|KpiRow|KpiGrid|Metrics|Metric|KpiCard|BarChart|Chart|CompareTable|Comparison|Timeline|Roadmap|CardGrid|Cards|InsightCard|Checklist|ActionChecklist|SelectList|DropdownList|ChoiceList|Callout|AssetCompare)\b`)
var mdxTitleAttrRe = regexp.MustCompile(`\btitle\s*=\s*(?:"([^"]{1,120})"|'([^']{1,120})')`)

// extractTopLevelCardTitle reads a top-level "title" field from a fenced weft-ui/JSON block
// or a root MDX JSX tag attribute, ignoring nested item titles.
func extractTopLevelCardTitle(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	if m := mdxTitleAttrRe.FindStringSubmatch(s); len(m) >= 3 && mdxRootTagRe.MatchString(s) {
		t := strings.TrimSpace(m[1])
		if t == "" {
			t = strings.TrimSpace(m[2])
		}
		if t != "" {
			return clipRunes(t, maxDerivedTitleRunes)
		}
	}
	// Strip optional leading ```lang / ~~~lang fence line and trailing closing fence.
	lines := splitLines(s)
	start := 0
	if len(lines) > 0 {
		first := strings.TrimSpace(lines[0])
		if strings.HasPrefix(first, "```") || strings.HasPrefix(first, "~~~") {
			start = 1
		}
	}
	end := len(lines)
	for i := start; i < len(lines); i++ {
		tr := strings.TrimSpace(lines[i])
		if tr == "```" || tr == "~~~" {
			end = i
			break
		}
	}
	body := strings.TrimSpace(strings.Join(lines[start:end], "\n"))
	if !strings.HasPrefix(body, "{") {
		return ""
	}
	var obj map[string]any
	if err := json.Unmarshal([]byte(body), &obj); err != nil {
		return ""
	}
	if rawTitle, ok := obj["title"].(string); ok {
		clean := strings.TrimSpace(rawTitle)
		if clean != "" {
			return clipRunes(clean, maxDerivedTitleRunes)
		}
	}
	return ""
}

// stripMdxUiBlocks removes top-level declarative MDX Intelligent UI JSX blocks from prose summaries.
func stripMdxUiBlocks(md string) string {
	lines := splitLines(md)
	out := make([]string, 0, len(lines))
	skipping := false
	closingTag := ""
	for _, line := range lines {
		tr := strings.TrimSpace(line)
		if skipping {
			if closingTag != "" && strings.Contains(tr, closingTag) {
				skipping = false
				closingTag = ""
			}
			continue
		}
		if mdxRootTagRe.MatchString(tr) {
			if strings.HasSuffix(tr, "/>") {
				continue
			}
			// Extract tag name to wait for </TagName>
			rest := tr[1:]
			tag := rest
			if idx := strings.IndexAny(rest, " \t/>"); idx >= 0 {
				tag = rest[:idx]
			}
			closingTag = "</" + tag + ">"
			if strings.Contains(tr, closingTag) {
				closingTag = ""
				continue
			}
			skipping = true
			continue
		}
		out = append(out, line)
	}
	return strings.TrimSpace(strings.Join(out, "\n"))
}

// SanitizePrototypeDisplay cleans stored prototype titles and summaries before rendering or
// returning via API DTOs, ensuring legacy rows created with raw ```weft-ui fences, raw JSON,
// or MDX UI blocks never leak markup into prototype cards.
func SanitizePrototypeDisplay(title, summary string) (cleanTitle, cleanSummary string) {
	rawTitle := strings.TrimSpace(title)
	rawSummary := strings.TrimSpace(summary)

	cleanSummary = stripMdxUiBlocks(stripFencedBlocks(rawSummary))
	if strings.HasPrefix(cleanSummary, "{") || strings.HasPrefix(cleanSummary, "[") {
		var tmp any
		if json.Unmarshal([]byte(cleanSummary), &tmp) == nil {
			cleanSummary = ""
		}
	}

	titleHasFenceOrMdx := strings.Contains(rawTitle, "```") ||
		strings.Contains(rawTitle, "~~~") ||
		strings.ContainsAny(rawTitle, "\r\n") ||
		mdxRootTagRe.MatchString(rawTitle)

	if !titleHasFenceOrMdx {
		return rawTitle, cleanSummary
	}

	// Prefer plain prose outside fences, then top-level card title from JSON/MDX, else fallback.
	derived := firstProseLine(stripMdxUiBlocks(rawTitle))
	if derived == "" {
		derived = firstProseLine(cleanSummary)
	}
	if derived == "" {
		derived = extractTopLevelCardTitle(rawTitle)
	}
	if derived == "" {
		derived = extractTopLevelCardTitle(rawSummary)
	}
	if derived == "" {
		derived = untitledPrototype
	}
	return clipRunes(derived, maxDerivedTitleRunes), cleanSummary
}

// clipRunes shortens s to at most n runes, marking the cut with an ellipsis.
func clipRunes(s string, n int) string {
	r := []rune(s)
	if len(r) <= n {
		return s
	}
	return strings.TrimSpace(string(r[:n])) + "…"
}
