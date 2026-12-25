package research

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"slices"
	"strconv"
	"strings"

	"github.com/yeisme/weft/internal/acp"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/webpage"
)

// modelCalls is how often one run may ask a model: a few rounds of choosing, the report and the comparison. Each message
// the person adds allows three more, up to twice as many.
const modelCalls = 8

// errNotJSON is an answer that was not the JSON asked for, even when asked twice.
type errNotJSON struct{ text string }

func (errNotJSON) Error() string { return "the model did not answer in the shape asked for" }

// mayAsk says there is a call left while keep more are held back for later steps.
func (s *runState) mayAsk(keep int) bool { return s.calls < s.maxCalls-keep }

// askAgent sends one prompt to the run's Agent, which has no tools. timed ends the call at the run's time limit.
func (s *runState) askAgent(prompt string, timed bool) (string, error) {
	s.calls++
	req := acp.ToolFreeRequest{AgentID: s.agent.ID, ProviderID: s.run.ProviderID, Model: s.run.Model, System: s.system, Prompt: prompt}
	res, err := await(s, timed, func(ctx context.Context) (acp.ToolFreeResult, error) {
		return s.r.cfg.ACP.CompleteWithoutTools(ctx, req)
	})
	if err != nil {
		return "", err
	}
	s.spent(res.Usage, res.ProviderID, res.Model)
	return res.Text, nil
}

// spent adds what a call used to the run, and records who answered.
func (s *runState) spent(usage domain.AgentUsage, providerID, model string) {
	s.change(func(run *domain.ResearchRun) {
		run.Usage = run.Usage.Add(usage)
		if providerID != "" {
			run.ProviderID = providerID
		}
		if model != "" {
			run.Model = model
		}
	})
}

// answer is one of the JSON objects a prompt asks for.
type answer interface {
	read(fields map[string]json.RawMessage) bool
}

// askJSON asks and reads the answer into out, once more when it is not the JSON asked for.
func (s *runState) askJSON(prompt string, keep int, timed bool, out answer) error {
	first, err := s.askAgent(prompt, timed)
	if err != nil {
		return err
	}
	if readJSON(first, out) {
		return nil
	}
	if !s.mayAsk(keep) {
		return errNotJSON{first}
	}
	again, err := s.askAgent(retryPrompt(s.say.zh, prompt, first), timed)
	if errors.Is(err, errSteered) || errors.Is(err, errHalted) {
		return err
	}
	if err == nil && readJSON(again, out) {
		return nil
	}
	if strings.TrimSpace(again) == "" {
		again = first
	}
	return errNotJSON{again}
}

// readJSON finds the JSON object in an answer, which may come with a code fence or a sentence around it.
func readJSON(text string, out answer) bool {
	for start := strings.IndexByte(text, '{'); start >= 0; {
		if object, ok := balanced(text[start:]); ok {
			var fields map[string]json.RawMessage
			if json.Unmarshal([]byte(object), &fields) == nil && out.read(fields) {
				return true
			}
		}
		next := strings.IndexByte(text[start+1:], '{')
		if next < 0 {
			break
		}
		start += next + 1
	}
	return false
}

// balanced returns the object that starts at the first byte, braces counted outside strings.
func balanced(s string) (string, bool) {
	depth, inString, escaped := 0, false, false
	for i := 0; i < len(s); i++ {
		switch c := s[i]; {
		case escaped:
			escaped = false
		case inString:
			switch c {
			case '\\':
				escaped = true
			case '"':
				inString = false
			}
		case c == '"':
			inString = true
		case c == '{':
			depth++
		case c == '}':
			depth--
			if depth == 0 {
				return s[:i+1], true
			}
		}
	}
	return "", false
}

// Models write numbers as strings and one item instead of a list often enough that both are read. A string counts only
// when it is plainly a number: an address that happens to hold digits is not one.

var (
	digits    = regexp.MustCompile(`\d+`)
	numberish = regexp.MustCompile(`(?i)^\s*(?:#|→|\[|link\s*|page\s*|编号\s*|网页\s*)?(\d+)\s*\]?\.?\s*$`)
)

func numbersOf(raw json.RawMessage) []int {
	var list []json.RawMessage
	if json.Unmarshal(raw, &list) != nil {
		list = []json.RawMessage{raw}
	}
	var out []int
	for _, item := range list {
		var n float64
		var s string
		switch {
		case json.Unmarshal(item, &n) == nil:
			out = append(out, int(n))
		case json.Unmarshal(item, &s) == nil:
			if m := numberish.FindStringSubmatch(s); m != nil {
				v, _ := strconv.Atoi(m[1])
				out = append(out, v)
			}
		}
	}
	return out
}

