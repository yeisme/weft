package research

import (
	"context"
	"errors"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"unicode"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/webpage"
)

const (
	maxPoints = 8
	maxGaps   = 4
	maxNext   = 4
)

// findings is what writing and comparing made of the pages.
type findings struct {
	report  domain.ResearchReport
	partial bool   // something the report needed was missing
	err     string // why, in technical words
	tags    []string
	folder  *folderChoice
}

// writeReport writes the report from the notes and the pages the Agent has not seen. Nil means the person added something
// while it wrote, or the run stopped.
func (s *runState) writeReport() *findings {
	if s.stopping() {
		return nil
	}
	s.change(func(run *domain.ResearchRun) {
		run.Phase, run.Note = domain.ResearchPhaseWriting, s.say.writing()
	})
	step := s.step("write", s.say.writeStep(), "")
	var f *findings
	switch {
	case len(s.read) == 0:
		f = s.nothingRead()
	case !s.agent.Usable:
		f = s.weftReport(s.say.noModel(), s.say.connectModel())
	case !s.mayAsk(1):
		f = s.weftReport(s.say.modelFailed(), s.say.retryLater())
	default:
		prompt, sent := s.writingPrompt()
		var w written
		err := s.askJSON(prompt, 1, false, &w)
		var bad errNotJSON
		switch {
		case errors.Is(err, errSteered) || errors.Is(err, errHalted):
			s.endStep(step, "skipped", "")
			return nil
		case errors.As(err, &bad):
			f = s.textReport(bad.text)
		case err != nil:
			f = s.weftReport(s.say.modelFailed(), s.say.retryLater())
			f.err = domain.RedactSensitiveText(err.Error())
		default:
			s.markShown(sent)
			f = s.report(w)
		}
	}
	s.endStep(step, "ok", "")
	return f
}

// report keeps what the model wrote within the limits, and only sources that were read.
func (s *runState) report(w written) *findings {
	r := domain.ResearchReport{By: "agent", Related: []domain.ResearchMatch{}, Points: []domain.ResearchPoint{},
		Next: shortList(w.next, maxNext)}
	for _, p := range w.points {
		text, cited := uncite(plainWords(p.Text))
		if text == "" || len(r.Points) == maxPoints {
			continue
		}
		if len(p.Sources) == 0 {
			p.Sources = cited
		}
		sources := s.readNumbers(p.Sources)
		r.Points = append(r.Points, domain.ResearchPoint{Text: clipRunes(text, 300), Sources: sources,
			Inferred: p.Inferred || len(sources) == 0})
	}
	r.Gaps = s.gaps(shortList(w.gaps, maxGaps))
	r.Headline = s.headline(w.headline)
	if r.Headline == "" && len(r.Points) > 0 {
		r.Headline = s.headline(r.Points[0].Text)
	}
	if r.Headline == "" {
		r.Headline = s.say.weftHeadline(len(s.read))
	}
	return &findings{report: r}
}

// headline is one line, at most 40 characters when it is Chinese and 80 when it is not.
func (s *runState) headline(text string) string {
	text, _ = uncite(plainWords(text))
	han, letters := 0, 0
	for _, r := range text {
		if unicode.IsLetter(r) {
			letters++
			if unicode.Is(unicode.Han, r) {
				han++
			}
		}
	}
	if han*4 >= letters {
		return clipRunes(text, 40)
	}
	return clipRunes(text, 80)
}

func (s *runState) readNumbers(numbers []int) []int {
	out := []int{}
	for _, n := range numbers {
		if _, ok := s.read[n]; ok && !slices.Contains(out, n) {
			out = append(out, n)
		}
	}
	slices.Sort(out)
	return out
}

