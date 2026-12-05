// Package recipe implements Weft's read-only multi-step recipe pipeline engine.
// It decodes recipes/*.json strictly via promptrepo.DecodePromptJSON, derives
// both explicit (depends_on) and implicit (step_output binding) dependency edges,
// computes Kahn topological layers and cycle diagnostics, and runs authoritative
// provider-free conformance checks via promptrepo.ValidateRecipeConformance.
package recipe

import (
	"context"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"github.com/yeisme/promptrepo"
	"github.com/yeisme/promptrepo/source"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/repo"
)

const maxRecipeFileBytes = 4 << 20 // 4 MiB safety cap per recipe JSON file

// Compile-time check that *Service satisfies kernel.RecipeService.
var _ kernel.RecipeService = (*Service)(nil)

// RepoRootResolver maps a registered repository ID to its host root directory.
type RepoRootResolver func(repoID string) (string, error)

// Service implements kernel.RecipeService for registered template repositories.
type Service struct {
	resolveRoot RepoRootResolver
}

// NewService constructs a RecipeService backed by a repository Store.
func NewService(store *repo.Store) *Service {
	return NewServiceWithResolver(func(repoID string) (string, error) {
		if store == nil {
			return "", domain.NewError(domain.ErrNotFound, "repository store is not configured")
		}
		rec, err := store.Get(repoID)
		if err != nil {
			return "", err
		}
		return rec.RootPath, nil
	})
}

// NewServiceWithResolver constructs a RecipeService with an injectable root resolver.
func NewServiceWithResolver(resolve RepoRootResolver) *Service {
	return &Service{resolveRoot: resolve}
}

// ListRecipes parses all recipes/*.json files in repoID into read-only pipelines.
func (s *Service) ListRecipes(_ context.Context, repoID string) ([]domain.Recipe, error) {
	root, err := s.repoRoot(repoID)
	if err != nil {
		return nil, err
	}
	return ListRecipesInRoot(root)
}

// GetRecipe loads a single recipe pipeline by ID (or filename stem) from repoID.
func (s *Service) GetRecipe(_ context.Context, repoID, recipeID string) (domain.Recipe, error) {
	root, err := s.repoRoot(repoID)
	if err != nil {
		return domain.Recipe{}, err
	}
	rec, _, err := LoadRecipeInRoot(root, recipeID)
	if err != nil {
		return domain.Recipe{}, err
	}
	return rec, nil
}

// CheckRecipe resolves available companion contracts in repoID and runs
// authoritative provider-free conformance via promptrepo.ValidateRecipeConformance.
func (s *Service) CheckRecipe(ctx context.Context, repoID, recipeID string) (domain.RecipeConformance, error) {
	root, err := s.repoRoot(repoID)
	if err != nil {
		return domain.RecipeConformance{}, err
	}
	return CheckRecipeInRoot(ctx, repoID, root, recipeID)
}

func (s *Service) repoRoot(repoID string) (string, error) {
	if s == nil || s.resolveRoot == nil {
		return "", domain.NewError(domain.ErrNotFound, "recipe repository resolver is not configured")
	}
	id := strings.TrimSpace(repoID)
	if id == "" || isUnsafeIdentifier(id) {
		return "", domain.NewError(domain.ErrInvalidArgument, "repository id is invalid")
	}
	return s.resolveRoot(id)
}

// ListRecipesInRoot scans <repoRoot>/recipes/*.json and returns parsed pipelines
// sorted deterministically by recipe ID (tie-broken by relative path).
func ListRecipesInRoot(repoRoot string) ([]domain.Recipe, error) {
	recipesDir, evalRoot, err := resolveRecipesDir(repoRoot)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return []domain.Recipe{}, nil
		}
		return nil, err
	}

	entries, err := os.ReadDir(recipesDir)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return []domain.Recipe{}, nil
		}
		return nil, domain.WrapError(domain.ErrInternal, "failed to list recipes directory", err)
	}

	names := make([]string, 0, len(entries))
	for _, e := range entries {
		if e.IsDir() || !strings.HasSuffix(e.Name(), ".json") {
			continue
		}
		names = append(names, e.Name())
	}
	sort.Strings(names)

	out := make([]domain.Recipe, 0, len(names))
	for _, name := range names {
		raw, err := readRecipeFileJailed(evalRoot, recipesDir, name)
		if err != nil {
			return nil, err
		}
		relPath := "recipes/" + name
		rec, _, err := ParseRecipeJSON(raw, relPath)
		if err != nil {
			return nil, err
		}
		out = append(out, rec)
	}

	sort.Slice(out, func(i, j int) bool {
		if out[i].ID != out[j].ID {
			return out[i].ID < out[j].ID
		}
		return out[i].RelPath < out[j].RelPath
	})
	return out, nil
}

