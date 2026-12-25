package research

import (
	"context"
	"errors"
	"fmt"
	"net/url"
	"slices"
	"strings"
	"unicode"

	"github.com/yeisme/weft/internal/capture"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/index"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/internal/webpage"
	"github.com/yeisme/weft/pkg/apitypes"
)

const (
	maxCandidates = 20
	maxRelated    = 5
	maxTags       = 6
	maxSavePages  = 2
)

// Tags Weft puts on cards by itself; suggesting them would be noise.
var automaticTags = wordSet("site lang source kind model tool related")

type folderChoice struct {
	id, name string // id empty: a new folder
}

// compare finds what in the library the report has to do with and what could change there. The library is only shown to
// the Agent here, after the last page has been read and the last search made.
func (s *runState) compare(f *findings) {
	if s.stopping() {
		return
	}
	s.change(func(run *domain.ResearchRun) {
		run.Phase, run.Note = domain.ResearchPhaseMatching, s.say.matching()
	})
	step := s.step("match", s.say.matchStep(), "")
	f.report.Related, f.tags, f.folder = []domain.ResearchMatch{}, nil, nil
	if len(s.read) == 0 {
		s.endStep(step, "skipped", "")
		return
	}
	candidates, inUse, folders := s.candidates(f), s.tagsInUse(), s.folders()
	answered := false
	if s.agent.Usable && f.report.By == "agent" && s.mayAsk(0) {
		var c compared
		err := s.askJSON(s.matchingPrompt(f, candidates, inUse, folders), 0, false, &c)
		switch {
		case errors.Is(err, errSteered) || errors.Is(err, errHalted):
			s.endStep(step, "skipped", "")
			return
		case err == nil:
			s.takeMatches(f, c, candidates, inUse, folders)
			answered = true
		}
	}
	if !answered {
		s.ownSimilarity(f, candidates, inUse)
	}
	s.endStep(step, "ok", "")
}

// candidates looks for at most twenty cards that share words or tags with the report. Restricted cards are never shown.
func (s *runState) candidates(f *findings) []domain.Asset {
	idx := s.r.cfg.Index
	if idx == nil {
		return nil
	}
	saved := map[string]bool{}
	strong := []string{s.run.Title, f.report.Headline}
	for _, l := range s.run.Links {
		saved[l.AssetID] = true
		strong = append(strong, l.Title)
	}
	var weak []string
	for _, p := range f.report.Points {
		weak = append(weak, p.Text)
	}
	total, _, _ := idx.Stats()
	score, found, seen := map[string]int{}, map[string]domain.Asset{}, map[string]bool{}
	look := func(words []string, weight, limit int) {
		n := 0
		for _, t := range words {
			if seen[t] || n == limit {
				continue
			}
			seen[t] = true
			n++
			res := idx.Search(index.SearchRequest{Query: t, Limit: 30, IncludeUserPrivate: true})
			if res.Total > max(30, total/5) {
				continue // a word most of the library has says nothing
			}
			for _, a := range res.Items {
				if !saved[a.ID] {
					score[a.ID] += weight
					found[a.ID] = a
				}
			}
		}
	}
	look(terms(strings.Join(strong, " ")), 2, 12)
	look(terms(strings.Join(weak, " ")), 1, 16)
	var out []domain.Asset
	for id, a := range found {
		for _, t := range a.Tags {
			if seen[strings.ToLower(t.Value)] {
				score[id] += 2
			}
		}
		if score[id] >= 2 {
			out = append(out, a)
		}
	}
	slices.SortFunc(out, func(a, b domain.Asset) int {
		if score[a.ID] != score[b.ID] {
			return score[b.ID] - score[a.ID]
		}
		return strings.Compare(b.ID, a.ID)
	})
	return out[:min(len(out), maxCandidates)]
}

// tagsInUse are the person's tags, the most used first. A tag only restricted cards have is as private as they are.
func (s *runState) tagsInUse() []string {
	idx := s.r.cfg.Index
	if idx == nil {
		return nil
	}
	counts, _ := idx.TagCounts()
	var out []string
	for key := range counts {
		if ns, _, scoped := strings.Cut(key, ":"); scoped && automaticTags[ns] {
			continue
		}
		if idx.Search(index.SearchRequest{Tag: key, Limit: 1, IncludeUserPrivate: true}).Total > 0 {
			out = append(out, key)
		}
	}
	slices.SortFunc(out, func(a, b string) int {
		if counts[a] != counts[b] {
			return counts[b] - counts[a]
		}
		return strings.Compare(a, b)
	})
	return out
}

