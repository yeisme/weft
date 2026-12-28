// Package capture implements Weft's 3-Source AI Capture pipelines:
// 1. Local multimodal files & code snippets
// 2. SSRF-guarded Web & Social URL clipper with graceful offline fallback
// 3. AI Chat / CLI / Agent prompt & thought capture with secret/path redaction
package capture

import (
	"context"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"sort"
	"strings"
	"sync"
	"unicode"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/internal/webpage"
	"github.com/yeisme/weft/pkg/apitypes"
)

const (
	maxSnippetBytes = 16 << 20
	maxThoughtRunes = 320
)

type Service struct {
	vault  *ingest.Service
	reader webpage.Reader
	saving sync.Mutex // one address is looked up and stored at a time
}

func NewService(vault *ingest.Service) *Service {
	return NewServiceWithReader(vault, webpage.New(webpage.Options{}))
}

// NewServiceWithClient reads pages through the given client. Without a transport of its own it reaches public addresses only.
func NewServiceWithClient(vault *ingest.Service, cli *http.Client) *Service {
	return NewServiceWithReader(vault, webpage.New(webpage.Options{Client: cli}))
}

// NewServiceWithReader shares a reader, and with it the pace of its requests, with whoever else reads pages.
func NewServiceWithReader(vault *ingest.Service, reader webpage.Reader) *Service {
	return &Service{vault: vault, reader: reader}
}

// Reader is what pages are captured with, for whoever else reads pages to share its pace and its robots.txt memory.
func (s *Service) Reader() webpage.Reader { return s.reader }

// IsPublicIP says whether Weft may connect to this address.
func IsPublicIP(ip net.IP) bool { return webpage.PublicIP(ip) }

// ValidatePublicURL checks an address the way the reader does and gives it back without the parameters that only count
// visitors.
func ValidatePublicURL(raw string) (*url.URL, error) {
	address, err := webpage.Normalize(raw)
	if err != nil {
		return nil, err
	}
	u, err := url.Parse(address)
	if err != nil {
		return nil, domain.NewError(domain.ErrInvalidArgument, "invalid URL")
	}
	if given, err := url.Parse(strings.TrimSpace(raw)); err == nil && given.Path == "" {
		u.Path = "" // a site's address without a slash stays without one
	}
	return u, nil
}

type SnippetResult struct {
	Asset        domain.Asset
	Deduplicated bool
	AutoTags     []string
}

func (s *Service) CaptureSnippet(ctx context.Context, req apitypes.CaptureSnippetRequest) (SnippetResult, error) {
	content := strings.TrimSpace(req.Content)
	if content == "" {
		return SnippetResult{}, domain.NewError(domain.ErrInvalidArgument, "snippet content is required")
	}
	if len(content) > maxSnippetBytes {
		return SnippetResult{}, domain.NewError(domain.ErrPayloadTooLarge, "snippet exceeds maximum size")
	}
	lang := strings.ToLower(strings.TrimSpace(req.Language))
	ext := extForLanguage(lang, req.MIME)
	title := strings.TrimSpace(req.Title)
	if title == "" {
		title = firstLineTitle(content, "Code Snippet")
	}
	if lang == "" && ext == "md" {
		lang = "markdown"
	}
	tags, err := parseTagsList(req.Tags)
	if err != nil {
		return SnippetResult{}, err
	}
	autoTags := []string{}
	if req.AutoTag {
		autoTags = SuggestTagsLocal(title, content, lang, "", nil)
		tags = mergeParsedTags(tags, autoTags)
	}
	if lang != "" && lang != "text" {
		tags = mergeParsedTags(tags, []string{"lang:" + lang})
	}
	stage := defaultStage(req.Stage)
	asset, dup, err := s.vault.IngestAsset(ctx, kernel.IngestAssetInput{
		FilenameHint: "snippet." + ext, Reader: strings.NewReader(content), Title: title, Note: strings.TrimSpace(req.Note),
		Excerpt: makeExcerpt(content, maxThoughtRunes), Language: lang, Stage: stage, SourceType: domain.SourceLocal,
		SourceLabel: "snippet", Rights: domain.RightsUserPrivate, Sensitivity: domain.SensitivityNormal, Tags: tags, CollectionID: strings.TrimSpace(req.CollectionID),
	})
	return SnippetResult{Asset: asset, Deduplicated: dup, AutoTags: autoTags}, err
}

