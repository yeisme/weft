package prototype

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"regexp"
	"strings"

	"github.com/yeisme/weft/internal/domain"
)

//go:embed bridge.js
var embeddedBridgeJS string

//go:embed compat.css
var embeddedCompatCSS string

// BridgeJS returns the embedded zero-dependency sandbox preview bridge script.
func BridgeJS() string { return embeddedBridgeJS }

// CompatCSS returns the embedded lightweight offline base + utility CSS stylesheet.
func CompatCSS() string { return embeddedCompatCSS }

// CompileOptions controls deterministic HTML compilation for sandboxed preview or export.
type CompileOptions struct {
	BridgeNonce     string
	BridgeScriptURL string // if empty, inlines bridge.js
	CompatCSSURL    string // if empty, inlines compat.css
	AssetURLFunc    func(assetID string) string
	IncludeBridge   bool
}

// CompileResult holds the compiled HTML document and security/compat diagnostics.
type CompileResult struct {
	HTML                    string
	StrippedExternalScripts int
	CompatCSSActive         bool
}

var (
	externalScriptRe = regexp.MustCompile(`(?is)<script\b[^>]*\bsrc\s*=\s*["']https?://[^"']+["'][^>]*>\s*</script>`)
	externalCSSRe    = regexp.MustCompile(`(?is)<link\b[^>]*\bhref\s*=\s*["']https?://[^"']+["'][^>]*>`)
	weftAssetURIRe   = regexp.MustCompile(`weft://asset/([A-Za-z0-9_-]+)`)
	tweaksCommentRe  = regexp.MustCompile(`(?s)<!--\s*weft-tweaks\s*:\s*(\[[\s\S]*?\])\s*-->`)
	navAttrRe        = regexp.MustCompile(`data-weft-nav\s*=\s*["']([^"']+)["']`)
	tailwindHintRe   = regexp.MustCompile(`\b(?:grid-cols-[1-4]|flex-col|justify-between|space-y-[2-6]|rounded-(?:lg|xl|full)|text-(?:xs|sm|lg|xl|2xl|3xl|4xl))\b`)
)

