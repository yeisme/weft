package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/app"
	"github.com/yeisme/weft/internal/client"
	"github.com/yeisme/weft/internal/daemon"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/httpapi"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/platform"
	"github.com/yeisme/weft/pkg/apitypes"
)

func spawnDetachedServe(ctx context.Context, serveArgs []string, idleTimeout time.Duration, stdout, stderr io.Writer) int {
	paths, err := platform.ResolvePaths()
	if err != nil {
		fmt.Fprintf(stderr, "error: resolve data directory: %v\n", httpapi.SanitizeString(err.Error()))
		return 1
	}
	if err := platform.EnsureDirs(paths); err != nil {
		fmt.Fprintf(stderr, "error: prepare runtime directories: %v\n", httpapi.SanitizeString(err.Error()))
		return 1
	}
	if daemon.IsLocked(paths.LockPath) {
		fmt.Fprintln(stderr, "error: weft daemon is already running")
		return 1
	}

	bin, err := resolveSelfWeftBinary()
	if err != nil {
		fmt.Fprintf(stderr, "error: %v\n", httpapi.SanitizeString(err.Error()))
		return 1
	}

	childArgs := append([]string{"serve"}, serveArgs...)
	req := daemon.SpawnRequest{
		BinaryPath:  bin,
		Args:        childArgs,
		Env:         []string{"WEFT_DETACHED_CHILD=1", platform.EnvDataDir + "=" + paths.DataDir},
		DataDir:     paths.DataDir,
		LogPath:     filepath.Join(paths.LogsDir, "weftd.log"),
		IdleTimeout: idleTimeout,
	}
	if err := daemon.DefaultSpawner(ctx, req); err != nil {
		fmt.Fprintf(stderr, "error: spawn detached daemon: %v\n", httpapi.SanitizeString(err.Error()))
		return 1
	}

	cli, disc, ok := waitForDaemonReady(ctx, paths.DataDir, 5*time.Second)
	if !ok {
		fmt.Fprintln(stderr, "error: detached daemon did not become ready within timeout")
		return 1
	}
	cli.CloseIdleConnections()

	fmt.Fprintf(stdout, "weft serve detached (pid=%d endpoint=%s)\n", disc.PID, app.SafeEndpointLabel(disc.Endpoint))
	return 0
}

func resolveSelfWeftBinary() (string, error) {
	if exe, err := os.Executable(); err == nil && exe != "" {
		base := strings.ToLower(filepath.Base(exe))
		if base == "weft" || base == "weft.exe" {
			return exe, nil
		}
	}
	if envBin := strings.TrimSpace(os.Getenv("WEFT_BIN")); envBin != "" {
		if info, err := os.Stat(envBin); err == nil && !info.IsDir() {
			return envBin, nil
		}
	}
	p, err := exec.LookPath("weft")
	if err != nil {
		return "", fmt.Errorf("locate weft binary on PATH or set WEFT_BIN")
	}
	return p, nil
}

func waitForDaemonReady(ctx context.Context, dataDir string, timeout time.Duration) (*client.Client, daemon.Discovery, bool) {
	deadline := time.Now().Add(timeout)
	backoff := 25 * time.Millisecond
	for {
		if cli, disc, ok := app.ConnectLeader(ctx, dataDir); ok {
			return cli, disc, true
		}
		remaining := time.Until(deadline)
		if remaining <= 0 {
			return nil, daemon.Discovery{}, false
		}
		sleep := backoff
		if sleep > remaining {
			sleep = remaining
		}
		timer := time.NewTimer(sleep)
		select {
		case <-ctx.Done():
			timer.Stop()
			return nil, daemon.Discovery{}, false
		case <-timer.C:
		}
		backoff *= 2
		if backoff > 200*time.Millisecond {
			backoff = 200 * time.Millisecond
		}
	}
}

func waitForDaemonStopped(ctx context.Context, paths platform.Paths, timeout time.Duration) bool {
	deadline := time.Now().Add(timeout)
	for {
		if !daemon.IsLocked(paths.LockPath) {
			if cli, _, ok := app.ConnectLeader(ctx, paths.DataDir); ok {
				cli.CloseIdleConnections()
			} else {
				return true
			}
		}
		if time.Now().After(deadline) {
			return false
		}
		timer := time.NewTimer(30 * time.Millisecond)
		select {
		case <-ctx.Done():
			timer.Stop()
			return false
		case <-timer.C:
		}
	}
}

// --- weft daemon <status|stop|restart> ---