// LoadRecipeInRoot locates and strictly decodes a single recipe by ID or filename stem.
func LoadRecipeInRoot(repoRoot, recipeID string) (domain.Recipe, promptrepo.RecipeV1, error) {
	id := strings.TrimSpace(recipeID)
	if id == "" || isUnsafeIdentifier(id) {
		return domain.Recipe{}, promptrepo.RecipeV1{}, domain.NewError(domain.ErrInvalidArgument, "recipe id is invalid")
	}

	recipesDir, evalRoot, err := resolveRecipesDir(repoRoot)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return domain.Recipe{}, promptrepo.RecipeV1{}, domain.NewError(domain.ErrNotFound, "recipe not found")
		}
		return domain.Recipe{}, promptrepo.RecipeV1{}, err
	}

	// Fast path: <recipeID>.json exists directly.
	directName := id + ".json"
	if raw, readErr := readRecipeFileJailed(evalRoot, recipesDir, directName); readErr == nil {
		rec, rv, parseErr := ParseRecipeJSON(raw, "recipes/"+directName)
		if parseErr != nil {
			return domain.Recipe{}, promptrepo.RecipeV1{}, parseErr
		}
		if rec.ID == id || strings.TrimSuffix(directName, ".json") == id {
			return rec, rv, nil
		}
	}

	entries, err := os.ReadDir(recipesDir)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return domain.Recipe{}, promptrepo.RecipeV1{}, domain.NewError(domain.ErrNotFound, "recipe not found")
		}
		return domain.Recipe{}, promptrepo.RecipeV1{}, domain.WrapError(domain.ErrInternal, "failed to read recipes directory", err)
	}

	names := make([]string, 0, len(entries))
	for _, e := range entries {
		if !e.IsDir() && strings.HasSuffix(e.Name(), ".json") {
			names = append(names, e.Name())
		}
	}
	sort.Strings(names)

	for _, name := range names {
		raw, readErr := readRecipeFileJailed(evalRoot, recipesDir, name)
		if readErr != nil {
			return domain.Recipe{}, promptrepo.RecipeV1{}, readErr
		}
		rec, rv, parseErr := ParseRecipeJSON(raw, "recipes/"+name)
		if parseErr != nil {
			continue
		}
		if rec.ID == id || strings.TrimSuffix(name, ".json") == id {
			return rec, rv, nil
		}
	}

	return domain.Recipe{}, promptrepo.RecipeV1{}, domain.NewError(domain.ErrNotFound, "recipe not found")
}

// ParseRecipeJSON strictly decodes raw JSON via promptrepo.DecodePromptJSON
// and builds the read-only pipeline view with explicit+implicit edges and layers.
func ParseRecipeJSON(raw []byte, relPath string) (domain.Recipe, promptrepo.RecipeV1, error) {
	if len(raw) == 0 || len(raw) > maxRecipeFileBytes {
		return domain.Recipe{}, promptrepo.RecipeV1{}, domain.NewError(domain.ErrInvalidArgument, "recipe file is empty or exceeds size limit")
	}
	var rv promptrepo.RecipeV1
	if err := promptrepo.DecodePromptJSON(raw, &rv); err != nil {
		return domain.Recipe{}, promptrepo.RecipeV1{}, domain.WrapError(domain.ErrInvalidArgument, "recipe JSON failed strict promptrepo decoding", err)
	}
	return BuildRecipePipeline(rv, relPath), rv, nil
}

