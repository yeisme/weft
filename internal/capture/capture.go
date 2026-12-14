// Package capture implements Weft's 3-Source AI Capture pipelines:
// 1. Local multimodal files & code snippets
// 2. SSRF-guarded Web & Social URL clipper with graceful offline fallback
// 3. AI Chat / CLI / Agent prompt & thought capture with secret/path redaction
package capture

import (
	"context"
	"fmt"
	"html"
	"io"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"sort"
	"strings"
	"time"
	"unicode"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/ssrftransport"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/pkg/apitypes"
)

const (
	maxWebBodyBytes = 2 << 20
	maxWebRedirects = 3
	webFetchTimeout = 8 * time.Second
	maxSnippetBytes = 16 << 20
	maxThoughtRunes = 320
)

type Service struct {
	vault      *ingest.Service
	httpClient *http.Client
}

func NewService(vault *ingest.Service) *Service {
	return &Service{vault: vault, httpClient: newSSRFGuardedClient()}
}

func NewServiceWithClient(vault *ingest.Service, cli *http.Client) *Service {
	if cli == nil {
		cli = newSSRFGuardedClient()
	}
	return &Service{vault: vault, httpClient: cli}
}

func newSSRFGuardedClient() *http.Client {
	return &http.Client{
		Timeout: webFetchTimeout,
		Transport: ssrftransport.New(4*time.Second, IsPublicIP, func(net.IP) error {
			return domain.NewError(domain.ErrForbiddenOrigin, "blocked private or loopback network target")
		}),
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) >= maxWebRedirects {
				return fmt.Errorf("too many redirects")
			}
			_, err := ValidatePublicURL(req.URL.String())
			return err
		},
	}
}

func IsPublicIP(ip net.IP) bool {
	if ip == nil {
		return false
	}
	if ip4 := ip.To4(); ip4 != nil {
		ip = ip4
		if ip[0] == 0 || (ip[0] == 100 && ip[1] >= 64 && ip[1] <= 127) {
			return false
		}
	}
	return !(ip.IsLoopback() || ip.IsPrivate() || ip.IsLinkLocalUnicast() || ip.IsLinkLocalMulticast() || ip.IsMulticast() || ip.IsUnspecified())
}

func ValidatePublicURL(raw string) (*url.URL, error) {
	s := strings.TrimSpace(raw)
	if s == "" || strings.ContainsAny(s, "\r\n\x00") {
		return nil, domain.NewError(domain.ErrInvalidArgument, "url is required")
	}
	u, err := url.Parse(s)
	if err != nil || u.Hostname() == "" || u.User != nil || u.Opaque != "" {
		return nil, domain.NewError(domain.ErrInvalidArgument, "invalid URL")
	}
	if sc := strings.ToLower(u.Scheme); sc != "http" && sc != "https" {
		return nil, domain.NewError(domain.ErrForbiddenOrigin, "only http and https URLs are allowed")
	}
	host := strings.ToLower(u.Hostname())
	if host == "localhost" || strings.HasSuffix(host, ".localhost") || strings.HasSuffix(host, ".local") || strings.HasSuffix(host, ".internal") {
		return nil, domain.NewError(domain.ErrForbiddenOrigin, "loopback and local hostnames are blocked")
	}
	if ip := net.ParseIP(host); ip != nil && !IsPublicIP(ip) {
		return nil, domain.NewError(domain.ErrForbiddenOrigin, "private and loopback IP addresses are blocked")
	}
	if u.RawQuery != "" {
		q := u.Query()
		for k := range q {
			kl := strings.ToLower(k)
			if strings.HasPrefix(kl, "utm_") || kl == "fbclid" || kl == "gclid" || kl == "mc_cid" || kl == "mc_eid" {
				q.Del(k)
			}
		}
		u.RawQuery = q.Encode()
	}
	u.Fragment = ""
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
}