// weftGaps is what Weft knows was left out, the most important first.
func (s *runState) weftGaps() []string {
	var out, failed []string
	for _, src := range s.run.Sources {
		if src.N <= len(s.run.Links) && src.Status != "ok" {
			chinese, english := webpage.Why(src.Status)
			failed = append(failed, s.say.because(pageWhat(src.URL), s.say.pick(chinese, english)))
		}
	}
	if len(failed) > 0 {
		out = append(out, s.say.notRead(failed))
	}
	if s.hit.time {
		out = append(out, s.say.timeLimit())
	}
	if s.hit.pages {
		out = append(out, s.say.pageLimit(s.run.Limits.MaxPages, s.hit.skipped))
	}
	if len(s.hit.scripted) > 0 {
		out = append(out, s.say.scripted(s.hit.scripted))
	}
	if len(s.hit.long) > 0 {
		out = append(out, s.say.long(s.hit.long))
	}
	return out
}

// gaps puts at most two of Weft's own before the model's, and fills the rest with what is left of either.
func (s *runState) gaps(model []string) []string {
	mine := s.weftGaps()
	first := min(len(mine), 2)
	if s.searcher == nil && (s.hit.search || len(model) > 0) {
		mine = append(mine, s.say.noSearch())
	}
	out := append(slices.Clone(mine[:first]), model...)
	out = append(out, mine[first:]...)
	return out[:min(len(out), maxGaps)]
}

func shortList(in []string, limit int) []string {
	out := []string{}
	for _, v := range in {
		if v, _ = uncite(plainWords(v)); v != "" && len(out) < limit {
			out = append(out, clipRunes(v, 200))
		}
	}
	return out
}

var (
	jsonHeadline = regexp.MustCompile(`"headline"\s*:\s*"((?:[^"\\]|\\.)*)"`)
	jsonText     = regexp.MustCompile(`"text"\s*:\s*"((?:[^"\\]|\\.)*)"`)
	listMarker   = regexp.MustCompile(`^\s*(?:(?:[-*•]|\d+[.)]|#{1,6})\s+|\d+、\s*)`)
	sentenceEnd  = regexp.MustCompile(`[。！？]|[.!?](?:\s|$)`)
)

// textReport takes an answer that is not the JSON asked for as text: the first sentence is the headline and the rest are
// points. A broken JSON answer still gives its headline and texts.
func (s *runState) textReport(text string) *findings {
	var headline string
	var lines []string
	if m := jsonHeadline.FindStringSubmatch(text); m != nil {
		headline = unquote(m[1])
		for _, t := range jsonText.FindAllStringSubmatch(text, -1) {
			lines = append(lines, unquote(t[1]))
		}
	} else {
		text = strings.ReplaceAll(text, "```", "\n")
		for _, line := range strings.Split(text, "\n") {
			line = strings.TrimSpace(listMarker.ReplaceAllString(line, ""))
			if line == "" || line == "json" {
				continue
			}
			if headline == "" {
				if at := sentenceEnd.FindStringIndex(line); at != nil && strings.TrimSpace(line[at[1]:]) != "" {
					headline, line = line[:at[1]], strings.TrimSpace(line[at[1]:])
				} else {
					headline = line
					continue
				}
			}
			lines = append(lines, line)
		}
	}
	w := written{headline: headline}
	for _, line := range lines {
		w.points = append(w.points, domain.ResearchPoint{Text: line})
	}
	f := s.report(w)
	f.partial = true
	f.err = s.say.notInShape()
	return f
}

func unquote(s string) string {
	out, err := strconv.Unquote(`"` + s + `"`)
	if err != nil {
		return s
	}
	return out
}

