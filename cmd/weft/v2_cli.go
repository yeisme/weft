package main

import (
	"context"
	"flag"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"

	"github.com/yeisme/weft/internal/app"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/engine"
	"github.com/yeisme/weft/internal/importer"
	"github.com/yeisme/weft/internal/mcpclient"
	"github.com/yeisme/weft/internal/platform"
	"github.com/yeisme/weft/internal/vault/store"
)

func runImportCLI(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	if len(args) < 2 {
		return usageErr(stderr, "weft import <eagle|obsidian|bookmarks|dir> <path> [--dry-run] [--recursive] [--tags a,b] [--stage spark] [--json]")
	}
	source := strings.ToLower(strings.TrimSpace(args[0]))
	fs := flag.NewFlagSet("import", flag.ContinueOnError)
	fs.SetOutput(stderr)
	dryRun := fs.Bool("dry-run", false, "")
	recursive := fs.Bool("recursive", true, "")
	tagsCSV := fs.String("tags", "", "")
	stageStr := fs.String("stage", "spark", "")
	jsonOut := fs.Bool("json", false, "")
	if err := fs.Parse(reorderFlags(args[1:], map[string]bool{"tags": true, "stage": true})); err != nil {
		return flagExit(err)
	}
	if fs.NArg() == 0 {
		return usageErr(stderr, "weft import <eagle|obsidian|bookmarks|dir> <path>")
	}
	target := strings.TrimSpace(fs.Arg(0))
	b, err := app.OpenLocal(ctx, "", *dryRun)
	if err != nil {
		return failErr(stderr, err)
	}
	defer b.Close()

	opts := importer.Options{
		DryRun:    *dryRun,
		Recursive: *recursive,
		ExtraTags: splitCSV(*tagsCSV),
		Stage:     domain.AssetStage(strings.TrimSpace(*stageStr)),
	}
	var rep importer.Report
	switch source {
	case "eagle":
		rep, err = importer.ImportEagle(ctx, b.Vault, target, opts)
	case "obsidian":
		rep, err = importer.ImportObsidian(ctx, b.Vault, target, opts)
	case "bookmarks":
		rep, err = importer.ImportBookmarks(ctx, b.Vault, target, opts)
	case "dir", "folder":
		rep, err = importer.ImportDir(ctx, b.Vault, target, opts)
	default:
		return usageErr(stderr, "import source must be eagle, obsidian, bookmarks, or dir")
	}
	if err != nil {
		return failErr(stderr, err)
	}
	txt := fmt.Sprintf("import %s (dry_run=%v): scanned=%d imported=%d deduplicated=%d skipped=%d errors=%d\n",
		rep.Source, rep.DryRun, rep.Scanned, rep.Imported, rep.Deduplicated, rep.Skipped, len(rep.Errors))
	return printAny(stdout, stderr, *jsonOut, rep, txt)
}

func runProjectCLI(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		return usageErr(stderr, "weft project <ls|show|create|promote> [id] [--title T] [--summary S] [--stage idea|building|realized|monetized] [--json]")
	}
	sub := strings.ToLower(strings.TrimSpace(args[0]))
	fs := flag.NewFlagSet("project", flag.ContinueOnError)
	fs.SetOutput(stderr)
	title := fs.String("title", "", "")
	summary := fs.String("summary", "", "")
	stage := fs.String("stage", "", "")
	doc := fs.String("doc", "", "")
	jsonOut := fs.Bool("json", false, "")
	if err := fs.Parse(reorderFlags(args[1:], map[string]bool{"title": true, "summary": true, "stage": true, "doc": true})); err != nil {
		return flagExit(err)
	}
	readOnly := sub == "ls" || sub == "list" || sub == "show" || sub == "get"
	b, err := app.OpenLocal(ctx, "", readOnly)
	if err != nil {
		return failErr(stderr, err)
	}
	defer b.Close()

	switch sub {
	case "ls", "list":
		items, err := b.Vault.Store().ListProjects(ctx, domain.ProjectStage(strings.TrimSpace(*stage)))
		if err != nil {
			return failErr(stderr, err)
		}
		var sb strings.Builder
		for _, p := range items {
			fmt.Fprintf(&sb, "%-26s %-10s %s\n", p.ID, p.Stage, p.Title)
		}
		if sb.Len() == 0 {
			sb.WriteString("no projects\n")
		}
		return printAny(stdout, stderr, *jsonOut, map[string]any{"items": items, "total": len(items)}, sb.String())
	case "show", "get":
		if fs.NArg() == 0 {
			return usageErr(stderr, "weft project show <id-or-slug>")
		}
		p, err := b.Vault.Store().GetProject(ctx, fs.Arg(0))
		if err != nil {
			return failErr(stderr, err)
		}
		return printAny(stdout, stderr, *jsonOut, p, fmt.Sprintf("%s [%s] %s\n%s\n", p.ID, p.Stage, p.Title, p.Summary))
	case "create":
		t := strings.TrimSpace(*title)
		if t == "" && fs.NArg() > 0 {
			t = strings.TrimSpace(strings.Join(fs.Args(), " "))
		}
		if t == "" {
			return usageErr(stderr, "weft project create --title <title>")
		}
		st := domain.ProjectStage(strings.TrimSpace(*stage))
		if !st.Valid() {
			st = domain.ProjectBuilding
		}
		p, err := b.Vault.Store().CreateProject(ctx, domain.CreatorProject{
			Title:       t,
			Summary:     strings.TrimSpace(*summary),
			Stage:       st,
			MarkdownDoc: *doc,
		}, nil)
		if err != nil {
			return failErr(stderr, err)
		}
		return printAny(stdout, stderr, *jsonOut, p, fmt.Sprintf("created project %s (%s)\n", p.ID, p.Title))
	case "promote":
		if fs.NArg() == 0 || strings.TrimSpace(*stage) == "" {
			return usageErr(stderr, "weft project promote <id> --stage <idea|building|realized|monetized>")
		}
		st := domain.ProjectStage(strings.TrimSpace(*stage))
		if !st.Valid() {
			return usageErr(stderr, "invalid stage: "+*stage)
		}
		p, err := b.Vault.Store().UpdateProject(ctx, fs.Arg(0), store.ProjectPatch{Stage: &st})
		if err != nil {
			return failErr(stderr, err)
		}
		return printAny(stdout, stderr, *jsonOut, p, fmt.Sprintf("promoted %s -> %s\n", p.ID, p.Stage))
	default:
		return usageErr(stderr, "weft project <ls|show|create|promote>")
	}
}

