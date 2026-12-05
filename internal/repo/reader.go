package repo

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/yeisme/promptrepo"
	"github.com/yeisme/promptrepo/source"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/fsx"
	"github.com/yeisme/weft/internal/gitx"
	"github.com/yeisme/weft/internal/registry"
)

// standardSolutionJSONKeys enumerates modeled keys in solution.json so any other
// top-level key (e.g. realtexture_recipe, refsheet_spec) is preserved read-only
// in Solution.Extensions.
var standardSolutionJSONKeys = map[string]struct{}{
	"schema_version": {},
	"repository_id":  {},
	"package_id":     {},
	"id":             {},
	"version":        {},
	"digest":         {},
	"category":       {},
	"tags":           {},
	"capabilities":   {},
	"rights":         {},
	"maturity":       {},
	"locales":        {},
	"templates":      {},
}

// ListQuery filters and paginates solutions within a repository.
type ListQuery struct {
	Query    string
	Category string
	Tag      string
	Maturity string
	Consumer string
	Modality string
	Cursor   string
	Limit    int
}

// SolutionPage holds a single page of solutions.
type SolutionPage struct {
	Items      []domain.Solution
	Total      int
	NextCursor string
}

// PreviewInput specifies inputs for consumer-identical prompt rendering.
type PreviewInput struct {
	Key            domain.SolutionKey
	Role           string
	Locale         string
	PromptOverride string
	Variables      map[string]any
}

// PreviewIssue describes a validation or missing-variable problem during preview.
type PreviewIssue struct {
	Code    string
	Field   string
	Message string
}

// PreviewResult contains rendered text and contract validation diagnostics.
type PreviewResult struct {
	Rendered     string
	Placeholders []string
	Missing      []string
	Issues       []PreviewIssue
	Ready        bool
}

// CheckStepResult summarizes one check inside CheckRepo.
type CheckStepResult struct {
	OK      bool            `json:"ok"`
	Message string          `json:"message,omitempty"`
	Details json.RawMessage `json:"details,omitempty"`
}

// CheckResult reports both template-registry catalog validation and promptrepo strict consumer decode.
type CheckResult struct {
	RepoID          string          `json:"repo_id"`
	OK              bool            `json:"ok"`
	CatalogValidate CheckStepResult `json:"catalog_validate"`
	ConsumerStrict  CheckStepResult `json:"consumer_strict"`
	SolutionCount   int             `json:"solution_count"`
	CatalogDigest   string          `json:"catalog_digest,omitempty"`
}

// Reader provides strict in-process read access to template repositories using
// github.com/yeisme/promptrepo v0.7.0 plus extensions, contracts, fixtures,
// tutorials, locale mirrors, placeholder consistency, and Merkle revisions.
type Reader struct {
	store *Store
	reg   *registry.Adapter
}

// NewReader constructs a Reader backed by store and an optional registry adapter
// (used by CheckRepo for catalog validation).
func NewReader(store *Store, reg *registry.Adapter) *Reader {
	return &Reader{store: store, reg: reg}
}

// LoadCatalogStrict strictly loads and verifies catalog.json from repoRoot via
// promptrepo's source.LocalAdapter.Sync (the exact consumer decoder).
func LoadCatalogStrict(ctx context.Context, repoID, repoRoot string) (source.SyncResult, error) {
	profile, err := localProfile(repoID, repoRoot)
	if err != nil {
		return source.SyncResult{}, err
	}
	res, err := (source.LocalAdapter{}).Sync(ctx, profile, "")
	if err != nil {
		return source.SyncResult{}, mapPromptrepoError(err, "failed to load repository catalog")
	}
	return res, nil
}

func localProfile(repoID, repoRoot string) (promptrepo.RepositoryProfile, error) {
	evalRoot, err := filepath.EvalSymlinks(filepath.Clean(repoRoot))
	if err != nil {
		return promptrepo.RepositoryProfile{}, domain.WrapError(domain.ErrNotFound, "repository directory is not available", err)
	}
	fileURL := (&url.URL{Scheme: "file", Path: filepath.ToSlash(evalRoot)}).String()
	return promptrepo.RepositoryProfile{
		ID:         repoID,
		Source:     fileURL,
		SourceKind: "file",
		Enabled:    true,
	}, nil
}

// ListSolutions loads the catalog strictly, filters by q, and returns paginated solutions.
func (r *Reader) ListSolutions(ctx context.Context, repoID string, q ListQuery) (SolutionPage, error) {
	rec, err := r.store.Get(repoID)
	if err != nil {
		return SolutionPage{}, err
	}
	syncRes, err := LoadCatalogStrict(ctx, rec.ID, rec.RootPath)
	if err != nil {
		return SolutionPage{}, err
	}
	commitTimes, _ := gitx.LastCommitUnixMap(ctx, rec.RootPath, "solutions")

	filtered := make([]domain.Solution, 0, len(syncRes.Catalog.Solutions))
	for _, psol := range syncRes.Catalog.Solutions {
		sol := buildSolutionSummary(ctx, rec.ID, rec.RootPath, syncRes.Catalog, psol, commitTimes)
		if !matchesListQuery(sol, q) {
			continue
		}
		filtered = append(filtered, sol)
	}

	sort.Slice(filtered, func(i, j int) bool {
		if filtered[i].Key.Package != filtered[j].Key.Package {
			return filtered[i].Key.Package < filtered[j].Key.Package
		}
		return filtered[i].Key.ID < filtered[j].Key.ID
	})

	total := len(filtered)
	offset := parseCursor(q.Cursor)
	if offset < 0 {
		offset = 0
	}
	if offset > total {
		offset = total
	}
	limit := q.Limit
	if limit <= 0 {
		limit = total
	}
	end := offset + limit
	if end > total {
		end = total
	}
	nextCursor := ""
	if end < total {
		nextCursor = strconv.Itoa(end)
	}
	return SolutionPage{
		Items:      filtered[offset:end],
		Total:      total,
		NextCursor: nextCursor,
	}, nil
}

// GetSolution loads the full hydrated solution including extensions, companion contracts,
// live DigestFresh, bidirectional placeholder consistency, fixtures, tutorials,
// git-timestamp locale mirror status, and Merkle revision.
func (r *Reader) GetSolution(ctx context.Context, key domain.SolutionKey) (domain.Solution, error) {
	rec, err := r.store.Get(key.Repo)
	if err != nil {
		return domain.Solution{}, err
	}
	return LoadSolutionDetail(ctx, rec.ID, rec.RootPath, key.Package, key.ID)
}

