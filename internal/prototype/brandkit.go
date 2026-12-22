package prototype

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
	"strconv"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/ssrftransport"
)

const (
	maxBrandKitHTMLBytes = 1 << 20 // 1 MiB
	brandKitFetchTimeout = 12 * time.Second
)

var (
	htmlTitleRe       = regexp.MustCompile(`(?is)<title[^>]*>(.*?)</title>`)
	metaThemeColorRe  = regexp.MustCompile(`(?is)<meta[^>]+name\s*=\s*["']theme-color["'][^>]+content\s*=\s*["']([^"']+)["']`)
	cssCustomPropRe   = regexp.MustCompile(`(--[a-zA-Z0-9_-]+)\s*:\s*([^;}{]+)`)
	cssColorPropRe    = regexp.MustCompile(`(?i)\b(background-color|background|color)\s*:\s*([^;}{]+)`)
	cssFontFamilyRe   = regexp.MustCompile(`(?i)\bfont-family\s*:\s*([^;}{]+)`)
	cssBorderRadiusRe = regexp.MustCompile(`(?i)\bborder-radius\s*:\s*([0-9]+(?:\.[0-9]+)?px)`)
	cssRGBFuncRe      = regexp.MustCompile(`(?i)rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})`)
	anyHexRe          = regexp.MustCompile(`#[0-9a-fA-F]{3,6}\b`)
)

