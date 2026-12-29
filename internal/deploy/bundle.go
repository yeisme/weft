package deploy

import (
	"archive/zip"
	"bytes"
	"cmp"
	"context"
	"fmt"
	"regexp"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/workpage"
)

// SiteFile represents one compiled static file in a deployment bundle.
type SiteFile struct {
	Path    string
	Content []byte
}

// BundleOptions selects what to compile into a static site bundle.
type BundleOptions struct {
	TargetKind domain.DeployTargetKind
	ProjectID  string
	SiteName   string
	Locale     string // "bilingual" | "zh-CN" | "en"
}

var (
	reSafeSlug  = regexp.MustCompile(`[^a-z0-9-]+`)
	reMultiDash = regexp.MustCompile(`-+`)
)

// NormalizeLocale normalizes deployment HTML locale to "bilingual", "zh-CN", or "en".
func NormalizeLocale(raw string) string {
	s := strings.ToLower(strings.TrimSpace(raw))
	switch {
	case s == "" || s == "bilingual":
		return "bilingual"
	case strings.HasPrefix(s, "zh"):
		return "zh-CN"
	default:
		return "en"
	}
}

// SanitizeSiteName returns a lowercase DNS/Vercel/Cloudflare Pages-compatible site slug.
func SanitizeSiteName(raw, fallback string) string {
	s := strings.ToLower(strings.TrimSpace(raw))
	s = reSafeSlug.ReplaceAllString(s, "-")
	s = reMultiDash.ReplaceAllString(s, "-")
	s = strings.Trim(s, "-")
	if len(s) > 48 {
		s = strings.Trim(s[:48], "-")
	}
	if s == "" {
		return fallback
	}
	return s
}

// BuildSiteFiles compiles a static deployment site (index.html + vercel.json +
// wrangler.toml + README.deploy.md) for either a single project showcase or the
// unified Creator Portfolio Hub.
func (e *Engine) BuildSiteFiles(ctx context.Context, opts BundleOptions) (string, []SiteFile, string, error) {
	if e.store == nil {
		return "", nil, "", domain.NewError(domain.ErrDaemonRequired, "vault store unavailable")
	}
	target := opts.TargetKind
	if target == "" {
		target = domain.DeployTargetHub
	}
	if !target.Valid() {
		return "", nil, "", domain.NewError(domain.ErrInvalidArgument, "target must be 'project' or 'hub'")
	}
	locale := NormalizeLocale(opts.Locale)

	var (
		siteName string
		htmlRaw  []byte
		summary  string
		err      error
	)
	switch target {
	case domain.DeployTargetProject:
		if strings.TrimSpace(opts.ProjectID) == "" {
			return "", nil, "", domain.NewError(domain.ErrInvalidArgument, "project_id is required for project deployment")
		}
		siteName, htmlRaw, summary, err = e.renderProjectSite(ctx, strings.TrimSpace(opts.ProjectID), opts.SiteName, locale)
	case domain.DeployTargetHub:
		siteName, htmlRaw, summary, err = e.renderHubSite(ctx, opts.SiteName, locale)
	}
	if err != nil {
		return "", nil, "", err
	}

	vercelJSON := buildVercelJSON()
	wranglerTOML := buildWranglerTOML(siteName)
	readmeMD := buildDeployReadme(siteName, target, locale)

	files := []SiteFile{
		{Path: "index.html", Content: htmlRaw},
		{Path: "vercel.json", Content: vercelJSON},
		{Path: "wrangler.toml", Content: wranglerTOML},
		{Path: "README.deploy.md", Content: readmeMD},
	}
	return siteName, files, summary, nil
}

// BuildDeployZip compiles and zips a ready-to-deploy static bundle archive.
func (e *Engine) BuildDeployZip(ctx context.Context, opts BundleOptions) (string, []byte, string, error) {
	siteName, files, summary, err := e.BuildSiteFiles(ctx, opts)
	if err != nil {
		return "", nil, "", err
	}
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	fixedTime := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	for _, f := range files {
		hdr := &zip.FileHeader{
			Name:     f.Path,
			Method:   zip.Deflate,
			Modified: fixedTime,
		}
		w, err := zw.CreateHeader(hdr)
		if err != nil {
			_ = zw.Close()
			return "", nil, "", err
		}
		if _, err := w.Write(f.Content); err != nil {
			_ = zw.Close()
			return "", nil, "", err
		}
	}
	if err := zw.Close(); err != nil {
		return "", nil, "", err
	}
	filename := fmt.Sprintf("%s-deploy-bundle.zip", siteName)
	return filename, buf.Bytes(), fmt.Sprintf("%s (%s, %d files)", summary, workpage.Bytes(int64(buf.Len())), len(files)), nil
}