func runInitCLI(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	fs := flag.NewFlagSet("init", flag.ContinueOnError)
	fs.SetOutput(stderr)
	jsonOut := fs.Bool("json", false, "")
	if err := fs.Parse(args); err != nil {
		return flagExit(err)
	}
	b, err := app.OpenLocal(ctx, "", false)
	if err != nil {
		return failErr(stderr, err)
	}
	defer b.Close()
	doc := app.Doctor(ctx, b.Paths.DataDir)
	res := map[string]any{
		"initialized":    true,
		"schema_version": doc.SchemaVersion,
		"next_steps": []string{
			"weft up",
			"weft mcp setup --client claude --install",
			"weft import eagle /path/to/My.library --dry-run",
		},
	}
	txt := fmt.Sprintf("Weft vault initialized (schema %03d)\nNext steps:\n  1. weft up\n  2. weft mcp setup --client claude --install\n  3. weft import eagle /path/to/My.library --dry-run\n", doc.SchemaVersion)
	return printAny(stdout, stderr, *jsonOut, res, txt)
}

func runCompletionCLI(args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		return usageErr(stderr, "weft completion <zsh|bash|fish>")
	}
	cmds := "up serve daemon capture find search research canvas remote tag insight skill agent task project import deploy pack share sync vault mcp doctor music trash design proto playbook init completion version"
	switch strings.ToLower(strings.TrimSpace(args[0])) {
	case "zsh":
		fmt.Fprintf(stdout, "#compdef weft\n_weft() {\n  local -a commands\n  commands=(%s)\n  _describe 'command' commands\n}\ncompdef _weft weft\n", cmds)
		return 0
	case "bash":
		fmt.Fprintf(stdout, "_weft_complete() {\n  COMPREPLY=( $(compgen -W %q -- \"${COMP_WORDS[COMP_CWORD]}\") )\n}\ncomplete -F _weft_complete weft\n", cmds)
		return 0
	case "fish":
		for _, c := range strings.Fields(cmds) {
			fmt.Fprintf(stdout, "complete -c weft -n '__fish_use_subcommand' -a '%s'\n", c)
		}
		return 0
	default:
		return usageErr(stderr, "weft completion <zsh|bash|fish>")
	}
}

func runSkillValidateCLI(args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		return usageErr(stderr, "weft skill validate <path/to/SKILL.md>")
	}
	p := strings.TrimSpace(args[0])
	raw, err := os.ReadFile(p)
	if err != nil {
		return failErr(stderr, err)
	}
	hint := filepath.Base(filepath.Dir(p))
	if hint == "." || hint == "/" {
		hint = ""
	}
	prof, err := engine.ParseSkillMD(hint, raw)
	if err != nil {
		return failErr(stderr, err)
	}
	fmt.Fprintf(stdout, "valid SKILL.md: slug=%s name=%q tools=%d\n", prof.Slug, prof.Name, len(prof.AllowedTools))
	return 0
}

