package capture

import (
	"context"
	"net/url"
	"regexp"
	"strings"
	"time"
	"unicode"

	"golang.org/x/net/idna"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/webpage"
	"github.com/yeisme/weft/pkg/apitypes"
)

// A card without its picture is still a saved card, so the picture does not get long.
const coverTimeout = 8 * time.Second

// SavePage stores a page that has already been read as a card in the library, with its cover. A page that could not be read
// is stored as a bookmark: its address, its host, and why there is no text. An address that is saved already is not saved
// again: the result is that asset, with Deduplicated set.
func (s *Service) SavePage(ctx context.Context, p webpage.Page, req apitypes.CaptureURLRequest) (URLResult, error) {
	if p.URL == "" {
		return URLResult{}, domain.NewError(domain.ErrInvalidArgument, "page URL is required")
	}
	tags, err := parseTagsList(req.Tags)
	if err != nil {
		return URLResult{}, err
	}
	in, autoTags, remark := card(p, req, chinese(ctx, req.Note, req.Title))
	in.Tags = mergeParsedTags(tags, autoTags)
	asset, dup, err := s.saveOnce(ctx, in)
	if err != nil {
		return URLResult{}, err
	}
	if dup {
		full, filled := s.fill(ctx, asset, p, in)
		if !filled {
			return URLResult{Asset: asset, Deduplicated: true, Fetched: p.OK()}, nil
		}
		asset = full
	}
	if p.CoverURL != "" && s.giveCover(ctx, asset.ID, p) {
		if fresh, err := s.vault.GetAsset(ctx, asset.ID); err == nil {
			asset = fresh
		}
	}
	return URLResult{Asset: asset, Deduplicated: dup, Fetched: p.OK(), FetchNote: remark, AutoTags: autoTags}, nil
}

const onlyLinkZH, onlyLinkEN = "，只保存了链接。", ", so only the link was saved."

// fill puts the text of a page into the card of its address, when the card holds nothing else because the page could not be
// read at first. A title the person gave stays.
func (s *Service) fill(ctx context.Context, asset domain.Asset, p webpage.Page, in kernel.IngestAssetInput) (domain.Asset, bool) {
	if !p.OK() || asset.SourceType != domain.SourceWeb || !strings.HasSuffix(asset.Excerpt, onlyLinkZH) && !strings.HasSuffix(asset.Excerpt, onlyLinkEN) {
		return asset, false
	}
	if u, err := url.Parse(asset.SourceURL); err != nil || strings.TrimSuffix(asset.Title, "/") != addressTitle(asset.SourceLabel, u) {
		in.Title = asset.Title
	}
	full, err := s.vault.ReplaceFile(ctx, asset.ID, in)
	if err != nil {
		return asset, false
	}
	return full, true
}

// Fill does the same after CaptureRefresh, and says whether the card was such a one.
func (s *Service) Fill(ctx context.Context, asset domain.Asset, r URLRefreshResult) (domain.Asset, bool) {
	in, _, _ := card(r.page, apitypes.CaptureURLRequest{Note: asset.Note}, chinese(ctx, asset.Note, asset.Title))
	return s.fill(ctx, asset, r.page, in)
}

// addressTitle names a page nothing else is known about.
func addressTitle(host string, u *url.URL) string {
	title := []rune(host + strings.TrimSuffix(u.Path, "/"))
	return string(title[:min(len(title), 80)])
}