// weftReport is made from what the pages say about themselves, when no model wrote one.
func (s *runState) weftReport(reason, next string) *findings {
	if len(s.read) == 0 {
		return s.nothingRead()
	}
	r := domain.ResearchReport{By: "weft", Headline: s.say.weftHeadline(len(s.read)), Related: []domain.ResearchMatch{},
		Points: []domain.ResearchPoint{}, Next: []string{next}}
	for _, n := range slices.Sorted(slices.Values(s.order)) {
		page := s.read[n]
		about := page.Description
		if about == "" {
			about = webpage.PlainText(page.Text)
		}
		text := plainWords(page.Title + s.say.pick("：", ": ") + about)
		if len(r.Points) < maxPoints {
			r.Points = append(r.Points, domain.ResearchPoint{Text: clipRunes(text, 200), Sources: []int{n}})
		}
	}
	r.Gaps = append([]string{reason}, s.weftGaps()...)
	r.Gaps = r.Gaps[:min(len(r.Gaps), maxGaps)]
	return &findings{report: r, partial: true}
}

func (s *runState) nothingRead() *findings {
	gaps := s.weftGaps()
	return &findings{partial: true, report: domain.ResearchReport{By: "weft", Headline: s.say.nothingHeadline(),
		Points: []domain.ResearchPoint{}, Related: []domain.ResearchMatch{}, Gaps: append([]string{}, gaps[:min(len(gaps), maxGaps)]...),
		Next: []string{s.say.nothingNext()}}}
}

var (
	linkOrImage = regexp.MustCompile(`!?\[([^\]]*)\]\([^)]*\)`)
	// Only the host stays, and without "www.", which would still be shown as a link.
	bareAddress = regexp.MustCompile(`(?i)\b(?:https?://(?:www\.)*|(?:www\.)+)([^\s/?#<>()"'，。；、）]+)[^\s<>()"'，。；、）]*`)
	citations   = regexp.MustCompile(`(?:\s*\[\d+(?:\s*[,，、]\s*\d+)*\])+(\s*[.。]?)\s*$`)
)

// plainWords is a line the model wrote, without Markdown, HTML or addresses. Weft gives the links itself, so that nothing
// a page talked the model into can send the person somewhere, least of all with words from their library in the address.
func plainWords(s string) string {
	s = linkOrImage.ReplaceAllString(s, "$1")
	s = bareAddress.ReplaceAllString(s, "$1")
	s = strings.NewReplacer("**", "", "`", "").Replace(s)
	return oneLine(listMarker.ReplaceAllString(s, ""))
}

// uncite takes a trailing [1][4] off a sentence: the report adds the numbers itself.
func uncite(s string) (string, []int) {
	m := citations.FindStringSubmatchIndex(s)
	if m == nil {
		return s, nil
	}
	var numbers []int
	for _, d := range digits.FindAllString(s[m[0]:m[2]], -1) {
		n, _ := strconv.Atoi(d)
		numbers = append(numbers, n)
	}
	return strings.TrimSpace(s[:m[0]] + strings.TrimSpace(s[m[2]:m[3]])), numbers
}

// markdown is the report as text: for the conversation, copying and search.
func (s *runState) markdown(r domain.ResearchReport) string {
	var b strings.Builder
	b.WriteString("# " + r.Headline + "\n")
	if len(r.Points) > 0 {
		b.WriteString("\n")
	}
	for _, p := range r.Points {
		b.WriteString("- " + p.Text)
		for _, n := range p.Sources {
			b.WriteString(" [" + strconv.Itoa(n) + "]")
		}
		if p.Inferred {
			b.WriteString(s.say.inferredMark())
		}
		b.WriteString("\n")
	}
	section := func(title string, lines []string) {
		if len(lines) == 0 {
			return
		}
		b.WriteString("\n**" + title + "**\n\n")
		for _, l := range lines {
			b.WriteString("- " + l + "\n")
		}
	}
	section(s.say.gapsHeading(), r.Gaps)
	section(s.say.nextHeading(), r.Next)
	var related, sources, unread []string
	for _, m := range r.Related {
		related = append(related, s.say.why(domain.FormatAssetRef(m.Title, m.AssetID), m.Why))
	}
	for _, src := range s.run.Sources {
		switch {
		case src.Status == "ok":
			title := src.Title
			if title == "" {
				title = pageWhat(src.URL)
			}
			sources = append(sources, "["+strconv.Itoa(src.N)+"] ["+strings.NewReplacer("[", "(", "]", ")").Replace(clipRunes(title, 100))+
				"]("+strings.NewReplacer("(", "%28", ")", "%29", " ", "%20").Replace(src.URL)+")")
		case src.N > len(s.run.Links): // the pasted ones are named among the gaps
			chinese, english := webpage.Why(src.Status)
			unread = append(unread, s.say.because(pageWhat(src.URL), s.say.pick(chinese, english)))
		}
	}
	section(s.say.relatedHeading(), related)
	section(s.say.sourcesHeading(), sources)
	section(s.say.unreadHeading(), unread)
	return b.String()
}