func textsOf(raw json.RawMessage) []string {
	var list []json.RawMessage
	if json.Unmarshal(raw, &list) != nil {
		list = []json.RawMessage{raw}
	}
	var out []string
	for _, item := range list {
		var s string
		var o struct {
			Text  string `json:"text"`
			Query string `json:"query"`
			Name  string `json:"name"`
		}
		switch {
		case json.Unmarshal(item, &s) == nil:
		case json.Unmarshal(item, &o) == nil:
			s = o.Text + o.Query + o.Name
		}
		if s = strings.TrimSpace(s); s != "" {
			out = append(out, s)
		}
	}
	return out
}

func textOf(raw json.RawMessage) string { return strings.Join(textsOf(raw), " ") }

func truthOf(raw json.RawMessage) bool {
	var b bool
	var s string
	if json.Unmarshal(raw, &b) == nil {
		return b
	}
	return json.Unmarshal(raw, &s) == nil && strings.EqualFold(strings.TrimSpace(s), "true")
}

func has(fields map[string]json.RawMessage, keys ...string) bool {
	for _, k := range keys {
		if _, ok := fields[k]; ok {
			return true
		}
	}
	return false
}

// choice is the answer of the choosing step.
type choice struct {
	say     string
	notes   []note
	open    []int
	search  []string
	lookFor []string
	enough  bool
}

type note struct {
	source int
	text   string
}

func (c *choice) read(f map[string]json.RawMessage) bool {
	if !has(f, "open", "search", "enough", "notes", "say", "look_for") {
		return false
	}
	*c = choice{say: textOf(f["say"]), open: numbersOf(f["open"]), search: textsOf(f["search"]), lookFor: textsOf(f["look_for"]),
		enough: truthOf(f["enough"])}
	var list []map[string]json.RawMessage
	if json.Unmarshal(f["notes"], &list) == nil {
		for _, item := range list {
			source := numbersOf(item["source"])
			if len(source) == 0 {
				source = numbersOf(item["sources"])
			}
			if text := textOf(item["text"]); text != "" && len(source) > 0 {
				c.notes = append(c.notes, note{source[0], text})
			}
		}
	}
	return true
}

// written is the answer of the writing step.
type written struct {
	headline   string
	points     []domain.ResearchPoint
	gaps, next []string
}

func (w *written) read(f map[string]json.RawMessage) bool {
	if !has(f, "headline", "points") {
		return false
	}
	*w = written{headline: textOf(f["headline"]), gaps: textsOf(f["gaps"]), next: textsOf(f["next"])}
	var list []json.RawMessage
	if json.Unmarshal(f["points"], &list) == nil {
		for _, raw := range list {
			var item map[string]json.RawMessage
			if json.Unmarshal(raw, &item) != nil {
				if t := textOf(raw); t != "" {
					w.points = append(w.points, domain.ResearchPoint{Text: t, Inferred: true})
				}
				continue
			}
			w.points = append(w.points, domain.ResearchPoint{Text: textOf(item["text"]), Sources: numbersOf(item["sources"]), Inferred: truthOf(item["inferred"])})
		}
	}
	return w.headline != "" || len(w.points) > 0
}

// compared is the answer of the matching step.
type compared struct {
	related []domain.ResearchMatch
	tags    []string
	folder  string
}

func (c *compared) read(f map[string]json.RawMessage) bool {
	if !has(f, "related", "tags", "folder") {
		return false
	}
	*c = compared{tags: textsOf(f["tags"]), folder: textOf(f["folder"])}
	var list []map[string]json.RawMessage
	if json.Unmarshal(f["related"], &list) == nil {
		for _, item := range list {
			c.related = append(c.related, domain.ResearchMatch{AssetID: textOf(item["asset_id"]), Why: textOf(item["why"])})
		}
	}
	return true
}

// found is the answer of a search call of claude or codex.
type found struct{ hits []Hit }

func (h *found) read(f map[string]json.RawMessage) bool {
	if !has(f, "results") {
		return false
	}
	h.hits = hitsOf(f["results"])
	return true
}

// Building the prompts.

const notesBudget = 10_000

// wanted are the words that pick which links and parts of pages come first: those of the question, of what was added,
// and the ones the Agent asked to look for.
func (s *runState) wanted() []string {
	return terms(strings.Join(append(append([]string{s.asked}, s.added...), s.sought...), "\n"))
}

// look takes the words the Agent asked for. It says whether they bring up a link that was not offered.
func (s *runState) look(words []string) bool {
	fresh := terms(strings.Join(words[:min(len(words), 8)], " "))
	fresh = slices.DeleteFunc(fresh, func(t string) bool { return slices.Contains(s.wanted(), t) })
	if len(fresh) == 0 {
		return false
	}
	s.sought = append(s.sought, words[:min(len(words), 8)]...)
	for _, k := range s.list.all {
		if k != nil && !k.tried && !s.offered[k.n] && matched(k.said(), fresh) > 0 {
			return true
		}
	}
	return false
}

func (s *runState) sites() []string {
	var out []string
	for _, l := range s.run.Links {
		out = append(out, l.Host)
	}
	return out
}