// URLRefreshResult contains metadata fetched from an asset's source URL.
type URLRefreshResult struct {
	Title, Summary, Excerpt string
	AutoTags                []string
	Fetched                 bool
	FetchNote               string
	BodyMarkdown            string
	page                    webpage.Page
}

// CaptureRefresh re-fetches a web asset source and extracts local metadata. When the page cannot be read, nothing about
// the asset is to change, and FetchNote says why.
func (s *Service) CaptureRefresh(ctx context.Context, sourceURL, currentTitle string) (URLRefreshResult, error) {
	p, err := s.reader.Read(ctx, sourceURL, webpage.ReadOptions{})
	if err != nil {
		return URLRefreshResult{}, err
	}
	if p.Forbidden {
		return URLRefreshResult{}, errForbiddenTarget()
	}
	if !p.OK() {
		zh := chinese(ctx, currentTitle)
		return URLRefreshResult{FetchNote: reason(p.Notice, zh) + pick(zh, "，原来的内容没有改动。", ", so nothing was changed.")}, nil
	}
	title := p.Title
	if current := strings.TrimSpace(currentTitle); title == "" || title == p.Host && current != "" {
		title = current
	}
	words := webpage.PlainText(p.Text)
	summary := strings.TrimSpace(p.Description)
	if summary == "" {
		summary = SummarizeLocal(title, words)
	}
	excerpt := makeExcerpt(words, maxThoughtRunes)
	if excerpt == "" {
		excerpt = makeExcerpt(summary, maxThoughtRunes)
	}
	r := URLRefreshResult{
		Title: withoutSecrets(title), Summary: redact(summary), Excerpt: redact(excerpt), BodyMarkdown: redact(p.Text), Fetched: true, page: p,
	}
	if tag := siteTagForHost(p.Host); tag != "" {
		r.AutoTags = append(r.AutoTags, tag)
	}
	// No guessed tags: reading a page again must not put the tags in disorder that its owner gave it.
	return r, nil
}

type URLResult struct {
	Asset        domain.Asset
	Deduplicated bool
	Fetched      bool
	FetchNote    string
	AutoTags     []string
}

// CaptureURL reads a page and saves it as a card. A page that cannot be read is saved as a bookmark; an address that points
// inside a computer or a private network is an error.
func (s *Service) CaptureURL(ctx context.Context, req apitypes.CaptureURLRequest) (URLResult, error) {
	p, err := s.reader.Read(ctx, req.URL, webpage.ReadOptions{Snapshot: strings.TrimSpace(req.HTMLSnapshot)})
	if err != nil {
		return URLResult{}, err
	}
	if p.Forbidden {
		return URLResult{}, errForbiddenTarget()
	}
	return s.SavePage(ctx, p, req)
}

func errForbiddenTarget() error {
	return domain.NewError(domain.ErrForbiddenOrigin, "blocked private or loopback network target")
}

type ThoughtResult struct {
	Asset        domain.Asset
	Deduplicated bool
	AutoTags     []string
	Summary      string
}

func (s *Service) CaptureThought(ctx context.Context, req apitypes.CaptureThoughtRequest) (ThoughtResult, error) {
	if strings.TrimSpace(req.Content) == "" {
		return ThoughtResult{}, domain.NewError(domain.ErrInvalidArgument, "thought content is required")
	}
	content := domain.RedactSensitiveText(strings.TrimSpace(req.Content))
	title := domain.RedactSensitiveText(strings.TrimSpace(req.Title))
	if title == "" {
		title = firstLineTitle(content, "AI Thought")
	}
	srcType := domain.SourceType(strings.TrimSpace(req.SourceType))
	if srcType == "" || !srcType.Valid() {
		srcType = domain.SourceAIChat
	}
	kind := strings.ToLower(strings.TrimSpace(req.Kind))
	if kind == "" {
		kind = "thought"
	}
	tags, err := parseTagsList(req.Tags)
	if err != nil {
		return ThoughtResult{}, err
	}
	autoTags := []string{"source:" + string(srcType), "kind:" + kind}
	if m := sanitizeTagPart(req.Model); m != "" {
		autoTags = append(autoTags, "model:"+m)
	}
	if tl := sanitizeTagPart(req.ToolName); tl != "" {
		autoTags = append(autoTags, "tool:"+tl)
	}
	autoTags = append(autoTags, extractHashtagsAndFences(content)...)
	if req.AutoTag {
		autoTags = append(autoTags, SuggestTagsLocal(title, content, "markdown", "", nil)...)
	}
	autoTags = dedupeStrings(autoTags)
	tags = mergeParsedTags(tags, autoTags)
	summary := ""
	if req.AutoSummarize || len([]rune(content)) > 160 {
		summary = SummarizeLocal(title, content)
	}
	srcLabel := string(srcType)
	if req.ToolName != "" {
		srcLabel = req.ToolName
	}
	asset, dup, err := s.vault.IngestAsset(ctx, kernel.IngestAssetInput{
		FilenameHint: kind + ".md", Reader: strings.NewReader(content), Title: title, Summary: summary,
		Excerpt: makeExcerpt(content, maxThoughtRunes), Language: "markdown", Stage: defaultStage(req.Stage),
		SourceType: srcType, SourceLabel: srcLabel, Rights: domain.RightsUserPrivate, Sensitivity: domain.SensitivityNormal,
		Tags: tags, CollectionID: strings.TrimSpace(req.CollectionID),
	})
	return ThoughtResult{Asset: asset, Deduplicated: dup, AutoTags: autoTags, Summary: summary}, err
}