type daemonStatusEnvelope struct {
	Running    bool      `json:"running"`
	PID        int       `json:"pid,omitempty"`
	Version    string    `json:"version,omitempty"`
	API        int       `json:"api,omitempty"`
	Role       string    `json:"role,omitempty"`
	Mode       string    `json:"mode,omitempty"`
	ActiveJobs int       `json:"active_jobs"`
	Endpoint   string    `json:"endpoint,omitempty"`
	StartedAt  time.Time `json:"started_at,omitempty"`
	StaleLock  bool      `json:"stale_lock,omitempty"`
}

func runDaemon(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		fmt.Fprintln(stderr, "usage: weft daemon <status|stop|restart> [--idle-timeout 15m] [--json]")
		return 2
	}
	switch args[0] {
	case "status":
		return runDaemonStatus(ctx, args[1:], stdout, stderr)
	case "stop":
		return runDaemonStop(ctx, args[1:], stdout, stderr)
	case "restart":
		return runDaemonRestart(ctx, args[1:], stdout, stderr)
	case "-h", "--help", "help":
		fmt.Fprintln(stdout, `Usage:
  weft daemon status [--json]
  weft daemon stop [--json]
  weft daemon restart [--idle-timeout 15m] [--json]`)
		return 0
	default:
		fmt.Fprintf(stderr, "unknown daemon subcommand %q (expected: status, stop, restart)\n", args[0])
		return 2
	}
}

func collectDaemonStatus(ctx context.Context, paths platform.Paths) daemonStatusEnvelope {
	st := daemonStatusEnvelope{Running: false}
	if cli, disc, ok := app.ConnectLeader(ctx, paths.DataDir); ok {
		defer cli.CloseIdleConnections()
		probeCtx, cancel := context.WithTimeout(ctx, 1500*time.Millisecond)
		health, hErr := cli.Health(probeCtx)
		cancel()

		st.Running = true
		st.PID = disc.PID
		st.Version = httpapi.SanitizeString(disc.Version)
		st.API = disc.API
		st.Endpoint = app.SafeEndpointLabel(disc.Endpoint)
		st.StartedAt = disc.StartedAt
		if hErr == nil {
			st.Version = httpapi.SanitizeString(health.Version)
			st.API = health.API
			st.Role = health.Role
			st.Mode = health.Mode
			st.ActiveJobs = health.ActiveJobs
			if !health.StartedAt.IsZero() {
				st.StartedAt = health.StartedAt
			}
		}
		return st
	}
	if daemon.IsLocked(paths.LockPath) {
		st.StaleLock = true
	}
	return st
}

func runDaemonStatus(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	fs := flag.NewFlagSet("daemon status", flag.ContinueOnError)
	fs.SetOutput(stderr)
	jsonOut := fs.Bool("json", false, "Emit JSON output")
	if err := fs.Parse(args); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return 0
		}
		return 2
	}

	paths, err := platform.ResolvePaths()
	if err != nil {
		fmt.Fprintf(stderr, "error: resolve data directory: %v\n", httpapi.SanitizeString(err.Error()))
		return 1
	}

	st := collectDaemonStatus(ctx, paths)
	for deadline := time.Now().Add(time.Second); st.Running && st.PID == 0 && time.Now().Before(deadline); {
		time.Sleep(25 * time.Millisecond)
		st = collectDaemonStatus(ctx, paths)
	}
	if *jsonOut {
		return writeJSON(stdout, stderr, st)
	}
	if st.Running {
		fmt.Fprintf(stdout, "daemon: running (pid=%d version=%s api=%d role=%s mode=%s active_jobs=%d endpoint=%s)\n",
			st.PID, st.Version, st.API, st.Role, st.Mode, st.ActiveJobs, st.Endpoint)
	} else if st.StaleLock {
		fmt.Fprintln(stdout, "daemon: unhealthy (lock held without healthy endpoint)")
	} else {
		fmt.Fprintln(stdout, "daemon: stopped")
	}
	return 0
}

func stopRunningDaemon(ctx context.Context, paths platform.Paths) (wasRunning bool, err error) {
	cli, _, ok := app.ConnectLeader(ctx, paths.DataDir)
	if !ok {
		_, _ = daemon.CleanupStale(paths)
		return false, nil
	}
	defer cli.CloseIdleConnections()

	drainCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
	resp, err := cli.AdminDrain(drainCtx)
	cancel()
	if err != nil {
		return true, fmt.Errorf("request daemon drain: %s", httpapi.SanitizeString(err.Error()))
	}
	if !resp.Draining {
		return true, fmt.Errorf("daemon is busy with %d active job(s); try again once idle", resp.ActiveJobs)
	}
	if !waitForDaemonStopped(ctx, paths, 5*time.Second) {
		return true, fmt.Errorf("timed out waiting for daemon to stop")
	}
	return true, nil
}