func (s *runState) folders() []domain.Collection {
	all, err := s.r.store.ListCollections(s.j.ctx, domain.CollectionFolder)
	if err != nil {
		return nil // no folder is then suggested
	}
	all = slices.DeleteFunc(all, func(c domain.Collection) bool { return c.Kind != domain.CollectionFolder })
	return all[:min(len(all), 40)]
}

func (s *runState) matchingPrompt(f *findings, candidates []domain.Asset, inUse []string, folders []domain.Collection) string {
	m := matching{headline: f.report.Headline, tagsUsed: material(s.say.list(inUse[:min(len(inUse), 60)]))}
	for _, p := range f.report.Points {
		m.points = append(m.points, p.Text)
	}
	for _, l := range s.run.Links {
		title := l.Title
		if title == "" {
			title = pageWhat(l.URL)
		}
		m.saved = append(m.saved, material(clipRunes(oneLine(title), 80)))
	}
	var b strings.Builder
	for _, a := range candidates {
		var tags []string
		for _, t := range a.Tags {
			if !automaticTags[t.NS] && len(tags) < 6 {
				tags = append(tags, t.Key())
			}
		}
		about := a.Summary
		if about == "" {
			about = a.Note
		}
		if about == "" {
			about = a.Excerpt
		}
		fmt.Fprintf(&b, "%s | %s | %s | %s\n", a.ID, material(clipRunes(oneLine(a.Title), 60)),
			material(clipRunes(oneLine(webpage.PlainText(about)), 80)), material(strings.Join(tags, ", ")))
	}
	m.candidates = b.String()
	var names []string
	for _, c := range folders {
		names = append(names, c.Name)
	}
	m.folders = material(s.say.list(names))
	return matchPrompt(s.say.zh, m)
}

// takeMatches keeps what the Agent said about the library. Ids it was not shown are dropped.
func (s *runState) takeMatches(f *findings, c compared, candidates []domain.Asset, inUse []string, folders []domain.Collection) {
	shown := map[string]domain.Asset{}
	for _, a := range candidates {
		shown[a.ID] = a
	}
	for _, m := range c.related {
		a, ok := shown[strings.TrimSpace(m.AssetID)]
		if !ok || len(f.report.Related) == maxRelated {
			continue
		}
		delete(shown, a.ID)
		f.report.Related = append(f.report.Related, domain.ResearchMatch{AssetID: a.ID, Title: clipRunes(oneLine(a.Title), 100),
			Why: clipRunes(plainWords(m.Why), 80)})
	}
	f.tags = s.pickTags(c.tags, inUse)
	f.folder = pickFolder(c.folder, folders)
}

// pickTags keeps at most six proper tags that the saved links do not all have already. New tags are only kept when none
// of the tags in use fits.
func (s *runState) pickTags(asked, inUse []string) []string {
	var used, fresh []string
	for _, raw := range asked {
		t, err := domain.ParseTag(raw)
		if err != nil || automaticTags[t.NS] {
			continue
		}
		key := t.Key()
		switch {
		case slices.Contains(used, key) || slices.Contains(fresh, key) || s.allSavedHave(key):
		case slices.Contains(inUse, key):
			used = append(used, key)
		default:
			fresh = append(fresh, key)
		}
	}
	if len(used) == 0 {
		used = fresh
	}
	return used[:min(len(used), maxTags)]
}

func (s *runState) allSavedHave(tag string) bool {
	found := false
	for _, l := range s.run.Links {
		if l.AssetID == "" || s.r.cfg.Index == nil {
			continue
		}
		a, ok := s.r.cfg.Index.GetAsset(l.AssetID)
		if !ok || !slices.ContainsFunc(a.Tags, func(t domain.AssetTag) bool { return t.Key() == tag }) {
			return false
		}
		found = true
	}
	return found
}

func pickFolder(name string, folders []domain.Collection) *folderChoice {
	name = clipRunes(strings.NewReplacer("/", " ", "\\", " ").Replace(plainWords(name)), 30)
	if name == "" {
		return nil
	}
	for _, c := range folders {
		if strings.EqualFold(c.Name, name) {
			return &folderChoice{id: c.ID, name: c.Name}
		}
	}
	return &folderChoice{name: name}
}

