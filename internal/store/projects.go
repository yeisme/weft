package store

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"sync"
	"time"

	"github.com/yeisme/weft/internal/model"
)

var idPattern = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{1,63}$`)

// ProjectStore manages registered template projects on disk.
type ProjectStore struct {
	mu       sync.RWMutex
	filePath string
	projects []model.Project
}

// NewProjectStore initializes the store and seeds default local workspace projects.
func NewProjectStore() (*ProjectStore, error) {
	home, err := os.UserHomeDir()
	if err != nil {
		return nil, err
	}
	cfgDir := filepath.Join(home, ".config", "yeisme", "weft")
	if err := os.MkdirAll(cfgDir, 0o755); err != nil {
		return nil, err
	}
	legacyFile := filepath.Join(home, ".config", "yeisme", "template-manager", "projects.json")
	newFile := filepath.Join(cfgDir, "projects.json")
	if _, err := os.Stat(newFile); errors.Is(err, os.ErrNotExist) {
		if data, err := os.ReadFile(legacyFile); err == nil {
			_ = os.WriteFile(newFile, data, 0o644)
		}
	}
	s := &ProjectStore{
		filePath: newFile,
	}
	if err := s.load(); err != nil {
		return nil, err
	}
	s.seedDefault(home)
	return s, nil
}

func (s *ProjectStore) load() error {
	data, err := os.ReadFile(s.filePath)
	if errors.Is(err, os.ErrNotExist) {
		s.projects = []model.Project{}
		return nil
	}
	if err != nil {
		return err
	}
	var list []model.Project
	if err := json.Unmarshal(data, &list); err != nil {
		return err
	}
	s.projects = list
	return nil
}

func (s *ProjectStore) saveLocked() error {
	data, err := json.MarshalIndent(s.projects, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(s.filePath, data, 0o644)
}

func (s *ProjectStore) seedDefault(home string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if len(s.projects) > 0 {
		return
	}
	defaultRoot := filepath.Join(home, "workspace", "yeisme-agent-templates")
	defaultRepo := filepath.Join(defaultRoot, "data", "yeisme-prompt-templates")
	if _, err := os.Stat(defaultRepo); err == nil {
		now := time.Now().UTC()
		s.projects = append(s.projects, model.Project{
			ID:          "yeisme-prompt-templates",
			Name:        "Yeisme Prompt Templates (Main)",
			Description: "Official local prompt template library synced with s101 and GitHub main.",
			RootPath:    defaultRoot,
			RepoPath:    defaultRepo,
			RemoteHost:  "s101",
			RemotePath:  "/home/yeshugen/workplace/yeisme-agent/data/yeisme-prompt-templates",
			GitBranch:   "main",
			CreatedAt:   now,
			UpdatedAt:   now,
		})
		_ = s.saveLocked()
	}
}

// List returns all registered projects.
func (s *ProjectStore) List() []model.Project {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := make([]model.Project, len(s.projects))
	copy(out, s.projects)
	return out
}

// Get returns a project by ID.
func (s *ProjectStore) Get(id string) (model.Project, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	for _, p := range s.projects {
		if p.ID == id {
			return p, true
		}
	}
	return model.Project{}, false
}

// Create registers an existing directory or scaffolds a new template project.
func (s *ProjectStore) Create(req model.CreateProjectRequest) (model.Project, error) {
	if !idPattern.MatchString(req.ID) {
		return model.Project{}, fmt.Errorf("invalid project id %q: must match ^[a-z0-9][a-z0-9-]{1,63}$", req.ID)
	}
	if req.Name == "" {
		req.Name = req.ID
	}
	if req.RootPath == "" {
		home, err := os.UserHomeDir()
		if err != nil {
			return model.Project{}, err
		}
		req.RootPath = filepath.Join(home, "workspace", req.ID)
	}
	absRoot, err := filepath.Abs(req.RootPath)
	if err != nil {
		return model.Project{}, err
	}
	repoPath := req.RepoPath
	if repoPath == "" {
		repoPath = absRoot
	} else if !filepath.IsAbs(repoPath) {
		repoPath = filepath.Join(absRoot, repoPath)
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	for _, p := range s.projects {
		if p.ID == req.ID {
			return model.Project{}, fmt.Errorf("project %q already exists", req.ID)
		}
	}

	if req.Scaffold {
		if err := scaffoldTemplateRepo(repoPath, req.ID, req.Name, req.Description, req.InitGit); err != nil {
			return model.Project{}, err
		}
	}

	now := time.Now().UTC()
	proj := model.Project{
		ID:          req.ID,
		Name:        req.Name,
		Description: req.Description,
		RootPath:    absRoot,
		RepoPath:    repoPath,
		RemoteHost:  req.RemoteHost,
		RemotePath:  req.RemotePath,
		GitBranch:   "main",
		CreatedAt:   now,
		UpdatedAt:   now,
	}
	s.projects = append(s.projects, proj)
	if err := s.saveLocked(); err != nil {
		return model.Project{}, err
	}
	return proj, nil
}

// Delete removes a project registration (does not delete files on disk).
func (s *ProjectStore) Delete(id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	idx := -1
	for i, p := range s.projects {
		if p.ID == id {
			idx = i
			break
		}
	}
	if idx < 0 {
		return fmt.Errorf("project %q not found", id)
	}
	s.projects = append(s.projects[:idx], s.projects[idx+1:]...)
	return s.saveLocked()
}

func scaffoldTemplateRepo(repoPath, id, name, desc string, initGit bool) error {
	dirs := []string{
		repoPath,
		filepath.Join(repoPath, "solutions", "image"),
		filepath.Join(repoPath, "solutions", "text"),
		filepath.Join(repoPath, "docs"),
		filepath.Join(repoPath, "scripts"),
	}
	for _, d := range dirs {
		if err := os.MkdirAll(d, 0o755); err != nil {
			return err
		}
	}

	readmePath := filepath.Join(repoPath, "README.md")
	if _, err := os.Stat(readmePath); errors.Is(err, os.ErrNotExist) {
		readme := fmt.Sprintf("# %s\n\n%s\n\nManaged by `template-manager` & `template-registry`.\n", name, desc)
		if err := os.WriteFile(readmePath, []byte(readme), 0o644); err != nil {
			return err
		}
	}

	catalogPath := filepath.Join(repoPath, "catalog.json")
	if _, err := os.Stat(catalogPath); errors.Is(err, os.ErrNotExist) {
		catalog := map[string]any{
			"schema_version": "promptrepo.catalog.v0.1",
			"repository": map[string]any{
				"id":          id,
				"name":        name,
				"description": desc,
			},
			"generated_at": time.Now().UTC().Format(time.RFC3339),
			"solutions":    []any{},
		}
		raw, err := json.MarshalIndent(catalog, "", "  ")
		if err != nil {
			return err
		}
		if err := os.WriteFile(catalogPath, raw, 0o644); err != nil {
			return err
		}
	}

	if initGit {
		if _, err := os.Stat(filepath.Join(repoPath, ".git")); errors.Is(err, os.ErrNotExist) {
			cmd := exec.Command("git", "-C", repoPath, "init", "-b", "main")
			_ = cmd.Run()
		}
	}
	return nil
}