func runDaemonStop(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	fs := flag.NewFlagSet("daemon stop", flag.ContinueOnError)
	fs.SetOutput(stderr)
	jsonOut := fs.Bool("json", false, "Emit JSON output")
	if err := fs.Parse(args); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return 0
		}
		return 2
	}

	paths, err := platform.ResolvePaths()
	if err != nil {
		fmt.Fprintf(stderr, "error: resolve data directory: %v\n", httpapi.SanitizeString(err.Error()))
		return 1
	}

	wasRunning, err := stopRunningDaemon(ctx, paths)
	if err != nil {
		fmt.Fprintf(stderr, "error: %v\n", err)
		return 1
	}

	if *jsonOut {
		return writeJSON(stdout, stderr, map[string]any{
			"stopped":     true,
			"was_running": wasRunning,
			"active_jobs": 0,
		})
	}
	if wasRunning {
		fmt.Fprintln(stdout, "daemon stopped")
	} else {
		fmt.Fprintln(stdout, "daemon is not running")
	}
	return 0
}

func runDaemonRestart(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	fs := flag.NewFlagSet("daemon restart", flag.ContinueOnError)
	fs.SetOutput(stderr)
	idleTimeout := fs.Duration("idle-timeout", daemon.DefaultIdleTimeout, "Idle timeout for restarted daemon (0 disables)")
	jsonOut := fs.Bool("json", false, "Emit JSON output")
	if err := fs.Parse(args); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return 0
		}
		return 2
	}
	if *idleTimeout < 0 {
		fmt.Fprintln(stderr, "error: --idle-timeout must be >= 0")
		return 2
	}

	paths, err := platform.ResolvePaths()
	if err != nil {
		fmt.Fprintf(stderr, "error: resolve data directory: %v\n", httpapi.SanitizeString(err.Error()))
		return 1
	}
	if err := platform.EnsureDirs(paths); err != nil {
		fmt.Fprintf(stderr, "error: prepare runtime directories: %v\n", httpapi.SanitizeString(err.Error()))
		return 1
	}

	if _, err := stopRunningDaemon(ctx, paths); err != nil {
		fmt.Fprintf(stderr, "error: %v\n", err)
		return 1
	}
	_, _ = daemon.CleanupStale(paths)

	bin, err := resolveSelfWeftBinary()
	if err != nil {
		fmt.Fprintf(stderr, "error: %v\n", httpapi.SanitizeString(err.Error()))
		return 1
	}

	req := daemon.SpawnRequest{
		BinaryPath:  bin,
		Args:        []string{"serve", "--detach", "--idle-timeout=" + idleTimeout.String()},
		Env:         []string{"WEFT_DETACHED_CHILD=1", platform.EnvDataDir + "=" + paths.DataDir},
		DataDir:     paths.DataDir,
		LogPath:     filepath.Join(paths.LogsDir, "weftd.log"),
		IdleTimeout: *idleTimeout,
	}
	if err := daemon.DefaultSpawner(ctx, req); err != nil {
		fmt.Fprintf(stderr, "error: spawn restarted daemon: %v\n", httpapi.SanitizeString(err.Error()))
		return 1
	}

	cli, _, ok := waitForDaemonReady(ctx, paths.DataDir, 5*time.Second)
	if !ok {
		fmt.Fprintln(stderr, "error: restarted daemon did not become ready within timeout")
		return 1
	}
	cli.CloseIdleConnections()

	st := collectDaemonStatus(ctx, paths)
	for deadline := time.Now().Add(time.Second); st.Running && st.PID == 0 && time.Now().Before(deadline); {
		time.Sleep(25 * time.Millisecond)
		st = collectDaemonStatus(ctx, paths)
	}
	if *jsonOut {
		return writeJSON(stdout, stderr, map[string]any{
			"restarted":   true,
			"running":     st.Running,
			"pid":         st.PID,
			"version":     st.Version,
			"api":         st.API,
			"role":        st.Role,
			"mode":        st.Mode,
			"active_jobs": st.ActiveJobs,
			"endpoint":    st.Endpoint,
			"started_at":  st.StartedAt,
		})
	}
	fmt.Fprintf(stdout, "daemon restarted (pid=%d version=%s endpoint=%s)\n", st.PID, st.Version, st.Endpoint)
	return 0
}

// --- weft vault <list|ingest|gc|export|import|push|duplicates|blobs|kit> ---

