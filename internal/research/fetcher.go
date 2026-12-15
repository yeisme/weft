// Package research implements Weft's SSRF-guarded Autonomous Scheduled Research
// Daemon: safe URL fetching, HTML readability extraction, diff digest synthesis,
// automatic deduplicated Vault asset capture, and background schedule execution.
package research

import (
	"context"
	"fmt"
	"html"
	"io"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/ssrftransport"
)

const (
	MaxFetchBodyBytes = 1 << 20 // 1 MiB hard cap
	DefaultTimeout    = 12 * time.Second
	maxFetchRedirects = 3
	maxExcerptRunes   = 1400
	maxKeyLinks       = 12
)

// FetchedPage holds the extracted readable text and key metadata from one URL.
type FetchedPage struct {
	URL             string
	Title           string
	MetaDescription string
	Excerpt         string
	KeyLinks        []string
	ContentType     string
	StatusCode      int
}

// Fetcher performs SSRF-safe HTTP/HTTPS fetches with body & timeout limits.
type Fetcher struct {
	client              *http.Client
	allowPrivateForTest bool
}

// NewFetcher constructs a production SSRF-guarded URL fetcher (12s timeout, 1 MiB cap).
func NewFetcher() *Fetcher {
	cli := &http.Client{
		Timeout:   DefaultTimeout,
		Transport: ssrftransport.New(5*time.Second, IsPublicIP, func(net.IP) error { return domain.NewError(domain.ErrForbiddenOrigin, "blocked non-public IP target") }),
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) >= maxFetchRedirects {
				return domain.NewError(domain.ErrForbiddenOrigin, "too many redirects")
			}
			_, err := ValidatePublicURL(req.URL.String())
			return err
		},
	}
	return &Fetcher{client: cli}
}

// NewFetcherWithTransportForTest builds a Fetcher backed by a custom RoundTripper
// (such as an httptest.Server transport) strictly for unit tests.
func NewFetcherWithTransportForTest(rt http.RoundTripper) *Fetcher {
	return &Fetcher{
		client: &http.Client{
			Timeout:   DefaultTimeout,
			Transport: rt,
		},
		allowPrivateForTest: true,
	}
}

// IsPublicIP rejects loopback, private, link-local (including cloud metadata 169.254.169.254),
// CGNAT 100.64.0.0/10, multicast, and unspecified IP addresses.
func IsPublicIP(ip net.IP) bool {
	if ip == nil {
		return false
	}
	if ip4 := ip.To4(); ip4 != nil {
		ip = ip4
		if ip[0] == 0 || (ip[0] == 100 && ip[1] >= 64 && ip[1] <= 127) {
			return false
		}
		// Explicitly reject 169.254.0.0/16 metadata & link-local range.
		if ip[0] == 169 && ip[1] == 254 {
			return false
		}
		// Reject TEST-NET & multicast/reserved >= 224.0.0.0
		if ip[0] >= 224 {
			return false
		}
	}
	return !(ip.IsLoopback() || ip.IsPrivate() || ip.IsLinkLocalUnicast() || ip.IsLinkLocalMulticast() || ip.IsMulticast() || ip.IsUnspecified())
}

// ValidatePublicURL enforces http/https scheme and rejects local/private/metadata targets.
func ValidatePublicURL(raw string) (*url.URL, error) {
	s := strings.TrimSpace(raw)
	if s == "" || strings.ContainsAny(s, "\r\n\x00") {
		return nil, domain.NewError(domain.ErrInvalidArgument, "url is required")
	}
	u, err := url.Parse(s)
	if err != nil || u.Hostname() == "" || u.User != nil || u.Opaque != "" {
		return nil, domain.NewError(domain.ErrInvalidArgument, "invalid URL")
	}
	sc := strings.ToLower(u.Scheme)
	if sc != "http" && sc != "https" {
		return nil, domain.NewError(domain.ErrForbiddenOrigin, "only http and https URLs are allowed")
	}
	host := strings.ToLower(u.Hostname())
	if host == "localhost" || strings.HasSuffix(host, ".localhost") || strings.HasSuffix(host, ".local") || strings.HasSuffix(host, ".internal") || host == "metadata.google.internal" {
		return nil, domain.NewError(domain.ErrForbiddenOrigin, "loopback and internal hostnames are blocked")
	}
	if ip := net.ParseIP(host); ip != nil && !IsPublicIP(ip) {
		return nil, domain.NewError(domain.ErrForbiddenOrigin, "private, loopback, or metadata IP addresses are blocked")
	}
	u.Fragment = ""
	return u, nil
}

