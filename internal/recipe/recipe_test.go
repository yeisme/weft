package recipe_test

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/yeisme/promptrepo"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/recipe"
	"github.com/yeisme/weft/internal/repo"
)

const officialTemplatesRepoPath = "/Users/yeisme/workspace/yeisme-agent-templates/data/yeisme-prompt-templates"

func hasOfficialRepo() bool {
	_, err := os.Stat(filepath.Join(officialTemplatesRepoPath, "catalog.json"))
	return err == nil
}

func TestAllOfficialRecipesParse(t *testing.T) {
	t.Run("synthetic_multi_step_and_fanin", func(t *testing.T) {
		root := buildSyntheticRecipeRepo(t)
		svc := recipe.NewServiceWithResolver(func(repoID string) (string, error) {
			if repoID != "official" {
				return "", domain.NewError(domain.ErrNotFound, "repo not found")
			}
			return root, nil
		})

		list, err := svc.ListRecipes(context.Background(), "official")
		if err != nil {
			t.Fatalf("ListRecipes failed: %v", err)
		}
		if len(list) != 2 {
			t.Fatalf("expected 2 synthetic recipes, got %d", len(list))
		}
		for _, rec := range list {
			if rec.HasCycle {
				t.Errorf("recipe %s unexpectedly flagged has_cycle=true", rec.ID)
			}
			if len(rec.Layers) == 0 {
				t.Errorf("recipe %s produced empty topological layers", rec.ID)
			}
		}

		// Path traversal in recipe ID must be rejected with INVALID_ARGUMENT.
		if _, err := svc.GetRecipe(context.Background(), "official", "../etc/passwd"); err == nil {
			t.Fatal("expected error for path traversal recipe ID")
		}
		// Unknown recipe returns NOT_FOUND.
		if _, err := svc.GetRecipe(context.Background(), "official", "does-not-exist"); err == nil {
			t.Fatal("expected NOT_FOUND error for unknown recipe")
		} else if apiErr, ok := domain.AsAPIError(err); !ok || apiErr.Code != domain.ErrNotFound {
			t.Fatalf("expected ErrNotFound, got %v", err)
		}

		// Verify NewService backed by *repo.Store resolves repos end-to-end.
		store, err := repo.NewStore(repo.StoreConfig{
			DataDir: t.TempDir(),
		})
		if err != nil {
			t.Fatalf("repo.NewStore: %v", err)
		}
		if _, err := store.RegisterTrustedLocal(context.Background(), root, repo.RegisterInput{ID: "official"}); err != nil {
			t.Fatalf("store.RegisterTrustedLocal: %v", err)
		}
		storeSvc := recipe.NewService(store)
		storeList, err := storeSvc.ListRecipes(context.Background(), "official")
		if err != nil || len(storeList) != 2 {
			t.Fatalf("NewService(store).ListRecipes = (%d, %v), want 2", len(storeList), err)
		}
	})

	t.Run("real_official_10_recipes", func(t *testing.T) {
		if !hasOfficialRepo() {
			t.Skip("official templates repo not present at " + officialTemplatesRepoPath)
		}

		svc := recipe.NewServiceWithResolver(func(repoID string) (string, error) {
			if repoID != "official" {
				return "", domain.NewError(domain.ErrNotFound, "repo not found")
			}
			return officialTemplatesRepoPath, nil
		})

		recipes, err := svc.ListRecipes(context.Background(), "official")
		if err != nil {
			t.Fatalf("ListRecipes(official) failed: %v", err)
		}
		if len(recipes) != 10 {
			t.Fatalf("expected all 10 official recipes, got %d", len(recipes))
		}

		seen := make(map[string]domain.Recipe, len(recipes))
		for _, rec := range recipes {
			seen[rec.ID] = rec
			if rec.HasCycle {
				t.Errorf("official recipe %s has unexpected cycle", rec.ID)
			}
			if len(rec.Steps) < 2 {
				t.Errorf("official recipe %s has %d steps, want >= 2", rec.ID, len(rec.Steps))
			}
			if len(rec.Layers) == 0 {
				t.Errorf("official recipe %s has zero topological layers", rec.ID)
			}
			// Every step must be assigned to a valid non-negative topological layer
			// and all edges must strictly point from an earlier layer to a later layer.
			layerOf := make(map[string]int, len(rec.Steps))
			totalLayered := 0
			for lIdx, layer := range rec.Layers {
				for _, id := range layer {
					layerOf[id] = lIdx
					totalLayered++
				}
			}
			if totalLayered != len(rec.Steps) {
				t.Errorf("official recipe %s layered %d steps, want %d", rec.ID, totalLayered, len(rec.Steps))
			}
			for _, st := range rec.Steps {
				if st.Layer < 0 || st.Layer != layerOf[st.ID] {
					t.Errorf("official recipe %s step %s layer=%d want %d", rec.ID, st.ID, st.Layer, layerOf[st.ID])
				}
			}
			for _, edge := range rec.Edges {
				if layerOf[edge.From] >= layerOf[edge.To] {
					t.Errorf("official recipe %s edge %s(L%d) -> %s(L%d) violates topological order",
						rec.ID, edge.From, layerOf[edge.From], edge.To, layerOf[edge.To])
				}
			}

			// Verify GetRecipe round-trip and CheckRecipe execution on every official recipe.
			got, err := svc.GetRecipe(context.Background(), "official", rec.ID)
			if err != nil {
				t.Fatalf("GetRecipe(%s) failed: %v", rec.ID, err)
			}
			if got.ID != rec.ID || len(got.Steps) != len(rec.Steps) {
				t.Fatalf("GetRecipe(%s) mismatch: got %+v", rec.ID, got)
			}
			chk, err := svc.CheckRecipe(context.Background(), "official", rec.ID)
			if err != nil {
				t.Fatalf("CheckRecipe(%s) failed: %v", rec.ID, err)
			}
			if len(chk.Order) != len(rec.Steps) {
				t.Errorf("CheckRecipe(%s) order len=%d want %d (findings=%+v)", rec.ID, len(chk.Order), len(rec.Steps), chk.Findings)
			}
		}

		// Verify 11-step cinematic recipe parses with both explicit and implicit fan-in edges.
		cinematic, ok := seen["drama-scene-package-cinematic-v1"]
		if !ok {
			t.Fatal("missing drama-scene-package-cinematic-v1")
		}
		if len(cinematic.Steps) != 11 {
			t.Fatalf("drama-scene-package-cinematic-v1 steps=%d want 11", len(cinematic.Steps))
		}
		var explicitCount, implicitCount int
		for _, e := range cinematic.Edges {
			switch e.Kind {
			case domain.RecipeEdgeExplicit:
				explicitCount++
			case domain.RecipeEdgeImplicit:
				implicitCount++
			}
		}
		if explicitCount == 0 || implicitCount == 0 {
			t.Fatalf("drama-scene-package-cinematic-v1 expected both explicit and implicit edges, got explicit=%d implicit=%d", explicitCount, implicitCount)
		}
	})
}

