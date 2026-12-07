package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"time"

	"github.com/yeisme/weft/internal/app"
	"github.com/yeisme/weft/internal/client"
	"github.com/yeisme/weft/internal/daemon"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/gitx"
	"github.com/yeisme/weft/internal/httpapi"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/registry"
	"github.com/yeisme/weft/internal/repo"
	"github.com/yeisme/weft/pkg/apitypes"
)

func main() {
	ctx := context.Background()
	os.Exit(runWithIO(ctx, os.Args[1:], os.Stdin, os.Stdout, os.Stderr))
}

func run(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	return runWithIO(ctx, args, os.Stdin, stdout, stderr)
}

func runWithIO(ctx context.Context, args []string, stdin io.Reader, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		printHelp(stdout)
		return 0
	}

	switch args[0] {
	case "up":
		return runUp(ctx, args[1:], stdout, stderr)
	case "serve":
		return runServe(ctx, args[1:], stdout, stderr)
	case "drama", "template", "remote":
		return runM7(ctx, args[0], args[1:], stdout, stderr)
	case "mcp":
		if len(args) > 1 && (args[1] == "setup" || args[1] == "call") {
			return runM7(ctx, "mcp", args[1:], stdout, stderr)
		}
		return runMCP(ctx, args[1:], stdin, stdout, stderr)
	case "daemon":
		return runDaemon(ctx, args[1:], stdout, stderr)
	case "vault":
		return runVault(ctx, args[1:], stdin, stdout, stderr)
	case "ls", "list":
		return runList(ctx, args[1:], stdout, stderr)
	case "check", "validate":
		return runCheck(ctx, args[1:], stdout, stderr)
	case "repo":
		return runRepo(ctx, args[1:], stdout, stderr)
	case "sync":
		return runSync(ctx, args[1:], stdout, stderr)
	case "doctor":
		return runDoctor(ctx, args[1:], stdout, stderr)
	case "-v", "--version", "version":
		fmt.Fprintf(stdout, "weft %s (promptrepo %s)\n", app.Version, app.PromptrepoVersion())
		return 0
	case "-h", "--help", "help":
		printHelp(stdout)
		return 0
	default:
		fmt.Fprintf(stderr, "unknown command %q\n\n", args[0])
		printHelp(stderr)
		return 2
	}
}

func printHelp(w io.Writer) {
	fmt.Fprintln(w, `weft — local-first prompt template, contract & asset vault workbench

Usage:
  weft up [--addr 127.0.0.1:0] [--dev-ui URL] [--allow-root alias=/dir] [--watch-dir DIR] [--no-browser] [--dev-reusable-token]
      Start single-binary embedded Weft Studio UI + /api/v1 control plane

  weft serve [--uds | --addr 127.0.0.1:0] [--detach] [--idle-timeout 15m] [--allow-root alias=/dir] [--watch-dir DIR] [--token-out FILE]
      Start single-writer /api/v1 control plane (defaults to UDS when --addr is omitted)

  weft mcp [--allow-write] [--allow-ingest-dir DIR]... [--list-tools] [--json]
      Run the 14-tool pure-stdio JSON-RPC 2.0 MCP server (zero network listeners)

  weft drama ls|show|seed|export [--target TARGET] [-o FILE] [--json]
  weft template search|show|render|demos|fork [--vars JSON] [--json]
  weft remote ls|catalog|sync [--json]
  weft mcp setup --client claude|cursor|codex|agy|json [--http] [--allow-write]
  weft mcp call TOOL --args JSON [--allow-write] [--json]

  weft daemon <status|stop|restart> [--idle-timeout 15m] [--json]
      Inspect, drain-stop, or restart the single-writer local daemon

  weft vault <list|ingest|gc|export|import|push|duplicates|blobs|kit> [flags]
      Query, ingest, pack/transfer, deduplicate, or manage kits in the local Asset Vault

  weft ls [--repo ID] [--category C] [--tag T] [--maturity M] [--limit N] [--no-daemon] [--json] [query]
      List or search solutions (uses live daemon if running, else read-only local)

  weft check [--repo ID] [--no-daemon] [--json]
      Run dual verification: template-registry catalog validate + promptrepo strict decode

  weft repo register --id ID --path DIR [--label NAME] [--scaffold] [--init-git] [--json]
  weft repo list [--no-daemon] [--json]
  weft repo rm --id ID [--json]
      Manage trusted local template repositories

  weft sync [status|pull|push] [--repo ID] [--remote R] [--branch B] [--timeout 30s] [--no-daemon] [--json]
      Inspect git status (default read-only) or pull/push a repository

  weft doctor [--json]
      Report weft, promptrepo, template-registry, git, ssh, and daemon diagnostics`)
}

type stringListFlag []string

func (s *stringListFlag) String() string { return strings.Join(*s, ",") }
func (s *stringListFlag) Set(v string) error {
	*s = append(*s, v)
	return nil
}

func registerDevReusableTokenFlag(fs *flag.FlagSet) *bool {
	return fs.Bool("dev-reusable-token", os.Getenv("WEFT_DEV_REUSABLE_TOKEN") == "1", "Allow repeated exchanges of the startup login token until it expires (development only)")
}