// FetchURL retrieves rawURL with SSRF checks, max 1 MiB body limit, and HTML readability extraction.
func (f *Fetcher) FetchURL(ctx context.Context, rawURL string) (FetchedPage, error) {
	if f == nil {
		f = NewFetcher()
	}
	validate := func(candidate string) (*url.URL, error) {
		if f.allowPrivateForTest {
			parsed, err := url.Parse(strings.TrimSpace(candidate))
			if err != nil || parsed.Hostname() == "" || (parsed.Scheme != "http" && parsed.Scheme != "https") {
				return nil, domain.NewError(domain.ErrForbiddenOrigin, "only http and https URLs are allowed")
			}
			return parsed, nil
		}
		return ValidatePublicURL(candidate)
	}
	parsed, err := validate(rawURL)
	if err != nil {
		return FetchedPage{}, err
	}

	var rawText, ct string
	var statusCode int
	currentURL := parsed
	for hop := 0; hop <= 2; hop++ {
		req, rErr := http.NewRequestWithContext(ctx, http.MethodGet, currentURL.String(), nil)
		if rErr != nil {
			return FetchedPage{}, rErr
		}
		req.Header.Set("User-Agent", "WeftResearchDaemon/1.3 (+local-first)")
		req.Header.Set("Accept", "text/html,application/xhtml+xml,text/plain,text/markdown;q=0.9,*/*;q=0.5")

		resp, dErr := f.client.Do(req)
		if dErr != nil {
			return FetchedPage{}, dErr
		}
		bodyBytes, readErr := io.ReadAll(io.LimitReader(resp.Body, MaxFetchBodyBytes))
		statusCode = resp.StatusCode
		ct = strings.ToLower(strings.TrimSpace(resp.Header.Get("Content-Type")))
		_ = resp.Body.Close()

		if statusCode < 200 || statusCode >= 300 {
			return FetchedPage{}, fmt.Errorf("HTTP %d", statusCode)
		}
		if readErr != nil {
			return FetchedPage{}, readErr
		}
		rawText = string(bodyBytes)
		if (strings.Contains(ct, "html") || looksLikeHTML(rawText)) && hop < 2 {
			if nextURL, ok := ssrftransport.MetaRefreshTarget(currentURL.String(), rawText); ok {
				nextParsed, vErr := validate(nextURL)
				if vErr != nil {
					return FetchedPage{}, vErr
				}
				currentURL = nextParsed
				continue
			}
		}
		break
	}
	parsed = currentURL

	page := FetchedPage{
		URL:         parsed.String(),
		ContentType: ct,
		StatusCode:  statusCode,
	}
	if strings.Contains(ct, "html") || looksLikeHTML(rawText) {
		page.Title = extractHTMLTitle(rawText)
		page.MetaDescription = extractMetaDescription(rawText)
		page.Excerpt = extractReadableHTMLText(rawText)
		page.KeyLinks = extractKeyLinks(rawText, parsed)
	} else {
		page.Title = firstHeadingOrHost(rawText, parsed)
		page.Excerpt = collapseWhitespace(rawText)
	}
	if page.Title == "" {
		page.Title = parsed.Hostname()
	}
	if page.MetaDescription != "" && !strings.Contains(page.Excerpt, page.MetaDescription) {
		if page.Excerpt != "" {
			page.Excerpt = page.MetaDescription + " — " + page.Excerpt
		} else {
			page.Excerpt = page.MetaDescription
		}
	}
	page.Excerpt = truncateRunes(domain.RedactSensitiveText(page.Excerpt), maxExcerptRunes)
	page.Title = truncateRunes(domain.RedactSensitiveText(page.Title), 180)
	return page, nil
}