func TestImplicitStepOutputEdges(t *testing.T) {
	// 1. Deterministic synthetic check mirroring frontend-taste-v1 & research-summary* (empty depends_on!).
	rawFrontend := []byte(`{
		"id": "frontend-taste-v1",
		"schema_version": "promptrepo.recipe.v0.1",
		"steps": [
			{"id": "extract", "ref": "promptrepo://official/design/taste-extract-beta@1.0.0-beta.1?locale=en"},
			{"id": "brief", "ref": "promptrepo://official/design/frontend-taste-brief-beta@1.0.0-beta.1?locale=en", "bindings": {"taste_context": {"kind": "step_output", "ref": "extract"}}},
			{"id": "review", "ref": "promptrepo://official/design/frontend-taste-review-beta@1.0.0-beta.1?locale=en", "bindings": {"design_brief": {"kind": "step_output", "ref": "brief"}}}
		]
	}`)
	rec, _, err := recipe.ParseRecipeJSON(rawFrontend, "recipes/frontend-taste-v1.json")
	if err != nil {
		t.Fatalf("ParseRecipeJSON failed: %v", err)
	}
	if rec.HasCycle {
		t.Fatal("frontend-taste-v1 should not have a cycle")
	}
	if len(rec.Edges) != 2 {
		t.Fatalf("expected 2 implicit edges, got %+v", rec.Edges)
	}
	for _, e := range rec.Edges {
		if e.Kind != domain.RecipeEdgeImplicit {
			t.Errorf("expected implicit edge, got %+v", e)
		}
	}
	if len(rec.Layers) != 3 || rec.Layers[0][0] != "extract" || rec.Layers[1][0] != "brief" || rec.Layers[2][0] != "review" {
		t.Fatalf("unexpected layers for frontend-taste-v1: %+v", rec.Layers)
	}

	// 2. Real official repo check for frontend-taste-v1, research-summary, research-summary-en.
	if !hasOfficialRepo() {
		return
	}
	svc := recipe.NewServiceWithResolver(func(string) (string, error) {
		return officialTemplatesRepoPath, nil
	})
	for _, target := range []struct {
		id         string
		wantEdges  int
		wantLayers int
	}{
		{id: "frontend-taste-v1", wantEdges: 2, wantLayers: 3},
		{id: "research-summary", wantEdges: 1, wantLayers: 2},
		{id: "research-summary-en", wantEdges: 1, wantLayers: 2},
	} {
		got, err := svc.GetRecipe(context.Background(), "official", target.id)
		if err != nil {
			t.Fatalf("GetRecipe(%s) failed: %v", target.id, err)
		}
		if got.HasCycle {
			t.Errorf("%s unexpectedly flagged has_cycle=true", target.id)
		}
		if len(got.Edges) != target.wantEdges {
			t.Fatalf("%s edges=%+v, want %d implicit edges", target.id, got.Edges, target.wantEdges)
		}
		for _, e := range got.Edges {
			if e.Kind != domain.RecipeEdgeImplicit {
				t.Errorf("%s edge %+v must be implicit (depends_on is empty)", target.id, e)
			}
		}
		if len(got.Layers) != target.wantLayers {
			t.Errorf("%s layers=%+v, want %d layers", target.id, got.Layers, target.wantLayers)
		}
	}
}