// BuildRecipePipeline projects a promptrepo.RecipeV1 into a domain.Recipe with
// explicit depends_on edges, implicit step_output binding edges, Kahn topological
// layers, and cycle detection.
func BuildRecipePipeline(rv promptrepo.RecipeV1, relPath string) domain.Recipe {
	steps := make([]domain.RecipeStep, len(rv.Steps))
	stepIndex := make(map[string]int, len(rv.Steps))
	for i, s := range rv.Steps {
		if _, exists := stepIndex[s.ID]; !exists {
			stepIndex[s.ID] = i
		}
		role, locale := resolveStepRoleAndLocale(s)
		steps[i] = domain.RecipeStep{
			ID:        s.ID,
			Ref:       s.Ref,
			Role:      role,
			Locale:    locale,
			DependsOn: append([]string(nil), s.DependsOn...),
			Bindings:  convertStepBindings(s.Bindings),
			Layer:     -1,
		}
	}

	edges := extractRecipeEdges(rv.Steps, stepIndex)
	layers, stepLayers, hasCycle := computeKahnLayers(steps, edges)
	for i := range steps {
		if layer, ok := stepLayers[steps[i].ID]; ok {
			steps[i].Layer = layer
		}
	}

	// Cross-check with authoritative promptrepo.RecipeOrder for cycle consistency.
	if !hasCycle {
		if _, err := promptrepo.RecipeOrder(rv); err != nil && strings.Contains(err.Error(), "RECIPE_CYCLE") {
			hasCycle = true
		}
	}

	var presets map[string]map[string]any
	if len(rv.Presets) > 0 {
		presets = make(map[string]map[string]any, len(rv.Presets))
		for k, v := range rv.Presets {
			cp := make(map[string]any, len(v))
			for fk, fv := range v {
				cp[fk] = fv
			}
			presets[k] = cp
		}
	}

	return domain.Recipe{
		ID:            rv.ID,
		SchemaVersion: rv.SchemaVersion,
		RelPath:       relPath,
		Steps:         steps,
		Edges:         edges,
		Layers:        layers,
		Presets:       presets,
		HasCycle:      hasCycle,
	}
}

// CheckRecipeInRoot loads the recipe and repository catalog, populates available
// companion contracts & inputs for all resolvable step refs, and runs
// authoritative promptrepo.ValidateRecipeConformance plus catalog/graph diagnostics.
func CheckRecipeInRoot(ctx context.Context, repoID, repoRoot, recipeID string) (domain.RecipeConformance, error) {
	parsedRecipe, rv, err := LoadRecipeInRoot(repoRoot, recipeID)
	if err != nil {
		return domain.RecipeConformance{}, err
	}

	syncRes, err := repo.LoadCatalogStrict(ctx, repoID, repoRoot)
	if err != nil {
		return domain.RecipeConformance{}, err
	}

	evalRoot, err := filepath.EvalSymlinks(filepath.Clean(repoRoot))
	if err != nil {
		return domain.RecipeConformance{}, domain.WrapError(domain.ErrNotFound, "repository directory is not accessible", err)
	}
	profile := promptrepo.RepositoryProfile{
		ID:         repoID,
		Source:     (&url.URL{Scheme: "file", Path: filepath.ToSlash(evalRoot)}).String(),
		SourceKind: "file",
		Enabled:    true,
	}

	return CheckRecipeAgainstCatalog(ctx, profile, syncRes.Catalog, parsedRecipe, rv), nil
}

