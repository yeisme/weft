package service

import (
	"bytes"
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"strings"

	"github.com/yeisme/template-manager/internal/model"
)

// SyncService handles git status, remote s101 sync, and toolchain dependency checks.
type SyncService struct {
	tpl *TemplateService
}

func NewSyncService(tpl *TemplateService) *SyncService {
	return &SyncService{tpl: tpl}
}

// CheckDependencies inspects local toolchain binaries required for template management.
func (s *SyncService) CheckDependencies() []model.DependencyItem {
	tools := []struct {
		name string
		args []string
	}{
		{"template-registry", []string{"--help"}},
		{"go", []string{"version"}},
		{"git", []string{"--version"}},
		{"bun", []string{"--version"}},
		{"rsync", []string{"--version"}},
		{"ssh", []string{"-V"}},
	}
	out := make([]model.DependencyItem, 0, len(tools))
	for _, t := range tools {
		path := ""
		if t.name == "template-registry" {
			path = FindRegistryBin()
		} else {
			path, _ = exec.LookPath(t.name)
		}
		item := model.DependencyItem{
			Name:  t.name,
			Found: path != "",
			Path:  path,
		}
		if path != "" {
			cmd := exec.Command(path, t.args...)
			var buf bytes.Buffer
			cmd.Stdout = &buf
			cmd.Stderr = &buf
			_ = cmd.Run()
			firstLine := strings.Split(strings.TrimSpace(buf.String()), "\n")[0]
			if len(firstLine) > 120 {
				firstLine = firstLine[:120]
			}
			item.Version = firstLine
		}
		out = append(out, item)
	}
	return out
}

// GetProjectHealth returns git, catalog, validation, and optional remote sync status.
func (s *SyncService) GetProjectHealth(proj model.Project, checkRemote bool) model.ProjectHealth {
	h := model.ProjectHealth{
		ProjectID:  proj.ID,
		RemoteHost: proj.RemoteHost,
	}
	if _, err := os.Stat(proj.RepoPath); err == nil {
		h.Exists = true
	} else {
		return h
	}

	catPath := filepath.Join(proj.RepoPath, "catalog.json")
	if _, err := os.Stat(catPath); err == nil {
		h.CatalogExists = true
	}

	if sols, err := s.tpl.ListSolutions(proj.RepoPath, "", "", ""); err == nil {
		h.SolutionCount = len(sols)
	}

	h.GitBranch = runSimple(proj.RepoPath, "git", "rev-parse", "--abbrev-ref", "HEAD")
	h.GitHead = runSimple(proj.RepoPath, "git", "rev-parse", "--short", "HEAD")
	statusOut := runSimple(proj.RepoPath, "git", "status", "--porcelain")
	if statusOut != "" {
		h.GitDirty = true
		for _, line := range strings.Split(statusOut, "\n") {
			if strings.TrimSpace(line) != "" {
				h.ChangedFiles = append(h.ChangedFiles, line)
			}
		}
	}

	valRes := s.tpl.RunRegistry("catalog", "validate", "--repository", proj.RepoPath, "--json")
	h.ValidationOK = valRes.OK
	if valRes.OK {
		var parsed struct {
			Summary string `json:"summary"`
		}
		if err := json.Unmarshal([]byte(valRes.Stdout), &parsed); err == nil && parsed.Summary != "" {
			h.ValidationNote = parsed.Summary
		} else {
			h.ValidationNote = "catalog validate passed"
		}
	} else {
		h.ValidationNote = strings.TrimSpace(valRes.Stderr + " " + valRes.Stdout)
	}

	if checkRemote && proj.RemoteHost != "" && proj.RemotePath != "" {
		remoteCmd := exec.Command("ssh", "-o", "ConnectTimeout=4", proj.RemoteHost,
			"git -C "+proj.RemotePath+" rev-parse --short HEAD")
		var out bytes.Buffer
		remoteCmd.Stdout = &out
		if err := remoteCmd.Run(); err == nil {
			h.RemoteHead = strings.TrimSpace(out.String())
			h.InSync = h.GitHead != "" && h.GitHead == h.RemoteHead
		}
	}
	return h
}

// SyncProject runs git pull, push, or bidirectional sync with s101.
func (s *SyncService) SyncProject(proj model.Project, direction string) model.CommandResult {
	switch direction {
	case "pull":
		return runCmd(proj.RepoPath, "git", "pull", "--ff-only", "origin", "main")
	case "push":
		return runCmd(proj.RepoPath, "git", "push", "origin", "main")
	case "sync-remote":
		if proj.RemoteHost == "" || proj.RemotePath == "" {
			return model.CommandResult{OK: false, Stderr: "remote_host or remote_path is not configured", ExitCode: 1}
		}
		res := runCmd(proj.RepoPath, "git", "push", "origin", "main")
		if !res.OK {
			return res
		}
		remoteRes := runCmd("", "ssh", "-o", "ConnectTimeout=5", proj.RemoteHost,
			"git -C "+proj.RemotePath+" pull --ff-only origin main")
		remoteRes.Stdout = "[local push]\n" + res.Stdout + "\n[remote pull]\n" + remoteRes.Stdout
		return remoteRes
	default:
		return model.CommandResult{OK: false, Stderr: "unsupported sync direction: " + direction, ExitCode: 2}
	}
}

func runSimple(dir, name string, args ...string) string {
	cmd := exec.Command(name, args...)
	if dir != "" {
		cmd.Dir = dir
	}
	var out bytes.Buffer
	cmd.Stdout = &out
	if err := cmd.Run(); err != nil {
		return ""
	}
	return strings.TrimSpace(out.String())
}

func runCmd(dir, name string, args ...string) model.CommandResult {
	cmd := exec.Command(name, args...)
	if dir != "" {
		cmd.Dir = dir
	}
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
		Command:  name + " " + strings.Join(args, " "),
		Stdout:   stdout.String(),
		Stderr:   stderr.String(),
		ExitCode: code,
	}
}