var (
	hashtagRe   = regexp.MustCompile(`(?:^|\s)#([\p{L}\p{N}][\p{L}\p{N}_-]{1,31})`)
	codeFenceRe = regexp.MustCompile("(?m)^```([a-zA-Z0-9+#.-]{1,16})")
	stopWords   = map[string]bool{
		"the": true, "and": true, "for": true, "with": true, "that": true, "this": true, "from": true,
		"your": true, "into": true, "about": true, "http": true, "https": true, "www": true, "com": true,
		"org": true, "note": true, "source": true, "untitled": true, "spark": true, "captured": true,
		"file": true, "page": true, "have": true, "will": true,
	}
	langToExt = map[string]string{
		"go": "go", "typescript": "ts", "ts": "ts", "tsx": "tsx", "javascript": "js", "js": "js",
		"python": "py", "py": "py", "rust": "rs", "rs": "rs", "css": "css", "sql": "sql",
		"shell": "sh", "sh": "sh", "bash": "sh", "yaml": "yaml", "yml": "yaml", "toml": "toml",
		"json": "json", "html": "html", "markdown": "md", "md": "md",
	}
)

func SuggestTagsLocal(title, body, language, sourceURL string, blob *domain.BlobMeta) []string {
	var out []string
	if language != "" && language != "text" {
		out = append(out, "lang:"+strings.ToLower(language))
	}
	if u, err := url.Parse(sourceURL); err == nil && sourceURL != "" {
		if st := siteTagForHost(strings.ToLower(strings.TrimPrefix(u.Hostname(), "www."))); st != "" {
			out = append(out, st)
		}
	}
	if blob != nil {
		if blob.MediaKind != "" && blob.MediaKind != "document" {
			out = append(out, blob.MediaKind)
		}
		if blob.Width > 0 && blob.Height > 0 {
			if r := float64(blob.Width) / float64(blob.Height); r >= 1.55 {
				out = append(out, "wide")
			} else if r <= 0.85 {
				out = append(out, "portrait")
			}
		}
	}
	out = append(out, extractHashtagsAndFences(title+" "+body)...)
	freq := make(map[string]int)
	for _, tok := range tokenizeKeywords(title + " " + title + " " + makeExcerpt(body, 400)) {
		if !stopWords[tok] {
			freq[tok]++
		}
	}
	type kv struct {
		w string
		n int
	}
	var ranked []kv
	for w, n := range freq {
		ranked = append(ranked, kv{w, n})
	}
	sort.Slice(ranked, func(i, j int) bool {
		if ranked[i].n != ranked[j].n {
			return ranked[i].n > ranked[j].n
		}
		return ranked[i].w < ranked[j].w
	})
	for i := 0; i < min(4, len(ranked)); i++ {
		if t, err := domain.ParseTag(ranked[i].w); err == nil {
			out = append(out, t.Key())
		}
	}
	out = dedupeStrings(out)
	if len(out) > 6 {
		return out[:6]
	}
	return out
}