// LoadSolutionDetail loads a single solution from repoRoot with full hydration.
func LoadSolutionDetail(ctx context.Context, repoID, repoRoot, pkg, id string) (domain.Solution, error) {
	syncRes, err := LoadCatalogStrict(ctx, repoID, repoRoot)
	if err != nil {
		return domain.Solution{}, err
	}
	profile, err := localProfile(repoID, repoRoot)
	if err != nil {
		return domain.Solution{}, err
	}
	var found *promptrepo.Solution
	for i := range syncRes.Catalog.Solutions {
		s := &syncRes.Catalog.Solutions[i]
		if s.PackageID == pkg && s.ID == id {
			found = s
			break
		}
	}
	if found == nil {
		return domain.Solution{}, domain.NewError(domain.ErrNotFound, "solution not found")
	}

	solRelDir := "solutions/" + pkg + "/" + id
	rev, err := ComputeSolutionRevision(repoRoot, solRelDir)
	if err != nil {
		return domain.Solution{}, err
	}
	exts, _ := readSolutionExtensions(repoRoot, solRelDir)

	sol := domain.Solution{
		Key:          domain.SolutionKey{Repo: repoID, Package: found.PackageID, ID: found.ID},
		Version:      found.Version,
		Digest:       found.Digest,
		Category:     found.Category,
		Maturity:     found.Maturity,
		Rights:       found.Rights,
		Tags:         append([]string(nil), found.Tags...),
		Capabilities: append([]string(nil), found.Capabilities...),
		Locales:      convertLocales(found.Locales),
		Extensions:   exts,
		Revision:     rev,
	}

	roleGroups := groupTemplatesByRole(found.Templates)
	roles := make([]domain.Role, 0, len(roleGroups))
	for _, rg := range roleGroups {
		role := hydrateRole(ctx, repoRoot, profile, syncRes.Catalog, *found, solRelDir, rg.name, rg.templates)
		roles = append(roles, role)
	}
	sol.Roles = roles
	return sol, nil
}

// ReadFile reads any root-jailed file inside a solution directory with SHA-256 ETag and ReadOnly flag.
func (r *Reader) ReadFile(_ context.Context, key domain.SolutionKey, relPath string) (domain.FileContent, error) {
	rec, err := r.store.Get(key.Repo)
	if err != nil {
		return domain.FileContent{}, err
	}
	solRelDir := "solutions/" + key.Package + "/" + key.ID
	w := fsx.NewWriter("")
	return w.ReadHumanFile(context.Background(), rec.RootPath, solRelDir, relPath)
}

// Revision computes the live Merkle revision of solutions/<pkg>/<id>.
func (r *Reader) Revision(_ context.Context, key domain.SolutionKey) (domain.Revision, error) {
	rec, err := r.store.Get(key.Repo)
	if err != nil {
		return domain.Revision{}, err
	}
	return ComputeSolutionRevision(rec.RootPath, "solutions/"+key.Package+"/"+key.ID)
}

// Facets aggregates all facets dynamically directly from the loaded promptrepo catalog.
func (r *Reader) Facets(ctx context.Context, repoID string) (domain.RepoFacets, error) {
	rec, err := r.store.Get(repoID)
	if err != nil {
		return domain.RepoFacets{}, err
	}
	syncRes, err := LoadCatalogStrict(ctx, rec.ID, rec.RootPath)
	if err != nil {
		return domain.RepoFacets{}, err
	}
	return AggregateFacets(syncRes.Catalog), nil
}

// AggregateFacets builds dynamic facet counts directly from a promptrepo.Catalog.
func AggregateFacets(catalog promptrepo.Catalog) domain.RepoFacets {
	categories := map[string]int{}
	maturities := map[string]int{}
	tags := map[string]int{}
	capabilities := map[string]int{}
	rights := map[string]int{}
	locales := map[string]int{}

	for _, sol := range catalog.Solutions {
		if sol.Category != "" {
			categories[sol.Category]++
		}
		if sol.Maturity != "" {
			maturities[sol.Maturity]++
		}
		if sol.Rights != "" {
			rights[sol.Rights]++
		}
		seenTags := map[string]struct{}{}
		for _, t := range sol.Tags {
			if t == "" {
				continue
			}
			if _, ok := seenTags[t]; !ok {
				seenTags[t] = struct{}{}
				tags[t]++
			}
		}
		seenCaps := map[string]struct{}{}
		for _, c := range sol.Capabilities {
			if c == "" {
				continue
			}
			if _, ok := seenCaps[c]; !ok {
				seenCaps[c] = struct{}{}
				capabilities[c]++
			}
		}
		seenLoc := map[string]struct{}{}
		for loc := range sol.Locales {
			if loc != "" {
				seenLoc[loc] = struct{}{}
			}
		}
		for _, tmpl := range sol.Templates {
			if tmpl.Locale != "" {
				seenLoc[tmpl.Locale] = struct{}{}
			}
		}
		for loc := range seenLoc {
			locales[loc]++
		}
	}

	return domain.RepoFacets{
		Categories:   bucketsFromMap(categories),
		Maturities:   bucketsFromMap(maturities),
		Tags:         bucketsFromMap(tags),
		Capabilities: bucketsFromMap(capabilities),
		Rights:       bucketsFromMap(rights),
		Locales:      bucketsFromMap(locales),
	}
}

// PreviewRender renders a prompt using promptrepo.RenderTemplate + ValidateInputValues
// for 100% consumer-identical semantics and zero double-expansion.
func (r *Reader) PreviewRender(ctx context.Context, in PreviewInput) (PreviewResult, error) {
	rec, err := r.store.Get(in.Key.Repo)
	if err != nil {
		return PreviewResult{}, err
	}
	return RenderSolutionPreview(ctx, rec.ID, rec.RootPath, in)
}