func runUp(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	fs := flag.NewFlagSet("up", flag.ContinueOnError)
	fs.SetOutput(stderr)
	addr := fs.String("addr", app.DefaultListenAddr, "Loopback listen address (default 127.0.0.1:0)")
	devUI := fs.String("dev-ui", "", "Optional loopback dev UI upstream URL (e.g. http://127.0.0.1:5178)")
	devReusableToken := registerDevReusableTokenFlag(fs)
	noBrowser := fs.Bool("no-browser", false, "Do not attempt to open the login URL in a browser")
	var allowRoots stringListFlag
	var devOrigins stringListFlag
	var watchDirs stringListFlag
	fs.Var(&allowRoots, "allow-root", "Allowlisted workspace root for POST /api/v1/repos (alias=/abs/path, repeatable)")
	fs.Var(&devOrigins, "dev-origin", "Extra allowlisted loopback Origin (repeatable)")
	fs.Var(&watchDirs, "watch-dir", "Explicitly allowlisted directory for WatchFolder auto-ingest (off by default, repeatable)")

	if err := fs.Parse(args); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return 0
		}
		return 2
	}

	roots, err := app.ParseAllowedRoots(os.Getenv(repo.EnvAllowedRoots), allowRoots)
	if err != nil {
		fmt.Fprintf(stderr, "error: %v\n", err)
		return 2
	}
	effectiveWatchDirs := app.ParseWatchDirs(os.Getenv(app.EnvWatchDirs), watchDirs)

	sigCtx, stop := signal.NotifyContext(ctx, syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	rt, err := app.StartServer(sigCtx, app.ServerConfig{
		Addr:             *addr,
		EnableUI:         true,
		DevReusableToken: *devReusableToken,
		DevUIURL:         *devUI,
		AllowedOrigins:   devOrigins,
		AllowedRoots:     roots,
		WatchDirs:        effectiveWatchDirs,
	})
	if err != nil {
		fmt.Fprintf(stderr, "error: %v\n", err)
		return 1
	}

	fmt.Fprintf(stdout, "weft studio listening on %s\n", rt.Endpoint())
	fmt.Fprintf(stdout, "login url: %s\n", rt.LoginURL())
	if !*noBrowser {
		openBrowserBestEffort(rt.LoginURL())
	}

	if err := rt.Wait(sigCtx); err != nil {
		fmt.Fprintf(stderr, "server error: %v\n", err)
		return 1
	}
	return 0
}

func runServe(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	fs := flag.NewFlagSet("serve", flag.ContinueOnError)
	fs.SetOutput(stderr)
	addr := fs.String("addr", "", "Loopback TCP listen address (e.g. 127.0.0.1:0); omit for default UDS control plane")
	udsFlag := fs.Bool("uds", false, "Bind Unix Domain Socket control plane (${WEFT_DATA}/run/weftd.sock; default when --addr is omitted)")
	detach := fs.Bool("detach", false, "Run daemon detached in the background")
	idleTimeout := fs.Duration("idle-timeout", 0, "Exit cleanly after idle duration (default 15m when --detach; 0 disables)")
	tokenOut := fs.String("token-out", "", "Optional path to write the local API token (0600)")
	var allowRoots stringListFlag
	var devOrigins stringListFlag
	var watchDirs stringListFlag
	fs.Var(&allowRoots, "allow-root", "Allowlisted workspace root for POST /api/v1/repos (alias=/abs/path, repeatable)")
	fs.Var(&devOrigins, "dev-origin", "Extra allowlisted loopback Origin (repeatable)")
	fs.Var(&watchDirs, "watch-dir", "Explicitly allowlisted directory for WatchFolder auto-ingest (off by default, repeatable)")

	if err := fs.Parse(args); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return 0
		}
		return 2
	}

	addrVal := strings.TrimSpace(*addr)
	if *udsFlag && addrVal != "" {
		fmt.Fprintln(stderr, "error: --uds and --addr cannot be combined")
		return 2
	}
	useUDS := *udsFlag || addrVal == ""
	if !useUDS {
		if err := app.ValidateLoopbackAddr(addrVal); err != nil {
			fmt.Fprintf(stderr, "error: %v\n", err)
			return 1
		}
	}

	roots, err := app.ParseAllowedRoots(os.Getenv(repo.EnvAllowedRoots), allowRoots)
	if err != nil {
		fmt.Fprintf(stderr, "error: %v\n", err)
		return 2
	}
	effectiveWatchDirs := app.ParseWatchDirs(os.Getenv(app.EnvWatchDirs), watchDirs)

	idleExplicit := false
	fs.Visit(func(f *flag.Flag) {
		if f.Name == "idle-timeout" {
			idleExplicit = true
		}
	})
	effectiveIdle := *idleTimeout
	if effectiveIdle < 0 {
		fmt.Fprintln(stderr, "error: --idle-timeout must be >= 0")
		return 2
	}
	if *detach && !idleExplicit {
		effectiveIdle = daemon.DefaultIdleTimeout
	}

	// Detach parent mode: re-exec a detached child once unless we already are
	// the detached child process (WEFT_DETACHED_CHILD=1).
	if *detach && os.Getenv("WEFT_DETACHED_CHILD") != "1" {
		return spawnDetachedServe(ctx, args, effectiveIdle, stdout, stderr)
	}

	sigCtx, stop := signal.NotifyContext(ctx, syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	rt, err := app.StartServer(sigCtx, app.ServerConfig{
		Addr:           addrVal,
		UseUDS:         useUDS,
		EnableUI:       false,
		AllowedOrigins: devOrigins,
		AllowedRoots:   roots,
		WatchDirs:      effectiveWatchDirs,
		TokenOutPath:   *tokenOut,
		IdleTimeout:    effectiveIdle,
	})
	if err != nil {
		fmt.Fprintf(stderr, "error: %v\n", err)
		return 1
	}

	if useUDS {
		fmt.Fprintf(stdout, "weft serve listening on %s\n", app.SafeEndpointLabel(rt.Endpoint()))
	} else {
		fmt.Fprintf(stdout, "weft serve listening on %s\n", rt.Endpoint())
	}
	if err := rt.Wait(sigCtx); err != nil {
		fmt.Fprintf(stderr, "server error: %v\n", err)
		return 1
	}
	return 0
}