func SummarizeLocal(title, body string) string {
	clean := strings.TrimSpace(strings.ReplaceAll(body, "\r\n", "\n"))
	if clean == "" {
		return strings.TrimSpace(title)
	}
	var kept []string
	for _, ln := range strings.Split(clean, "\n") {
		ln = strings.TrimSpace(strings.TrimLeft(ln, "#>-* "))
		if ln != "" && !strings.HasPrefix(ln, "Source:") && !strings.HasPrefix(ln, "```") {
			kept = append(kept, ln)
			if len(kept) >= 2 {
				break
			}
		}
	}
	if len(kept) == 0 {
		return makeExcerpt(clean, 180)
	}
	return makeExcerpt(strings.Join(kept, " — "), 220)
}

func siteTagForHost(host string) string {
	switch {
	case strings.Contains(host, "github.com"):
		return "site:github"
	case host == "x.com" || strings.Contains(host, "twitter.com"):
		return "site:x"
	case strings.Contains(host, "figma.com"):
		return "site:figma"
	case strings.Contains(host, "youtube.com") || host == "youtu.be":
		return "site:youtube"
	case strings.Contains(host, "sooty.app"):
		return "site:sooty"
	default:
		if clean := sanitizeTagPart(strings.Split(host, ".")[0]); clean != "" {
			return "site:" + clean
		}
		return ""
	}
}

func extractHashtagsAndFences(text string) []string {
	var out []string
	for _, m := range hashtagRe.FindAllStringSubmatch(text, 8) {
		if t, err := domain.ParseTag(m[1]); err == nil {
			out = append(out, t.Key())
		}
	}
	for _, m := range codeFenceRe.FindAllStringSubmatch(text, 4) {
		if lang := sanitizeTagPart(m[1]); lang != "" {
			out = append(out, "lang:"+lang)
		}
	}
	return out
}

func tokenizeKeywords(s string) []string {
	var out []string
	var cur []rune
	flush := func() {
		if len(cur) >= 3 && len(cur) <= 24 {
			out = append(out, strings.ToLower(string(cur)))
		}
		cur = cur[:0]
	}
	for _, r := range s {
		if unicode.IsLetter(r) || unicode.IsDigit(r) || r == '-' {
			cur = append(cur, r)
		} else {
			flush()
		}
	}
	flush()
	return out
}

func sanitizeTagPart(raw string) string {
	var b strings.Builder
	for _, r := range strings.ToLower(strings.TrimSpace(raw)) {
		if unicode.IsLetter(r) || unicode.IsDigit(r) || r == '-' || r == '_' || r == '.' {
			b.WriteRune(r)
		}
	}
	return strings.Trim(b.String(), "-_.")
}

func defaultStage(raw string) domain.AssetStage {
	if st := domain.AssetStage(strings.TrimSpace(raw)); st != "" {
		return st
	}
	return domain.StageSpark
}

func parseTagsList(raw []string) ([]domain.AssetTag, error) {
	out := make([]domain.AssetTag, 0, len(raw))
	for _, s := range raw {
		if s = strings.TrimSpace(s); s != "" {
			t, err := domain.ParseTag(s)
			if err != nil {
				return nil, err
			}
			out = append(out, t)
		}
	}
	return out, nil
}

func mergeParsedTags(base []domain.AssetTag, extra []string) []domain.AssetTag {
	out := append([]domain.AssetTag(nil), base...)
	for _, raw := range extra {
		if t, err := domain.ParseTag(raw); err == nil {
			out = append(out, t)
		}
	}
	return out
}

func dedupeStrings(in []string) []string {
	seen, out := make(map[string]struct{}, len(in)), make([]string, 0, len(in))
	for _, s := range in {
		if s != "" {
			if _, ok := seen[s]; !ok {
				seen[s] = struct{}{}
				out = append(out, s)
			}
		}
	}
	return out
}

func extForLanguage(lang, mime string) string {
	switch strings.ToLower(mime) {
	case "text/markdown":
		return "md"
	case "text/html":
		return "html"
	case "application/json":
		return "json"
	}
	if e, ok := langToExt[lang]; ok {
		return e
	}
	return "txt"
}

func firstLineTitle(s, fallback string) string {
	for _, ln := range strings.Split(s, "\n") {
		if ln = strings.TrimSpace(strings.TrimLeft(ln, "#>-* ")); ln != "" {
			if r := []rune(ln); len(r) > 72 {
				return strings.TrimSpace(string(r[:72]))
			}
			return ln
		}
	}
	return fallback
}

func makeExcerpt(s string, maxRunes int) string {
	s = strings.TrimSpace(s)
	if r := []rune(s); len(r) > maxRunes {
		return strings.TrimSpace(string(r[:maxRunes])) + "…"
	}
	return s
}