// CaptureRefresh re-fetches a web asset source and extracts local metadata.
func (s *Service) CaptureRefresh(ctx context.Context, sourceURL, currentTitle string) (URLRefreshResult, error) {
	u, err := ValidatePublicURL(sourceURL)
	if err != nil {
		return URLRefreshResult{}, err
	}
	r := URLRefreshResult{}
	raw, err := s.fetchPublicHTML(ctx, u.String())
	if err != nil {
		if apiErr, ok := domain.AsAPIError(err); ok && apiErr.Code == domain.ErrForbiddenOrigin {
			return r, apiErr
		}
		r.FetchNote = "Source page unavailable"
		return r, nil
	}
	title, desc, body := extractHTMLToMarkdown(raw)
	title = strings.TrimSpace(title)
	if title == "" {
		title = strings.TrimSpace(currentTitle)
	}
	if title == "" {
		title = strings.TrimPrefix(strings.ToLower(u.Hostname()), "www.") + u.Path
	}
	summary := strings.TrimSpace(desc)
	if summary == "" {
		summary = SummarizeLocal(title, body)
	}
	excerpt := makeExcerpt(body, maxThoughtRunes)
	if excerpt == "" {
		excerpt = makeExcerpt(summary, maxThoughtRunes)
	}
	host := strings.ToLower(strings.TrimPrefix(u.Hostname(), "www."))
	r.Title, r.Summary, r.Excerpt = domain.RedactSensitiveText(title), domain.RedactSensitiveText(summary), domain.RedactSensitiveText(excerpt)
	r.BodyMarkdown = domain.RedactSensitiveText(body)
	if tag := siteTagForHost(host); tag != "" {
		r.AutoTags = append(r.AutoTags, tag)
	}
	r.AutoTags = dedupeStrings(append(r.AutoTags, SuggestTagsLocal(r.Title, r.BodyMarkdown, "markdown", u.String(), nil)...))
	r.Fetched = true
	return r, nil
}

type URLResult struct {
	Asset        domain.Asset
	Deduplicated bool
	Fetched      bool
	FetchNote    string
	AutoTags     []string
}

func (s *Service) CaptureURL(ctx context.Context, req apitypes.CaptureURLRequest) (URLResult, error) {
	u, err := ValidatePublicURL(req.URL)
	if err != nil {
		return URLResult{}, err
	}
	cleanURL, host := u.String(), strings.ToLower(strings.TrimPrefix(u.Hostname(), "www."))
	var fetched bool
	var fetchNote, pageTitle, pageDesc, bodyMD string
	if strings.TrimSpace(req.HTMLSnapshot) != "" {
		pageTitle, pageDesc, bodyMD = extractHTMLToMarkdown(req.HTMLSnapshot)
		fetched = true
	} else if rawHTML, fErr := s.fetchPublicHTML(ctx, cleanURL); fErr != nil {
		if apiErr, ok := domain.AsAPIError(fErr); ok && apiErr.Code == domain.ErrForbiddenOrigin {
			return URLResult{}, apiErr
		}
		fetchNote = "Saved as bookmark (remote page unavailable offline)"
	} else {
		pageTitle, pageDesc, bodyMD = extractHTMLToMarkdown(rawHTML)
		fetched = true
	}
	title := strings.TrimSpace(req.Title)
	if title == "" {
		title = pageTitle
	}
	if title == "" {
		title = host + u.Path
		if len(title) > 80 {
			title = title[:80]
		}
	}
	summary := strings.TrimSpace(pageDesc)
	if summary == "" && bodyMD != "" {
		summary = SummarizeLocal(title, bodyMD)
	}
	var doc strings.Builder
	doc.WriteString("# " + title + "\n\nSource: " + cleanURL + "\n\n")
	if n := strings.TrimSpace(req.Note); n != "" {
		doc.WriteString("> " + n + "\n\n")
	}
	switch {
	case bodyMD != "":
		doc.WriteString(bodyMD)
	case strings.TrimSpace(req.Excerpt) != "":
		doc.WriteString(strings.TrimSpace(req.Excerpt))
	case summary != "":
		doc.WriteString(summary)
	}
	md := domain.RedactSensitiveText(doc.String())
	tags, err := parseTagsList(req.Tags)
	if err != nil {
		return URLResult{}, err
	}
	autoTags := []string{}
	if st := siteTagForHost(host); st != "" {
		autoTags = append(autoTags, st)
	}
	if req.AutoTag {
		autoTags = append(autoTags, SuggestTagsLocal(title, md, "markdown", cleanURL, nil)...)
	}
	autoTags = dedupeStrings(autoTags)
	tags = mergeParsedTags(tags, autoTags)
	excerpt := strings.TrimSpace(req.Excerpt)
	if excerpt == "" {
		if excerpt = makeExcerpt(bodyMD, maxThoughtRunes); excerpt == "" {
			excerpt = makeExcerpt(summary, maxThoughtRunes)
		}
	}
	asset, dup, err := s.vault.IngestAsset(ctx, kernel.IngestAssetInput{
		FilenameHint: "clip.md", Reader: strings.NewReader(md), Title: title, Note: strings.TrimSpace(req.Note),
		Summary: summary, Excerpt: excerpt, Language: "markdown", Stage: defaultStage(req.Stage), SourceType: domain.SourceWeb,
		SourceURL: cleanURL, SourceLabel: host, Rights: domain.RightsUserPrivate, Sensitivity: domain.SensitivityNormal,
		Tags: tags, CollectionID: strings.TrimSpace(req.CollectionID),
	})
	return URLResult{Asset: asset, Deduplicated: dup, Fetched: fetched, FetchNote: fetchNote, AutoTags: autoTags}, err
}