func runList(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	reordered := reorderFlags(args, map[string]bool{
		"repo":     true,
		"category": true,
		"tag":      true,
		"maturity": true,
		"limit":    true,
	})

	fs := flag.NewFlagSet("ls", flag.ContinueOnError)
	fs.SetOutput(stderr)
	repoFlag := fs.String("repo", "", "Repository ID")
	category := fs.String("category", "", "Filter by category")
	tag := fs.String("tag", "", "Filter by tag")
	maturity := fs.String("maturity", "", "Filter by maturity")
	limit := fs.Int("limit", 0, "Maximum results to return (0 for all)")
	noDaemon := fs.Bool("no-daemon", false, "Force local read-only fallback without contacting daemon")
	jsonOut := fs.Bool("json", false, "Emit JSON output")

	if err := fs.Parse(reordered); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return 0
		}
		return 2
	}
	query := strings.TrimSpace(strings.Join(fs.Args(), " "))

	type lsEnvelope struct {
		Repo       string                        `json:"repo"`
		Source     string                        `json:"source"`
		Total      int                           `json:"total"`
		Items      []apitypes.SolutionSummaryDTO `json:"items"`
		NextCursor string                        `json:"next_cursor,omitempty"`
	}

	// Prefer live daemon leader via internal/client when running (unless --no-daemon).
	if !*noDaemon {
		if cli, _, ok := app.ConnectLeader(ctx, ""); ok {
			defer cli.CloseIdleConnections()
			repos, err := cli.ListRepos(ctx)
			if err != nil {
				fmt.Fprintf(stderr, "error: list repos from daemon: %v\n", err)
				return 1
			}
			if len(repos) == 0 {
				if *jsonOut {
					return writeJSON(stdout, stderr, lsEnvelope{Source: "daemon", Items: []apitypes.SolutionSummaryDTO{}})
				}
				fmt.Fprintln(stdout, "No template repositories registered.")
				return 0
			}
			targetRepo, err := pickRepoFromDTOs(repos, *repoFlag)
			if err != nil {
				fmt.Fprintf(stderr, "error: %v\n", err)
				return 1
			}
			page, err := cli.ListSolutions(ctx, targetRepo, client.ListSolutionsOptions{
				Query:    query,
				Category: *category,
				Tag:      *tag,
				Maturity: *maturity,
				Limit:    *limit,
			})
			if err != nil {
				fmt.Fprintf(stderr, "error: list solutions: %v\n", err)
				return 1
			}
			if *jsonOut {
				items := page.Items
				if items == nil {
					items = []apitypes.SolutionSummaryDTO{}
				}
				return writeJSON(stdout, stderr, lsEnvelope{
					Repo:       targetRepo,
					Source:     "daemon",
					Total:      page.Total,
					Items:      items,
					NextCursor: page.NextCursor,
				})
			}
			printSolutionTable(stdout, targetRepo, page.Items, page.Total)
			return 0
		}
	}

	// Read-only local fallback when no leader daemon is running.
	svc, err := app.OpenLocalService(app.LocalConfig{ReadOnly: true})
	if err != nil {
		fmt.Fprintf(stderr, "error: initialize local reader: %v\n", err)
		return 1
	}
	defer func() { _ = svc.Close() }()

	repos := svc.Store().List()
	if len(repos) == 0 {
		if *jsonOut {
			return writeJSON(stdout, stderr, lsEnvelope{Source: "local", Items: []apitypes.SolutionSummaryDTO{}})
		}
		fmt.Fprintln(stdout, "No template repositories registered.")
		return 0
	}
	targetRepo, err := pickRepoFromSummaries(repos, *repoFlag)
	if err != nil {
		fmt.Fprintf(stderr, "error: %v\n", err)
		return 1
	}

	page, err := svc.ListSolutions(ctx, targetRepo, kernel.ListSolutionsQuery{
		Query:    query,
		Category: *category,
		Tag:      *tag,
		Maturity: *maturity,
		Limit:    *limit,
	})
	if err != nil {
		fmt.Fprintf(stderr, "error: list solutions: %v\n", err)
		return 1
	}

	items := make([]apitypes.SolutionSummaryDTO, 0, len(page.Items))
	for _, sol := range page.Items {
		items = append(items, solutionSummaryDTO(sol))
	}
	if *jsonOut {
		return writeJSON(stdout, stderr, lsEnvelope{
			Repo:       targetRepo,
			Source:     "local",
			Total:      page.Total,
			Items:      items,
			NextCursor: page.NextCursor,
		})
	}
	printSolutionTable(stdout, targetRepo, items, page.Total)
	return 0
}