// RenderSolutionPreview renders a prompt directly from repoRoot using promptrepo.RenderTemplate.
func RenderSolutionPreview(ctx context.Context, repoID, repoRoot string, in PreviewInput) (PreviewResult, error) {
	roleName := in.Role
	if roleName == "" {
		roleName = "main"
	}
	locale := in.Locale
	if locale == "" {
		locale = "en"
	}

	profile, err := localProfile(repoID, repoRoot)
	if err != nil {
		return PreviewResult{}, err
	}
	syncRes, err := LoadCatalogStrict(ctx, repoID, repoRoot)
	if err != nil {
		return PreviewResult{}, err
	}

	var matchedTemplate *promptrepo.TemplateRole
	for i := range syncRes.Catalog.Solutions {
		s := &syncRes.Catalog.Solutions[i]
		if s.PackageID != in.Key.Package || s.ID != in.Key.ID {
			continue
		}
		for j := range s.Templates {
			t := &s.Templates[j]
			if t.Role == roleName && t.Locale == locale {
				matchedTemplate = t
				break
			}
		}
		if matchedTemplate == nil {
			for j := range s.Templates {
				t := &s.Templates[j]
				if t.Role == roleName {
					matchedTemplate = t
					break
				}
			}
		}
		break
	}

	body := in.PromptOverride
	if body == "" {
		if matchedTemplate == nil {
			return PreviewResult{}, domain.NewError(domain.ErrNotFound, "prompt template not found for role and locale")
		}
		fc, readErr := fsx.ReadSolutionFile(repoRoot, matchedTemplate.Path)
		if readErr != nil {
			return PreviewResult{}, readErr
		}
		body = fc.Content
	}

	var inputs []promptrepo.InputDefinition
	if matchedTemplate != nil {
		if compPath, compErr := promptrepo.TemplateContractCompanionPath(*matchedTemplate); compErr == nil {
			if rawComp, readErr := (source.LocalAdapter{}).ReadCompanion(ctx, profile, promptrepo.SnapshotMetadata{}, compPath, ""); readErr == nil {
				if doc, decErr := promptrepo.DecodeTemplateContractDocument(rawComp); decErr == nil {
					inputs = doc.Inputs
				}
			}
		}
	}

	return RenderTemplateBody(body, inputs, in.Variables)
}

// RenderTemplateBody executes promptrepo.ValidateInputValues and promptrepo.RenderTemplate
// over raw template text and contract inputs with single-pass {{var}} substitution (no ${var}).
func RenderTemplateBody(body string, inputs []promptrepo.InputDefinition, values map[string]any) (PreviewResult, error) {
	placeholders, _ := ExtractPlaceholders(body)

	// Explicitly run ValidateInputValues + RenderTemplate for exact consumer parity.
	validation := promptrepo.ValidateInputValues(inputs, values)
	rendered, err := promptrepo.RenderTemplate(promptrepo.RenderRequest{
		Template: body,
		Inputs:   inputs,
		Values:   values,
	})
	if err != nil {
		return PreviewResult{}, mapPromptrepoError(err, "contract input definitions are invalid")
	}

	issuesSource := rendered.Issues
	if len(issuesSource) == 0 && len(validation.Issues) > 0 {
		issuesSource = validation.Issues
	}

	issues := make([]PreviewIssue, 0, len(issuesSource))
	missingSet := map[string]struct{}{}
	for _, iss := range issuesSource {
		issues = append(issues, PreviewIssue{
			Code:    iss.Code,
			Field:   iss.Field,
			Message: iss.Message,
		})
		if iss.Field != "" && (iss.Code == promptrepo.CodeInputRequired || iss.Code == promptrepo.CodeTemplatePlaceholder) {
			missingSet[iss.Field] = struct{}{}
		}
	}
	missing := make([]string, 0, len(missingSet))
	for m := range missingSet {
		missing = append(missing, m)
	}
	sort.Strings(missing)

	return PreviewResult{
		Rendered:     rendered.RenderedBody,
		Placeholders: placeholders,
		Missing:      missing,
		Issues:       issues,
		Ready:        rendered.Ready && validation.Ready,
	}, nil
}

// CheckRepo executes BOTH `template-registry catalog validate` AND strict consumer decode
// (`source.LocalAdapter{}.Sync`) for repoID.
func (r *Reader) CheckRepo(ctx context.Context, repoID string) (CheckResult, error) {
	rec, err := r.store.Get(repoID)
	if err != nil {
		return CheckResult{}, err
	}
	out := CheckResult{RepoID: rec.ID}

	if r.reg != nil {
		regRes, regErr := r.reg.ValidateCatalog(ctx, rec.RootPath)
		if regErr != nil {
			out.CatalogValidate = CheckStepResult{
				OK:      false,
				Message: regErr.Error(),
				Details: regRes.RawJSON,
			}
		} else {
			out.CatalogValidate = CheckStepResult{
				OK:      regRes.OK,
				Message: "catalog validate passed",
				Details: regRes.RawJSON,
			}
		}
	} else {
		out.CatalogValidate = CheckStepResult{
			OK:      false,
			Message: "template-registry adapter is not configured",
		}
	}

	syncRes, syncErr := LoadCatalogStrict(ctx, rec.ID, rec.RootPath)
	if syncErr != nil {
		out.ConsumerStrict = CheckStepResult{
			OK:      false,
			Message: syncErr.Error(),
		}
	} else {
		out.ConsumerStrict = CheckStepResult{
			OK:      true,
			Message: fmt.Sprintf("decoded %d solutions strictly", len(syncRes.Catalog.Solutions)),
		}
		out.SolutionCount = len(syncRes.Catalog.Solutions)
		out.CatalogDigest = syncRes.Catalog.Digest
	}

	out.OK = out.CatalogValidate.OK && out.ConsumerStrict.OK
	return out, nil
}

// RepoStatus returns cached/live git + catalog status without exposing host paths.
func (r *Reader) RepoStatus(ctx context.Context, repoID string) (domain.RepoStatus, error) {
	rec, err := r.store.Get(repoID)
	if err != nil {
		return domain.RepoStatus{}, err
	}
	st := domain.RepoStatus{
		RepoID:       rec.ID,
		DisplayLabel: rec.DisplayLabel,
		CheckedAt:    time.Now().UTC(),
	}

	if gitSt, err := gitx.Status(ctx, rec.RootPath); err == nil {
		st.GitBranch = gitSt.Branch
		st.GitHead = gitSt.Head
		st.GitDirty = gitSt.Dirty
		st.ChangedFiles = gitSt.ChangedFiles
	}

	if catPath, err := fsx.ResolveInRoot(rec.RootPath, "catalog.json"); err == nil {
		if info, statErr := os.Stat(catPath); statErr == nil && info.Mode().IsRegular() {
			st.CatalogExists = true
		}
	}

	syncRes, syncErr := LoadCatalogStrict(ctx, rec.ID, rec.RootPath)
	if syncErr == nil {
		st.CatalogDigest = syncRes.Catalog.Digest
		st.SolutionCount = len(syncRes.Catalog.Solutions)
		st.ValidationOK = true
		st.ValidationNote = "strict consumer catalog decode succeeded"
	} else {
		st.ValidationOK = false
		st.ValidationNote = syncErr.Error()
	}
	return st, nil
}