func TestCycleDetected(t *testing.T) {
	cases := []struct {
		name string
		raw  string
	}{
		{
			name: "explicit_depends_on_cycle",
			raw: `{
				"id": "cycle-explicit",
				"schema_version": "promptrepo.recipe.v0.1",
				"steps": [
					{"id": "step_a", "ref": "promptrepo://official/image/sol-a@1.0.0?locale=en", "depends_on": ["step_b"]},
					{"id": "step_b", "ref": "promptrepo://official/image/sol-b@1.0.0?locale=en", "depends_on": ["step_a"]}
				]
			}`,
		},
		{
			name: "implicit_step_output_cycle",
			raw: `{
				"id": "cycle-implicit",
				"schema_version": "promptrepo.recipe.v0.1",
				"steps": [
					{"id": "alpha", "ref": "promptrepo://official/image/sol-a@1.0.0?locale=en", "bindings": {"in_a": {"kind": "step_output", "ref": "gamma"}}},
					{"id": "beta",  "ref": "promptrepo://official/image/sol-b@1.0.0?locale=en", "bindings": {"in_b": {"kind": "step_output", "ref": "alpha"}}},
					{"id": "gamma", "ref": "promptrepo://official/image/sol-a@1.0.0?locale=en", "bindings": {"in_c": {"kind": "step_output", "ref": "beta"}}}
				]
			}`,
		},
		{
			name: "self_loop_cycle",
			raw: `{
				"id": "cycle-self",
				"schema_version": "promptrepo.recipe.v0.1",
				"steps": [
					{"id": "solo", "ref": "promptrepo://official/image/sol-a@1.0.0?locale=en", "bindings": {"in_a": {"kind": "step_output", "ref": "solo"}}}
				]
			}`,
		},
	}

	root := buildSyntheticRecipeRepo(t)
	svc := recipe.NewServiceWithResolver(func(string) (string, error) { return root, nil })

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			rec, _, err := recipe.ParseRecipeJSON([]byte(tc.raw), "recipes/"+tc.name+".json")
			if err != nil {
				t.Fatalf("ParseRecipeJSON failed: %v", err)
			}
			if !rec.HasCycle {
				t.Fatalf("expected HasCycle=true for %s, got false (layers=%+v)", tc.name, rec.Layers)
			}

			// Persist into synthetic repo and run authoritative CheckRecipe.
			if err := os.WriteFile(filepath.Join(root, "recipes", tc.name+".json"), []byte(tc.raw), 0o644); err != nil {
				t.Fatal(err)
			}
			chk, err := svc.CheckRecipe(context.Background(), "official", tc.name)
			if err != nil {
				t.Fatalf("CheckRecipe(%s) failed: %v", tc.name, err)
			}
			if chk.Conformant || chk.Valid {
				t.Fatalf("expected non-conformant cyclic recipe, got %+v", chk)
			}
			if len(chk.Order) != 0 {
				t.Fatalf("expected empty topological order on cycle, got %v", chk.Order)
			}
			if !hasFindingCode(chk.Findings, "RECIPE_CYCLE") {
				t.Fatalf("expected RECIPE_CYCLE finding, got %+v", chk.Findings)
			}
		})
	}
}