func runCheck(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	reordered := reorderFlags(args, map[string]bool{"repo": true})
	fs := flag.NewFlagSet("check", flag.ContinueOnError)
	fs.SetOutput(stderr)
	repoFlag := fs.String("repo", "", "Repository ID (supports 'official' alias lookup)")
	_ = fs.Bool("no-daemon", false, "Run local read-only verification without contacting daemon")
	jsonOut := fs.Bool("json", false, "Emit JSON output")

	if err := fs.Parse(reordered); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return 0
		}
		return 2
	}

	svc, err := app.OpenLocalService(app.LocalConfig{ReadOnly: true})
	if err != nil {
		fmt.Fprintf(stderr, "error: initialize local service: %v\n", err)
		return 1
	}
	defer func() { _ = svc.Close() }()

	wantRepo := strings.TrimSpace(*repoFlag)
	if wantRepo != "" {
		resolvedID, ephemeralRoot, err := resolveCheckRepoTarget(svc, wantRepo)
		if err != nil {
			fmt.Fprintf(stderr, "error: %v\n", err)
			return 1
		}
		var res repo.CheckResult
		if ephemeralRoot != "" {
			res, err = checkEphemeralRepo(ctx, wantRepo, ephemeralRoot)
		} else {
			res, err = svc.CheckRepo(ctx, resolvedID)
		}
		if err != nil {
			fmt.Fprintf(stderr, "error: check repository %q: %v\n", wantRepo, err)
			return 1
		}
		res = sanitizeCheckResult(res)
		if *jsonOut {
			if code := writeJSON(stdout, stderr, res); code != 0 {
				return code
			}
		} else {
			printCheckResult(stdout, res)
		}
		if !res.OK {
			return 1
		}
		return 0
	}

	repos := svc.Store().List()
	if len(repos) == 0 {
		fmt.Fprintln(stderr, "error: no repositories registered (register one with: weft repo register --id official --path <dir>)")
		return 1
	}

	if len(repos) == 1 {
		res, err := svc.CheckRepo(ctx, repos[0].ID)
		if err != nil {
			fmt.Fprintf(stderr, "error: check repository %q: %v\n", repos[0].ID, err)
			return 1
		}
		res = sanitizeCheckResult(res)
		if *jsonOut {
			if code := writeJSON(stdout, stderr, res); code != 0 {
				return code
			}
		} else {
			printCheckResult(stdout, res)
		}
		if !res.OK {
			return 1
		}
		return 0
	}

	results := make([]repo.CheckResult, 0, len(repos))
	allOK := true
	for _, r := range repos {
		res, err := svc.CheckRepo(ctx, r.ID)
		if err != nil {
			res = repo.CheckResult{
				RepoID: r.ID,
				OK:     false,
				CatalogValidate: repo.CheckStepResult{
					OK:      false,
					Message: httpapi.SanitizeString(err.Error()),
				},
			}
		}
		res = sanitizeCheckResult(res)
		if !res.OK {
			allOK = false
		}
		results = append(results, res)
	}

	if *jsonOut {
		if code := writeJSON(stdout, stderr, map[string]any{
			"ok":    allOK,
			"items": results,
		}); code != 0 {
			return code
		}
	} else {
		for _, res := range results {
			printCheckResult(stdout, res)
		}
	}
	if !allOK {
		return 1
	}
	return 0
}

func runRepo(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		fmt.Fprintln(stderr, "usage: weft repo <register|list|rm> [flags]")
		return 2
	}
	switch args[0] {
	case "register", "add":
		return runRepoRegister(ctx, args[1:], stdout, stderr)
	case "ls", "list":
		return runRepoList(ctx, args[1:], stdout, stderr)
	case "rm", "remove", "delete":
		return runRepoRemove(ctx, args[1:], stdout, stderr)
	case "-h", "--help", "help":
		fmt.Fprintln(stdout, `Usage:
  weft repo register --id ID --path DIR [--label NAME] [--description DESC] [--remote-host H] [--remote-ref PATH] [--scaffold] [--init-git] [--json]
  weft repo list [--json]
  weft repo rm --id ID [--json]`)
		return 0
	default:
		fmt.Fprintf(stderr, "unknown repo subcommand %q\n", args[0])
		return 2
	}
}

func runRepoRegister(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	fs := flag.NewFlagSet("repo register", flag.ContinueOnError)
	fs.SetOutput(stderr)
	id := fs.String("id", "", "Repository ID (defaults to repository.json id)")
	dirPath := fs.String("path", "", "Local repository directory path")
	label := fs.String("label", "", "Human-friendly display label")
	description := fs.String("description", "", "Optional repository description")
	remoteHost := fs.String("remote-host", "", "Optional SSH host alias (validated)")
	remoteRef := fs.String("remote-ref", "", "Optional remote repository path (validated)")
	scaffold := fs.Bool("scaffold", false, "Initialize repository.json if missing")
	initGit := fs.Bool("init-git", false, "Initialize a git repository if missing")
	jsonOut := fs.Bool("json", false, "Emit JSON output")

	if err := fs.Parse(args); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return 0
		}
		return 2
	}

	targetPath := strings.TrimSpace(*dirPath)
	if targetPath == "" && fs.NArg() > 0 {
		targetPath = strings.TrimSpace(fs.Arg(0))
	}
	if targetPath == "" {
		fmt.Fprintln(stderr, "error: --path is required")
		return 2
	}

	svc, err := app.OpenLocalService(app.LocalConfig{ReadOnly: false})
	if err != nil {
		fmt.Fprintf(stderr, "error: initialize local service: %v\n", err)
		return 1
	}
	defer func() { _ = svc.Close() }()

	summary, err := svc.RegisterTrustedLocalRepo(ctx, targetPath, kernel.RegisterRepoInput{
		ID:           strings.TrimSpace(*id),
		DisplayLabel: strings.TrimSpace(*label),
		Description:  strings.TrimSpace(*description),
		RemoteHost:   strings.TrimSpace(*remoteHost),
		RemoteRef:    strings.TrimSpace(*remoteRef),
		Scaffold:     *scaffold,
		InitGit:      *initGit,
	})
	if err != nil {
		fmt.Fprintf(stderr, "error: register repository: %v\n", err)
		return 1
	}

	dto := repoSummaryToDTO(summary)
	if *jsonOut {
		return writeJSON(stdout, stderr, dto)
	}
	fmt.Fprintf(stdout, "registered repository %s (%s)\n", dto.ID, dto.DisplayLabel)
	return 0
}