// CompileScreenHTML produces a zero-CDN, token-injected, bridge-ready HTML document.
func CompileScreenHTML(rawHTML string, ds *domain.DesignSystem, tweaks map[string]any, opts CompileOptions) CompileResult {
	html := strings.TrimSpace(rawHTML)
	if html == "" {
		html = "<main style='padding:32px'><h1>Empty Screen</h1></main>"
	}

	// 1. Strip external CDN scripts & stylesheets so opaque-origin sandbox stays offline & leak-free.
	stripped := 0
	html = externalScriptRe.ReplaceAllStringFunc(html, func(_ string) string {
		stripped++
		return "<!-- weft: stripped external script -->"
	})
	html = externalCSSRe.ReplaceAllStringFunc(html, func(_ string) string {
		return "<!-- weft: stripped external stylesheet -->"
	})

	// 2. Rewrite weft://asset/<id> references via caller resolver.
	if opts.AssetURLFunc != nil {
		html = weftAssetURIRe.ReplaceAllStringFunc(html, func(m string) string {
			sub := weftAssetURIRe.FindStringSubmatch(m)
			if len(sub) == 2 {
				if resolved := opts.AssetURLFunc(sub[1]); resolved != "" {
					return resolved
				}
			}
			return m
		})
	}

	compatActive := tailwindHintRe.MatchString(html) || stripped > 0

	// 3. Build injected <head> block: compat CSS + active DesignSystem tokens.css + tweak CSS var overrides.
	var headBuf strings.Builder
	headBuf.WriteString(`<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">`)
	if opts.IncludeBridge {
		headBuf.WriteString(`<script>(function(){window.__WEFT_ERRS__=[];window.addEventListener('error',function(e){if(window.__WEFT_ERRS__.length<15){window.__WEFT_ERRS__.push({kind:'error',message:String((e&&e.message)||'Script error').slice(0,220),line:(e&&e.lineno)||0,col:(e&&e.colno)||0});}});window.addEventListener('unhandledrejection',function(e){if(window.__WEFT_ERRS__.length<15){var r=e&&e.reason;window.__WEFT_ERRS__.push({kind:'unhandledrejection',message:String((r&&r.message)||r||'Unhandled promise rejection').slice(0,220),line:0,col:0});}});})();</script>`)
	}
	if opts.CompatCSSURL != "" {
		headBuf.WriteString(`<link rel="stylesheet" href="` + opts.CompatCSSURL + `">`)
	} else {
		headBuf.WriteString(`<style data-weft-compat="1">` + embeddedCompatCSS + `</style>`)
	}
	if ds != nil {
		css := strings.TrimSpace(ds.TokensCSS)
		if css == "" {
			css = CompileTokensCSS(ds.Tokens)
		}
		headBuf.WriteString(`<style data-weft-tokens="1">` + css + `</style>`)
	}
	if len(tweaks) > 0 {
		if overrideCSS := buildTweaksOverrideCSS(tweaks); overrideCSS != "" {
			headBuf.WriteString(`<style data-weft-tweaks-override="1">` + overrideCSS + `</style>`)
		}
	}

	// 4. Build injected bridge script block (bound to random bridgeNonce).
	var bridgeBuf strings.Builder
	if opts.IncludeBridge {
		nonceJSON, _ := json.Marshal(opts.BridgeNonce)
		bridgeBuf.WriteString(`<script>window.__WEFT_BRIDGE_NONCE__=` + string(nonceJSON) + `;</script>`)
		if opts.BridgeScriptURL != "" {
			bridgeBuf.WriteString(`<script src="` + opts.BridgeScriptURL + `"></script>`)
		} else {
			bridgeBuf.WriteString(`<script>` + embeddedBridgeJS + `</script>`)
		}
	}

	// 5. Splice into complete HTML document cleanly.
	headBlock := headBuf.String()
	bridgeBlock := bridgeBuf.String()
	if regexp.MustCompile(`(?i)<head[\s>]`).MatchString(html) {
		html = regexp.MustCompile(`(?i)<head[^>]*>`).ReplaceAllStringFunc(html, func(open string) string {
			return open + headBlock
		})
	} else if regexp.MustCompile(`(?i)<html[\s>]`).MatchString(html) {
		html = regexp.MustCompile(`(?i)<html[^>]*>`).ReplaceAllStringFunc(html, func(open string) string {
			return open + "<head>" + headBlock + "</head>"
		})
	} else {
		html = "<!doctype html><html><head>" + headBlock + "</head><body>" + html + "</body></html>"
	}

	if bridgeBlock != "" {
		if regexp.MustCompile(`(?i)</body>`).MatchString(html) {
			html = regexp.MustCompile(`(?i)</body>`).ReplaceAllString(html, bridgeBlock+"</body>")
		} else {
			html += bridgeBlock
		}
	}

	return CompileResult{
		HTML:                    html,
		StrippedExternalScripts: stripped,
		CompatCSSActive:         compatActive,
	}
}

func buildTweaksOverrideCSS(tweaks map[string]any) string {
	var b strings.Builder
	for k, v := range tweaks {
		if !strings.HasPrefix(k, "--") {
			continue
		}
		val := strings.TrimSpace(fmt.Sprint(v))
		if val == "" || strings.ContainsAny(val, "{};<>") {
			continue
		}
		b.WriteString("  " + k + ": " + val + ";\n")
	}
	if b.Len() == 0 {
		return ""
	}
	return ":root {\n" + b.String() + "}\n"
}

// ParseTweaksSchema extracts declarative <!-- weft-tweaks: [...] --> manifest fields from screen HTML.
func ParseTweaksSchema(html string) []domain.TweakField {
	m := tweaksCommentRe.FindStringSubmatch(html)
	if len(m) < 2 {
		return []domain.TweakField{}
	}
	var fields []domain.TweakField
	if err := json.Unmarshal([]byte(m[1]), &fields); err != nil {
		return []domain.TweakField{}
	}
	return fields
}

// ExtractNavTargets returns deduplicated data-weft-nav target screen slugs present in html.
func ExtractNavTargets(html string) []string {
	matches := navAttrRe.FindAllStringSubmatch(html, -1)
	seen := map[string]bool{}
	out := make([]string, 0, len(matches))
	for _, m := range matches {
		if len(m) == 2 {
			slug := strings.TrimSpace(m[1])
			if slug != "" && !seen[slug] {
				seen[slug] = true
				out = append(out, slug)
			}
		}
	}
	return out
}
