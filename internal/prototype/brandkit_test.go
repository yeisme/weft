package prototype

import (
	"context"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/domain"
)

func TestExtractBrandKitFromHTMLAndWCAGCalibration(t *testing.T) {
	// Deliberately low-contrast ink (#CCCCCC on #FAF9F6) to verify automatic WCAG >= 4.5:1 calibration.
	sampleHTML := `<!doctype html>
<html>
<head>
  <title>Atelier Craft Brand</title>
  <meta name="theme-color" content="#C85A32">
  <style>
    :root {
      --brand-bg: #FAF9F6;
      --brand-surface: #FFFFFF;
      --brand-ink: #CCCCCC;
    }
    body {
      background-color: #FAF9F6;
      color: #CCCCCC;
      font-family: "Plus Jakarta Sans", sans-serif;
    }
    h1 { font-family: "Newsreader", Georgia, serif; }
    code { font-family: "JetBrains Mono", monospace; }
    .btn { border-radius: 6px; }
    .card { border-radius: 12px; }
    .modal { border-radius: 20px; }
  </style>
</head>
<body><h1>Hello</h1></body>
</html>`

	ds, snap := ExtractBrandKitFromHTML([]byte(sampleHTML), "https://atelier.example.com", "")
	if ds.Name != "Atelier Craft Brand" {
		t.Fatalf("name = %q, want Atelier Craft Brand", ds.Name)
	}
	if ds.SourceKind != domain.DesignSourceURL {
		t.Fatalf("source_kind = %q, want url", ds.SourceKind)
	}
	if ds.Tokens.ColorMode != "light" {
		t.Fatalf("mode = %q, want light", ds.Tokens.ColorMode)
	}
	// Verify WCAG >= 4.5:1 on ink vs bg and primary_fg vs primary
	if ratio := ContrastRatio(ds.Tokens.Colors["ink"], ds.Tokens.Colors["bg"]); ratio < 4.5 {
		t.Fatalf("ink/bg contrast %.2f < 4.5 (%s on %s)", ratio, ds.Tokens.Colors["ink"], ds.Tokens.Colors["bg"])
	}
	if ratio := ContrastRatio(ds.Tokens.Colors["primary_fg"], ds.Tokens.Colors["primary"]); ratio < 4.5 {
		t.Fatalf("primary_fg/primary contrast %.2f < 4.5", ratio)
	}
	if !strings.Contains(ds.Tokens.Typography["body_font"], "Plus Jakarta Sans") {
		t.Fatalf("expected body_font extracted, got %q", ds.Tokens.Typography["body_font"])
	}
	if ds.Tokens.Shape["radius_sm"] != "6px" || ds.Tokens.Shape["radius_md"] != "12px" || ds.Tokens.Shape["radius_lg"] != "20px" {
		t.Fatalf("unexpected extracted radii: %+v", ds.Tokens.Shape)
	}
	if snap.Schema != domain.SchemaDesignTokenV1 || snap.SHA256 == "" {
		t.Fatalf("invalid DTCG snapshot: %+v", snap)
	}
}

func TestExtractBrandKitFromURLRejectsSSRFAndBadSchemes(t *testing.T) {
	ctx := context.Background()
	cases := []string{
		"http://127.0.0.1:8080/index.html",
		"http://localhost:3000/",
		"http://169.254.169.254/latest/meta-data/",
		"http://10.0.0.1/admin",
		"http://user:pass@example.com/",
		"file:///etc/passwd",
		"ftp://example.com/a.html",
	}
	for _, rawURL := range cases {
		if _, _, err := ExtractBrandKitFromURL(ctx, rawURL, "Test"); err == nil {
			t.Errorf("expected SSRF/invalid URL %q to be blocked", rawURL)
		}
	}
}