func TestConformanceCheck(t *testing.T) {
	root := buildSyntheticRecipeRepo(t)
	svc := recipe.NewServiceWithResolver(func(string) (string, error) { return root, nil })

	t.Run("valid_recipe_passes_conformance", func(t *testing.T) {
		chk, err := svc.CheckRecipe(context.Background(), "official", "valid-pipeline")
		if err != nil {
			t.Fatalf("CheckRecipe(valid-pipeline) failed: %v", err)
		}
		if !chk.Conformant || !chk.Valid {
			t.Fatalf("expected valid-pipeline conformant, got %+v", chk)
		}
		if len(chk.Order) != 2 || chk.Order[0] != "step_one" || chk.Order[1] != "step_two" {
			t.Fatalf("unexpected order: %v", chk.Order)
		}
	})

	t.Run("dangling_ref_and_invalid_binding_input_produce_findings", func(t *testing.T) {
		chk, err := svc.CheckRecipe(context.Background(), "official", "broken-pipeline")
		if err != nil {
			t.Fatalf("CheckRecipe(broken-pipeline) failed: %v", err)
		}
		if chk.Conformant || chk.Valid {
			t.Fatalf("expected broken-pipeline to fail conformance, got %+v", chk)
		}
		if !hasFindingCode(chk.Findings, "REF_NOT_FOUND") {
			t.Errorf("expected REF_NOT_FOUND finding for dangling ref, got %+v", chk.Findings)
		}
		if !hasFindingCode(chk.Findings, "BINDING_FIELD_UNKNOWN") {
			t.Errorf("expected BINDING_FIELD_UNKNOWN finding for unknown binding input, got %+v", chk.Findings)
		}
		if !hasFindingCode(chk.Findings, "DEPENDENCY_UNKNOWN") {
			t.Errorf("expected DEPENDENCY_UNKNOWN finding for missing depends_on step, got %+v", chk.Findings)
		}
		if !hasFindingCode(chk.Findings, "STEP_OUTPUT_UNKNOWN") {
			t.Errorf("expected STEP_OUTPUT_UNKNOWN finding for unknown step_output ref, got %+v", chk.Findings)
		}
	})
}

func hasFindingCode(findings []domain.RecipeFinding, code string) bool {
	for _, f := range findings {
		if f.Code == code {
			return true
		}
	}
	return false
}