func runRepoList(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	fs := flag.NewFlagSet("repo list", flag.ContinueOnError)
	fs.SetOutput(stderr)
	noDaemon := fs.Bool("no-daemon", false, "Force local read-only fallback without contacting daemon")
	jsonOut := fs.Bool("json", false, "Emit JSON output")
	if err := fs.Parse(args); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return 0
		}
		return 2
	}

	var items []apitypes.RepoDTO
	usedDaemon := false
	if !*noDaemon {
		if cli, _, ok := app.ConnectLeader(ctx, ""); ok {
			defer cli.CloseIdleConnections()
			repos, err := cli.ListRepos(ctx)
			if err != nil {
				fmt.Fprintf(stderr, "error: list repos from daemon: %v\n", err)
				return 1
			}
			items = repos
			usedDaemon = true
		}
	}
	if !usedDaemon {
		svc, err := app.OpenLocalService(app.LocalConfig{ReadOnly: true})
		if err != nil {
			fmt.Fprintf(stderr, "error: initialize local service: %v\n", err)
			return 1
		}
		defer func() { _ = svc.Close() }()
		repos, err := svc.ListRepos(ctx)
		if err != nil {
			fmt.Fprintf(stderr, "error: list repos: %v\n", err)
			return 1
		}
		items = make([]apitypes.RepoDTO, 0, len(repos))
		for _, r := range repos {
			items = append(items, repoSummaryToDTO(r))
		}
	}
	if items == nil {
		items = []apitypes.RepoDTO{}
	}

	if *jsonOut {
		return writeJSON(stdout, stderr, apitypes.ListReposResponse{Items: items})
	}
	if len(items) == 0 {
		fmt.Fprintln(stdout, "No template repositories registered.")
		return 0
	}
	for _, r := range items {
		branch := r.GitBranch
		if branch == "" {
			branch = "-"
		}
		fmt.Fprintf(stdout, "%-24s %-28s branch=%s\n", r.ID, r.DisplayLabel, branch)
	}
	return 0
}

func runRepoRemove(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	reordered := reorderFlags(args, map[string]bool{"id": true})
	fs := flag.NewFlagSet("repo rm", flag.ContinueOnError)
	fs.SetOutput(stderr)
	id := fs.String("id", "", "Repository ID to unregister")
	jsonOut := fs.Bool("json", false, "Emit JSON output")
	if err := fs.Parse(reordered); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return 0
		}
		return 2
	}
	repoID := strings.TrimSpace(*id)
	if repoID == "" && fs.NArg() > 0 {
		repoID = strings.TrimSpace(fs.Arg(0))
	}
	if repoID == "" {
		fmt.Fprintln(stderr, "error: --id is required")
		return 2
	}

	if cli, _, ok := app.ConnectLeader(ctx, ""); ok {
		if err := cli.DeleteRepo(ctx, repoID); err != nil {
			fmt.Fprintf(stderr, "error: remove repo %q: %v\n", repoID, err)
			return 1
		}
	} else {
		svc, err := app.OpenLocalService(app.LocalConfig{ReadOnly: false})
		if err != nil {
			fmt.Fprintf(stderr, "error: initialize local service: %v\n", err)
			return 1
		}
		defer func() { _ = svc.Close() }()
		if err := svc.DeleteRepo(ctx, repoID); err != nil {
			fmt.Fprintf(stderr, "error: remove repo %q: %v\n", repoID, err)
			return 1
		}
	}

	if *jsonOut {
		return writeJSON(stdout, stderr, map[string]any{"deleted": repoID})
	}
	fmt.Fprintf(stdout, "unregistered repository %s\n", repoID)
	return 0
}