func runVault(ctx context.Context, args []string, stdin io.Reader, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		fmt.Fprintln(stderr, "usage: weft vault <list|ingest|gc|export|import|push|duplicates|blobs|kit> [flags]")
		return 2
	}
	switch args[0] {
	case "list", "ls":
		return runVaultList(ctx, args[1:], stdout, stderr)
	case "ingest", "add":
		return runVaultIngest(ctx, args[1:], stdout, stderr)
	case "gc":
		return runVaultGC(ctx, args[1:], stdout, stderr)
	case "export":
		return runVaultExport(ctx, args[1:], stdout, stderr)
	case "import":
		return runVaultImport(ctx, args[1:], stdin, stdout, stderr)
	case "push":
		return runVaultPush(ctx, args[1:], stdout, stderr)
	case "duplicates", "dups":
		return runVaultDuplicates(ctx, args[1:], stdout, stderr)
	case "blobs":
		return runVaultBlobs(ctx, args[1:], stdout, stderr)
	case "kit":
		return runVaultKit(ctx, args[1:], stdout, stderr)
	case "-h", "--help", "help":
		fmt.Fprintln(stdout, `Usage:
  weft vault list [--q QUERY] [--slot SLOT] [--tag ns:val] [--qa STATUS] [--kind KIND] [--limit N] [--no-daemon] [--json] [query]
  weft vault ingest [--file PATH] [--title T] [--slot S] [--kind K] [--view V] [--rights R] [--sensitivity S] [--tag ns:val] [--no-daemon] [--json] [file]
  weft vault gc [--retention 720h] [--no-daemon] [--json]
  weft vault export [--kit ID|NAME] -o OUT.weftpack [--include-private] [--data-dir DIR] [--json]
  weft vault import [<IN.weftpack> | --stdin] [--dry-run] [--data-dir DIR] [--json]
  weft vault push <remote-host> --remote-path PATH [--kit ID|NAME] [--include-private] [--dry-run] [--remote-bin BIN] [--timeout 2m] [--data-dir DIR] [--json]
  weft vault duplicates <asset-id> [--max-dist 8] [--data-dir DIR] [--json]
  weft vault blobs [--data-dir DIR] [--json]
  weft vault kit create --name NAME [--id ID] [--kind subject_kit|board] [--asset AST_ID]... [--json]
  weft vault kit list [--kind subject_kit|board] [--json]`)
		return 0
	default:
		fmt.Fprintf(stderr, "unknown vault subcommand %q (expected: list, ingest, gc, export, import, push, duplicates, blobs, kit)\n", args[0])
		return 2
	}
}