// ComputeSolutionRevision computes a deterministic Merkle revision ("rev:<sha256>")
// over sorted (solutionRelPath, fileSHA256) pairs for all regular files in solutionRelDir.
func ComputeSolutionRevision(repoRoot, solutionRelDir string) (domain.Revision, error) {
	solAbsDir, err := fsx.ResolveInRoot(repoRoot, solutionRelDir)
	if err != nil {
		return domain.Revision{}, err
	}
	info, err := os.Stat(solAbsDir)
	if err != nil || !info.IsDir() {
		return domain.Revision{}, domain.NewError(domain.ErrNotFound, "solution directory not found")
	}

	type leaf struct {
		rel  string
		hash string
	}
	var leaves []leaf

	err = filepath.WalkDir(solAbsDir, func(p string, d os.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if d.IsDir() {
			if strings.HasPrefix(d.Name(), ".") && p != solAbsDir {
				return filepath.SkipDir
			}
			return nil
		}
		if d.Type()&os.ModeSymlink != 0 || !d.Type().IsRegular() {
			return nil
		}
		if d.Name() == ".DS_Store" {
			return nil
		}
		rel, relErr := filepath.Rel(solAbsDir, p)
		if relErr != nil {
			return relErr
		}
		data, readErr := os.ReadFile(p)
		if readErr != nil {
			return readErr
		}
		sum := sha256.Sum256(data)
		leaves = append(leaves, leaf{
			rel:  filepath.ToSlash(rel),
			hash: hex.EncodeToString(sum[:]),
		})
		return nil
	})
	if err != nil {
		return domain.Revision{}, domain.WrapError(domain.ErrInternal, "failed to compute solution revision", err)
	}

	sort.Slice(leaves, func(i, j int) bool {
		return leaves[i].rel < leaves[j].rel
	})

	h := sha256.New()
	for _, lf := range leaves {
		h.Write([]byte(lf.rel))
		h.Write([]byte{0})
		h.Write([]byte(lf.hash))
		h.Write([]byte{'\n'})
	}
	merkle := hex.EncodeToString(h.Sum(nil))
	return domain.Revision{
		Value:  "rev:" + merkle,
		Merkle: merkle,
		ETag:   fmt.Sprintf(`"rev:%s"`, merkle),
	}, nil
}

// ExtractPlaceholders extracts unique sorted {{var}} placeholder names using the exact
// promptrepo grammar ({{[A-Za-z][A-Za-z0-9_]*}}). It intentionally ignores ${var}.
// Returns (names, syntaxValid).
func ExtractPlaceholders(body string) ([]string, bool) {
	seen := map[string]struct{}{}
	syntaxValid := true

	for i := 0; i < len(body); {
		switch body[i] {
		case '{':
			if i+1 == len(body) || body[i+1] != '{' {
				i++
				continue
			}
			nameStart := i + 2
			if nameStart >= len(body) || !isIdentStart(body[nameStart]) {
				syntaxValid = false
				i += 2
				continue
			}
			cursor := nameStart + 1
			for cursor < len(body) && isIdentPart(body[cursor]) {
				cursor++
			}
			if cursor+1 >= len(body) || body[cursor] != '}' || body[cursor+1] != '}' || (cursor+2 < len(body) && body[cursor+2] == '}') {
				syntaxValid = false
				i = cursor
				continue
			}
			seen[body[nameStart:cursor]] = struct{}{}
			i = cursor + 2
		case '}':
			if i+1 < len(body) && body[i+1] == '}' {
				syntaxValid = false
				i += 2
				continue
			}
			i++
		default:
			i++
		}
	}

	names := make([]string, 0, len(seen))
	for n := range seen {
		names = append(names, n)
	}
	sort.Strings(names)
	return names, syntaxValid
}

// ComputeConsistency compares {{var}} placeholders in promptBody against contract.Inputs.
// ${var} syntax is intentionally ignored (zero ${var} support).
func ComputeConsistency(promptBody string, contract *domain.ContractView) domain.Consistency {
	used, syntaxValid := ExtractPlaceholders(promptBody)

	var declared []string
	declaredSet := map[string]struct{}{}
	var warnings []string

	if !syntaxValid {
		warnings = append(warnings, "prompt contains malformed {{placeholder}} syntax")
	}

	if contract != nil {
		promptDefs := make([]promptrepo.InputDefinition, 0, len(contract.Inputs))
		for _, in := range contract.Inputs {
			declared = append(declared, in.Name)
			declaredSet[in.Name] = struct{}{}

			if !in.Type.Valid() {
				warnings = append(warnings, fmt.Sprintf("input %q has unsupported type %q", in.Name, in.Type))
			}
			if in.Type == domain.InputTypeEnum && len(in.Enum) == 0 {
				warnings = append(warnings, fmt.Sprintf("enum input %q has no enum values", in.Name))
			}
			if in.Type != domain.InputTypeEnum && len(in.Enum) > 0 {
				warnings = append(warnings, fmt.Sprintf("non-enum input %q declares enum values", in.Name))
			}
			isSensitive := in.Sensitive || in.Sensitivity == "sensitive"
			if isSensitive && (in.Default != nil || len(in.Examples) > 0 || len(in.Enum) > 0) {
				warnings = append(warnings, fmt.Sprintf("sensitive input %q must not declare default, examples, or enum", in.Name))
			}
			if (in.Min != nil || in.Max != nil) && in.Type != domain.InputTypeInteger && in.Type != domain.InputTypeNumber {
				warnings = append(warnings, fmt.Sprintf("input %q sets min/max on non-numeric type %q", in.Name, in.Type))
			}
			if (in.MinLength != nil || in.MaxLength != nil || in.Regex != "") && in.Type != domain.InputTypeString && in.Type != domain.InputTypeEnum {
				warnings = append(warnings, fmt.Sprintf("input %q sets text constraints on non-text type %q", in.Name, in.Type))
			}

			promptDefs = append(promptDefs, domainInputToPromptrepo(in))
		}
		sort.Strings(declared)

		if len(warnings) == 0 {
			if err := promptrepo.ValidateTemplateInputs(promptDefs); err != nil {
				warnings = append(warnings, err.Error())
			}
		}
	}

	usedSet := make(map[string]struct{}, len(used))
	var undeclared []string
	for _, u := range used {
		usedSet[u] = struct{}{}
		if _, ok := declaredSet[u]; !ok {
			undeclared = append(undeclared, u)
		}
	}
	var unused []string
	for _, d := range declared {
		if _, ok := usedSet[d]; !ok {
			unused = append(unused, d)
		}
	}

	return domain.Consistency{
		Declared:     declared,
		Used:         used,
		Undeclared:   undeclared,
		Unused:       unused,
		TypeWarnings: warnings,
	}
}