// ownSimilarity is Weft's comparison when no model answers: cards that share a tag or a clear word with the report.
func (s *runState) ownSimilarity(f *findings, candidates []domain.Asset, inUse []string) {
	var text []string
	text = append(text, s.run.Title, f.report.Headline)
	for _, p := range f.report.Points {
		text = append(text, p.Text)
	}
	said := strings.ToLower(strings.Join(text, " "))
	words := terms(said)
	for _, a := range candidates {
		var shared []string
		for _, t := range a.Tags {
			if v := strings.ToLower(t.Value); !automaticTags[t.NS] && len([]rune(v)) > 1 && strings.Contains(said, v) {
				shared = append(shared, t.Value)
			}
		}
		for _, w := range terms(a.Title) {
			if isASCII(w) && len(w) >= 4 && slices.Contains(words, w) && !slices.Contains(shared, w) {
				shared = append(shared, w)
			}
		}
		if h := sharedHan(a.Title, said); h != "" && !slices.Contains(shared, h) {
			shared = append(shared, h)
		}
		if len(shared) == 0 || len(f.report.Related) == 3 {
			continue
		}
		f.report.Related = append(f.report.Related, domain.ResearchMatch{AssetID: a.ID, Title: clipRunes(oneLine(a.Title), 100),
			Why: s.say.sharedWords(shared[:min(len(shared), 3)])})
	}
	for _, tag := range inUse {
		if len(f.tags) < 3 && len([]rune(tag)) > 1 && strings.Contains(said, strings.ToLower(tag)) && !s.allSavedHave(tag) {
			f.tags = append(f.tags, tag)
		}
	}
}

// sharedHan is the longest run of at least three Chinese characters both texts hold.
func sharedHan(a, b string) string {
	r := []rune(a)
	best := ""
	for i := range r {
		for j := i + 3; j <= len(r); j++ {
			part := string(r[i:j])
			if !unicode.Is(unicode.Han, r[j-1]) || !unicode.Is(unicode.Han, r[i]) || !strings.Contains(b, part) {
				break
			}
			if len([]rune(part)) > len([]rune(best)) {
				best = part
			}
		}
	}
	return best
}

// suggestions are the changes the person may accept. Nothing of them happens by itself.
func (s *runState) suggestions(f *findings) []domain.ResearchSuggestion {
	out := []domain.ResearchSuggestion{}
	var saved []string
	for _, l := range s.run.Links {
		if l.AssetID != "" && !slices.Contains(saved, l.AssetID) {
			saved = append(saved, l.AssetID)
		}
	}
	add := func(kind, title, detail string, assets []string, payload map[string]any) {
		out = append(out, domain.ResearchSuggestion{ID: "sug_" + store.NewULID(), Kind: kind, Title: title, Detail: detail,
			AssetIDs: append([]string{}, assets...), Payload: payload, State: "open"})
	}
	if len(saved) > 0 && len(f.tags) > 0 {
		add("tags", s.say.tagSuggestion(f.tags), "", saved, map[string]any{"tags": f.tags})
	}
	if len(saved) > 0 && f.folder != nil {
		payload := map[string]any{"name": f.folder.name}
		if f.folder.id != "" {
			payload["collection_id"] = f.folder.id
		}
		add("folder", s.say.folderSuggestion(f.folder.name, f.folder.id == ""), "", saved, payload)
	}
	if len(f.report.Points) > 0 {
		add("note", s.say.noteSuggestion(), "", nil, map[string]any{})
	}
	for _, n := range s.citedFollowed(f.report) {
		k, page := s.list.get(n), s.read[n]
		title := oneLine(page.Title)
		if title == "" {
			title = pageWhat(k.url)
		}
		add("save_page", s.say.pageSuggestion(clipRunes(title, 40)), pageWhat(k.url), nil, map[string]any{"url": k.url, "title": title, "n": n})
	}
	if address := s.changingPage(); address != "" && len(saved) > 0 {
		// The watch belongs to the first saved link and looks at it and at the page that changes.
		urls := []string{address}
		for _, l := range s.run.Links {
			if l.AssetID == saved[0] && webpage.Key(l.URL) != webpage.Key(address) {
				urls = []string{l.URL, address}
				break
			}
		}
		site := address
		if u, err := url.Parse(address); err == nil {
			site = strings.TrimPrefix(u.Hostname(), "www.")
		}
		add("watch", s.say.watchSuggestion(site), pageWhat(address), saved[:1], map[string]any{"url": address, "urls": urls, "name": s.say.watchName(site)})
	}
	return out
}