func runSync(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	reordered := reorderFlags(args, map[string]bool{
		"repo":    true,
		"remote":  true,
		"branch":  true,
		"timeout": true,
	})

	fs := flag.NewFlagSet("sync", flag.ContinueOnError)
	fs.SetOutput(stderr)
	repoFlag := fs.String("repo", "", "Repository ID")
	remote := fs.String("remote", "", "Optional git remote name")
	branch := fs.String("branch", "", "Optional git branch name")
	timeout := fs.Duration("timeout", 0, "Bounded command timeout (default 15s status / 30s network)")
	noDaemon := fs.Bool("no-daemon", false, "Force local read-only fallback (rejects mutating pull/push)")
	jsonOut := fs.Bool("json", false, "Emit JSON output")

	if err := fs.Parse(reordered); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return 0
		}
		return 2
	}

	// Default strictly to safe read-only "status" (NEVER "sync-remote").
	action := "status"
	if fs.NArg() > 0 {
		action = strings.ToLower(strings.TrimSpace(fs.Arg(0)))
	}
	switch action {
	case "status", "pull", "push":
	case "sync-remote":
		fmt.Fprintln(stderr, "error: 'sync-remote' has been removed for security; use 'weft sync status' (default), 'pull', or 'push'")
		return 2
	default:
		fmt.Fprintf(stderr, "error: unsupported sync action %q (allowed: status, pull, push)\n", action)
		return 2
	}
	if *noDaemon && action != "status" {
		fmt.Fprintf(stderr, "error: %s: git %s requires a writable daemon (disabled by --no-daemon)\n", domain.ErrDaemonRequired, action)
		return 1
	}

	dur := *timeout
	if dur <= 0 {
		if action == "status" {
			dur = gitx.DefaultTimeout
		} else {
			dur = gitx.NetworkTimeout
		}
	}
	opCtx, cancel := context.WithTimeout(ctx, dur)
	defer cancel()

	svc, err := app.OpenLocalService(app.LocalConfig{ReadOnly: action == "status"})
	if err != nil {
		fmt.Fprintf(stderr, "error: initialize local service: %v\n", err)
		return 1
	}
	defer func() { _ = svc.Close() }()

	recs := svc.Store().ListRecords()
	if len(recs) == 0 {
		fmt.Fprintln(stderr, "error: no repositories registered")
		return 1
	}

	targetRec, err := selectSyncRepo(recs, strings.TrimSpace(*repoFlag))
	if err != nil {
		fmt.Fprintf(stderr, "error: %v\n", err)
		return 1
	}

	if action == "status" {
		st, err := gitx.Status(opCtx, targetRec.RootPath)
		if err != nil {
			fmt.Fprintf(stderr, "error: git status failed: %v\n", httpapi.SanitizeString(err.Error()))
			return 1
		}
		payload := map[string]any{
			"repo_id":       targetRec.ID,
			"action":        "status",
			"ok":            true,
			"branch":        st.Branch,
			"head":          st.Head,
			"dirty":         st.Dirty,
			"changed_files": st.ChangedFiles,
		}
		if *jsonOut {
			return writeJSON(stdout, stderr, payload)
		}
		state := "clean"
		if st.Dirty {
			state = fmt.Sprintf("dirty (%d changed)", len(st.ChangedFiles))
		}
		fmt.Fprintf(stdout, "[%s] branch=%s head=%s state=%s\n", targetRec.ID, st.Branch, st.Head, state)
		return 0
	}

	// Mutating pull/push: route through live leader job queue if running, else bounded gitx.
	var syncRes gitx.SyncResult
	if cli, _, ok := app.ConnectLeader(opCtx, ""); ok {
		kind := string(domain.JobGitPull)
		if action == "push" {
			kind = string(domain.JobGitPush)
		}
		params := map[string]any{}
		if strings.TrimSpace(*remote) != "" {
			params["remote"] = strings.TrimSpace(*remote)
		}
		if strings.TrimSpace(*branch) != "" {
			params["branch"] = strings.TrimSpace(*branch)
		}
		job, err := cli.CreateJob(opCtx, targetRec.ID, apitypes.CreateJobRequest{
			Kind:   kind,
			Params: params,
		})
		if err != nil {
			fmt.Fprintf(stderr, "error: enqueue %s job: %v\n", action, httpapi.SanitizeString(err.Error()))
			return 1
		}
		finalJob, err := waitForRemoteJob(opCtx, cli, job.ID)
		if err != nil {
			fmt.Fprintf(stderr, "error: wait for %s job: %v\n", action, httpapi.SanitizeString(err.Error()))
			return 1
		}
		if finalJob.State != string(domain.JobSucceeded) {
			msg := finalJob.Message
			if msg == "" {
				msg = finalJob.State
			}
			fmt.Fprintf(stderr, "error: git %s failed: %s\n", action, httpapi.SanitizeString(msg))
			return 1
		}
		syncRes.OK = true
		if v, ok := finalJob.Result["branch"].(string); ok {
			syncRes.Branch = v
		}
		if v, ok := finalJob.Result["head"].(string); ok {
			syncRes.Head = v
		}
		if v, ok := finalJob.Result["note"].(string); ok {
			syncRes.Note = httpapi.SanitizeString(v)
		}
	} else {
		opts := gitx.SyncOptions{
			Remote:  strings.TrimSpace(*remote),
			Branch:  strings.TrimSpace(*branch),
			Timeout: dur,
		}
		var err error
		if action == "pull" {
			syncRes, err = gitx.Pull(opCtx, targetRec.RootPath, opts)
		} else {
			syncRes, err = gitx.Push(opCtx, targetRec.RootPath, opts)
		}
		if err != nil {
			fmt.Fprintf(stderr, "error: git %s failed: %v\n", action, httpapi.SanitizeString(err.Error()))
			return 1
		}
		syncRes.Note = httpapi.SanitizeString(syncRes.Note)
	}

	payload := map[string]any{
		"repo_id": targetRec.ID,
		"action":  action,
		"ok":      syncRes.OK,
		"branch":  syncRes.Branch,
		"head":    syncRes.Head,
		"note":    syncRes.Note,
	}
	if *jsonOut {
		return writeJSON(stdout, stderr, payload)
	}
	fmt.Fprintf(stdout, "[%s] %s ok=%v branch=%s head=%s", targetRec.ID, action, syncRes.OK, syncRes.Branch, syncRes.Head)
	if syncRes.Note != "" {
		fmt.Fprintf(stdout, " (%s)", syncRes.Note)
	}
	fmt.Fprintln(stdout)
	return 0
}