type roleGroup struct {
	name      string
	templates []promptrepo.TemplateRole
}

func groupTemplatesByRole(templates []promptrepo.TemplateRole) []roleGroup {
	byRole := make(map[string][]promptrepo.TemplateRole)
	for _, t := range templates {
		byRole[t.Role] = append(byRole[t.Role], t)
	}
	names := make([]string, 0, len(byRole))
	for name := range byRole {
		names = append(names, name)
	}
	sort.Slice(names, func(i, j int) bool {
		if names[i] == "main" {
			return true
		}
		if names[j] == "main" {
			return false
		}
		return names[i] < names[j]
	})

	out := make([]roleGroup, 0, len(names))
	for _, name := range names {
		list := byRole[name]
		sort.Slice(list, func(i, j int) bool {
			if list[i].Locale == "en" {
				return true
			}
			if list[j].Locale == "en" {
				return false
			}
			return list[i].Locale < list[j].Locale
		})
		out = append(out, roleGroup{name: name, templates: list})
	}
	return out
}

func buildSolutionSummary(ctx context.Context, repoID, repoRoot string, catalog promptrepo.Catalog, psol promptrepo.Solution, commitTimes map[string]int64) domain.Solution {
	solRelDir := "solutions/" + psol.PackageID + "/" + psol.ID
	roleGroups := groupTemplatesByRole(psol.Templates)
	roles := make([]domain.Role, 0, len(roleGroups))
	for _, rg := range roleGroups {
		variants := buildTemplateVariants(catalog, psol, solRelDir, rg.templates)
		mirror := computeLocaleMirrorFast(ctx, repoRoot, solRelDir, rg.name, rg.templates, commitTimes)
		roles = append(roles, domain.Role{
			Name:      rg.name,
			Templates: variants,
			Mirror:    mirror,
		})
	}

	revVal := "rev:" + strings.TrimPrefix(psol.Digest, "sha256:")
	return domain.Solution{
		Key:          domain.SolutionKey{Repo: repoID, Package: psol.PackageID, ID: psol.ID},
		Version:      psol.Version,
		Digest:       psol.Digest,
		Category:     psol.Category,
		Maturity:     psol.Maturity,
		Rights:       psol.Rights,
		Tags:         append([]string(nil), psol.Tags...),
		Capabilities: append([]string(nil), psol.Capabilities...),
		Locales:      convertLocales(psol.Locales),
		Roles:        roles,
		Revision: domain.Revision{
			Value:  revVal,
			Merkle: strings.TrimPrefix(psol.Digest, "sha256:"),
			ETag:   fmt.Sprintf(`"%s"`, revVal),
		},
	}
}

func hydrateRole(ctx context.Context, repoRoot string, profile promptrepo.RepositoryProfile, catalog promptrepo.Catalog, psol promptrepo.Solution, solRelDir, roleName string, templates []promptrepo.TemplateRole) domain.Role {
	variants := buildTemplateVariants(catalog, psol, solRelDir, templates)
	primary := selectPrimaryTemplate(templates)

	var promptBody string
	var livePromptDigest string
	if primary.Path != "" {
		if fc, err := fsx.ReadSolutionFile(repoRoot, primary.Path); err == nil {
			promptBody = fc.Content
			livePromptDigest = fc.SHA256
		}
	}
	if livePromptDigest == "" {
		livePromptDigest = primary.Digest
	}

	var contractView *domain.ContractView
	if compPath, err := promptrepo.TemplateContractCompanionPath(primary); err == nil {
		if rawComp, readErr := (source.LocalAdapter{}).ReadCompanion(ctx, profile, promptrepo.SnapshotMetadata{}, compPath, ""); readErr == nil {
			if doc, decErr := promptrepo.DecodeTemplateContractDocument(rawComp); decErr == nil {
				contractView = &domain.ContractView{
					Role:           doc.Role,
					Locale:         doc.Locale,
					RelPath:        stripSolPrefix(solRelDir, compPath),
					Inputs:         convertInputs(doc.Inputs),
					TemplateDigest: doc.TemplateDigest,
					Digest:         doc.Digest,
					DigestFresh:    doc.TemplateDigest != "" && doc.TemplateDigest == livePromptDigest,
					License:        doc.License,
					Permissions:    append([]string(nil), doc.Permissions...),
				}
			}
		}
	}

	consistency := ComputeConsistency(promptBody, contractView)
	fixtures := discoverFixtures(repoRoot, solRelDir, roleName)
	tutorials := discoverTutorials(repoRoot, solRelDir, roleName, livePromptDigest, contractView)
	mirror := computeLocaleMirror(ctx, repoRoot, solRelDir, roleName, templates)

	return domain.Role{
		Name:        roleName,
		Templates:   variants,
		Contract:    contractView,
		Consistency: consistency,
		Fixtures:    fixtures,
		Tutorials:   tutorials,
		Mirror:      mirror,
	}
}