// ExtractBrandKitFromHTML deterministically extracts CSS custom properties, palette colors,
// typography stacks, and border-radius geometry from raw HTML, calibrates WCAG >= 4.5:1
// contrast pairs, and returns a DesignSystem plus canonical yeisme.design-token.v1 snapshot.
func ExtractBrandKitFromHTML(htmlBytes []byte, sourceURL, name string) (domain.DesignSystem, domain.DesignTokenSnapshot) {
	if len(htmlBytes) > maxBrandKitHTMLBytes {
		htmlBytes = htmlBytes[:maxBrandKitHTMLBytes]
	}
	raw := string(htmlBytes)

	pageTitle := ""
	if m := htmlTitleRe.FindStringSubmatch(raw); len(m) == 2 {
		pageTitle = strings.TrimSpace(html.UnescapeString(strings.Join(strings.Fields(m[1]), " ")))
	}
	finalName := firstNonEmpty(name, pageTitle, "Extracted BrandKit")

	var themeColor string
	if m := metaThemeColorRe.FindStringSubmatch(raw); len(m) == 2 {
		themeColor = extractFirstColorHex(m[1])
	}

	// 1. Parse CSS custom properties (--var: val)
	customProps := map[string]string{}
	var swatches []string
	var bgCandidates []string
	var fgCandidates []string
	if themeColor != "" {
		swatches = append(swatches, themeColor)
	}
	for _, m := range cssCustomPropRe.FindAllStringSubmatch(raw, 256) {
		k := strings.ToLower(strings.TrimSpace(m[1]))
		v := strings.TrimSpace(m[2])
		if _, exists := customProps[k]; !exists {
			customProps[k] = v
		}
		if hx := extractFirstColorHex(v); hx != "" {
			swatches = append(swatches, hx)
			switch {
			case strings.Contains(k, "bg") || strings.Contains(k, "background") || strings.Contains(k, "surface"):
				bgCandidates = append(bgCandidates, hx)
			case strings.Contains(k, "ink") || strings.Contains(k, "text") || strings.Contains(k, "foreground") || strings.Contains(k, "fg"):
				fgCandidates = append(fgCandidates, hx)
			}
		}
	}

	// 2. Parse color/background/background-color declarations
	for _, m := range cssColorPropRe.FindAllStringSubmatch(raw, 512) {
		prop := strings.ToLower(strings.TrimSpace(m[1]))
		val := strings.TrimSpace(m[2])
		for _, hx := range extractAllColorHex(val) {
			swatches = append(swatches, hx)
			if strings.HasPrefix(prop, "background") {
				bgCandidates = append(bgCandidates, hx)
			} else if prop == "color" {
				fgCandidates = append(fgCandidates, hx)
			}
		}
	}

	// 3. Determine light/dark mode from background candidates (fallback to swatches)
	mode := "light"
	if len(bgCandidates) > 0 {
		if RelativeLuminance(bgCandidates[0]) < 0.25 {
			mode = "dark"
		}
	} else if len(swatches) > 0 {
		var lumSum float64
		for _, h := range swatches {
			lumSum += RelativeLuminance(h)
		}
		if lumSum/float64(len(swatches)) < 0.22 {
			mode = "dark"
		}
	}

	tokens := deriveTokensFromSwatches(swatches, mode)
	if len(bgCandidates) > 0 {
		tokens.Colors["bg"] = bgCandidates[0]
		if len(bgCandidates) > 1 {
			tokens.Colors["surface"] = bgCandidates[1]
		} else {
			tokens.Colors["surface"] = bgCandidates[0]
		}
	}
	if len(fgCandidates) > 0 {
		tokens.Colors["ink"] = fgCandidates[0]
	}
	if themeColor != "" {
		tokens.Colors["accent"] = themeColor
		tokens.Colors["primary"] = themeColor
	}

	// Enforce WCAG AA >= 4.5:1 across all core foreground/background pairs.
	tokens.Colors["ink"] = nudgeForContrast(tokens.Colors["ink"], tokens.Colors["bg"], 4.5)
	if ContrastRatio(tokens.Colors["ink"], tokens.Colors["surface"]) < 4.5 {
		tokens.Colors["ink"] = nudgeForContrast(tokens.Colors["ink"], tokens.Colors["surface"], 4.5)
	}
	tokens.Colors["ink_muted"] = nudgeForContrast(tokens.Colors["ink_muted"], tokens.Colors["bg"], 4.5)
	tokens.Colors["accent"] = nudgeForContrast(tokens.Colors["accent"], tokens.Colors["surface"], 4.5)
	tokens.Colors["primary"] = nudgeForContrast(tokens.Colors["primary"], tokens.Colors["bg"], 4.5)
	if ContrastRatio("#FFFFFF", tokens.Colors["primary"]) >= ContrastRatio("#161513", tokens.Colors["primary"]) {
		tokens.Colors["primary_fg"] = nudgeForContrast("#FFFFFF", tokens.Colors["primary"], 4.5)
	} else {
		tokens.Colors["primary_fg"] = nudgeForContrast("#161513", tokens.Colors["primary"], 4.5)
	}

	// 4. Extract typography font-family stacks
	var bodyFonts, displayFonts, monoFonts []string
	for _, m := range cssFontFamilyRe.FindAllStringSubmatch(raw, 64) {
		fam := sanitizeCSSValue(m[1])
		if fam == "" {
			continue
		}
		lower := strings.ToLower(fam)
		switch {
		case strings.Contains(lower, "mono") || strings.Contains(lower, "code") || strings.Contains(lower, "courier"):
			monoFonts = append(monoFonts, fam)
		case strings.Contains(lower, "serif") && !strings.Contains(lower, "sans-serif"):
			displayFonts = append(displayFonts, fam)
		default:
			bodyFonts = append(bodyFonts, fam)
		}
	}
	if len(displayFonts) > 0 {
		tokens.Typography["display_font"] = ensureFontFallback(displayFonts[0], "serif")
	} else if len(bodyFonts) > 0 {
		tokens.Typography["display_font"] = ensureFontFallback(bodyFonts[0], "sans-serif")
	}
	if len(bodyFonts) > 0 {
		tokens.Typography["body_font"] = ensureFontFallback(bodyFonts[0], "sans-serif")
	}
	if len(monoFonts) > 0 {
		tokens.Typography["mono_font"] = ensureFontFallback(monoFonts[0], "monospace")
	}

	// 5. Extract border-radius scale
	radiiSet := map[int]bool{}
	for _, m := range cssBorderRadiusRe.FindAllStringSubmatch(raw, 64) {
		v, err := strconv.ParseFloat(strings.TrimSuffix(strings.ToLower(m[1]), "px"), 64)
		if err != nil {
			continue
		}
		iv := int(v)
		if iv > 0 && iv < 100 {
			radiiSet[iv] = true
		}
	}
	if len(radiiSet) > 0 {
		radii := make([]int, 0, len(radiiSet))
		for r := range radiiSet {
			radii = append(radii, r)
		}
		sort.Ints(radii)
		tokens.Shape["radius_sm"] = fmt.Sprintf("%dpx", radii[0])
		tokens.Shape["radius_md"] = fmt.Sprintf("%dpx", radii[len(radii)/2])
		tokens.Shape["radius_lg"] = fmt.Sprintf("%dpx", radii[len(radii)-1])
	}

	summary := fmt.Sprintf("Extracted deterministically from HTML (%d swatches, %d CSS vars) with WCAG >= 4.5:1 calibration.", len(swatches), len(customProps))
	srcRef := map[string]any{
		"swatch_count": len(swatches),
		"css_var_count": len(customProps),
	}
	if cleanURL := strings.TrimSpace(sourceURL); cleanURL != "" {
		srcRef["source_url"] = cleanURL
	}

	ds := domain.DesignSystem{
		Slug:       slugifyDesignName(finalName),
		Name:       finalName,
		Category:   "brandkit",
		Summary:    summary,
		SourceKind: domain.DesignSourceURL,
		SourceRef:  srcRef,
		Tokens:     tokens,
		TokensCSS:  CompileTokensCSS(tokens),
		DesignMD:   CompileDesignMD(finalName, "brandkit", summary, tokens),
		Revision:   1,
	}
	return ds, ExportDTCG(ds)
}