// CheckRecipeAgainstCatalog performs authoritative conformance validation of a
// decoded recipe against an already-loaded promptrepo.Catalog and local profile.
func CheckRecipeAgainstCatalog(
	ctx context.Context,
	profile promptrepo.RepositoryProfile,
	catalog promptrepo.Catalog,
	parsedRecipe domain.Recipe,
	rv promptrepo.RecipeV1,
) domain.RecipeConformance {
	req := promptrepo.RecipeConformanceRequest{
		Recipe:                  rv,
		AvailableContracts:      make(map[string]promptrepo.TemplateContract),
		AvailableContractInputs: make(map[string][]promptrepo.InputDefinition),
		ContractMetadata:        make(map[string]promptrepo.RecipeContractMetadata),
	}

	var extraFindings []domain.RecipeFinding
	adapter := source.LocalAdapter{}

	defaultLocale := strings.TrimSpace(catalog.Repository.DefaultLocale)
	if defaultLocale == "" {
		defaultLocale = "en"
	}

	for _, step := range rv.Steps {
		parsedRef, parseErr := promptrepo.ParseRef(step.Ref)
		if parseErr != nil {
			// ValidateRecipeConformance will emit REF_INVALID for malformed refs.
			continue
		}

		if catalog.Repository.ID != "" && parsedRef.RepositoryID != catalog.Repository.ID {
			extraFindings = append(extraFindings, domain.RecipeFinding{
				Code:     "REF_NOT_FOUND",
				Severity: "error",
				Step:     step.ID,
				Ref:      step.Ref,
				Message:  fmt.Sprintf("step ref targets repository %q which does not match repository %q", parsedRef.RepositoryID, catalog.Repository.ID),
			})
			continue
		}

		effectiveRole, effectiveLocale := resolveStepRoleAndLocale(step)
		if effectiveRole == "" {
			effectiveRole = "main"
		}
		if effectiveLocale == "" {
			effectiveLocale = defaultLocale
		}

		sol := findCatalogSolution(catalog.Solutions, parsedRef.PackageID, parsedRef.SolutionID, parsedRef.Version)
		if sol == nil {
			extraFindings = append(extraFindings, domain.RecipeFinding{
				Code:     "REF_NOT_FOUND",
				Severity: "error",
				Step:     step.ID,
				Ref:      step.Ref,
				Message:  "step ref does not resolve to any solution/version in repository catalog",
			})
			continue
		}

		tmpl := findCatalogTemplate(sol.Templates, effectiveRole, effectiveLocale)
		if tmpl == nil {
			extraFindings = append(extraFindings, domain.RecipeFinding{
				Code:     "REF_TEMPLATE_NOT_FOUND",
				Severity: "error",
				Step:     step.ID,
				Ref:      step.Ref,
				Message:  fmt.Sprintf("template role=%q locale=%q not found in solution %s/%s@%s", effectiveRole, effectiveLocale, sol.PackageID, sol.ID, sol.Version),
			})
			continue
		}

		compPath, compErr := promptrepo.TemplateContractCompanionPath(*tmpl)
		if compErr != nil {
			continue
		}
		rawComp, readErr := adapter.ReadCompanion(ctx, profile, promptrepo.SnapshotMetadata{}, compPath, "")
		if readErr != nil {
			// Solution template exists in catalog without a companion contract; skip strict input check.
			continue
		}
		doc, decErr := promptrepo.DecodeTemplateContractDocument(rawComp)
		if decErr != nil {
			extraFindings = append(extraFindings, domain.RecipeFinding{
				Code:     "CONTRACT_INVALID",
				Severity: "error",
				Step:     step.ID,
				Ref:      step.Ref,
				Message:  "companion template contract failed strict decoding",
			})
			continue
		}

		inputs := doc.Inputs
		if inputs == nil {
			inputs = []promptrepo.InputDefinition{}
		}
		contract := promptrepo.TemplateContract{
			Digest:      doc.Digest,
			Inputs:      inputs,
			License:     doc.License,
			Permissions: append([]string(nil), doc.Permissions...),
		}
		req.AvailableContracts[step.ID] = contract
		req.AvailableContractInputs[step.ID] = inputs
		req.ContractMetadata[step.ID] = promptrepo.RecipeContractMetadata{
			Ref:      step.Ref,
			Role:     tmpl.Role,
			Locale:   tmpl.Locale,
			Inputs:   inputs,
			Contract: &contract,
		}
	}

	prRes := promptrepo.ValidateRecipeConformance(req)

	findings := make([]domain.RecipeFinding, 0, len(prRes.Findings)+len(extraFindings)+1)
	hasCycleFinding := false
	for _, f := range prRes.Findings {
		if f.Code == "RECIPE_CYCLE" {
			hasCycleFinding = true
		}
		findings = append(findings, domain.RecipeFinding{
			Code:     f.Code,
			Severity: f.Severity,
			Step:     f.Step,
			Field:    f.Field,
			Ref:      f.Ref,
			Message:  f.Message,
		})
	}
	findings = append(findings, extraFindings...)

	// Ensure Kahn cycle detection is always surfaced as a RECIPE_CYCLE finding.
	if parsedRecipe.HasCycle && !hasCycleFinding {
		findings = append(findings, domain.RecipeFinding{
			Code:     "RECIPE_CYCLE",
			Severity: "error",
			Message:  "recipe dependency graph contains a cycle",
		})
		hasCycleFinding = true
	}

	// Flag completely isolated steps in multi-step recipes as warnings.
	if len(parsedRecipe.Steps) > 1 {
		connected := make(map[string]bool, len(parsedRecipe.Steps))
		for _, e := range parsedRecipe.Edges {
			connected[e.From] = true
			connected[e.To] = true
		}
		for _, st := range parsedRecipe.Steps {
			if !connected[st.ID] {
				findings = append(findings, domain.RecipeFinding{
					Code:     "STEP_UNREACHABLE",
					Severity: "warning",
					Step:     st.ID,
					Ref:      st.Ref,
					Message:  "step has no incoming or outgoing dependencies in multi-step recipe",
				})
			}
		}
	}

	sortFindings(findings)

	hasError := false
	for _, f := range findings {
		if f.Severity == "error" {
			hasError = true
			break
		}
	}

	order := append([]string(nil), prRes.Order...)
	if parsedRecipe.HasCycle || hasCycleFinding {
		order = nil
	}

	schemaVer := prRes.SchemaVersion
	if schemaVer == "" {
		schemaVer = promptrepo.RecipeConformanceSchemaV1
	}

	return domain.RecipeConformance{
		SchemaVersion: schemaVer,
		Conformant:    !hasError,
		Valid:         !hasError,
		Order:         order,
		Findings:      findings,
	}
}