func runDoctor(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	fs := flag.NewFlagSet("doctor", flag.ContinueOnError)
	fs.SetOutput(stderr)
	jsonOut := fs.Bool("json", false, "Emit JSON output")
	if err := fs.Parse(args); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return 0
		}
		return 2
	}

	report := app.Doctor(ctx, "", registry.LookupOptions{})
	if *jsonOut {
		if code := writeJSON(stdout, stderr, report); code != 0 {
			return code
		}
	} else {
		fmt.Fprintf(stdout, "weft: %s\n", report.WeftVersion)
		fmt.Fprintf(stdout, "promptrepo: %s\n", report.Promptrepo)
		for _, dep := range report.Dependencies {
			status := "missing"
			if dep.Found {
				status = "ok"
			}
			line := fmt.Sprintf("  %-18s %-7s", dep.Name, status)
			if dep.Source != "" {
				line += fmt.Sprintf(" source=%s", dep.Source)
			}
			if dep.Version != "" {
				line += fmt.Sprintf(" version=%s", dep.Version)
			}
			fmt.Fprintln(stdout, line)
		}
		if report.Daemon.Running {
			fmt.Fprintf(stdout, "daemon: running (version=%s api=%d role=%s mode=%s endpoint=%s)\n",
				report.Daemon.Version, report.Daemon.API, report.Daemon.Role, report.Daemon.Mode, report.Daemon.Endpoint)
		} else {
			fmt.Fprintln(stdout, "daemon: stopped")
		}
	}
	if !report.OK {
		return 1
	}
	return 0
}

func resolveCheckRepoTarget(svc *kernel.CoreService, want string) (repoID string, ephemeralRoot string, err error) {
	if _, getErr := svc.Store().Get(want); getErr == nil {
		return want, "", nil
	}
	if strings.EqualFold(want, "official") {
		recs := svc.Store().ListRecords()
		for _, rec := range recs {
			idLow := strings.ToLower(rec.ID)
			lblLow := strings.ToLower(rec.DisplayLabel)
			if strings.Contains(idLow, "official") ||
				strings.Contains(lblLow, "official") ||
				strings.Contains(idLow, "yeisme-prompt-templates") ||
				strings.Contains(lblLow, "yeisme-prompt-templates") {
				return rec.ID, "", nil
			}
		}
		if len(recs) == 1 {
			return recs[0].ID, "", nil
		}
		if envDir := strings.TrimSpace(os.Getenv("WEFT_OFFICIAL_REPO")); envDir != "" {
			abs, absErr := filepath.Abs(envDir)
			if absErr == nil {
				if info, stErr := os.Stat(filepath.Join(abs, "repository.json")); stErr == nil && !info.IsDir() {
					return "", abs, nil
				}
			}
		}
	}
	return "", "", fmt.Errorf("repository %q is not registered (register with: weft repo register --id %s --path <dir>)", want, want)
}

func checkEphemeralRepo(ctx context.Context, repoID, absRoot string) (repo.CheckResult, error) {
	tmpData, err := os.MkdirTemp("", "weft-check-*")
	if err != nil {
		return repo.CheckResult{}, err
	}
	defer func() { _ = os.RemoveAll(tmpData) }()

	svc, err := app.OpenLocalService(app.LocalConfig{
		DataDir:  tmpData,
		ReadOnly: false,
	})
	if err != nil {
		return repo.CheckResult{}, err
	}
	defer func() { _ = svc.Close() }()

	summary, err := svc.RegisterTrustedLocalRepo(ctx, absRoot, kernel.RegisterRepoInput{ID: repoID})
	if err != nil {
		return repo.CheckResult{}, err
	}
	return svc.CheckRepo(ctx, summary.ID)
}

func sanitizeCheckResult(res repo.CheckResult) repo.CheckResult {
	res.CatalogValidate.Message = httpapi.SanitizeString(res.CatalogValidate.Message)
	res.CatalogValidate.Details = sanitizeRawJSON(res.CatalogValidate.Details)
	res.ConsumerStrict.Message = httpapi.SanitizeString(res.ConsumerStrict.Message)
	res.ConsumerStrict.Details = sanitizeRawJSON(res.ConsumerStrict.Details)
	return res
}

func sanitizeRawJSON(raw json.RawMessage) json.RawMessage {
	if len(strings.TrimSpace(string(raw))) == 0 {
		return nil
	}
	var parsed any
	if err := json.Unmarshal(raw, &parsed); err != nil {
		return nil
	}
	wrapped := httpapi.SanitizeMap(map[string]any{"v": parsed})
	encoded, err := json.Marshal(wrapped["v"])
	if err != nil {
		return nil
	}
	return encoded
}

func printCheckResult(w io.Writer, res repo.CheckResult) {
	fmt.Fprintf(w, "[%s] ok=%v catalog_validate=%v consumer_strict=%v solutions=%d\n",
		res.RepoID, res.OK, res.CatalogValidate.OK, res.ConsumerStrict.OK, res.SolutionCount)
	if !res.CatalogValidate.OK && res.CatalogValidate.Message != "" {
		fmt.Fprintf(w, "  catalog_validate: %s\n", res.CatalogValidate.Message)
	}
	if !res.ConsumerStrict.OK && res.ConsumerStrict.Message != "" {
		fmt.Fprintf(w, "  consumer_strict: %s\n", res.ConsumerStrict.Message)
	}
}

func selectSyncRepo(recs []repo.RegisteredRepo, want string) (repo.RegisteredRepo, error) {
	if want != "" {
		for _, r := range recs {
			if r.ID == want {
				return r, nil
			}
		}
		return repo.RegisteredRepo{}, fmt.Errorf("repository %q not found", want)
	}
	if len(recs) == 1 {
		return recs[0], nil
	}
	ids := make([]string, len(recs))
	for i, r := range recs {
		ids[i] = r.ID
	}
	return repo.RegisteredRepo{}, fmt.Errorf("multiple repositories registered (%s); pass --repo <id>", strings.Join(ids, ", "))
}