func runMCPClientCLI(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		return usageErr(stderr, "weft mcp client <presets|ls|add|rm|test> [flags]")
	}
	dataDir, err := platform.DataDir()
	if err != nil {
		return failErr(stderr, err)
	}
	mgr := mcpclient.NewManager(dataDir, nil)
	switch args[0] {
	case "presets":
		presets := mcpclient.BuiltinPresets()
		var lines []string
		for _, p := range presets {
			lines = append(lines, fmt.Sprintf("%s\t[%s]\t%s\t%s", p.ID, p.Transport, p.Name, p.Description))
		}
		return printAny(stdout, stderr, slicesContains(args[1:], "--json"), map[string]any{"items": presets, "total": len(presets)}, strings.Join(lines, "\n")+"\n")
	case "ls", "list":
		items, err := mgr.Store().List()
		if err != nil {
			return failErr(stderr, err)
		}
		var lines []string
		for _, it := range items {
			state := "enabled"
			if !it.Enabled {
				state = "disabled"
			}
			lines = append(lines, fmt.Sprintf("%s\t[%s]\t%s\t%s", it.ID, it.Transport, state, it.Name))
		}
		if len(lines) == 0 {
			lines = append(lines, "(no external MCP clients configured)")
		}
		return printAny(stdout, stderr, slicesContains(args[1:], "--json"), map[string]any{"items": items, "total": len(items)}, strings.Join(lines, "\n")+"\n")
	case "add":
		fs := flag.NewFlagSet("mcp client add", flag.ContinueOnError)
		fs.SetOutput(stderr)
		id := fs.String("id", "", "")
		name := fs.String("name", "", "")
		preset := fs.String("preset", "", "")
		transport := fs.String("transport", "http", "")
		endpoint := fs.String("url", "", "")
		cmdBin := fs.String("command", "", "")
		cmdArgs := fs.String("args", "", "comma-separated args")
		envAllow := fs.String("env", "", "comma-separated env allowlist")
		bearer := fs.String("token", "", "")
		jsonOut := fs.Bool("json", false, "")
		if err := fs.Parse(reorderFlags(args[1:], map[string]bool{
			"id": true, "name": true, "preset": true, "transport": true, "url": true,
			"command": true, "args": true, "env": true, "token": true,
		})); err != nil {
			return flagExit(err)
		}
		req := mcpclient.UpsertRequest{
			ID:          *id,
			Name:        *name,
			Transport:   *transport,
			URL:         *endpoint,
			Command:     *cmdBin,
			BearerToken: *bearer,
		}
		if *preset != "" {
			for _, p := range mcpclient.BuiltinPresets() {
				if p.ID == *preset {
					if req.ID == "" {
						req.ID = p.ID
					}
					if req.Name == "" {
						req.Name = p.Name
					}
					req.Description = p.Description
					req.Transport = p.Transport
					if req.URL == "" {
						req.URL = p.URL
					}
					if req.Command == "" {
						req.Command = p.Command
					}
					if len(req.Args) == 0 {
						req.Args = p.Args
					}
					if len(req.EnvAllowlist) == 0 {
						req.EnvAllowlist = p.EnvAllowlist
					}
					req.PresetID = p.ID
					break
				}
			}
		}
		if strings.TrimSpace(*cmdArgs) != "" {
			req.Args = splitCSV(*cmdArgs)
		}
		if strings.TrimSpace(*envAllow) != "" {
			req.EnvAllowlist = splitCSV(*envAllow)
		}
		cfg, err := mgr.Store().Upsert(req)
		if err != nil {
			return failErr(stderr, err)
		}
		return printAny(stdout, stderr, *jsonOut, cfg, fmt.Sprintf("saved external MCP client %s (%s)\n", cfg.ID, cfg.Transport))
	case "rm", "delete":
		if len(args) < 2 {
			return usageErr(stderr, "weft mcp client rm <id>")
		}
		if err := mgr.Store().Delete(args[1]); err != nil {
			return failErr(stderr, err)
		}
		fmt.Fprintf(stdout, "removed external MCP client %s\n", args[1])
		return 0
	case "test":
		if len(args) < 2 {
			return usageErr(stderr, "weft mcp client test <id> [--json]")
		}
		rep := mgr.TestServer(ctx, args[1])
		txt := fmt.Sprintf("ok=%v server=%s tools=%d latency=%dms", rep.OK, rep.ServerID, rep.ToolCount, rep.LatencyMS)
		if rep.Error != "" {
			txt += " error=" + rep.Error
		}
		code := printAny(stdout, stderr, slicesContains(args[2:], "--json"), rep, txt+"\n")
		if code == 0 && !rep.OK {
			return 1
		}
		return code
	default:
		return usageErr(stderr, "weft mcp client <presets|ls|add|rm|test>")
	}
}

func slicesContains(ss []string, target string) bool {
	for _, s := range ss {
		if s == target {
			return true
		}
	}
	return false
}