func resolveStepRoleAndLocale(step promptrepo.RecipeStepV1) (role, locale string) {
	role = strings.TrimSpace(step.Role)
	locale = strings.TrimSpace(step.Locale)

	if parsed, err := promptrepo.ParseRef(step.Ref); err == nil {
		if locale == "" {
			locale = parsed.Locale
		}
	}
	if u, err := url.Parse(strings.TrimSpace(step.Ref)); err == nil {
		if role == "" {
			role = strings.TrimSpace(u.Query().Get("role"))
		}
		if locale == "" {
			locale = strings.TrimSpace(u.Query().Get("locale"))
		}
	}
	if role == "" {
		role = "main"
	}
	return role, locale
}

func convertStepBindings(raw map[string]promptrepo.InputBindingV1) []domain.RecipeBinding {
	if len(raw) == 0 {
		return nil
	}
	names := make([]string, 0, len(raw))
	for k := range raw {
		names = append(names, k)
	}
	sort.Strings(names)

	out := make([]domain.RecipeBinding, 0, len(names))
	for _, name := range names {
		b := raw[name]
		rb := domain.RecipeBinding{
			Input:      name,
			SourceKind: b.Kind,
		}
		if b.Kind == "step_output" {
			rb.FromStep = b.Ref
			rb.FromField = "output"
		} else {
			rb.FromField = b.Ref
		}
		out = append(out, rb)
	}
	return out
}