func runVaultList(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	reordered := reorderFlags(args, map[string]bool{
		"q":           true,
		"slot":        true,
		"tag":         true,
		"qa":          true,
		"kind":        true,
		"view":        true,
		"rights":      true,
		"sensitivity": true,
		"limit":       true,
	})

	fs := flag.NewFlagSet("vault list", flag.ContinueOnError)
	fs.SetOutput(stderr)
	queryFlag := fs.String("q", "", "Search query (FTS5 trigram + CJK LIKE fallback)")
	slot := fs.String("slot", "", "Filter by canonical slot (e.g. head_core, body_core, environment_shell)")
	tag := fs.String("tag", "", "Filter by tag (ns:value)")
	qa := fs.String("qa", "", "Filter by QA status (unreviewed|pass|warn|fail)")
	kind := fs.String("kind", "", "Filter by asset kind (reference|slot|style_anchor|pose|audio_sample|render)")
	viewID := fs.String("view", "", "Filter by view_id (detail_front|front_left_three_quarter|left_profile|back|right_profile|front_right_three_quarter)")
	rights := fs.String("rights", "", "Filter by rights (internal|public-eval|licensed|user-private)")
	sensitivity := fs.String("sensitivity", "", "Filter by sensitivity (normal|personal|restricted)")
	limit := fs.Int("limit", 50, "Maximum results to return")
	noDaemon := fs.Bool("no-daemon", false, "Force local read-only fallback without contacting daemon")
	jsonOut := fs.Bool("json", false, "Emit JSON output")

	if err := fs.Parse(reordered); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return 0
		}
		return 2
	}

	query := strings.TrimSpace(*queryFlag)
	if query == "" && fs.NArg() > 0 {
		query = strings.TrimSpace(strings.Join(fs.Args(), " "))
	}

	type vaultListEnvelope struct {
		Source     string              `json:"source"`
		Total      int                 `json:"total"`
		Items      []apitypes.AssetDTO `json:"items"`
		NextCursor string              `json:"next_cursor,omitempty"`
	}

	if !*noDaemon {
		if cli, _, ok := app.ConnectLeader(ctx, ""); ok {
			defer cli.CloseIdleConnections()
			resp, err := cli.ListAssets(ctx, client.ListAssetsOptions{
				Query:       query,
				Slot:        strings.TrimSpace(*slot),
				Tag:         strings.TrimSpace(*tag),
				QA:          strings.TrimSpace(*qa),
				Kind:        strings.TrimSpace(*kind),
				ViewID:      strings.TrimSpace(*viewID),
				Rights:      strings.TrimSpace(*rights),
				Sensitivity: strings.TrimSpace(*sensitivity),
				Limit:       *limit,
			})
			if err != nil {
				fmt.Fprintf(stderr, "error: list vault assets: %v\n", httpapi.SanitizeString(err.Error()))
				return 1
			}
			items := resp.Items
			if items == nil {
				items = []apitypes.AssetDTO{}
			}
			if *jsonOut {
				return writeJSON(stdout, stderr, vaultListEnvelope{
					Source:     "daemon",
					Total:      resp.Total,
					Items:      items,
					NextCursor: resp.NextCursor,
				})
			}
			printAssetTable(stdout, items, resp.Total)
			return 0
		}
	}

	// Read-only local fallback when --no-daemon or daemon is not running.
	vaultSvc, err := app.OpenLocalVault(ctx, "", true)
	if err != nil {
		if apiErr, ok := domain.AsAPIError(err); ok && apiErr.Code == domain.ErrNotFound {
			if *jsonOut {
				return writeJSON(stdout, stderr, vaultListEnvelope{
					Source: "local",
					Total:  0,
					Items:  []apitypes.AssetDTO{},
				})
			}
			fmt.Fprintln(stdout, "No assets in vault.")
			return 0
		}
		fmt.Fprintf(stderr, "error: open local read-only vault: %v\n", httpapi.SanitizeString(err.Error()))
		return 1
	}
	defer func() { _ = vaultSvc.Close() }()

	tagNS, tagVal := "", ""
	if rawTag := strings.TrimSpace(*tag); rawTag != "" {
		ns, val, ok := strings.Cut(rawTag, ":")
		if !ok {
			fmt.Fprintln(stderr, "error: --tag must use ns:value format")
			return 2
		}
		tagNS, tagVal = strings.TrimSpace(ns), strings.TrimSpace(val)
	}

	page, err := vaultSvc.ListAssets(ctx, kernel.ListAssetsQuery{
		Query:              query,
		Kind:               domain.AssetKind(strings.TrimSpace(*kind)),
		Slot:               domain.AssetSlot(strings.TrimSpace(*slot)),
		QAStatus:           domain.QAStatus(strings.TrimSpace(*qa)),
		TagNS:              tagNS,
		TagValue:           tagVal,
		IncludeRestricted:  true,
		IncludeUserPrivate: true,
		Limit:              *limit,
	})
	if err != nil {
		fmt.Fprintf(stderr, "error: list local vault assets: %v\n", httpapi.SanitizeString(err.Error()))
		return 1
	}

	wantView := strings.TrimSpace(*viewID)
	wantRights := strings.TrimSpace(*rights)
	wantSens := strings.TrimSpace(*sensitivity)
	items := make([]apitypes.AssetDTO, 0, len(page.Items))
	for _, a := range page.Items {
		if wantView != "" && string(a.ViewID) != wantView {
			continue
		}
		if wantRights != "" && string(a.Rights) != wantRights {
			continue
		}
		if wantSens != "" && string(a.Sensitivity) != wantSens {
			continue
		}
		items = append(items, assetDomainToDTO(a))
	}
	total := page.Total
	if wantView != "" || wantRights != "" || wantSens != "" {
		total = len(items)
	}

	if *jsonOut {
		return writeJSON(stdout, stderr, vaultListEnvelope{
			Source:     "local",
			Total:      total,
			Items:      items,
			NextCursor: page.NextCursor,
		})
	}
	printAssetTable(stdout, items, total)
	return 0
}

