package prototype

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/domain"
)

func TestDTCGRoundTripAndCanonicalSHA256(t *testing.T) {
	ds := BuiltinDesignSystems()[0]
	ds.ID = "ds_swiss_1"
	ds.Revision = 3

	snap1 := ExportDTCG(ds)
	snap2 := ExportDTCG(ds)
	if snap1.Schema != domain.SchemaDesignTokenV1 {
		t.Fatalf("schema = %q, want %q", snap1.Schema, domain.SchemaDesignTokenV1)
	}
	if snap1.ThemeAxes.Mode != "light" || snap1.ThemeAxes.Density != "comfortable" {
		t.Fatalf("unexpected theme_axes: %+v", snap1.ThemeAxes)
	}
	if snap1.SHA256 == "" || snap1.SHA256 != snap2.SHA256 {
		t.Fatalf("non-deterministic SHA256: %q vs %q", snap1.SHA256, snap2.SHA256)
	}

	raw, err := json.Marshal(snap1)
	if err != nil {
		t.Fatal(err)
	}
	imported, reSnap, err := ImportDTCG(raw, "Reimported Swiss")
	if err != nil {
		t.Fatalf("ImportDTCG: %v", err)
	}
	if imported.Tokens.Colors["accent"] != ds.Tokens.Colors["accent"] {
		t.Fatalf("accent mismatch: got %q want %q", imported.Tokens.Colors["accent"], ds.Tokens.Colors["accent"])
	}
	if reSnap.SHA256 != snap1.SHA256 {
		t.Fatalf("round-trip SHA256 mismatch: %q vs %q", reSnap.SHA256, snap1.SHA256)
	}
	if !strings.Contains(imported.DesignMD, "Reimported Swiss") {
		t.Fatalf("expected DESIGN.md generated")
	}
}

func TestImportDTCGColorObjectsAliasesAndRejections(t *testing.T) {
	// Valid DTCG with {r,g,b,a} object and {alias.path}
	validJSON := `{
  "color": {
    "brand": { "$type": "color", "$value": { "r": 0.12, "g": 0.44, "b": 0.36, "a": 1 } },
    "accent": { "$type": "color", "$value": "{color.brand}" },
    "bg": { "$type": "color", "$value": "#faf9f6" },
    "ink": { "$type": "color", "$value": "#161513" }
  },
  "shape": {
    "radius_md": { "$type": "dimension", "$value": { "value": 10, "unit": "px" } }
  }
}`
	ds, snap, err := ImportDTCG([]byte(validJSON), "Alias Test")
	if err != nil {
		t.Fatalf("ImportDTCG valid: %v", err)
	}
	if ds.Tokens.Colors["accent"] != "#1F705C" {
		t.Fatalf("expected resolved {r,g,b,a} alias #1F705C, got %q", ds.Tokens.Colors["accent"])
	}
	if ds.Tokens.Shape["radius_md"] != "10px" {
		t.Fatalf("expected radius_md 10px, got %q", ds.Tokens.Shape["radius_md"])
	}
	if snap.SHA256 == "" {
		t.Fatalf("expected non-empty snapshot sha256")
	}

	// Circular alias must be rejected
	circularJSON := `{
  "color": {
    "a": { "$type": "color", "$value": "{color.b}" },
    "b": { "$type": "color", "$value": "{color.a}" }
  }
}`
	if _, _, err := ImportDTCG([]byte(circularJSON), "Circular"); err == nil {
		t.Fatalf("expected circular alias to be rejected")
	}

	// calc() expression must be rejected
	calcJSON := `{
  "spacing": {
    "unit": { "$type": "dimension", "$value": "calc(4px * 2)" }
  }
}`
	if _, _, err := ImportDTCG([]byte(calcJSON), "Calc"); err == nil {
		t.Fatalf("expected calc() expression to be rejected")
	}
}