func extractRecipeEdges(steps []promptrepo.RecipeStepV1, stepIndex map[string]int) []domain.RecipeEdge {
	edges := make([]domain.RecipeEdge, 0)

	for _, step := range steps {
		// Group step_output bindings by upstream step ID, sorted by input field name.
		boundFieldsByStep := make(map[string][]string)
		bindingNames := make([]string, 0, len(step.Bindings))
		for field := range step.Bindings {
			bindingNames = append(bindingNames, field)
		}
		sort.Strings(bindingNames)
		for _, field := range bindingNames {
			b := step.Bindings[field]
			if b.Kind == "step_output" && strings.TrimSpace(b.Ref) != "" {
				boundFieldsByStep[b.Ref] = append(boundFieldsByStep[b.Ref], field)
			}
		}

		// 1. Explicit depends_on edges.
		explicitSeen := make(map[string]bool, len(step.DependsOn))
		for _, dep := range step.DependsOn {
			dep = strings.TrimSpace(dep)
			if dep == "" || explicitSeen[dep] {
				continue
			}
			explicitSeen[dep] = true
			if fields := boundFieldsByStep[dep]; len(fields) > 0 {
				for _, field := range fields {
					edges = append(edges, domain.RecipeEdge{
						From:  dep,
						To:    step.ID,
						Kind:  domain.RecipeEdgeExplicit,
						Field: field,
					})
				}
			} else {
				edges = append(edges, domain.RecipeEdge{
					From: dep,
					To:   step.ID,
					Kind: domain.RecipeEdgeExplicit,
				})
			}
		}

		// 2. Implicit step_output binding edges not declared in depends_on.
		for _, field := range bindingNames {
			b := step.Bindings[field]
			if b.Kind != "step_output" {
				continue
			}
			from := strings.TrimSpace(b.Ref)
			if from == "" || explicitSeen[from] {
				continue
			}
			edges = append(edges, domain.RecipeEdge{
				From:  from,
				To:    step.ID,
				Kind:  domain.RecipeEdgeImplicit,
				Field: field,
			})
		}
	}

	sort.SliceStable(edges, func(i, j int) bool {
		ti, oki := stepIndex[edges[i].To]
		tj, okj := stepIndex[edges[j].To]
		if oki && okj && ti != tj {
			return ti < tj
		}
		if edges[i].To != edges[j].To {
			return edges[i].To < edges[j].To
		}
		if edges[i].Kind != edges[j].Kind {
			return edges[i].Kind == domain.RecipeEdgeExplicit
		}
		if edges[i].From != edges[j].From {
			return edges[i].From < edges[j].From
		}
		return edges[i].Field < edges[j].Field
	})

	return edges
}

func computeKahnLayers(steps []domain.RecipeStep, edges []domain.RecipeEdge) ([][]string, map[string]int, bool) {
	if len(steps) == 0 {
		return nil, map[string]int{}, false
	}

	orderIdx := make(map[string]int, len(steps))
	uniqueIDs := make([]string, 0, len(steps))
	for i, s := range steps {
		if _, exists := orderIdx[s.ID]; exists {
			continue
		}
		orderIdx[s.ID] = i
		uniqueIDs = append(uniqueIDs, s.ID)
	}

	inDegree := make(map[string]int, len(uniqueIDs))
	adj := make(map[string][]string, len(uniqueIDs))
	edgeSeen := make(map[[2]string]bool, len(edges))
	hasSelfLoop := false

	for _, id := range uniqueIDs {
		inDegree[id] = 0
	}

	for _, e := range edges {
		if _, okFrom := orderIdx[e.From]; !okFrom {
			continue
		}
		if _, okTo := orderIdx[e.To]; !okTo {
			continue
		}
		if e.From == e.To {
			hasSelfLoop = true
		}
		pair := [2]string{e.From, e.To}
		if edgeSeen[pair] {
			continue
		}
		edgeSeen[pair] = true
		adj[e.From] = append(adj[e.From], e.To)
		inDegree[e.To]++
	}

	sortByDecl := func(ids []string) {
		sort.Slice(ids, func(i, j int) bool {
			if orderIdx[ids[i]] != orderIdx[ids[j]] {
				return orderIdx[ids[i]] < orderIdx[ids[j]]
			}
			return ids[i] < ids[j]
		})
	}

	current := make([]string, 0)
	for _, id := range uniqueIDs {
		if inDegree[id] == 0 {
			current = append(current, id)
		}
	}
	sortByDecl(current)

	layers := make([][]string, 0)
	stepLayers := make(map[string]int, len(uniqueIDs))
	visited := 0

	for len(current) > 0 {
		layerIdx := len(layers)
		layerCopy := append([]string(nil), current...)
		layers = append(layers, layerCopy)

		next := make([]string, 0)
		for _, u := range current {
			stepLayers[u] = layerIdx
			visited++
			for _, v := range adj[u] {
				inDegree[v]--
				if inDegree[v] == 0 {
					next = append(next, v)
				}
			}
		}
		sortByDecl(next)
		current = next
	}

	hasCycle := hasSelfLoop || visited < len(uniqueIDs)
	return layers, stepLayers, hasCycle
}