// card is what a page looks like in the library. remark tells the person how much of the page is not in it.
func card(p webpage.Page, req apitypes.CaptureURLRequest, zh bool) (in kernel.IngestAssetInput, autoTags []string, remark string) {
	host := p.Host
	u, err := url.Parse(p.URL)
	if err != nil {
		u = &url.URL{}
	}
	if host == "" {
		host = strings.TrimPrefix(strings.ToLower(u.Hostname()), "www.")
	}
	title := strings.TrimSpace(req.Title)
	if title == "" && p.Title != p.Host && p.Notice != webpage.NoticeLogin { // a sign-in form's name is not the page's
		title = strings.TrimSpace(p.Title)
	}
	if title == "" {
		title = addressTitle(host, u)
	}
	body := ""
	if p.OK() {
		body = withoutTitle(p.Text, title)
	}
	remark = remarkOn(p, zh)

	parts := []string{"# " + title, "Source: " + p.URL, byline(p, zh), quoted(req.Note)}
	switch {
	case body != "":
		parts = append(parts, body)
	case strings.TrimSpace(req.Excerpt) != "":
		parts = append(parts, strings.TrimSpace(req.Excerpt))
	default:
		parts = append(parts, strings.TrimSpace(p.Description))
	}
	var kept []string
	for _, part := range append(parts, remark) {
		if part != "" {
			kept = append(kept, part)
		}
	}
	content := redact(strings.Join(kept, "\n\n"))

	words := webpage.PlainText(body)
	summary := strings.TrimSpace(p.Description)
	if summary == "" && words != "" {
		summary = SummarizeLocal(title, words)
	}
	excerpt := strings.TrimSpace(req.Excerpt)
	switch {
	case excerpt != "":
	case !p.OK():
		excerpt = remark
	default:
		excerpt = makeExcerpt(words, maxThoughtRunes)
	}
	if tag := siteTagForHost(host); tag != "" {
		autoTags = append(autoTags, tag)
	}
	if req.AutoTag {
		autoTags = append(autoTags, SuggestTagsLocal(title, words, "markdown", p.URL, nil)...)
	}
	return kernel.IngestAssetInput{
		FilenameHint: "clip.md", Reader: strings.NewReader(content), Title: withoutSecrets(title), Note: strings.TrimSpace(req.Note),
		Summary: redact(summary), Excerpt: redact(excerpt), Language: "markdown", Stage: defaultStage(req.Stage),
		SourceType: domain.SourceWeb, SourceURL: p.URL, SourceLabel: host, Rights: domain.RightsUserPrivate,
		Sensitivity: domain.SensitivityNormal, CollectionID: strings.TrimSpace(req.CollectionID),
	}, dedupeStrings(autoTags), remark
}

// saveOnce stores a card unless its address has one. Two saves do not run side by side, so one address cannot slip in twice.
func (s *Service) saveOnce(ctx context.Context, in kernel.IngestAssetInput) (domain.Asset, bool, error) {
	s.saving.Lock()
	defer s.saving.Unlock()
	if asset, found, err := s.Saved(ctx, in.SourceURL); found || err != nil {
		return asset, found, err
	}
	// The store says it had the content already also when a deleted card is saved again. That is a new card: only one
	// with another address was here before.
	asset, had, err := s.vault.IngestAsset(ctx, in)
	return asset, had && asset.SourceURL != in.SourceURL, err
}

// Saved finds the card of an address, comparing in the form webpage.Key gives. Only rows that name the host are read.
func (s *Service) Saved(ctx context.Context, address string) (domain.Asset, bool, error) {
	u, err := url.Parse(address)
	if err != nil || u.Hostname() == "" {
		return domain.Asset{}, false, nil
	}
	host := u.Hostname()
	written, err := idna.ToUnicode(host) // older cards may hold the address as it was typed
	if err != nil {
		written = host
	}
	rows, err := s.vault.Store().DB().QueryContext(ctx, `SELECT id,source_url FROM assets
 WHERE deleted_at IS NULL AND (source_url LIKE ? ESCAPE '\' OR source_url LIKE ? ESCAPE '\') ORDER BY created_at,id`,
		containing(host), containing(written))
	if err != nil {
		return domain.Asset{}, false, err
	}
	defer rows.Close()
	key, id := webpage.Key(address), ""
	for id == "" && rows.Next() {
		var candidate, source string
		if err := rows.Scan(&candidate, &source); err != nil {
			return domain.Asset{}, false, err
		}
		if webpage.Key(source) == key {
			id = candidate
		}
	}
	if err := rows.Err(); err != nil || id == "" {
		return domain.Asset{}, false, err
	}
	rows.Close()
	asset, err := s.vault.GetAsset(ctx, id)
	return asset, err == nil, err
}

func containing(s string) string {
	return "%" + strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(s) + "%"
}

// giveCover puts the page's picture on the card and says whether there is one now. Nothing here is an error to report.
func (s *Service) giveCover(ctx context.Context, id string, p webpage.Page) bool {
	ctx, cancel := context.WithTimeout(ctx, coverTimeout)
	defer cancel()
	img, err := s.reader.Cover(ctx, p)
	if err != nil || img == nil {
		return false
	}
	return s.vault.SetCover(ctx, id, img) == nil
}