// citedFollowed are the followed pages the report leans on, the most cited first.
func (s *runState) citedFollowed(report domain.ResearchReport) []int {
	cited := map[int]int{}
	for _, p := range report.Points {
		for _, n := range p.Sources {
			if n > len(s.run.Links) {
				cited[n]++
			}
		}
	}
	var out []int
	for n := range cited {
		out = append(out, n)
	}
	slices.SortFunc(out, func(a, b int) int {
		if cited[a] != cited[b] {
			return cited[b] - cited[a]
		}
		return a - b
	})
	return out[:min(len(out), maxSavePages)]
}

var changingWords = wordSet("blog news changelog releases updates weekly daily latest whatsnew feed posts")

// changingPage is a page that looks as if it changes: a list, a blog, release notes. Pasted pages come first.
func (s *runState) changingPage() string {
	var numbers []int
	for i := range s.run.Links {
		numbers = append(numbers, i+1)
	}
	numbers = append(numbers, slices.Sorted(slices.Values(s.order))...)
	for _, n := range numbers {
		page, ok := s.read[n]
		if !ok {
			continue
		}
		u, err := url.Parse(page.URL)
		if err != nil || !sameSite(strings.TrimPrefix(u.Hostname(), "www."), s.sites()) {
			continue
		}
		changes := page.Kind == "listing" || slices.ContainsFunc(terms(pathWords(u)+" "+page.Title), func(w string) bool { return changingWords[w] })
		for _, word := range []string{"更新", "最新", "周刊", "日报", "动态", "新闻"} {
			changes = changes || strings.Contains(page.Title, word)
		}
		if changes {
			return s.list.get(n).url
		}
	}
	return ""
}

// keepDecided carries what the person decided on an earlier attempt over to the new suggestions.
func keepDecided(old, fresh []domain.ResearchSuggestion) []domain.ResearchSuggestion {
	same := func(s domain.ResearchSuggestion) string {
		if s.Kind == "save_page" {
			return s.Kind + " " + fmt.Sprint(s.Payload["url"])
		}
		return s.Kind
	}
	out, decided := []domain.ResearchSuggestion{}, map[string]bool{}
	for _, o := range old {
		if o.State != "open" {
			out = append(out, o)
			decided[same(o)] = true
		}
	}
	for _, f := range fresh {
		if !decided[same(f)] {
			out = append(out, f)
		}
	}
	return out
}

// Accepting and dismissing suggestions.

// Apply accepts suggestions of an ended run. A suggestion that cannot be applied stays open; when none could, the reason
// comes back as an error. Accepting one twice changes nothing.
func (r *LinkRunner) Apply(ctx context.Context, runID string, ids []string) (domain.ResearchRun, error) {
	return r.decide(ctx, runID, ids, true)
}

// Dismiss puts suggestions aside.
func (r *LinkRunner) Dismiss(ctx context.Context, runID string, ids []string) (domain.ResearchRun, error) {
	return r.decide(ctx, runID, ids, false)
}

func (r *LinkRunner) decide(ctx context.Context, runID string, ids []string, apply bool) (domain.ResearchRun, error) {
	if err := r.unavailable(); err != nil {
		return domain.ResearchRun{}, err
	}
	if len(ids) == 0 {
		return domain.ResearchRun{}, domain.NewError(domain.ErrInvalidArgument, "suggestion_ids is empty")
	}
	r.edit.Lock()
	defer r.edit.Unlock()
	ctx = context.WithoutCancel(ctx) // a change that began is finished and recorded
	run, err := r.store.GetResearchRun(ctx, runID)
	if err != nil {
		return run, err
	}
	if run.Status.Open() {
		return run, wordsFor(run.Locale).problem(domain.ErrPreconditionRequired, "等这次调研结束再决定", "wait until the run has finished")
	}
	var places []int
	for _, id := range ids {
		i := slices.IndexFunc(run.Suggestions, func(s domain.ResearchSuggestion) bool { return s.ID == id })
		if i < 0 {
			return run, wordsFor(run.Locale).problem(domain.ErrNotFound, "没有这条建议", "no such suggestion")
		}
		places = append(places, i)
	}
	done := 0
	var failed error
	for _, i := range places {
		sug := &run.Suggestions[i]
		switch {
		case !apply:
			if sug.State == "open" {
				sug.State = "dismissed"
			}
		case sug.State != "applied":
			changes, err := r.apply(ctx, run, *sug)
			if err != nil {
				failed = errors.Join(failed, err)
				continue
			}
			sug.State, sug.ChangeIDs = "applied", changes
		}
		done++
	}
	if done == 0 && failed != nil {
		return run, failed
	}
	if err := r.store.SaveResearchSuggestions(ctx, runID, run.Suggestions); err != nil {
		return run, err
	}
	return r.store.GetResearchRun(ctx, runID)
}

