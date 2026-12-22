package prototype

import (
	"regexp"
	"strings"
)

// maxDerivedTitleRunes caps a title that had to be derived from free text. A title the caller
// typed on purpose is never shortened.
const maxDerivedTitleRunes = 80

const untitledPrototype = "Untitled Prototype"

var headingMarkerRe = regexp.MustCompile(`^#{1,6}(?:[ \t]+|$)`)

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

// clipRunes shortens s to at most n runes, marking the cut with an ellipsis.
func clipRunes(s string, n int) string {
	r := []rune(s)
	if len(r) <= n {
		return s
	}
	return strings.TrimSpace(string(r[:n])) + "…"
}
