package service

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"sort"
	"strings"

	"github.com/yeisme/template-manager/internal/model"
)

var (
	safeSegmentRe  = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$`)
	placeholderRe1 = regexp.MustCompile(`\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}`)
	placeholderRe2 = regexp.MustCompile(`\$\{\s*([a-zA-Z0-9_.-]+)\s*\}`)
)

// TemplateService handles catalog, solution, contract, prompt, and CLI operations.
type TemplateService struct{}

func NewTemplateService() *TemplateService {
	return &TemplateService{}
}

func FindRegistryBin() string {
	if p, err := exec.LookPath("template-registry"); err == nil {
		return p
	}
	home, _ := os.UserHomeDir()
	candidates := []string{
		filepath.Join(home, ".local", "bin", "template-registry"),
		filepath.Join(home, "workspace", "yeisme-agent-templates", "bin", "template-registry"),
	}
	for _, c := range candidates {
		if info, err := os.Stat(c); err == nil && !info.IsDir() {
			return c
		}
	}
	return ""
}

// RunRegistry executes template-registry with the given arguments.
func (s *TemplateService) RunRegistry(args ...string) model.CommandResult {
	bin := FindRegistryBin()
	if bin == "" {
		return model.CommandResult{
			OK:       false,
			Command:  "template-registry " + strings.Join(args, " "),
			Stderr:   "template-registry binary not found in PATH or ~/.local/bin",
			ExitCode: 127,
		}
	}
	cmd := exec.Command(bin, args...)
	var stdout, stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	err := cmd.Run()
	code := 0
	if err != nil {
		if exitErr, ok := err.(*exec.ExitError); ok {
			code = exitErr.ExitCode()
		} else {
			code = 1
		}
	}
	return model.CommandResult{
		OK:       err == nil,
		Command:  bin + " " + strings.Join(args, " "),
		Stdout:   stdout.String(),
		Stderr:   stderr.String(),
		ExitCode: code,
	}
}

// ListSolutions reads catalog.json (or scans solutions/) and filters solutions.
func (s *TemplateService) ListSolutions(repoPath, query, category, tag string) ([]model.SolutionSummary, error) {
	catPath := filepath.Join(repoPath, "catalog.json")
	var items []model.SolutionSummary

	if raw, err := os.ReadFile(catPath); err == nil {
		var cat struct {
			Solutions []json.RawMessage `json:"solutions"`
		}
		if err := json.Unmarshal(raw, &cat); err == nil {
			for _, itemRaw := range cat.Solutions {
				var sum model.SolutionSummary
				if err := json.Unmarshal(itemRaw, &sum); err != nil {
					continue
				}
				sum.DirPath = filepath.Join(repoPath, "solutions", sum.Category, sum.ID)
				items = append(items, sum)
			}
		}
	}

	if len(items) == 0 {
		scanned, err := s.scanSolutionsDir(repoPath)
		if err != nil {
			return nil, err
		}
		items = scanned
	}

	q := strings.ToLower(strings.TrimSpace(query))
	catFilter := strings.TrimSpace(category)
	tagFilter := strings.TrimSpace(tag)

	filtered := make([]model.SolutionSummary, 0, len(items))
	for _, it := range items {
		if catFilter != "" && it.Category != catFilter {
			continue
		}
		if tagFilter != "" && !containsString(it.Tags, tagFilter) {
			continue
		}
		if q != "" && !matchesQuery(it, q) {
			continue
		}
		filtered = append(filtered, it)
	}

	sort.Slice(filtered, func(i, j int) bool {
		if filtered[i].Category != filtered[j].Category {
			return filtered[i].Category < filtered[j].Category
		}
		return filtered[i].ID < filtered[j].ID
	})
	return filtered, nil
}

func (s *TemplateService) scanSolutionsDir(repoPath string) ([]model.SolutionSummary, error) {
	solRoot := filepath.Join(repoPath, "solutions")
	var out []model.SolutionSummary
	cats, err := os.ReadDir(solRoot)
	if errors.Is(err, os.ErrNotExist) {
		return out, nil
	}
	if err != nil {
		return nil, err
	}
	for _, c := range cats {
		if !c.IsDir() {
			continue
		}
		catDir := filepath.Join(solRoot, c.Name())
		entries, err := os.ReadDir(catDir)
		if err != nil {
			continue
		}
		for _, e := range entries {
			if !e.IsDir() {
				continue
			}
			solFile := filepath.Join(catDir, e.Name(), "solution.json")
			raw, err := os.ReadFile(solFile)
			if err != nil {
				continue
			}
			var sum model.SolutionSummary
			if err := json.Unmarshal(raw, &sum); err != nil {
				continue
			}
			if sum.Category == "" {
				sum.Category = c.Name()
			}
			if sum.ID == "" {
				sum.ID = e.Name()
			}
			sum.DirPath = filepath.Join(catDir, e.Name())
			out = append(out, sum)
		}
	}
	return out, nil
}

// GetSolution loads solution.json, contracts, prompts, and docs for a solution.
func (s *TemplateService) GetSolution(repoPath, category, id string) (*model.SolutionDetail, error) {
	if !safeSegmentRe.MatchString(category) || !safeSegmentRe.MatchString(id) {
		return nil, fmt.Errorf("invalid category or solution id")
	}
	solDir := filepath.Join(repoPath, "solutions", category, id)
	solFile := filepath.Join(solDir, "solution.json")
	raw, err := os.ReadFile(solFile)
	if err != nil {
		return nil, err
	}
	var sum model.SolutionSummary
	if err := json.Unmarshal(raw, &sum); err != nil {
		return nil, fmt.Errorf("invalid solution.json: %w", err)
	}
	sum.DirPath = solDir

	contracts, err := readContractsDir(filepath.Join(solDir, "contracts"))
	if err != nil {
		return nil, err
	}
	prompts, err := readMarkdownDir(filepath.Join(solDir, "prompts"))
	if err != nil {
		return nil, err
	}
	docs, err := readMarkdownDir(filepath.Join(solDir, "docs"))
	if err != nil {
		return nil, err
	}

	return &model.SolutionDetail{
		Summary:   sum,
		RawJSON:   string(raw),
		Contracts: contracts,
		Prompts:   prompts,
		Docs:      docs,
	}, nil
}

// SaveSolution writes solution.json and optional contracts/prompts/docs, then optionally rebuilds catalog.
func (s *TemplateService) SaveSolution(repoPath string, req model.SaveSolutionRequest) (*model.SolutionDetail, *model.CommandResult, error) {
	if !safeSegmentRe.MatchString(req.Category) || !safeSegmentRe.MatchString(req.ID) {
		return nil, nil, fmt.Errorf("invalid category %q or id %q", req.Category, req.ID)
	}
	var js map[string]any
	if err := json.Unmarshal([]byte(req.RawJSON), &js); err != nil {
		return nil, nil, fmt.Errorf("solution.json is not valid JSON: %w", err)
	}
	pretty, err := json.MarshalIndent(js, "", "  ")
	if err != nil {
		return nil, nil, err
	}

	solDir := filepath.Join(repoPath, "solutions", req.Category, req.ID)
	if err := os.MkdirAll(solDir, 0o755); err != nil {
		return nil, nil, err
	}
	if err := os.WriteFile(filepath.Join(solDir, "solution.json"), append(pretty, '\n'), 0o644); err != nil {
		return nil, nil, err
	}

	if err := writeSubFiles(filepath.Join(solDir, "contracts"), req.Contracts, true); err != nil {
		return nil, nil, err
	}
	if err := writeSubFiles(filepath.Join(solDir, "prompts"), req.Prompts, false); err != nil {
		return nil, nil, err
	}
	if err := writeSubFiles(filepath.Join(solDir, "docs"), req.Docs, false); err != nil {
		return nil, nil, err
	}

	var buildRes *model.CommandResult
	if req.RebuildAfter {
		res := s.RunRegistry("catalog", "build", "--repository", repoPath, "--json")
		buildRes = &res
	}

	detail, err := s.GetSolution(repoPath, req.Category, req.ID)
	if err != nil {
		return nil, buildRes, err
	}
	return detail, buildRes, nil
}

// DeleteSolution removes a solution directory and optionally rebuilds catalog.json.
func (s *TemplateService) DeleteSolution(repoPath, category, id string, rebuild bool) (*model.CommandResult, error) {
	if !safeSegmentRe.MatchString(category) || !safeSegmentRe.MatchString(id) {
		return nil, fmt.Errorf("invalid category or solution id")
	}
	solDir := filepath.Join(repoPath, "solutions", category, id)
	if _, err := os.Stat(solDir); err != nil {
		return nil, err
	}
	if err := os.RemoveAll(solDir); err != nil {
		return nil, err
	}
	if rebuild {
		res := s.RunRegistry("catalog", "build", "--repository", repoPath, "--json")
		return &res, nil
	}
	return nil, nil
}

// CompilePrompt renders {{var}} and ${var} placeholders in a prompt template.
func (s *TemplateService) CompilePrompt(req model.CompileRequest) model.CompileResponse {
	seen := map[string]bool{}
	var placeholders []string
	var missing []string

	collect := func(re *regexp.Regexp) {
		for _, m := range re.FindAllStringSubmatch(req.PromptContent, -1) {
			name := m[1]
			if !seen[name] {
				seen[name] = true
				placeholders = append(placeholders, name)
				if val, ok := req.Variables[name]; !ok || strings.TrimSpace(val) == "" {
					missing = append(missing, name)
				}
			}
		}
	}
	collect(placeholderRe1)
	collect(placeholderRe2)

	rendered := placeholderRe1.ReplaceAllStringFunc(req.PromptContent, func(full string) string {
		m := placeholderRe1.FindStringSubmatch(full)
		if len(m) == 2 {
			if val, ok := req.Variables[m[1]]; ok && val != "" {
				return val
			}
		}
		return full
	})
	rendered = placeholderRe2.ReplaceAllStringFunc(rendered, func(full string) string {
		m := placeholderRe2.FindStringSubmatch(full)
		if len(m) == 2 {
			if val, ok := req.Variables[m[1]]; ok && val != "" {
				return val
			}
		}
		return full
	})

	sort.Strings(placeholders)
	sort.Strings(missing)

	return model.CompileResponse{
		Rendered:     rendered,
		Placeholders: placeholders,
		Missing:      missing,
	}
}

func writeSubFiles(dir string, files []model.SaveFilePayload, validateJSON bool) error {
	if len(files) == 0 {
		return nil
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	for _, f := range files {
		clean := filepath.Base(f.Name)
		if clean == "." || clean == ".." || !safeSegmentRe.MatchString(clean) {
			return fmt.Errorf("invalid filename %q", f.Name)
		}
		content := f.Content
		if validateJSON {
			var obj any
			if err := json.Unmarshal([]byte(content), &obj); err != nil {
				return fmt.Errorf("contract %q is not valid JSON: %w", clean, err)
			}
			pretty, err := json.MarshalIndent(obj, "", "  ")
			if err == nil {
				content = string(pretty) + "\n"
			}
		}
		if err := os.WriteFile(filepath.Join(dir, clean), []byte(content), 0o644); err != nil {
			return err
		}
	}
	return nil
}

func readContractsDir(dir string) ([]model.ContractFile, error) {
	entries, err := os.ReadDir(dir)
	if errors.Is(err, os.ErrNotExist) {
		return []model.ContractFile{}, nil
	}
	if err != nil {
		return nil, err
	}
	out := make([]model.ContractFile, 0)
	for _, e := range entries {
		if e.IsDir() || !strings.HasSuffix(e.Name(), ".json") {
			continue
		}
		p := filepath.Join(dir, e.Name())
		raw, err := os.ReadFile(p)
		if err != nil {
			continue
		}
		var parsed map[string]any
		_ = json.Unmarshal(raw, &parsed)
		out = append(out, model.ContractFile{
			Name:    e.Name(),
			Path:    p,
			Content: parsed,
			Raw:     string(raw),
		})
	}
	return out, nil
}

func readMarkdownDir(dir string) ([]model.PromptFile, error) {
	entries, err := os.ReadDir(dir)
	if errors.Is(err, os.ErrNotExist) {
		return []model.PromptFile{}, nil
	}
	if err != nil {
		return nil, err
	}
	out := make([]model.PromptFile, 0)
	for _, e := range entries {
		if e.IsDir() {
			continue
		}
		p := filepath.Join(dir, e.Name())
		raw, err := os.ReadFile(p)
		if err != nil {
			continue
		}
		out = append(out, model.PromptFile{
			Name:    e.Name(),
			Path:    p,
			Content: string(raw),
		})
	}
	return out, nil
}

func containsString(list []string, target string) bool {
	for _, item := range list {
		if item == target {
			return true
		}
	}
	return false
}

func matchesQuery(it model.SolutionSummary, q string) bool {
	if strings.Contains(strings.ToLower(it.ID), q) ||
		strings.Contains(strings.ToLower(it.Category), q) {
		return true
	}
	for _, t := range it.Tags {
		if strings.Contains(strings.ToLower(t), q) {
			return true
		}
	}
	for _, c := range it.Capabilities {
		if strings.Contains(strings.ToLower(c), q) {
			return true
		}
	}
	for _, loc := range it.Locales {
		if strings.Contains(strings.ToLower(loc.Title), q) ||
			strings.Contains(strings.ToLower(loc.Summary), q) {
			return true
		}
		for _, a := range loc.Aliases {
			if strings.Contains(strings.ToLower(a), q) {
				return true
			}
		}
	}
	return false
}
