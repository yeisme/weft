package engine

import (
	"context"
	"os"
	"path/filepath"
	"testing"

	"github.com/yeisme/weft/internal/vault/store"
)

func TestParseAndValidateSkillMD(t *testing.T) {
	validMD := `---
name: visual-to-prototype
description: Extract a DESIGN.md palette from selected visual references and draft a multi-screen prototype.
allowed_tools: [weft_asset_get, weft_design_system, weft_prototype_manage]
---

# Visual to Prototype

1. Inspect selected reference images with weft_asset_get.
2. Extract WCAG-checked tokens into DESIGN.md.
3. Propose a clickable prototype flow for creator approval.
`
	prof, err := ParseSkillMD("", []byte(validMD))
	if err != nil {
		t.Fatalf("ParseSkillMD valid failed: %v", err)
	}
	if prof.Slug != "visual-to-prototype" || prof.Name != "visual-to-prototype" {
		t.Fatalf("unexpected profile identity: %+v", prof)
	}
	if len(prof.AllowedTools) != 3 {
		t.Fatalf("expected 3 whitelisted tools, got %+v", prof.AllowedTools)
	}
	if err := ValidateSkillMD("", []byte("no frontmatter here")); err == nil {
		t.Fatal("expected error for missing frontmatter")
	}
}

func TestReloadLoadsAAIFSkillMDDirectories(t *testing.T) {
	dir := t.TempDir()
	dbPath := filepath.Join(dir, "weft.db")
	st, err := store.Open(context.Background(), dbPath)
	if err != nil {
		t.Fatalf("open store: %v", err)
	}
	defer st.Close()

	skillDir := filepath.Join(dir, "skills", "editorial-audit")
	if err := os.MkdirAll(skillDir, 0o755); err != nil {
		t.Fatal(err)
	}
	content := `---
name: Editorial Audit
description: Audit typography hierarchy, contrast, and TASTE.md alignment.
icon: palette
---

Review the active prototype and compare against TASTE.md guardrails.
`
	if err := os.WriteFile(filepath.Join(skillDir, "SKILL.md"), []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}

	eng := New(Config{Store: st, DataDir: dir})
	res, err := eng.Reload(context.Background())
	if err != nil {
		t.Fatalf("Reload: %v", err)
	}
	if res.LoadedSkills != 1 {
		t.Fatalf("expected 1 loaded SKILL.md skill, got %+v", res)
	}
	profiles, err := st.Profiles(context.Background())
	if err != nil {
		t.Fatalf("Profiles: %v", err)
	}
	found := false
	for _, p := range profiles {
		if p.Slug == "editorial-audit" && p.Name == "Editorial Audit" {
			found = true
			break
		}
	}
	if !found {
		t.Fatalf("expected editorial-audit profile saved in SQLite, got %+v", profiles)
	}
}