// apply makes one suggestion happen with the same functions the interface uses, and returns the history entries.
func (r *LinkRunner) apply(ctx context.Context, run domain.ResearchRun, sug domain.ResearchSuggestion) ([]string, error) {
	say := wordsFor(run.Locale)
	switch sug.Kind {
	case "tags":
		var tags []domain.AssetTag
		for _, raw := range stringsIn(sug.Payload["tags"]) {
			t, err := domain.ParseTag(raw)
			if err != nil {
				return nil, err
			}
			tags = append(tags, t)
		}
		return r.mutate(ctx, say, store.BatchMutationSpec{Actor: "user", Summary: sug.Title, AssetIDs: sug.AssetIDs, AddTags: tags})
	case "folder":
		folder, err := r.folderFor(ctx, sug.Payload)
		if err != nil {
			return nil, err
		}
		return r.mutate(ctx, say, store.BatchMutationSpec{Actor: "user", Summary: sug.Title, AssetIDs: sug.AssetIDs, AddCollectionID: folder})
	case "note":
		return r.saveNote(ctx, run, say)
	case "save_page":
		return r.saveFollowed(ctx, run, sug, say)
	case "watch":
		return nil, r.watchPage(ctx, run, sug, say)
	}
	return nil, domain.NewError(domain.ErrInvalidArgument, "unknown kind of suggestion")
}

func stringsIn(v any) []string {
	switch v := v.(type) {
	case []string:
		return v
	case []any:
		var out []string
		for _, item := range v {
			if s, ok := item.(string); ok {
				out = append(out, s)
			}
		}
		return out
	}
	return nil
}

func textIn(payload map[string]any, key string) string {
	s, _ := payload[key].(string)
	return s
}

// mutate changes cards, keeps the index in step and says so.
func (r *LinkRunner) mutate(ctx context.Context, say words, spec store.BatchMutationSpec) ([]string, error) {
	res, err := r.store.BatchMutateAssets(ctx, spec)
	if err != nil {
		return nil, err
	}
	if len(res.UpdatedIDs) == 0 {
		return nil, say.problem(domain.ErrNotFound, "保存的链接已经不在素材库里了", "the saved links are no longer in the library")
	}
	if idx := r.cfg.Index; idx != nil {
		for _, id := range res.UpdatedIDs {
			idx.SyncAssetFromStore(ctx, r.store, id)
		}
		if spec.AddCollectionID != "" {
			idx.SyncCollections(ctx, r.store)
		}
	}
	r.announce(domain.EventCreatorChange, map[string]any{"change_id": res.ChangeID})
	return []string{res.ChangeID}, nil
}

func (r *LinkRunner) announce(kind domain.EventType, payload any) {
	if r.cfg.Hub != nil {
		_, _ = r.cfg.Hub.Publish(context.Background(), kind, payload)
	}
}

// folderFor is the folder a suggestion names, made when there is none of that name.
func (r *LinkRunner) folderFor(ctx context.Context, payload map[string]any) (string, error) {
	if id := textIn(payload, "collection_id"); id != "" {
		col, err := r.store.GetCollection(ctx, id)
		return col.ID, err
	}
	name := textIn(payload, "name")
	all, err := r.store.ListCollections(ctx, domain.CollectionFolder)
	if err != nil {
		return "", err
	}
	for _, c := range all {
		if c.Kind == domain.CollectionFolder && strings.EqualFold(c.Name, name) {
			return c.ID, nil
		}
	}
	col, err := r.store.CreateCollection(ctx, domain.Collection{Kind: domain.CollectionFolder, Name: name})
	if err != nil {
		return "", err
	}
	r.announce(domain.EventVaultCollection, map[string]string{"op": "created", "id": col.ID})
	return col.ID, nil
}