// finish stores the end of the run, writes its last message and says that the conversation is free again.
func (s *runState) finish(f *findings) {
	status, message := s.outcome(f)
	reported := f != nil && context.Cause(s.j.ctx) == nil
	var suggestions []domain.ResearchSuggestion
	if reported {
		f.report.Markdown = s.markdown(f.report)
		message = f.report.Markdown
		if status != domain.ResearchRunFailed {
			suggestions = s.suggestions(f)
		}
	}
	for i := range s.run.Steps {
		s.endStep(i, "skipped", "")
	}
	ended := s.run
	ended.Status = status
	if reported {
		ended.Report = f.report
	}
	convErr := s.r.conclude(ended, message)
	s.r.markSeen(ended)
	s.ending = true
	s.change(func(run *domain.ResearchRun) {
		run.Status, run.Phase, run.Note = status, domain.ResearchPhaseFinished, s.say.ended(string(status))
		if stopped := context.Cause(s.j.ctx) != nil; stopped {
			run.Links = stoppedLinks(run.Links)
		}

		run.FinishedAt = s.r.clock.Now().UTC()
		switch {
		case reported:
			run.Report, run.Error = f.report, f.err
			run.Suggestions = keepDecided(run.Suggestions, suggestions)
			if run.Error == "" && status == domain.ResearchRunFailed {
				run.Error = s.modelErr
			}
		case status == domain.ResearchRunFailed:
			run.Error = s.modelErr
		case status == domain.ResearchRunInterrupted:
			run.Error = s.say.interrupted()
		}
		if convErr != nil && run.Error == "" {
			run.Error = s.say.notInConversation() + domain.RedactSensitiveText(convErr.Error())
		}
	})
	s.r.publishStatus(s.run, s.agent.Name, sessionStatus(status))
	s.out.close()
}

// outcome is how the run ended, with the message that says so when there is no report to show.
func (s *runState) outcome(f *findings) (domain.ResearchRunState, string) {
	switch cause := context.Cause(s.j.ctx); {
	case errors.Is(cause, errClosing):
		return domain.ResearchRunInterrupted, s.say.interrupted()
	case errors.Is(cause, errNotStored):
		return domain.ResearchRunFailed, s.say.notStored()
	case cause != nil:
		return domain.ResearchRunCancelled, s.say.cancelled(savedLinks(s.run))
	case f == nil || len(s.read) == 0:
		return domain.ResearchRunFailed, ""
	case f.partial || s.hit.time || slices.ContainsFunc(s.run.Links, func(l domain.ResearchLink) bool { return l.Status == "failed" }):
		return domain.ResearchRunPartial, ""
	}
	return domain.ResearchRunDone, ""
}

// savedLinks counts the pasted links that have a card.
func savedLinks(run domain.ResearchRun) int {
	n := 0
	for _, l := range run.Links {
		if l.AssetID != "" {
			n++
		}
	}
	return n
}

// stoppedLinks are the links of a stopped run: what was still being read is waiting again.
func stoppedLinks(links []domain.ResearchLink) []domain.ResearchLink {
	out := slices.Clone(links)
	for i := range out {
		if out[i].Status == "reading" {
			out[i].Status = "waiting"
		}
	}
	return out
}