// buildSyntheticRecipeRepo creates a minimal valid promptrepo repository with
// 2 solutions, valid companion contracts, canonical catalog.json, and recipes.
func buildSyntheticRecipeRepo(t *testing.T) string {
	t.Helper()
	root := t.TempDir()

	writeFile := func(rel string, data []byte) {
		t.Helper()
		full := filepath.Join(root, filepath.FromSlash(rel))
		if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(full, data, 0o644); err != nil {
			t.Fatal(err)
		}
	}

	writeFile("repository.json", []byte(`{"schema_version":"promptrepo.repository.v0.1","id":"official","name":"Official Synthetic","default_locale":"en","taxonomy_version":"v1"}`))

	solAPrompt := []byte("Describe {{subject}} clearly.\n")
	solADigest := promptrepo.PromptBytesDigest(solAPrompt)
	writeFile("solutions/image/sol-a/prompts/main.en.md", solAPrompt)

	solAContract := promptrepo.TemplateContractDocument{
		SchemaVersion:  promptrepo.TemplateContractSchemaVersion,
		PackageID:      "image",
		SolutionID:     "sol-a",
		Version:        "1.0.0",
		Role:           "main",
		Locale:         "en",
		TemplatePath:   "solutions/image/sol-a/prompts/main.en.md",
		TemplateDigest: solADigest,
		License:        "internal",
		Permissions:    []string{"preview"},
		Inputs: []promptrepo.InputDefinition{
			{Name: "subject", Type: "string", Required: true},
		},
	}
	var err error
	solAContract.Digest, err = promptrepo.CanonicalTemplateContractDigest(solAContract)
	if err != nil {
		t.Fatalf("CanonicalTemplateContractDigest(sol-a): %v", err)
	}
	solAContractBytes, _ := json.MarshalIndent(solAContract, "", "  ")
	writeFile("solutions/image/sol-a/contracts/main.en.json", solAContractBytes)

	solBPrompt := []byte("Refine {{upstream_brief}} with tone.\n")
	solBDigest := promptrepo.PromptBytesDigest(solBPrompt)
	writeFile("solutions/image/sol-b/prompts/main.en.md", solBPrompt)

	solBContract := promptrepo.TemplateContractDocument{
		SchemaVersion:  promptrepo.TemplateContractSchemaVersion,
		PackageID:      "image",
		SolutionID:     "sol-b",
		Version:        "1.0.0",
		Role:           "main",
		Locale:         "en",
		TemplatePath:   "solutions/image/sol-b/prompts/main.en.md",
		TemplateDigest: solBDigest,
		License:        "internal",
		Permissions:    []string{"preview"},
		Inputs: []promptrepo.InputDefinition{
			{Name: "upstream_brief", Type: "string", Required: true},
		},
	}
	solBContract.Digest, err = promptrepo.CanonicalTemplateContractDigest(solBContract)
	if err != nil {
		t.Fatalf("CanonicalTemplateContractDigest(sol-b): %v", err)
	}
	solBContractBytes, _ := json.MarshalIndent(solBContract, "", "  ")
	writeFile("solutions/image/sol-b/contracts/main.en.json", solBContractBytes)

	cat := promptrepo.Catalog{
		SchemaVersion: promptrepo.CatalogSchemaVersion,
		Repository: promptrepo.RepositoryMetadata{
			ID:              "official",
			Name:            "Official Synthetic",
			DefaultLocale:   "en",
			TaxonomyVersion: "v1",
		},
		GeneratedAt: time.Unix(0, 0).UTC(),
		Solutions: []promptrepo.Solution{
			{
				RepositoryID: "official",
				PackageID:    "image",
				ID:           "sol-a",
				Version:      "1.0.0",
				Digest:       solADigest,
				Category:     "image",
				Rights:       "internal",
				Maturity:     "exploratory",
				Locales: map[string]promptrepo.LocalizedText{
					"en": {Title: "Sol A", Summary: "First step"},
				},
				Templates: []promptrepo.TemplateRole{
					{Role: "main", Locale: "en", Path: "solutions/image/sol-a/prompts/main.en.md", Digest: solADigest},
				},
			},
			{
				RepositoryID: "official",
				PackageID:    "image",
				ID:           "sol-b",
				Version:      "1.0.0",
				Digest:       solBDigest,
				Category:     "image",
				Rights:       "internal",
				Maturity:     "exploratory",
				Locales: map[string]promptrepo.LocalizedText{
					"en": {Title: "Sol B", Summary: "Second step"},
				},
				Templates: []promptrepo.TemplateRole{
					{Role: "main", Locale: "en", Path: "solutions/image/sol-b/prompts/main.en.md", Digest: solBDigest},
				},
			},
		},
	}
	cat.Digest, err = promptrepo.CanonicalCatalogDigest(cat)
	if err != nil {
		t.Fatalf("CanonicalCatalogDigest: %v", err)
	}
	catBytes, _ := json.MarshalIndent(cat, "", "  ")
	writeFile("catalog.json", catBytes)

	writeFile("recipes/valid-pipeline.json", []byte(`{
		"id": "valid-pipeline",
		"schema_version": "promptrepo.recipe.v0.1",
		"steps": [
			{
				"id": "step_one",
				"ref": "promptrepo://official/image/sol-a@1.0.0?locale=en",
				"role": "main",
				"bindings": {
					"subject": {"kind": "field", "ref": "subject"}
				}
			},
			{
				"id": "step_two",
				"ref": "promptrepo://official/image/sol-b@1.0.0?locale=en",
				"role": "main",
				"bindings": {
					"upstream_brief": {"kind": "step_output", "ref": "step_one"}
				}
			}
		]
	}`))

	writeFile("recipes/broken-pipeline.json", []byte(`{
		"id": "broken-pipeline",
		"schema_version": "promptrepo.recipe.v0.1",
		"steps": [
			{
				"id": "step_one",
				"ref": "promptrepo://official/image/sol-a@1.0.0?locale=en",
				"role": "main",
				"depends_on": ["ghost_dep"],
				"bindings": {
					"nonexistent_input": {"kind": "step_output", "ref": "ghost_output"}
				}
			},
			{
				"id": "step_dangling",
				"ref": "promptrepo://official/image/missing-solution@9.9.9?locale=en",
				"role": "main"
			}
		]
	}`))

	return root
}