func runVaultIngest(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	reordered := reorderFlags(args, map[string]bool{
		"file":        true,
		"title":       true,
		"note":        true,
		"slot":        true,
		"kind":        true,
		"view":        true,
		"rights":      true,
		"sensitivity": true,
		"tag":         true,
	})

	fs := flag.NewFlagSet("vault ingest", flag.ContinueOnError)
	fs.SetOutput(stderr)
	fileFlag := fs.String("file", "", "Path to local media file to ingest")
	title := fs.String("title", "", "Optional display title")
	note := fs.String("note", "", "Optional note")
	slot := fs.String("slot", "", "Optional canonical slot (head_core|body_core|surface_coat|wearable|accessory|extension_part|semantic_object|environment_shell|preview)")
	kind := fs.String("kind", "", "Optional asset kind (reference|slot|style_anchor|pose|audio_sample|render)")
	viewID := fs.String("view", "", "Optional view_id (detail_front|front_left_three_quarter|left_profile|back|right_profile|front_right_three_quarter)")
	rights := fs.String("rights", "", "Optional rights (internal|public-eval|licensed|user-private)")
	sensitivity := fs.String("sensitivity", "", "Optional sensitivity (normal|personal|restricted)")
	var tagFlags stringListFlag
	fs.Var(&tagFlags, "tag", "Optional tag in ns:value format (repeatable)")
	noDaemon := fs.Bool("no-daemon", false, "Read-only fallback mode (rejects writes with DAEMON_REQUIRED)")
	jsonOut := fs.Bool("json", false, "Emit JSON output")

	if err := fs.Parse(reordered); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return 0
		}
		return 2
	}

	if *noDaemon {
		fmt.Fprintf(stderr, "error: %s: vault ingest requires writable mode (disabled by --no-daemon)\n", domain.ErrDaemonRequired)
		return 1
	}

	targetFile := strings.TrimSpace(*fileFlag)
	if targetFile == "" && fs.NArg() > 0 {
		targetFile = strings.TrimSpace(fs.Arg(0))
	}
	if targetFile == "" {
		fmt.Fprintln(stderr, "error: --file <path> (or positional file path) is required")
		return 2
	}

	var dtoTags []apitypes.AssetTagDTO
	var domTags []domain.AssetTag
	for _, raw := range tagFlags {
		for _, part := range strings.Split(raw, ",") {
			part = strings.TrimSpace(part)
			if part == "" {
				continue
			}
			ns, val, ok := strings.Cut(part, ":")
			if !ok {
				fmt.Fprintf(stderr, "error: invalid --tag %q (expected ns:value)\n", part)
				return 2
			}
			dtoTags = append(dtoTags, apitypes.AssetTagDTO{NS: strings.TrimSpace(ns), Value: strings.TrimSpace(val)})
			domTags = append(domTags, domain.AssetTag{NS: strings.TrimSpace(ns), Value: strings.TrimSpace(val)})
		}
	}

	info, err := os.Stat(targetFile)
	if err != nil {
		fmt.Fprintf(stderr, "error: file not accessible: %s\n", httpapi.SanitizeString(err.Error()))
		return 1
	}
	if info.IsDir() {
		fmt.Fprintln(stderr, "error: vault ingest expects a regular file, not a directory")
		return 2
	}
	f, err := os.Open(targetFile)
	if err != nil {
		fmt.Fprintf(stderr, "error: open file: %s\n", httpapi.SanitizeString(err.Error()))
		return 1
	}
	defer f.Close()

	baseName := filepath.Base(targetFile)
	var resp apitypes.IngestAssetResponse

	if cli, _, ok := app.ConnectLeader(ctx, ""); ok {
		defer cli.CloseIdleConnections()
		resp, err = cli.IngestAsset(ctx, f, baseName, client.IngestAssetOptions{
			Kind:        strings.TrimSpace(*kind),
			Slot:        strings.TrimSpace(*slot),
			ViewID:      strings.TrimSpace(*viewID),
			Title:       strings.TrimSpace(*title),
			Note:        strings.TrimSpace(*note),
			Rights:      strings.TrimSpace(*rights),
			Sensitivity: strings.TrimSpace(*sensitivity),
			SourceLabel: "cli",
			Tags:        dtoTags,
		})
		if err != nil {
			fmt.Fprintf(stderr, "error: vault ingest failed: %s\n", httpapi.SanitizeString(err.Error()))
			return 1
		}
	} else {
		// Enforce single-writer exclusivity via weftd.lock when ingesting locally.
		paths, pErr := platform.ResolvePaths()
		if pErr != nil {
			fmt.Fprintf(stderr, "error: resolve data directory: %s\n", httpapi.SanitizeString(pErr.Error()))
			return 1
		}
		if err := platform.EnsureDirs(paths); err != nil {
			fmt.Fprintf(stderr, "error: prepare data directory: %s\n", httpapi.SanitizeString(err.Error()))
			return 1
		}
		lk, lErr := daemon.AcquireLock(paths.LockPath)
		if lErr != nil {
			fmt.Fprintf(stderr, "error: %s: unable to acquire single-writer vault lock\n", domain.ErrDaemonRequired)
			return 1
		}
		defer func() { _ = lk.Release() }()

		vaultSvc, vErr := app.OpenLocalVault(ctx, paths.DataDir, false)
		if vErr != nil {
			fmt.Fprintf(stderr, "error: open local vault: %s\n", httpapi.SanitizeString(vErr.Error()))
			return 1
		}
		defer func() { _ = vaultSvc.Close() }()

		cleanTitle := strings.TrimSpace(*title)
		if cleanTitle == "" {
			cleanTitle = strings.TrimSuffix(baseName, filepath.Ext(baseName))
		}
		asset, dedup, iErr := vaultSvc.IngestAsset(ctx, kernel.IngestAssetInput{FilenameHint: baseName,
			Reader:      f,
			Kind:        domain.AssetKind(strings.TrimSpace(*kind)),
			Slot:        domain.AssetSlot(strings.TrimSpace(*slot)),
			ViewID:      domain.AssetViewID(strings.TrimSpace(*viewID)),
			Title:       httpapi.SanitizeString(cleanTitle),
			Note:        httpapi.SanitizeString(strings.TrimSpace(*note)),
			Rights:      domain.AssetRights(strings.TrimSpace(*rights)),
			Sensitivity: domain.AssetSensitivity(strings.TrimSpace(*sensitivity)),
			SourceLabel: "cli",
			Tags:        domTags,
		})
		if iErr != nil {
			fmt.Fprintf(stderr, "error: vault ingest failed: %s\n", httpapi.SanitizeString(iErr.Error()))
			return 1
		}
		waitCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
		_ = vaultSvc.WaitIdle(waitCtx)
		cancel()
		if refreshed, rErr := vaultSvc.GetAsset(ctx, asset.ID); rErr == nil {
			asset = refreshed
		}
		resp = apitypes.IngestAssetResponse{
			Asset:     assetDomainToDTO(asset),
			DedupeHit: dedup,
		}
	}

	if *jsonOut {
		return writeJSON(stdout, stderr, resp)
	}
	shaShort := resp.Asset.BlobSHA256
	if len(shaShort) > 12 {
		shaShort = shaShort[:12]
	}
	fmt.Fprintf(stdout, "ingested %s (sha256=%s dedupe_hit=%v)\n", resp.Asset.ID, shaShort, resp.DedupeHit)
	return 0
}