var (
	reTitleTag    = regexp.MustCompile(`(?is)<title[^>]*>(.*?)</title>`)
	reMetaTag     = regexp.MustCompile(`(?is)<meta\b[^>]*>`)
	reMetaName    = regexp.MustCompile(`(?i)\b(?:name|property)\s*=\s*["']([^"']+)["']`)
	reMetaContent = regexp.MustCompile(`(?i)\bcontent\s*=\s*["']([^"']+)["']`)
	reNoiseBlocks = regexp.MustCompile(`(?is)<(?:nav|header|footer|aside|script|style|noscript|svg|iframe|head)[^>]*>.*?</(?:nav|header|footer|aside|script|style|noscript|svg|iframe|head)>`)
	reHTMLTags    = regexp.MustCompile(`(?s)<[^>]+>`)
	reAnchorHref  = regexp.MustCompile(`(?is)<a\b[^>]*\bhref\s*=\s*["']([^"'#][^"']*)["'][^>]*>`)
	reMultiSpace  = regexp.MustCompile(`\s+`)
)

func looksLikeHTML(s string) bool {
	head := strings.ToLower(s)
	if len(head) > 512 {
		head = head[:512]
	}
	return strings.Contains(head, "<html") || strings.Contains(head, "<!doctype html") || strings.Contains(head, "<head") || strings.Contains(head, "<body")
}

func extractHTMLTitle(doc string) string {
	m := reTitleTag.FindStringSubmatch(doc)
	if len(m) < 2 {
		return ""
	}
	return collapseWhitespace(html.UnescapeString(m[1]))
}

func extractMetaDescription(doc string) string {
	for _, tag := range reMetaTag.FindAllString(doc, 40) {
		nm := reMetaName.FindStringSubmatch(tag)
		if len(nm) < 2 {
			continue
		}
		key := strings.ToLower(strings.TrimSpace(nm[1]))
		if key != "description" && key != "og:description" && key != "twitter:description" {
			continue
		}
		cm := reMetaContent.FindStringSubmatch(tag)
		if len(cm) >= 2 {
			if desc := collapseWhitespace(html.UnescapeString(cm[1])); desc != "" {
				return desc
			}
		}
	}
	return ""
}

func extractReadableHTMLText(doc string) string {
	cleaned := reNoiseBlocks.ReplaceAllString(doc, " ")
	cleaned = reHTMLTags.ReplaceAllString(cleaned, " ")
	cleaned = html.UnescapeString(cleaned)
	return collapseWhitespace(cleaned)
}

func extractKeyLinks(doc string, base *url.URL) []string {
	matches := reAnchorHref.FindAllStringSubmatch(doc, 60)
	out := make([]string, 0, maxKeyLinks)
	seen := map[string]struct{}{}
	for _, m := range matches {
		if len(out) >= maxKeyLinks {
			break
		}
		raw := strings.TrimSpace(html.UnescapeString(m[1]))
		if raw == "" || strings.HasPrefix(strings.ToLower(raw), "javascript:") || strings.HasPrefix(strings.ToLower(raw), "mailto:") {
			continue
		}
		ref, err := url.Parse(raw)
		if err != nil {
			continue
		}
		resolved := base.ResolveReference(ref)
		if resolved.Scheme != "http" && resolved.Scheme != "https" {
			continue
		}
		resolved.Fragment = ""
		s := resolved.String()
		if _, ok := seen[s]; ok {
			continue
		}
		seen[s] = struct{}{}
		out = append(out, s)
	}
	return out
}

func firstHeadingOrHost(raw string, base *url.URL) string {
	for _, line := range strings.Split(raw, "\n") {
		t := strings.TrimSpace(strings.TrimLeft(line, "#"))
		if t != "" {
			return truncateRunes(t, 120)
		}
	}
	return base.Hostname()
}

func collapseWhitespace(s string) string {
	return strings.TrimSpace(reMultiSpace.ReplaceAllString(s, " "))
}

func truncateRunes(s string, maxLen int) string {
	r := []rune(strings.TrimSpace(s))
	if len(r) <= maxLen {
		return string(r)
	}
	return string(r[:maxLen]) + "…"
}