func buildTemplateVariants(catalog promptrepo.Catalog, psol promptrepo.Solution, solRelDir string, templates []promptrepo.TemplateRole) []domain.TemplateVariant {
	variants := make([]domain.TemplateVariant, 0, len(templates))
	for _, t := range templates {
		ann := promptrepo.DiscoveryAnnotation(catalog, psol.PackageID, psol.ID, t.Role, t.Locale)
		variants = append(variants, domain.TemplateVariant{
			Locale:         t.Locale,
			RelPath:        stripSolPrefix(solRelDir, t.Path),
			Title:          ann.Title,
			Summary:        ann.Summary,
			Media:          append([]string(nil), ann.Media...),
			Consumers:      append([]string(nil), ann.Consumers...),
			TemplateDigest: t.Digest,
		})
	}
	return variants
}

func selectPrimaryTemplate(templates []promptrepo.TemplateRole) promptrepo.TemplateRole {
	for _, t := range templates {
		if t.Locale == "en" {
			return t
		}
	}
	if len(templates) > 0 {
		return templates[0]
	}
	return promptrepo.TemplateRole{}
}

func readSolutionExtensions(repoRoot, solRelDir string) (map[string]json.RawMessage, error) {
	resolved, err := fsx.ResolveInRoot(repoRoot, solRelDir+"/solution.json")
	if err != nil {
		return nil, err
	}
	raw, err := os.ReadFile(resolved)
	if err != nil {
		return nil, err
	}
	var top map[string]json.RawMessage
	if err := json.Unmarshal(raw, &top); err != nil {
		return nil, err
	}
	var exts map[string]json.RawMessage
	for k, v := range top {
		if _, modeled := standardSolutionJSONKeys[k]; modeled {
			continue
		}
		if exts == nil {
			exts = make(map[string]json.RawMessage)
		}
		exts[k] = v
	}
	return exts, nil
}

type fixtureManifestFile struct {
	Role   string `json:"role"`
	Locale string `json:"locale"`
	Cases  []struct {
		CaseID        string   `json:"case_id"`
		Kind          string   `json:"kind"`
		ExpectedCodes []string `json:"expected_codes"`
		Input         struct {
			Ref string `json:"ref"`
		} `json:"input"`
	} `json:"cases"`
}

func discoverFixtures(repoRoot, solRelDir, roleName string) domain.FixtureSummary {
	var cases []domain.FixtureCase
	seenKey := map[string]struct{}{}

	// 1. Read contracts/fixtures/<role>.<locale>.fixtures.json manifests.
	if fxDir, err := fsx.ResolveInRoot(repoRoot, solRelDir+"/contracts/fixtures"); err == nil {
		if entries, readErr := os.ReadDir(fxDir); readErr == nil {
			for _, e := range entries {
				if e.IsDir() || !strings.HasSuffix(e.Name(), ".fixtures.json") {
					continue
				}
				prefix := strings.TrimSuffix(e.Name(), ".fixtures.json")
				fileRole, fileLocale := splitRoleLocale(prefix)
				if fileRole != roleName {
					continue
				}
				raw, err := os.ReadFile(filepath.Join(fxDir, e.Name()))
				if err != nil {
					continue
				}
				var manifest fixtureManifestFile
				if err := json.Unmarshal(raw, &manifest); err != nil {
					continue
				}
				loc := manifest.Locale
				if loc == "" {
					loc = fileLocale
				}
				for _, c := range manifest.Cases {
					var vars map[string]any
					rel := "contracts/fixtures/" + e.Name()
					if c.Input.Ref != "" {
						rel = stripSolPrefix(solRelDir, c.Input.Ref)
						if inPath, rErr := fsx.ResolveInRoot(repoRoot, c.Input.Ref); rErr == nil {
							if inBytes, bErr := os.ReadFile(inPath); bErr == nil {
								_ = json.Unmarshal(inBytes, &vars)
							}
						}
					}
					expErr := ""
					if len(c.ExpectedCodes) > 0 {
						expErr = strings.Join(c.ExpectedCodes, ",")
					}
					dedup := roleName + "|" + loc + "|" + c.CaseID
					seenKey[dedup] = struct{}{}
					cases = append(cases, domain.FixtureCase{
						Name:          c.CaseID,
						RelPath:       rel,
						Role:          roleName,
						Locale:        loc,
						Variables:     vars,
						ExpectedError: expErr,
					})
				}
			}
		}
	}

	// 2. Discover any standalone fixtures/<role>.<locale>/*.input.json not already listed.
	if fxRoot, err := fsx.ResolveInRoot(repoRoot, solRelDir+"/fixtures"); err == nil {
		if dirs, readErr := os.ReadDir(fxRoot); readErr == nil {
			for _, d := range dirs {
				if !d.IsDir() {
					continue
				}
				dirRole, dirLocale := splitRoleLocale(d.Name())
				if dirRole != roleName {
					continue
				}
				subEntries, err := os.ReadDir(filepath.Join(fxRoot, d.Name()))
				if err != nil {
					continue
				}
				for _, se := range subEntries {
					if se.IsDir() || !strings.HasSuffix(se.Name(), ".input.json") {
						continue
					}
					caseName := strings.TrimSuffix(se.Name(), ".input.json")
					dedup := roleName + "|" + dirLocale + "|" + caseName
					if _, exists := seenKey[dedup]; exists {
						continue
					}
					var vars map[string]any
					if b, err := os.ReadFile(filepath.Join(fxRoot, d.Name(), se.Name())); err == nil {
						_ = json.Unmarshal(b, &vars)
					}
					cases = append(cases, domain.FixtureCase{
						Name:      caseName,
						RelPath:   path.Join("fixtures", d.Name(), se.Name()),
						Role:      roleName,
						Locale:    dirLocale,
						Variables: vars,
					})
				}
			}
		}
	}

	sort.Slice(cases, func(i, j int) bool {
		if cases[i].Locale != cases[j].Locale {
			return cases[i].Locale < cases[j].Locale
		}
		return cases[i].Name < cases[j].Name
	})
	return domain.FixtureSummary{
		Total: len(cases),
		Cases: cases,
	}
}

type tutorialDocFile struct {
	Ref            string `json:"ref"`
	Role           string `json:"role"`
	TemplateDigest string `json:"template_digest"`
	ContractDigest string `json:"contract_digest"`
}