func findCatalogSolution(solutions []promptrepo.Solution, pkgID, solID, version string) *promptrepo.Solution {
	for i := range solutions {
		s := &solutions[i]
		if s.PackageID == pkgID && s.ID == solID && s.Version == version {
			return s
		}
	}
	return nil
}

func findCatalogTemplate(templates []promptrepo.TemplateRole, role, locale string) *promptrepo.TemplateRole {
	for i := range templates {
		t := &templates[i]
		if t.Role == role && t.Locale == locale {
			return t
		}
	}
	return nil
}

func sortFindings(findings []domain.RecipeFinding) {
	sevRank := func(s string) int {
		switch s {
		case "error":
			return 0
		case "warning":
			return 1
		default:
			return 2
		}
	}
	sort.SliceStable(findings, func(i, j int) bool {
		a, b := findings[i], findings[j]
		if sevRank(a.Severity) != sevRank(b.Severity) {
			return sevRank(a.Severity) < sevRank(b.Severity)
		}
		if a.Step != b.Step {
			return a.Step < b.Step
		}
		if a.Field != b.Field {
			return a.Field < b.Field
		}
		if a.Code != b.Code {
			return a.Code < b.Code
		}
		if a.Ref != b.Ref {
			return a.Ref < b.Ref
		}
		return a.Message < b.Message
	})
}

func resolveRecipesDir(repoRoot string) (recipesDir string, evalRoot string, err error) {
	evalRoot, err = filepath.EvalSymlinks(filepath.Clean(repoRoot))
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return "", "", domain.NewError(domain.ErrNotFound, "repository directory not found")
		}
		return "", "", domain.WrapError(domain.ErrPathDenied, "repository directory is not accessible", err)
	}
	candidate := filepath.Join(evalRoot, "recipes")
	evalDir, err := filepath.EvalSymlinks(candidate)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return "", evalRoot, os.ErrNotExist
		}
		return "", evalRoot, domain.WrapError(domain.ErrPathDenied, "recipes directory is not accessible", err)
	}
	if !isWithinRoot(evalRoot, evalDir) {
		return "", evalRoot, domain.NewError(domain.ErrPathDenied, "recipes directory escapes repository root")
	}
	info, err := os.Stat(evalDir)
	if err != nil || !info.IsDir() {
		return "", evalRoot, os.ErrNotExist
	}
	return evalDir, evalRoot, nil
}

func readRecipeFileJailed(evalRoot, recipesDir, name string) ([]byte, error) {
	if isUnsafeIdentifier(name) {
		return nil, domain.NewError(domain.ErrPathDenied, "invalid recipe filename")
	}
	candidate := filepath.Join(recipesDir, name)
	evalFile, err := filepath.EvalSymlinks(candidate)
	if err != nil {
		return nil, err
	}
	if !isWithinRoot(evalRoot, evalFile) {
		return nil, domain.NewError(domain.ErrPathDenied, "recipe file escapes repository root")
	}
	info, err := os.Stat(evalFile)
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() {
		return nil, domain.NewError(domain.ErrInvalidArgument, "recipe entry is not a regular file")
	}
	if info.Size() > maxRecipeFileBytes {
		return nil, domain.NewError(domain.ErrPayloadTooLarge, "recipe file exceeds size limit")
	}
	return os.ReadFile(evalFile)
}

func isWithinRoot(root, target string) bool {
	rel, err := filepath.Rel(root, target)
	if err != nil {
		return false
	}
	if rel == "." {
		return true
	}
	return rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator))
}

func isUnsafeIdentifier(s string) bool {
	return s == "" ||
		strings.Contains(s, "/") ||
		strings.Contains(s, `\`) ||
		strings.Contains(s, "..") ||
		strings.ContainsRune(s, '\x00')
}