// RefreshCover gives a saved page that has no picture the one its page has now, and says whether it did.
func (s *Service) RefreshCover(ctx context.Context, asset domain.Asset, r URLRefreshResult) bool {
	if asset.SourceType != domain.SourceWeb || asset.Blob == nil || asset.Blob.Preview == domain.PreviewReady || r.page.CoverURL == "" {
		return false
	}
	return s.giveCover(ctx, asset.ID, r.page)
}

type localeKey struct{}

// WithLocale says which language the words Weft adds are in: the notes of CaptureURL, SavePage and CaptureRefresh.
func WithLocale(ctx context.Context, locale string) context.Context {
	return context.WithValue(ctx, localeKey{}, locale)
}

// chinese picks that language: the caller's, else that of the person's own words, else Chinese, as Studio starts.
func chinese(ctx context.Context, words ...string) bool {
	if locale, _ := ctx.Value(localeKey{}).(string); locale != "" {
		return strings.HasPrefix(strings.ToLower(locale), "zh")
	}
	for _, s := range words {
		if strings.ContainsFunc(s, unicode.IsLetter) {
			return strings.ContainsFunc(s, func(r rune) bool { return unicode.Is(unicode.Han, r) })
		}
	}
	return true
}

func pick(zh bool, chineseWords, englishWords string) string {
	if zh {
		return chineseWords
	}
	return englishWords
}

// reason says why there is no text, in the person's language.
func reason(notice string, zh bool) string {
	chineseWords, englishWords := webpage.Why(notice)
	return pick(zh, chineseWords, englishWords)
}

// remarkOn says what is missing from a saved page. It is empty when all of it is there.
func remarkOn(p webpage.Page, zh bool) string {
	switch {
	case !p.OK():
		return reason(p.Notice, zh) + pick(zh, onlyLinkZH, onlyLinkEN)
	case p.Notice == webpage.NoticeScript:
		return pick(zh, "这个网页有一部分内容要靠脚本加载，这里可能不完整。", "Part of this page is loaded by scripts, so this may not be all of it.")
	case p.Truncated:
		return pick(zh, "网页很长，这里只保存了前面的部分。", "This page is long, so only its beginning was saved.")
	}
	return ""
}

func byline(p webpage.Page, zh bool) string {
	var parts []string
	if p.Author != "" {
		parts = append(parts, pick(zh, "作者：", "By ")+p.Author)
	}
	if !p.Published.IsZero() {
		parts = append(parts, pick(zh, "发布于 ", "Published ")+p.Published.Format("2006-01-02"))
	}
	return strings.Join(parts, " · ")
}

func quoted(note string) string {
	note = strings.TrimSpace(note)
	if note == "" {
		return ""
	}
	return "> " + strings.ReplaceAll(note, "\n", "\n> ")
}

// withoutTitle drops the heading that only repeats the title, which the card has at its top already.
func withoutTitle(text, title string) string {
	lines := strings.Split(text, "\n")
	for i, line := range lines {
		if heading, ok := strings.CutPrefix(line, "# "); ok && strings.EqualFold(strings.TrimSpace(heading), title) {
			rest := append(lines[:i:i], lines[i+1:]...)
			return strings.TrimSpace(strings.ReplaceAll(strings.Join(rest, "\n"), "\n\n\n", "\n\n"))
		}
	}
	return text
}

// Web addresses and code: their paths belong to the page, not to this computer.
var pagePaths = regexp.MustCompile("(?s)```.*?```|`[^`\n]+`|https?://[^\\s<>()\"'`]+")

// Redact takes secrets and local paths out of the text of a page, as for everything captured. In addresses and code only
// secrets are taken out, because replacing their paths would break links and commands.
func Redact(s string) string { return redact(s) }

func redact(s string) string {
	var b strings.Builder
	last := 0
	for _, at := range pagePaths.FindAllStringIndex(s, -1) {
		b.WriteString(domain.RedactSensitiveText(s[last:at[0]]))
		b.WriteString(withoutSecrets(s[at[0]:at[1]]))
		last = at[1]
	}
	b.WriteString(domain.RedactSensitiveText(s[last:]))
	return b.String()
}

// withoutSecrets redacts only when there is a secret, and otherwise leaves the words as they are.
func withoutSecrets(s string) string {
	if clean := domain.RedactSensitiveText(s); strings.Contains(clean, "[REDACTED_SECRET]") {
		return clean
	}
	return s
}