func discoverTutorials(repoRoot, solRelDir, roleName, livePromptDigest string, contract *domain.ContractView) []domain.TutorialRef {
	tutDir, err := fsx.ResolveInRoot(repoRoot, solRelDir+"/tutorials")
	if err != nil {
		return nil
	}
	entries, err := os.ReadDir(tutDir)
	if err != nil {
		return nil
	}
	var out []domain.TutorialRef
	for _, e := range entries {
		if e.IsDir() || !strings.HasSuffix(e.Name(), ".json") {
			continue
		}
		raw, err := os.ReadFile(filepath.Join(tutDir, e.Name()))
		if err != nil {
			continue
		}
		var doc tutorialDocFile
		if err := json.Unmarshal(raw, &doc); err != nil {
			continue
		}
		base := strings.TrimSuffix(e.Name(), ".json")
		fileRole, fileLocale := splitRoleLocale(base)
		matchedRole := doc.Role
		if matchedRole == "" {
			matchedRole = fileRole
		}
		if matchedRole != roleName {
			continue
		}
		loc := fileLocale
		if loc == "" {
			if u, parseErr := url.Parse(doc.Ref); parseErr == nil {
				loc = u.Query().Get("locale")
			}
		}
		stale := false
		if doc.TemplateDigest != "" && livePromptDigest != "" && doc.TemplateDigest != livePromptDigest {
			stale = true
		}
		if contract != nil && doc.ContractDigest != "" && contract.Digest != "" && doc.ContractDigest != contract.Digest {
			stale = true
		}
		out = append(out, domain.TutorialRef{
			ID:             base,
			RelPath:        path.Join("tutorials", e.Name()),
			Locale:         loc,
			TemplateDigest: doc.TemplateDigest,
			ContractDigest: doc.ContractDigest,
			Stale:          stale,
		})
	}
	sort.Slice(out, func(i, j int) bool {
		return out[i].ID < out[j].ID
	})
	return out
}

func computeLocaleMirror(ctx context.Context, repoRoot, solRelDir, roleName string, templates []promptrepo.TemplateRole) domain.LocaleMirror {
	return computeLocaleMirrorWithLookup(repoRoot, solRelDir, roleName, templates, func(repoRel string) (int64, bool) {
		ts, ok, _ := gitx.LastCommitUnix(ctx, repoRoot, repoRel)
		return ts, ok
	})
}

func computeLocaleMirrorFast(_ context.Context, repoRoot, solRelDir, roleName string, templates []promptrepo.TemplateRole, commitTimes map[string]int64) domain.LocaleMirror {
	return computeLocaleMirrorWithLookup(repoRoot, solRelDir, roleName, templates, func(repoRel string) (int64, bool) {
		ts, ok := commitTimes[repoRel]
		return ts, ok
	})
}

func computeLocaleMirrorWithLookup(repoRoot, solRelDir, roleName string, templates []promptrepo.TemplateRole, lookupTS func(repoRel string) (int64, bool)) domain.LocaleMirror {
	primary := selectPrimaryTemplate(templates)
	canonical := primary.Locale
	if canonical == "" {
		canonical = "en"
	}

	// Check legacy registered zh-CN template first.
	for _, t := range templates {
		if t.Locale == "zh-CN" {
			return domain.LocaleMirror{
				Canonical: canonical,
				MirrorRel: stripSolPrefix(solRelDir, t.Path),
				State:     domain.MirrorLegacyRegisteredZH,
				Basis:     "registered_template",
			}
		}
	}

	// Candidate review mirror paths under docs/.
	candidates := []string{
		"docs/template-zh-CN.md",
		"docs/" + roleName + ".zh-CN.md",
		"docs/" + roleName + "-zh-CN.md",
	}
	if roleName != "main" {
		// Role-specific mirror takes precedence when multiple roles exist.
		candidates = []string{
			"docs/" + roleName + ".zh-CN.md",
			"docs/" + roleName + "-zh-CN.md",
			"docs/template-zh-CN.md",
		}
	}

	var mirrorSolRel, mirrorRepoRel, mirrorAbs string
	for _, cand := range candidates {
		repoRel := solRelDir + "/" + cand
		abs, err := fsx.ResolveInRoot(repoRoot, repoRel)
		if err != nil {
			continue
		}
		if info, statErr := os.Stat(abs); statErr == nil && info.Mode().IsRegular() {
			mirrorSolRel = cand
			mirrorRepoRel = repoRel
			mirrorAbs = abs
			break
		}
	}

	if mirrorSolRel == "" {
		return domain.LocaleMirror{
			Canonical: canonical,
			MirrorRel: "docs/template-zh-CN.md",
			State:     domain.MirrorMissing,
			Basis:     "git_commit_time",
		}
	}

	promptTS, promptOK := lookupTS(primary.Path)
	mirrorTS, mirrorOK := lookupTS(mirrorRepoRel)
	if promptOK && mirrorOK {
		if mirrorTS >= promptTS {
			return domain.LocaleMirror{
				Canonical: canonical,
				MirrorRel: mirrorSolRel,
				State:     domain.MirrorFresh,
				Basis:     "git_commit_time",
			}
		}
		return domain.LocaleMirror{
			Canonical: canonical,
			MirrorRel: mirrorSolRel,
			State:     domain.MirrorStale,
			Basis:     "git_commit_time",
		}
	}
	if promptOK && !mirrorOK {
		// Mirror exists locally (uncommitted) while prompt was committed earlier -> fresh local draft.
		return domain.LocaleMirror{
			Canonical: canonical,
			MirrorRel: mirrorSolRel,
			State:     domain.MirrorFresh,
			Basis:     "git_commit_time",
		}
	}

	// Fallback to file mtime when repo is not committed in git yet.
	if promptAbs, err := fsx.ResolveInRoot(repoRoot, primary.Path); err == nil {
		pInfo, pErr := os.Stat(promptAbs)
		mInfo, mErr := os.Stat(mirrorAbs)
		if pErr == nil && mErr == nil {
			state := domain.MirrorFresh
			if pInfo.ModTime().After(mInfo.ModTime()) {
				state = domain.MirrorStale
			}
			return domain.LocaleMirror{
				Canonical: canonical,
				MirrorRel: mirrorSolRel,
				State:     state,
				Basis:     "mtime",
			}
		}
	}

	return domain.LocaleMirror{
		Canonical: canonical,
		MirrorRel: mirrorSolRel,
		State:     domain.MirrorFresh,
		Basis:     "git_commit_time",
	}
}

func convertLocales(src map[string]promptrepo.LocalizedText) map[string]domain.LocaleText {
	out := make(map[string]domain.LocaleText, len(src))
	for k, v := range src {
		out[k] = domain.LocaleText{
			Title:   v.Title,
			Summary: v.Summary,
			Usage:   v.Usage,
			Aliases: append([]string(nil), v.Aliases...),
		}
	}
	return out
}