// ExtractBrandKitFromURL fetches a public http/https URL through an SSRF-safe transport
// (12s timeout, 1 MiB body limit) and deterministically extracts a BrandKit DesignSystem + DTCG snapshot.
func ExtractBrandKitFromURL(ctx context.Context, rawURL, name string) (domain.DesignSystem, domain.DesignTokenSnapshot, error) {
	u, err := validateBrandKitURL(rawURL)
	if err != nil {
		return domain.DesignSystem{}, domain.DesignTokenSnapshot{}, err
	}
	fetchCtx, cancel := context.WithTimeout(ctx, brandKitFetchTimeout)
	defer cancel()

	client := &http.Client{
		Timeout:   brandKitFetchTimeout,
		Transport: ssrftransport.New(brandKitFetchTimeout, isPublicBrandKitIP, nil),
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) >= 5 {
				return fmt.Errorf("too many redirects")
			}
			_, vErr := validateBrandKitURL(req.URL.String())
			return vErr
		},
	}

	req, err := http.NewRequestWithContext(fetchCtx, http.MethodGet, u.String(), nil)
	if err != nil {
		return domain.DesignSystem{}, domain.DesignTokenSnapshot{}, domain.NewError(domain.ErrInvalidArgument, "invalid brandkit URL")
	}
	req.Header.Set("User-Agent", "Weft-BrandKit-Extractor/1.0")
	req.Header.Set("Accept", "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1")

	resp, err := client.Do(req)
	if err != nil {
		return domain.DesignSystem{}, domain.DesignTokenSnapshot{}, domain.NewError(domain.ErrInvalidArgument, "fetch brandkit URL failed: "+domain.RedactSensitiveText(err.Error()))
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return domain.DesignSystem{}, domain.DesignTokenSnapshot{}, domain.NewError(domain.ErrInvalidArgument, fmt.Sprintf("brandkit URL returned HTTP %d", resp.StatusCode))
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, maxBrandKitHTMLBytes+1))
	if err != nil {
		return domain.DesignSystem{}, domain.DesignTokenSnapshot{}, domain.NewError(domain.ErrInvalidArgument, "read brandkit HTML failed")
	}
	if len(body) > maxBrandKitHTMLBytes {
		body = body[:maxBrandKitHTMLBytes]
	}

	fallbackName := firstNonEmpty(name, u.Hostname())
	ds, snap := ExtractBrandKitFromHTML(body, u.String(), fallbackName)
	return ds, snap, nil
}

func validateBrandKitURL(raw string) (*url.URL, error) {
	s := strings.TrimSpace(raw)
	if s == "" || strings.ContainsAny(s, "\r\n\t\x00") {
		return nil, domain.NewError(domain.ErrInvalidArgument, "brandkit URL must be a valid http or https URL")
	}
	u, err := url.Parse(s)
	if err != nil {
		return nil, domain.NewError(domain.ErrInvalidArgument, "brandkit URL must be a valid http or https URL")
	}
	scheme := strings.ToLower(u.Scheme)
	if scheme != "http" && scheme != "https" {
		return nil, domain.NewError(domain.ErrInvalidArgument, "brandkit URL requires http or https scheme")
	}
	if u.User != nil {
		return nil, domain.NewError(domain.ErrInvalidArgument, "brandkit URL must not contain embedded credentials")
	}
	if strings.TrimSpace(u.Hostname()) == "" {
		return nil, domain.NewError(domain.ErrInvalidArgument, "brandkit URL requires a non-empty host")
	}
	return u, nil
}

func isPublicBrandKitIP(ip net.IP) bool {
	if ip == nil {
		return false
	}
	if ip.IsLoopback() || ip.IsPrivate() || ip.IsLinkLocalUnicast() || ip.IsLinkLocalMulticast() || ip.IsMulticast() || ip.IsUnspecified() {
		return false
	}
	if ip4 := ip.To4(); ip4 != nil {
		if ip4[0] == 100 && ip4[1] >= 64 && ip4[1] <= 127 {
			return false
		}
	}
	return true
}

func extractFirstColorHex(s string) string {
	all := extractAllColorHex(s)
	if len(all) == 0 {
		return ""
	}
	return all[0]
}

func extractAllColorHex(s string) []string {
	var out []string
	for _, h := range anyHexRe.FindAllString(s, -1) {
		if norm := normalizeHex(h); norm != "" {
			out = append(out, norm)
		}
	}
	for _, m := range cssRGBFuncRe.FindAllStringSubmatch(s, -1) {
		r, err1 := strconv.Atoi(m[1])
		g, err2 := strconv.Atoi(m[2])
		b, err3 := strconv.Atoi(m[3])
		if err1 == nil && err2 == nil && err3 == nil {
			out = append(out, fmt.Sprintf("#%02X%02X%02X", clampByte(float64(r)), clampByte(float64(g)), clampByte(float64(b))))
		}
	}
	return out
}

func sanitizeCSSValue(v string) string {
	v = strings.TrimSpace(v)
	v = strings.TrimSuffix(v, "!important")
	v = strings.TrimSpace(v)
	if strings.ContainsAny(v, "{};<>") || len(v) > 180 {
		return ""
	}
	return v
}

func ensureFontFallback(stack, fallback string) string {
	lower := strings.ToLower(stack)
	for _, generic := range []string{"sans-serif", "serif", "monospace", "system-ui", "ui-sans-serif", "ui-monospace"} {
		if strings.Contains(lower, generic) {
			return stack
		}
	}
	return stack + ", " + fallback
}