func (e *Engine) pageGatherer() *workpage.Gatherer {
	g := &workpage.Gatherer{Store: e.store}
	if e.vault != nil {
		g.Pictures = e.vault
	}
	return g
}

func (e *Engine) renderProjectSite(ctx context.Context, projectID, customSiteName, locale string) (string, []byte, string, error) {
	p, err := e.store.GetProject(ctx, projectID)
	if err != nil {
		return "", nil, "", err
	}
	work := e.pageGatherer().Work(ctx, p, workpage.FileName(p.Slug, "pack"), safeHTTPS(p.ShowcaseURL))
	page, err := work.Page(speaks(locale, p.Title, work.Title.ZH))
	if err != nil {
		return "", nil, "", err
	}
	name := SanitizeSiteName(cmp.Or(strings.TrimSpace(customSiteName), p.Slug), "weft-pack")
	return name, page, fmt.Sprintf("Project showcase %q (%d assets, %s)", work.Title.EN, len(work.Files), locale), nil
}

// renderHubSite lists what is finished. Where nothing is finished yet, everything is listed.
func (e *Engine) renderHubSite(ctx context.Context, customSiteName, locale string) (string, []byte, string, error) {
	all, err := e.store.ListProjects(ctx, "")
	if err != nil {
		return "", nil, "", err
	}
	var ready []domain.CreatorProject
	assets := 0
	for _, p := range all {
		if p.Stage == domain.ProjectMonetized || p.Stage == domain.ProjectRealized {
			ready = append(ready, p)
		}
	}
	if len(ready) == 0 {
		ready = all
	}
	titles := make([]string, len(ready))
	for i, p := range ready {
		assets, titles[i] = assets+len(p.Assets), p.Title
	}
	name := SanitizeSiteName(customSiteName, "weft-creator-hub")
	shelf := e.pageGatherer().Shelf(ctx, name, ready, func(p domain.CreatorProject) string { return safeHTTPS(p.ShowcaseURL) })
	for _, on := range shelf.Works {
		titles = append(titles, on.Title.ZH)
	}
	page, err := shelf.Page(speaks(locale, titles...))
	if err != nil {
		return "", nil, "", err
	}
	return name, page, fmt.Sprintf("Creator Hub %q (%d packs, %d assets, %s)", name, len(ready), assets, locale), nil
}

// speaks is the language of a site. One in both opens in Chinese where something on it is written in Chinese.
func speaks(locale string, texts ...string) workpage.Tongue {
	both := locale == "bilingual"
	return workpage.Tongue{Both: both, ZH: locale == "zh-CN" || both && workpage.Chinese(texts...)}
}

func safeHTTPS(raw string) string {
	s := strings.TrimSpace(raw)
	if strings.HasPrefix(s, "https://") {
		return s
	}
	return ""
}

func buildVercelJSON() []byte {
	return []byte(`{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "cleanUrls": true,
  "headers": [
    {
      "source": "/(.*)",
      "headers": [
        { "key": "X-Content-Type-Options", "value": "nosniff" },
        { "key": "Referrer-Policy", "value": "no-referrer" },
        { "key": "Content-Security-Policy", "value": "default-src 'none'; style-src 'unsafe-inline'; img-src data: https:; font-src data:" }
      ]
    }
  ]
}
`)
}

func buildWranglerTOML(siteName string) []byte {
	return []byte(fmt.Sprintf(`name = %q
pages_build_output_dir = "."
compatibility_date = "2026-01-01"
`, siteName))
}

func buildDeployReadme(siteName string, target domain.DeployTargetKind, locale string) []byte {
	return []byte(fmt.Sprintf(`# Weft Static Deploy Bundle — %s

Target: %s | Locale: %s
Pure HTML + CSS static site (zero JavaScript, strict CSP ready).

## Deploy to Vercel
`+"```bash"+`
npx vercel --prod
`+"```"+`

## Deploy to Cloudflare Pages
`+"```bash"+`
npx wrangler pages deploy . --project-name %s --branch main
`+"```"+`

Or drag and drop this extracted folder directly into Vercel / Cloudflare Pages Dashboard.
`, siteName, target, locale, siteName))
}