func (s *Service) fetchPublicHTML(ctx context.Context, rawURL string) (string, error) {
	current := rawURL
	for hop := 0; hop <= 2; hop++ {
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, current, nil)
		if err != nil {
			return "", err
		}
		req.Header.Set("User-Agent", "WeftClipper/0.8 (+https://weft.local)")
		req.Header.Set("Accept", "text/html,application/xhtml+xml,text/plain;q=0.9")
		resp, err := s.httpClient.Do(req)
		if err != nil {
			return "", err
		}
		raw, readErr := io.ReadAll(io.LimitReader(resp.Body, maxWebBodyBytes))
		_ = resp.Body.Close()
		if resp.StatusCode < 200 || resp.StatusCode >= 300 {
			return "", fmt.Errorf("upstream status %d", resp.StatusCode)
		}
		if readErr != nil {
			return "", readErr
		}
		body := string(raw)
		if nextURL, ok := ssrftransport.MetaRefreshTarget(current, body); ok && hop < 2 {
			validated, vErr := ValidatePublicURL(nextURL)
			if vErr != nil {
				return "", vErr
			}
			current = validated.String()
			continue
		}
		return body, nil
	}
	return "", fmt.Errorf("too many meta refreshes")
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
	hashtagRe     = regexp.MustCompile(`(?:^|\s)#([\p{L}\p{N}][\p{L}\p{N}_-]{1,31})`)
	codeFenceRe   = regexp.MustCompile("(?m)^```([a-zA-Z0-9+#.-]{1,16})")
	scriptStyleRe = regexp.MustCompile(`(?is)<(script|style|noscript|svg)[^>]*>.*?</(script|style|noscript|svg)>`)
	htmlTagRe     = regexp.MustCompile(`<[^>]+>`)
	titleTagRe    = regexp.MustCompile(`(?is)<title[^>]*>(.*?)</title>`)
	metaOGRe      = regexp.MustCompile(`(?is)<meta[^>]+(?:property|name)=["'](og:title|og:description|description)["'][^>]+content=["']([^"']+)["']`)
	multiSpaceRe  = regexp.MustCompile(`[ \t]+`)
	multiNLRe     = regexp.MustCompile(`\n{3,}`)
	stopWords     = map[string]bool{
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

func extractHTMLToMarkdown(raw string) (title, desc, body string) {
	for _, m := range metaOGRe.FindAllStringSubmatch(raw, 8) {
		k, v := strings.ToLower(m[1]), strings.TrimSpace(html.UnescapeString(m[2]))
		if k == "og:title" && title == "" {
			title = v
		} else if (k == "og:description" || k == "description") && desc == "" {
			desc = v
		}
	}
	if title == "" {
		if m := titleTagRe.FindStringSubmatch(raw); len(m) > 1 {
			title = strings.TrimSpace(html.UnescapeString(m[1]))
		}
	}
	s := scriptStyleRe.ReplaceAllString(raw, " ")
	s = strings.NewReplacer("</p>", "\n\n", "</div>", "\n", "</h1>", "\n\n", "</h2>", "\n\n", "</h3>", "\n\n", "</li>", "\n", "<br>", "\n", "<br/>", "\n", "<br />", "\n").Replace(s)
	s = multiNLRe.ReplaceAllString(multiSpaceRe.ReplaceAllString(html.UnescapeString(htmlTagRe.ReplaceAllString(s, " ")), " "), "\n\n")
	if body = strings.TrimSpace(s); len(body) > 16000 {
		body = body[:16000]
	}
	return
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