func waitForRemoteJob(ctx context.Context, cli *client.Client, jobID string) (apitypes.JobDTO, error) {
	ticker := time.NewTicker(100 * time.Millisecond)
	defer ticker.Stop()
	for {
		job, err := cli.GetJob(ctx, jobID)
		if err != nil {
			return apitypes.JobDTO{}, err
		}
		switch domain.JobState(job.State) {
		case domain.JobSucceeded, domain.JobFailed, domain.JobCancelled:
			return job, nil
		}
		select {
		case <-ctx.Done():
			return apitypes.JobDTO{}, ctx.Err()
		case <-ticker.C:
		}
	}
}

func pickRepoFromDTOs(repos []apitypes.RepoDTO, want string) (string, error) {
	want = strings.TrimSpace(want)
	if want != "" {
		for _, r := range repos {
			if r.ID == want {
				return r.ID, nil
			}
		}
		if strings.EqualFold(want, "official") && len(repos) == 1 {
			return repos[0].ID, nil
		}
		return "", fmt.Errorf("repository %q not found", want)
	}
	for _, r := range repos {
		if r.ID == "official" {
			return r.ID, nil
		}
	}
	return repos[0].ID, nil
}

func pickRepoFromSummaries(repos []domain.RepoSummary, want string) (string, error) {
	want = strings.TrimSpace(want)
	if want != "" {
		for _, r := range repos {
			if r.ID == want {
				return r.ID, nil
			}
		}
		if strings.EqualFold(want, "official") && len(repos) == 1 {
			return repos[0].ID, nil
		}
		return "", fmt.Errorf("repository %q not found", want)
	}
	for _, r := range repos {
		if r.ID == "official" {
			return r.ID, nil
		}
	}
	return repos[0].ID, nil
}

func repoSummaryToDTO(r domain.RepoSummary) apitypes.RepoDTO {
	return apitypes.RepoDTO{
		ID:              r.ID,
		DisplayLabel:    r.DisplayLabel,
		Description:     r.Description,
		DefaultLocale:   r.DefaultLocale,
		TaxonomyVersion: r.TaxonomyVersion,
		RemoteHost:      r.RemoteHost,
		GitBranch:       r.GitBranch,
		CreatedAt:       r.CreatedAt,
		UpdatedAt:       r.UpdatedAt,
	}
}

func solutionSummaryDTO(sol domain.Solution) apitypes.SolutionSummaryDTO {
	locales := make(map[string]apitypes.LocaleTextDTO, len(sol.Locales))
	for code, loc := range sol.Locales {
		locales[code] = apitypes.LocaleTextDTO{
			Title:   loc.Title,
			Summary: loc.Summary,
			Usage:   loc.Usage,
			Aliases: loc.Aliases,
		}
	}
	return apitypes.SolutionSummaryDTO{
		Key: apitypes.SolutionKeyDTO{
			Repo:    sol.Key.Repo,
			Package: sol.Key.Package,
			ID:      sol.Key.ID,
		},
		Version:      sol.Version,
		Digest:       sol.Digest,
		Category:     sol.Category,
		Maturity:     sol.Maturity,
		Rights:       sol.Rights,
		Tags:         sol.Tags,
		Capabilities: sol.Capabilities,
		Locales:      locales,
		RoleCount:    len(sol.Roles),
		Revision: apitypes.RevisionDTO{
			Value:  sol.Revision.Value,
			Merkle: sol.Revision.Merkle,
			ETag:   sol.Revision.ETag,
		},
	}
}

func solutionTitle(locales map[string]apitypes.LocaleTextDTO) string {
	if loc, ok := locales["en"]; ok && loc.Title != "" {
		return loc.Title
	}
	if loc, ok := locales["zh-CN"]; ok && loc.Title != "" {
		return loc.Title
	}
	for _, loc := range locales {
		if loc.Title != "" {
			return loc.Title
		}
	}
	return ""
}

func printSolutionTable(w io.Writer, repoID string, items []apitypes.SolutionSummaryDTO, total int) {
	for _, it := range items {
		ref := it.Key.Package + "/" + it.Key.ID
		fmt.Fprintf(w, "%-10s %-42s %s\n", it.Category, ref, solutionTitle(it.Locales))
	}
	fmt.Fprintf(w, "\nRepo: %s  Total: %d\n", repoID, total)
}

func writeJSON(stdout, stderr io.Writer, v any) int {
	enc := json.NewEncoder(stdout)
	enc.SetEscapeHTML(false)
	enc.SetIndent("", "  ")
	if err := enc.Encode(v); err != nil {
		fmt.Fprintf(stderr, "error: encode json: %v\n", err)
		return 1
	}
	return 0
}

// reorderFlags moves flag tokens before positional arguments so callers can
// place --json / --repo either before or after positional args (e.g. `weft ls foo --json`).
func reorderFlags(args []string, valueFlags map[string]bool) []string {
	var flags, pos []string
	for i := 0; i < len(args); i++ {
		a := args[i]
		if a == "--" {
			pos = append(pos, args[i:]...)
			break
		}
		if strings.HasPrefix(a, "-") && len(a) > 1 {
			flags = append(flags, a)
			name := strings.TrimLeft(a, "-")
			if !strings.Contains(name, "=") && valueFlags[name] && i+1 < len(args) {
				i++
				flags = append(flags, args[i])
			}
			continue
		}
		pos = append(pos, a)
	}
	return append(flags, pos...)
}

func openBrowserBestEffort(targetURL string) {
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "darwin":
		cmd = exec.Command("open", targetURL)
	case "linux":
		cmd = exec.Command("xdg-open", targetURL)
	case "windows":
		cmd = exec.Command("rundll32", "url.dll,FileProtocolHandler", targetURL)
	default:
		return
	}
	_ = cmd.Start()
}