func runVaultGC(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	fs := flag.NewFlagSet("vault gc", flag.ContinueOnError)
	fs.SetOutput(stderr)
	retention := fs.Duration("retention", app.DefaultBlobGCRetention, "Grace period before sweeping unreferenced soft-deleted blobs (default 720h / 30d)")
	noDaemon := fs.Bool("no-daemon", false, "Read-only fallback mode (rejects GC writes with DAEMON_REQUIRED)")
	jsonOut := fs.Bool("json", false, "Emit JSON output")

	if err := fs.Parse(args); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return 0
		}
		return 2
	}
	if *retention <= 0 {
		fmt.Fprintln(stderr, "error: --retention must be positive")
		return 2
	}
	if *noDaemon {
		fmt.Fprintf(stderr, "error: %s: vault gc requires writable mode (disabled by --no-daemon)\n", domain.ErrDaemonRequired)
		return 1
	}

	type vaultGCEnvelope struct {
		Source     string   `json:"source"`
		Retention  string   `json:"retention"`
		SweptCount int      `json:"swept_count"`
		SweptBlobs []string `json:"swept_blobs"`
	}

	if cli, _, ok := app.ConnectLeader(ctx, ""); ok {
		defer cli.CloseIdleConnections()
		res, err := cli.VaultGC(ctx, *retention)
		if err != nil {
			fmt.Fprintf(stderr, "error: vault gc failed: %s\n", httpapi.SanitizeString(err.Error()))
			return 1
		}
		blobs := res.SweptBlobs
		if blobs == nil {
			blobs = []string{}
		}
		out := vaultGCEnvelope{
			Source:     "daemon",
			Retention:  res.Retention,
			SweptCount: len(blobs),
			SweptBlobs: blobs,
		}
		if *jsonOut {
			return writeJSON(stdout, stderr, out)
		}
		fmt.Fprintf(stdout, "vault gc complete (source=daemon swept=%d retention=%s)\n", out.SweptCount, out.Retention)
		return 0
	}

	paths, err := platform.ResolvePaths()
	if err != nil {
		fmt.Fprintf(stderr, "error: resolve data directory: %s\n", httpapi.SanitizeString(err.Error()))
		return 1
	}
	if _, statErr := os.Stat(paths.DBPath); errors.Is(statErr, os.ErrNotExist) {
		out := vaultGCEnvelope{
			Source:     "local",
			Retention:  retention.String(),
			SweptCount: 0,
			SweptBlobs: []string{},
		}
		if *jsonOut {
			return writeJSON(stdout, stderr, out)
		}
		fmt.Fprintf(stdout, "vault gc complete (source=local swept=0 retention=%s)\n", out.Retention)
		return 0
	}

	if err := platform.EnsureDirs(paths); err != nil {
		fmt.Fprintf(stderr, "error: prepare data directory: %s\n", httpapi.SanitizeString(err.Error()))
		return 1
	}
	lk, err := daemon.AcquireLock(paths.LockPath)
	if err != nil {
		fmt.Fprintf(stderr, "error: %s: unable to acquire single-writer vault lock\n", domain.ErrDaemonRequired)
		return 1
	}
	defer func() { _ = lk.Release() }()

	vaultSvc, err := app.OpenLocalVault(ctx, paths.DataDir, false)
	if err != nil {
		fmt.Fprintf(stderr, "error: open local vault: %s\n", httpapi.SanitizeString(err.Error()))
		return 1
	}
	defer func() { _ = vaultSvc.Close() }()

	swept, err := vaultSvc.SweepUnreferencedBlobs(ctx, *retention)
	if err != nil {
		fmt.Fprintf(stderr, "error: vault gc failed: %s\n", httpapi.SanitizeString(err.Error()))
		return 1
	}
	if swept == nil {
		swept = []string{}
	}
	out := vaultGCEnvelope{
		Source:     "local",
		Retention:  retention.String(),
		SweptCount: len(swept),
		SweptBlobs: swept,
	}
	if *jsonOut {
		return writeJSON(stdout, stderr, out)
	}
	fmt.Fprintf(stdout, "vault gc complete (source=local swept=%d retention=%s)\n", out.SweptCount, out.Retention)
	return 0
}