// choosingPrompt shows the Agent the question, its notes, the pages it has not seen and the links it may open. sent are
// the pages that went into it.
func (s *runState) choosingPrompt() (prompt string, sent []int) {
	s.steered = false
	want := s.wanted()
	shown, hidden := s.list.offer(want, s.sites(), listShown)
	offered := map[int]bool{}
	var links strings.Builder
	for _, k := range shown {
		offered[k.n], s.offered[k.n] = true, true
		links.WriteString(k.line(s.say.zh) + "\n")
	}
	c := choosing{question: s.asked, added: s.added, opens: min(opensPerRound, s.pagesLeft()), pagesLeft: s.pagesLeft(),
		searches: -1, notes: s.noteLines(), failed: s.failedLines(), links: links.String(), hidden: hidden}
	if s.searcher != nil {
		c.searches = max(s.run.Limits.MaxSearches-s.searches, 0)
	}
	var fresh []int
	for _, n := range slices.Sorted(slices.Values(s.order)) {
		if !s.shown[n] {
			fresh = append(fresh, n)
		}
	}
	room := promptBudget - size(s.system, c.question, c.notes, c.failed, c.links) - 2000
	c.pages, sent = s.pageBlocks(fresh, want, room, offered)
	return choosePrompt(s.say.zh, c), sent
}

// writingPrompt asks for the report from the notes and the pages the Agent has not seen. A page it saw but noted nothing
// about is shown again in short.
func (s *runState) writingPrompt() (prompt string, sent []int) {
	s.steered = false
	want := s.wanted()
	noted := map[int]bool{}
	for _, n := range s.notes {
		noted[n.source] = true
	}
	var fresh, unnoted []int
	for _, n := range slices.Sorted(slices.Values(s.order)) {
		switch {
		case !s.shown[n]:
			fresh = append(fresh, n)
		case !noted[n]:
			unnoted = append(unnoted, n)
		}
	}
	var list strings.Builder
	for _, n := range slices.Sorted(slices.Values(s.order)) {
		page := s.read[n]
		fmt.Fprintf(&list, "%d | %s | %s\n", n, material(clipRunes(oneLine(page.Title), 100)), material(page.Host))
	}
	w := writing{question: s.asked, added: s.added, read: list.String(), notes: s.noteLines(), failed: s.failedLines()}
	room := promptBudget - size(s.system, w.question, w.read, w.notes, w.failed) - 2000
	w.pages, sent = s.pageBlocks(fresh, want, room, nil)
	short, again := s.pageBlocks(unnoted, want, min(room-size(w.pages), 1500*len(unnoted)), nil)
	w.pages += short
	return writePrompt(s.say.zh, w), append(sent, again...)
}

func size(parts ...string) int {
	n := 0
	for _, p := range parts {
		n += len([]rune(p))
	}
	return n
}

// noteLines is the notes of earlier rounds, the newest kept when there are too many.
func (s *runState) noteLines() string {
	var lines []string
	used := 0
	for i := len(s.notes) - 1; i >= 0; i-- {
		line := fmt.Sprintf("- [%d] %s\n", s.notes[i].source, s.notes[i].text)
		if used += size(line); used > notesBudget {
			break
		}
		lines = append(lines, line)
	}
	slices.Reverse(lines)
	return strings.Join(lines, "")
}

func (s *runState) failedLines() string {
	var b strings.Builder
	for _, src := range s.run.Sources {
		if src.Status != "ok" {
			chinese, english := webpage.Why(src.Status)
			fmt.Fprintf(&b, "- %d | %s | %s\n", src.N, material(pageWhat(src.URL)), s.say.pick(chinese, english))
		}
	}
	return b.String()
}

// pageBlocks is the text of pages for one prompt, each cut to its share of the room. Addresses become the numbers of the
// links that are offered.
func (s *runState) pageBlocks(numbers []int, want []string, room int, offered map[int]bool) (string, []int) {
	var b strings.Builder
	var sent []int
	for i, n := range numbers {
		share := min(pageBudget, room/(len(numbers)-i))
		if share < 400 {
			break
		}
		page := s.read[n]
		body := compact(material(page.Text), func(address string) (int, bool) {
			num, ok := s.list.numberOf(address)
			return num, ok && offered[num]
		})
		body, cut := fit(body, want, share)
		if cut {
			s.hit.long = appendOnce(s.hit.long, pageWhat(s.list.get(n).url))
		}
		head := fmt.Sprintf(s.say.pick("⟦网页 %d · %s · %s", "⟦page %d · %s · %s"), n, material(page.Host), material(clipRunes(oneLine(page.Title), 120)))
		if page.Notice == webpage.NoticeScript {
			head += s.say.pick(" · 部分内容靠脚本加载，这里不全", " · partly loaded by scripts, so not all of it is here")
		}
		block := head + "⟧\n" + body + "\n" + fmt.Sprintf(s.say.pick("⟦网页 %d 结束⟧", "⟦end of page %d⟧"), n) + "\n"
		room -= size(block)
		b.WriteString(block)
		sent = append(sent, n)
	}
	return b.String(), sent
}