// created records new cards so that undo removes them again.
func (r *LinkRunner) created(ctx context.Context, summary string, id string) ([]string, error) {
	change, err := r.store.RecordCreatedAssets(ctx, "user", summary, []string{id})
	if err != nil || change == "" {
		return nil, err
	}
	r.announce(domain.EventCreatorChange, map[string]any{"change_id": change})
	return []string{change}, nil
}

func (r *LinkRunner) saveNote(ctx context.Context, run domain.ResearchRun, say words) ([]string, error) {
	report := run.Report
	if report.Markdown == "" {
		return nil, say.problem(domain.ErrPreconditionRequired, "这次调研没有报告", "this run has no report")
	}
	source := domain.SourceAIChat
	if report.By == "weft" {
		source = domain.SourceWeb
	}
	asset, existed, err := r.cfg.Vault.IngestAsset(ctx, kernel.IngestAssetInput{
		FilenameHint: "research.md", Title: report.Headline, Summary: report.Headline, Reader: strings.NewReader(report.Markdown),
		Excerpt: clipRunes(webpage.PlainText(report.Markdown), 320), Language: "markdown", Stage: domain.StageSpark,
		SourceType: source, SourceLabel: "research", Rights: domain.RightsUserPrivate, Sensitivity: domain.SensitivityNormal,
	})
	if err != nil || existed {
		return nil, err
	}
	return r.created(ctx, say.noteSuggestion(), asset.ID)
}

func (r *LinkRunner) saveFollowed(ctx context.Context, run domain.ResearchRun, sug domain.ResearchSuggestion, say words) ([]string, error) {
	address := textIn(sug.Payload, "url")
	r.mu.Lock()
	memory := r.kept[run.ID]
	r.mu.Unlock()
	var page webpage.Page
	ok := false
	if memory != nil {
		page, ok = memory.page(address)
	}
	if !ok {
		var err error
		if page, err = r.reader.Read(ctx, address, webpage.ReadOptions{Followed: true}); err != nil {
			return nil, err
		}
	}
	res, err := r.capture.SavePage(capture.WithLocale(ctx, run.Locale), page, apitypes.CaptureURLRequest{})
	if err != nil || res.Deduplicated {
		return nil, err
	}
	return r.created(ctx, sug.Title, res.Asset.ID)
}

// watchPage looks at a page every week, unless a watch on it exists.
func (r *LinkRunner) watchPage(ctx context.Context, run domain.ResearchRun, sug domain.ResearchSuggestion, say words) error {
	address := textIn(sug.Payload, "url")
	if address == "" || len(sug.AssetIDs) == 0 {
		return say.problem(domain.ErrInvalidArgument, "没有可以跟踪的页面", "nothing to watch")
	}
	urls := stringsIn(sug.Payload["urls"])
	if len(urls) == 0 {
		urls = []string{address}
	}
	watches, err := r.store.ListResearchWatches(ctx, store.ResearchWatchFilter{TargetKind: domain.ResearchTargetAsset, TargetID: sug.AssetIDs[0]})
	if err != nil {
		return err
	}
	for _, w := range watches {
		if slices.Contains(w.URLs, address) {
			return nil
		}
	}
	_, err = r.store.CreateResearchWatch(ctx, domain.ResearchWatch{TargetKind: domain.ResearchTargetAsset, TargetID: sug.AssetIDs[0],
		Name: textIn(sug.Payload, "name"), URLs: urls, Prompt: say.watchPrompt(), Schedule: domain.ResearchScheduleWeekly,
		AgentID: run.AgentID, Enabled: true})
	return err
}

// fileUnder puts the tags and the folder the person typed on a card that was there already.
func (r *LinkRunner) fileUnder(ctx context.Context, say words, ids, tags []string, folder string) error {
	if len(tags) == 0 && folder == "" {
		return nil
	}
	var parsed []domain.AssetTag
	for _, raw := range tags {
		t, err := domain.ParseTag(raw)
		if err != nil {
			return err
		}
		parsed = append(parsed, t)
	}
	_, err := r.mutate(ctx, say, store.BatchMutationSpec{Actor: "user", AssetIDs: ids, AddTags: parsed, AddCollectionID: folder})
	return err
}