func assetDomainToDTO(a domain.Asset) apitypes.AssetDTO {
	var blob *apitypes.BlobMetaDTO
	if a.Blob != nil {
		blob = &apitypes.BlobMetaDTO{
			SHA256: a.Blob.SHA256,
			Size:   a.Blob.Size,
			MIME:   a.Blob.MIME, MediaKind: a.Blob.MediaKind, DurationMS: a.Blob.DurationMS,
			Width:            a.Blob.Width,
			Height:           a.Blob.Height,
			HasAlpha:         a.Blob.HasAlpha,
			AlphaCoverage:    a.Blob.AlphaCoverage,
			EdgeFringeRatio:  a.Blob.EdgeFringeRatio,
			FakeAlphaSuspect: a.Blob.FakeAlphaSuspect,
			Palette:          a.Blob.Palette,
			AnalysisVersion:  a.Blob.AnalysisVersion,
			CreatedAt:        a.Blob.CreatedAt,
		}
	}
	var tags []apitypes.AssetTagDTO
	if len(a.Tags) > 0 {
		tags = make([]apitypes.AssetTagDTO, len(a.Tags))
		for i, t := range a.Tags {
			tags[i] = apitypes.AssetTagDTO{NS: t.NS, Value: t.Value}
		}
	}
	return apitypes.AssetDTO{
		ID:          a.ID,
		BlobSHA256:  a.BlobSHA256,
		Blob:        blob,
		Kind:        string(a.Kind),
		Slot:        string(a.Slot),
		ViewID:      string(a.ViewID),
		Title:       httpapi.SanitizeString(a.Title),
		Note:        httpapi.SanitizeString(a.Note),
		Rights:      string(a.Rights),
		Sensitivity: string(a.Sensitivity),
		QAStatus:    string(a.QAStatus),
		SourceLabel: httpapi.SanitizeString(a.SourceLabel),
		Tags:        tags,
		ThumbURL:    fmt.Sprintf("/api/v1/vault/assets/%s/content?variant=thumb256", a.ID),
		PreviewURL:  fmt.Sprintf("/api/v1/vault/assets/%s/content?variant=preview1024", a.ID),
		MediaURL:    fmt.Sprintf("/api/v1/vault/assets/%s/content?variant=original", a.ID),
		Revision:    a.Revision,
		ETag:        fmt.Sprintf(`W/"%d"`, a.Revision),
		CreatedAt:   a.CreatedAt,
		UpdatedAt:   a.UpdatedAt,
	}
}

func printAssetTable(w io.Writer, items []apitypes.AssetDTO, total int) {
	if len(items) == 0 {
		fmt.Fprintln(w, "No assets in vault.")
		return
	}
	for _, it := range items {
		slot := it.Slot
		if slot == "" {
			slot = "-"
		}
		fmt.Fprintf(w, "%-32s %-18s %-10s %s\n", it.ID, slot, it.QAStatus, it.Title)
	}
	fmt.Fprintf(w, "\nTotal: %d\n", total)
}