func convertInputs(src []promptrepo.InputDefinition) []domain.InputSpec {
	out := make([]domain.InputSpec, 0, len(src))
	for _, in := range src {
		out = append(out, domain.InputSpec{
			Name:         in.Name,
			Type:         domain.InputType(in.Type),
			Required:     in.Required,
			Default:      in.Default,
			Examples:     append([]any(nil), in.Examples...),
			Enum:         append([]any(nil), in.Enum...),
			Regex:        in.Regex,
			Min:          in.Min,
			Max:          in.Max,
			MinLength:    in.MinLength,
			MaxLength:    in.MaxLength,
			Labels:       copyStringMap(in.Labels),
			Descriptions: copyStringMap(in.Descriptions),
			Sensitive:    in.Sensitivity == "sensitive",
			Sensitivity:  in.Sensitivity,
		})
	}
	return out
}

func domainInputToPromptrepo(in domain.InputSpec) promptrepo.InputDefinition {
	sens := in.Sensitivity
	if sens == "" && in.Sensitive {
		sens = "sensitive"
	}
	return promptrepo.InputDefinition{
		Name:         in.Name,
		Type:         promptrepo.InputType(in.Type),
		Required:     in.Required,
		Default:      in.Default,
		Examples:     append([]any(nil), in.Examples...),
		Enum:         append([]any(nil), in.Enum...),
		Regex:        in.Regex,
		Min:          in.Min,
		Max:          in.Max,
		MinLength:    in.MinLength,
		MaxLength:    in.MaxLength,
		Labels:       copyStringMap(in.Labels),
		Descriptions: copyStringMap(in.Descriptions),
		Sensitivity:  sens,
	}
}

func matchesListQuery(sol domain.Solution, q ListQuery) bool {
	if q.Category != "" && sol.Category != q.Category {
		return false
	}
	if q.Maturity != "" && sol.Maturity != q.Maturity {
		return false
	}
	if q.Tag != "" && !containsString(sol.Tags, q.Tag) {
		return false
	}
	if q.Consumer != "" {
		matched := containsString(sol.Tags, "consumer:"+q.Consumer)
		if !matched {
			for _, role := range sol.Roles {
				for _, tv := range role.Templates {
					if containsString(tv.Consumers, q.Consumer) {
						matched = true
						break
					}
				}
			}
		}
		if !matched {
			return false
		}
	}
	if q.Modality != "" {
		matched := containsString(sol.Tags, "modality:"+q.Modality)
		if !matched {
			for _, role := range sol.Roles {
				for _, tv := range role.Templates {
					if containsString(tv.Media, q.Modality) {
						matched = true
						break
					}
				}
			}
		}
		if !matched {
			return false
		}
	}
	if needle := strings.ToLower(strings.TrimSpace(q.Query)); needle != "" {
		if !solutionMatchesText(sol, needle) {
			return false
		}
	}
	return true
}

func solutionMatchesText(sol domain.Solution, needle string) bool {
	fields := []string{sol.Key.ID, sol.Key.Package, sol.Category, sol.Maturity, sol.Rights}
	fields = append(fields, sol.Tags...)
	fields = append(fields, sol.Capabilities...)
	for _, loc := range sol.Locales {
		fields = append(fields, loc.Title, loc.Summary, loc.Usage)
		fields = append(fields, loc.Aliases...)
	}
	for _, f := range fields {
		if strings.Contains(strings.ToLower(f), needle) {
			return true
		}
	}
	return false
}

func containsString(list []string, want string) bool {
	for _, item := range list {
		if item == want {
			return true
		}
	}
	return false
}

func bucketsFromMap(counts map[string]int) []domain.FacetBucket {
	out := make([]domain.FacetBucket, 0, len(counts))
	for v, c := range counts {
		out = append(out, domain.FacetBucket{Value: v, Count: c})
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Count != out[j].Count {
			return out[i].Count > out[j].Count
		}
		return out[i].Value < out[j].Value
	})
	return out
}

func stripSolPrefix(solRelDir, repoRel string) string {
	cleaned := filepath.ToSlash(strings.TrimPrefix(repoRel, "./"))
	prefix := strings.TrimSuffix(filepath.ToSlash(solRelDir), "/") + "/"
	return strings.TrimPrefix(cleaned, prefix)
}

func splitRoleLocale(stem string) (role, locale string) {
	idx := strings.IndexByte(stem, '.')
	if idx <= 0 || idx >= len(stem)-1 {
		return stem, ""
	}
	return stem[:idx], stem[idx+1:]
}

func parseCursor(raw string) int {
	raw = strings.TrimSpace(raw)
	raw = strings.TrimPrefix(raw, "offset:")
	if raw == "" {
		return 0
	}
	n, err := strconv.Atoi(raw)
	if err != nil || n < 0 {
		return 0
	}
	return n
}

func copyStringMap(src map[string]string) map[string]string {
	if len(src) == 0 {
		return nil
	}
	dst := make(map[string]string, len(src))
	for k, v := range src {
		dst[k] = v
	}
	return dst
}

func isIdentStart(b byte) bool {
	return (b >= 'A' && b <= 'Z') || (b >= 'a' && b <= 'z')
}

func isIdentPart(b byte) bool {
	return isIdentStart(b) || (b >= '0' && b <= '9') || b == '_'
}

func mapPromptrepoError(err error, fallback string) error {
	if err == nil {
		return nil
	}
	if apiErr, ok := domain.AsAPIError(err); ok {
		return apiErr
	}
	code := promptrepo.ErrorCode(err)
	var pErr *promptrepo.Error
	msg := fallback
	if errors.As(err, &pErr) && strings.TrimSpace(pErr.Message) != "" {
		msg = pErr.Message
	}
	switch code {
	case promptrepo.CodeNotFound:
		return domain.WrapError(domain.ErrNotFound, msg, err)
	case promptrepo.CodeDigestMismatch:
		return domain.WrapError(domain.ErrRevisionConflict, msg, err)
	case promptrepo.CodeInvalidRequest:
		return domain.WrapError(domain.ErrInvalidArgument, msg, err)
	default:
		return domain.WrapError(domain.ErrInternal, msg, err)
	}
}
