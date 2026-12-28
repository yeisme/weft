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
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/mcpserver"
	"github.com/yeisme/weft/internal/platform"
	"github.com/yeisme/weft/internal/research"
	"github.com/yeisme/weft/internal/vault/index"
	"github.com/yeisme/weft/internal/vault/pack"
	"github.com/yeisme/weft/internal/vault/phash"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

func main() { os.Exit(runWithIO(context.Background(), os.Args[1:], os.Stdin, os.Stdout, os.Stderr)) }

func run(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	return runWithIO(ctx, args, os.Stdin, stdout, stderr)
}

func runWithIO(ctx context.Context, args []string, stdin io.Reader, stdout, stderr io.Writer) int {
	if len(args) == 0 || args[0] == "-h" || args[0] == "--help" || args[0] == "help" {
		printHelp(stdout)
		return 0
	}
	switch args[0] {
	case "up":
		return runServerCmd(ctx, true, args[1:], stdout, stderr)
	case "sync":
		return runSync(ctx, args[1:], stdout, stderr)
	case "serve":
		return runServerCmd(ctx, false, args[1:], stdout, stderr)
	case "daemon":
		return runDaemon(ctx, args[1:], stdout, stderr)
	case "capture":
		return runCapture(ctx, args[1:], stdin, stdout, stderr)
	case "clip":
		return runClip(ctx, args[1:], stdin, stdout, stderr)
	case "watch":
		return runWatchCLI(ctx, args[1:], stdout, stderr)
	case "open":
		return runOpenCLI(ctx, args[1:], stdout, stderr)
	case "clipper":
		return runClipperCLI(ctx, args[1:], stdin, stdout, stderr)
	case "find", "ls":
		return runFind(ctx, args[1:], stdout, stderr)
	case "search":
		return runSearch(ctx, args[1:], stdout, stderr)
	case "research":
		return runResearch(ctx, args[1:], stdout, stderr)
	case "canvas":
		return runCanvas(ctx, args[1:], stdout, stderr)
	case "remote":
		return runRemote(ctx, args[1:], stdin, stdout, stderr)
	case "tag":
		return runTag(ctx, args[1:], stdout, stderr)
	case "insight", "insights":
		return runInsight(ctx, args[1:], stdout, stderr)
	case "skill":
		if len(args) > 1 && args[1] == "pack" {
			return runSkillPackCLI(args[2:], stdout, stderr)
		}
		return runSkill(ctx, args[1:], stdout, stderr)
	case "agent":
		return runAgent(ctx, args[1:], stdout, stderr)
	case "deploy":
		return runDeploy(ctx, args[1:], stdout, stderr)
	case "task", "tasks":
		return runTask(ctx, args[1:], stdout, stderr)
	case "project", "projects":
		return runProjectCLI(ctx, args[1:], stdout, stderr)
	case "import":
		return runImportCLI(ctx, args[1:], stdout, stderr)
	case "init":
		return runInitCLI(ctx, args[1:], stdout, stderr)
	case "completion":
		return runCompletionCLI(args[1:], stdout, stderr)
	case "pack":
		return runPack(ctx, args[1:], stdout, stderr)
	case "vault":
		return runVault(ctx, args[1:], stdout, stderr)
	case "mcp":
		return runMCP(ctx, args[1:], stdin, stdout, stderr)
	case "doctor":
		return runDoctorM14(ctx, args[1:], stdout, stderr)
	case "music":
		return runMusic(ctx, args[1:], stdout, stderr)
	case "trash":
		return runTrash(ctx, args[1:], stdout, stderr)
	case "design":
		if len(args) > 1 && (args[1] == "export-dtcg" || args[1] == "import-dtcg" || args[1] == "brand-extract") {
			return runDesignV3CLI(ctx, args[1:], stdin, stdout, stderr)
		}
		return runDesignCLI(ctx, args[1:], stdout, stderr)
	case "proto", "prototype":
		if len(args) > 1 && args[1] == "lint" {
			return runProtoLintCLI(ctx, args[2:], stdout, stderr)
		}
		return runProtoCLI(ctx, args[1:], stdout, stderr)
	case "connect":
		return runConnectCLI(args[1:], stdout, stderr)
	case "plugin", "plugins":
		return runPluginCLI(args[1:], stdout, stderr)
	case "call":
		return runCallCLI(ctx, args[1:], stdin, stdout, stderr)
	case "playbook":
		return runPlaybookCLI(ctx, args[1:], stdout, stderr)
	case "share":
		return runShare(ctx, args[1:], stdout, stderr)
	case "-v", "--version", "version":
		fmt.Fprintf(stdout, "weft %s\n", app.Version)
		return 0
	default:
		fmt.Fprintf(stderr, "unknown command %q\n\n", args[0])
		printHelp(stderr)
		return 2
	}
}

func printHelp(w io.Writer) {
	fmt.Fprintln(w, `weft — local-first creator inspiration vault & AI workbench
Usage:
  weft up|serve [--addr 127.0.0.1:0] [--uds] [--detach] [--idle-timeout 15m] [--watch-dir DIR] [--dev-ui URL] [--no-browser]
  weft daemon <status|stop|restart> [--idle-timeout 15m] [--json]
  weft capture <file|url|thought|snippet> ... [--tags a,b] [--stage spark] [--title T] [--lang L] [--auto-tag] [--no-daemon] [--json]
  weft find "<query>" [--limit 50] [--sort newest|rating|updated|title|recent] [--no-daemon] [--json]
  weft search "<query>" [--scope all|assets|tasks|topics|projects|digests|tags] [--limit 20] [--no-daemon] [--json]
  weft research <list|add|run|digests> [--topic ID | --asset ID] [--name N] [--url U]... [--schedule manual|6h|daily|weekly] [--force] [--no-daemon] [--json]
  weft canvas <boards|show|export-md> [--board default] [--no-daemon] [--json]
  weft remote <engines|nodes|enroll|revoke|risk|scrub> [--name N] [--engine E] [--tool T] [--remote] [--text S] [--no-daemon] [--json]
  weft tag <ls|add|rm|rename|merge> ... [--no-daemon] [--json]
  weft insight [--no-daemon] [--json]
  weft skill <ls|run> [slug] [--query Q] [--asset ID] [--project ID] [--prompt P] [--apply] [--no-daemon] [--json]
  weft agent <list|health|run> [slug] [--prompt P] [--query Q] [--asset ID] [--project ID] [--locale L] [--headless] [--no-daemon] [--json]
  weft task <list> [--status S] [--priority P] [--topic ID] [--assignee user|agent] [--tag T] [--no-daemon] [--json]
  weft deploy <bundle|providers|history> [--target hub|project] [--project ID] [--locale bilingual|zh-CN|en] [--out FILE.zip] [--no-daemon] [--json]
  weft pack <export|import> ... [-o FILE] [--project ID] [--collection ID] [--include-private] [--dry-run] [--json]
  weft vault <gc|duplicates|blobs> ... [--retention 24h] [--min-group 2] [--json]
  weft mcp [--allow-write] [--allow-ingest-dir DIR]... [--list-tools] [--json] | setup | call <tool> --args '{...}'
  weft serve --headless [--bind <addr>] [--public-url <url>]
  weft share <ls|show|codes|link|export|open> [ID] [--project ID] [--visibility public|unlisted|sealed] [--out FILE] [--code CODE] [--site-url URL] [--csv] [--json]
  weft sync <status|pair|now|conflicts> [--json] [--no-daemon]
  weft doctor [--json] | weft version`)
	fmt.Fprintln(w, "  weft music <ls|playlists|lyrics <asset_id>> [--json] [--no-daemon]")
	fmt.Fprintln(w, "  weft trash <ls|restore <id...>> [--json] [--no-daemon]")
	fmt.Fprintln(w, "  weft design <ls|extract|export> [--name N] [--query Q] [--design-md FILE] [--json]")
	fmt.Fprintln(w, "  weft proto <ls|create|critique|handoff> [--title T] [--kind prototype|deck|decision_room|visual_kit|micro_tool] [--out DIR] [--json]")
	fmt.Fprintln(w, "  weft project <ls|show|create|promote> [ID] [--title T] [--stage S] [--json]")
	fmt.Fprintln(w, "  weft import <eagle|obsidian|bookmarks|dir> <PATH> [--dry-run] [--recursive] [--tags a,b] [--json]")
	fmt.Fprintln(w, "  weft init [--json] | weft completion <zsh|bash|fish>")
	fmt.Fprintln(w, "  weft playbook <patterns|prompts|taste|inbox|synthesize|taxonomy> [--tag T] [--save-build] [--json]")
	fmt.Fprintln(w, "  weft clip [--screenshot | --clipboard | --text S | --url U] [--folder F] [--tags a,b] [--stage S] [--no-daemon] [--json]")
	fmt.Fprintln(w, "  weft watch <ls|add|rm|enable|disable|run> [DIR|ID] [--folder F] [--tags a,b] [--recursive] [--interval 5s] [--once] [--json]")
	fmt.Fprintln(w, "  weft open <asset_id|route> [--region RID] [--browser] [--dry-run] [--json]")
	fmt.Fprintln(w, "  weft clipper <pair|install-host|native-host|clients|revoke> [--extension-id ID] [--browser chrome|arc|brave|edge|all] [--dry-run] [--json]")
	fmt.Fprintln(w, "  weft doctor [--bundle] [--out weft-diagnostics.zip] [--json]")
}

type strList []string

func (s *strList) String() string     { return strings.Join(*s, ",") }
func (s *strList) Set(v string) error { *s = append(*s, v); return nil }

func tryLeader(ctx context.Context, noDaemon bool) *client.Client {
	if noDaemon {
		return nil
	}
	if cli, _, ok := app.ConnectLeader(ctx, ""); ok {
		return cli
	}
	return nil
}

func runServerCmd(ctx context.Context, isUp bool, args []string, stdout, stderr io.Writer) int {
	name, defaultAddr := "serve", ""
	if isUp {
		name, defaultAddr = "up", app.DefaultListenAddr
	}
	fs := flag.NewFlagSet(name, flag.ContinueOnError)
	fs.SetOutput(stderr)
	addr, tokenOut, devUI := fs.String("addr", defaultAddr, ""), fs.String("token-out", "", ""), fs.String("dev-ui", "", "")
	useUDS, detach, noBrowser := fs.Bool("uds", false, ""), fs.Bool("detach", false, ""), fs.Bool("no-browser", false, "")
	headless := fs.Bool("headless", false, "serve as a headless sync hub")
	fs.StringVar(addr, "bind", defaultAddr, "HTTP listen address")
	publicURL := fs.String("public-url", "", "public HTTP origin")
	devReuse := fs.Bool("dev-reusable-token", os.Getenv("WEFT_DEV_REUSABLE_TOKEN") == "1", "")
	noAuth := fs.Bool("no-auth", os.Getenv("WEFT_NO_AUTH") == "1", "disable local API token authentication")
	idleTimeout := fs.Duration("idle-timeout", 0, "")
	var watchDirs, devOrigins strList
	fs.Var(&watchDirs, "watch-dir", "")
	fs.Var(&devOrigins, "dev-origin", "")
	if err := fs.Parse(args); err != nil {
		return flagExit(err)
	}
	if *idleTimeout < 0 {
		return usageErr(stderr, "--idle-timeout must be >= 0")
	}
	effIdle := *idleTimeout
	if *detach && effIdle == 0 {
		effIdle = daemon.DefaultIdleTimeout
	}
	if !isUp && *detach && os.Getenv("WEFT_DETACHED_CHILD") != "1" {
		return spawnDetachedServe(ctx, args, effIdle, stdout, stderr)
	}
	mode := "embedded"
	if *headless {
		mode = "headless"
		*noBrowser = true
		if *addr == "" {
			*addr = app.DefaultListenAddr
		}
	}
	sigCtx, stop := signal.NotifyContext(ctx, syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	rt, err := app.StartServer(sigCtx, app.ServerConfig{
		RuntimeMode: mode, PublicURL: *publicURL, Addr: strings.TrimSpace(*addr), UseUDS: !isUp && (*useUDS || strings.TrimSpace(*addr) == ""),
		EnableUI: isUp || *headless, DevReusableToken: *devReuse, NoAuth: *noAuth, DevUIURL: *devUI, AllowedOrigins: devOrigins,
		WatchDirs: app.ParseWatchDirs(os.Getenv(app.EnvWatchDirs), watchDirs), TokenOutPath: *tokenOut, IdleTimeout: effIdle,
		ResearchTickInterval: research.DefaultTickInterval,
	})
	if err != nil {
		return failErr(stderr, err)
	}
	if isUp {
		fmt.Fprintf(stdout, "Weft Studio listening on %s\n", rt.Endpoint())
		if rt.LoginURL() != "" {
			fmt.Fprintf(stdout, "Open: %s\n", rt.LoginURL())
			if !*noBrowser {
				openBrowserBestEffort(rt.LoginURL())
			}
		}
	} else {
		fmt.Fprintf(stdout, "weft serve listening on %s\n", app.SafeEndpointLabel(rt.Endpoint()))
	}
	if err := rt.Wait(sigCtx); err != nil {
		return failErr(stderr, err)
	}
	return 0
}

func spawnDetachedServe(ctx context.Context, rawArgs []string, idle time.Duration, stdout, stderr io.Writer) int {
	paths, err := app.ResolvePaths("")
	if err != nil {
		return failErr(stderr, err)
	}
	_ = platform.EnsureDirs(paths)
	if err := daemon.DefaultSpawner(ctx, daemon.SpawnRequest{
		Args: append([]string{"serve"}, rawArgs...), Env: []string{"WEFT_DETACHED_CHILD=1", platform.EnvDataDir + "=" + paths.DataDir},
		DataDir: paths.DataDir, LogPath: filepath.Join(paths.LogsDir, "weftd.log"), IdleTimeout: idle,
	}); err != nil {
		return failErr(stderr, err)
	}
	fmt.Fprintln(stdout, "weft daemon spawned in background")
	return 0
}

func runDaemon(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		return usageErr(stderr, "weft daemon <status|stop|restart> [--idle-timeout 15m] [--json]")
	}
	fs := flag.NewFlagSet("daemon", flag.ContinueOnError)
	fs.SetOutput(stderr)
	idle, jsonOut := fs.Duration("idle-timeout", daemon.DefaultIdleTimeout, ""), fs.Bool("json", false, "")
	if err := fs.Parse(reorderFlags(args[1:], map[string]bool{"idle-timeout": true})); err != nil {
		return flagExit(err)
	}
	switch args[0] {
	case "status":
		d := app.Doctor(ctx, "").Daemon
		txt := "stopped\n"
		if d.Running {
			txt = fmt.Sprintf("running version=%s api=%d assets=%d endpoint=%s\n", d.Version, d.API, d.IndexedAssets, d.Endpoint)
		}
		return printAny(stdout, stderr, *jsonOut, d, txt)
	case "stop":
		cli := tryLeader(ctx, false)
		if cli == nil {
			return printAny(stdout, stderr, *jsonOut, map[string]any{"stopped": true, "was_running": false}, "daemon already stopped\n")
		}
		defer cli.CloseIdleConnections()
		resp, err := cli.Drain(ctx)
		if err != nil {
			return failErr(stderr, err)
		}
		return printAny(stdout, stderr, *jsonOut, map[string]any{"stopped": true, "draining": resp.Draining}, "daemon draining\n")
	case "restart":
		if cli := tryLeader(ctx, false); cli != nil {
			_, _ = cli.Drain(ctx)
			cli.CloseIdleConnections()
			time.Sleep(150 * time.Millisecond)
		}
		return spawnDetachedServe(ctx, []string{"--detach", "--idle-timeout=" + idle.String()}, *idle, stdout, stderr)
	default:
		return usageErr(stderr, "weft daemon <status|stop|restart>")
	}
}

func runCapture(ctx context.Context, args []string, stdin io.Reader, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		return usageErr(stderr, "weft capture <file|url|thought|snippet> <target|-> [flags]")
	}
	mode := args[0]
	fs := flag.NewFlagSet("capture", flag.ContinueOnError)
	fs.SetOutput(stderr)
	tagsCSV, stage, title := fs.String("tags", "", ""), fs.String("stage", "spark", ""), fs.String("title", "", "")
	lang, note, colID := fs.String("lang", "", ""), fs.String("note", "", ""), fs.String("collection", "", "")
	autoTag, noDaemon, jsonOut := fs.Bool("auto-tag", true, ""), fs.Bool("no-daemon", false, ""), fs.Bool("json", false, "")
	if err := fs.Parse(reorderFlags(args[1:], map[string]bool{"tags": true, "stage": true, "title": true, "lang": true, "note": true, "collection": true})); err != nil {
		return flagExit(err)
	}
	tags, argStr := splitCSV(*tagsCSV), strings.TrimSpace(strings.Join(fs.Args(), " "))
	body := argStr
	if (mode == "thought" || mode == "snippet") && (argStr == "-" || argStr == "") {
		raw, err := io.ReadAll(io.LimitReader(stdin, 8<<20))
		if err != nil {
			return failErr(stderr, err)
		}
		body = string(raw)
	}
	urlReq := apitypes.CaptureURLRequest{URL: argStr, Title: *title, Note: *note, Tags: tags, Stage: *stage, CollectionID: *colID, AutoTag: *autoTag}
	thoughtReq := apitypes.CaptureThoughtRequest{Title: *title, Content: body, SourceType: "cli", Tags: tags, Stage: *stage, CollectionID: *colID, AutoTag: *autoTag, AutoSummarize: true}
	snipReq := apitypes.CaptureSnippetRequest{Title: *title, Content: body, Language: *lang, Note: *note, Tags: tags, Stage: *stage, CollectionID: *colID, AutoTag: *autoTag}

	var (
		res     any
		id, ttl string
		dup     bool
		err     error
	)
	if cli := tryLeader(ctx, *noDaemon); cli != nil {
		defer cli.CloseIdleConnections()
		switch mode {
		case "file":
			f, oErr := os.Open(argStr)
			if oErr != nil {
				return failErr(stderr, oErr)
			}
			defer f.Close()
			r, e := cli.IngestAsset(ctx, f, filepath.Base(argStr), client.IngestAssetOptions{Title: *title, Note: *note, Stage: *stage, SourceType: "cli", Tags: tags, CollectionID: *colID})
			res, id, ttl, dup, err = r, r.Asset.ID, r.Asset.Title, r.Deduplicated, e
		case "url":
			r, e := cli.CaptureURL(ctx, urlReq)
			res, id, ttl, dup, err = r, r.Asset.ID, r.Asset.Title, r.Deduplicated, e
		case "thought":
			r, e := cli.CaptureThought(ctx, thoughtReq)
			res, id, ttl, dup, err = r, r.Asset.ID, r.Asset.Title, r.Deduplicated, e
		case "snippet":
			r, e := cli.CaptureSnippet(ctx, snipReq)
			res, id, ttl, dup, err = r, r.Asset.ID, r.Asset.Title, r.Deduplicated, e
		default:
			return usageErr(stderr, "weft capture <file|url|thought|snippet>")
		}
	} else {
		b, oErr := app.OpenLocal(ctx, "", false)
		if oErr != nil {
			return failErr(stderr, oErr)
		}
		defer b.Close()
		switch mode {
		case "file":
			f, oErr := os.Open(argStr)
			if oErr != nil {
				return failErr(stderr, oErr)
			}
			defer f.Close()
			a, d, e := b.Vault.IngestAsset(ctx, kernel.IngestAssetInput{
				FilenameHint: filepath.Base(argStr), Reader: f, Title: *title, Note: *note,
				Stage: domain.AssetStage(*stage), SourceType: domain.SourceCLI, SourceLabel: "cli", Tags: parseDomainTags(tags), CollectionID: *colID,
			})
			res, id, ttl, dup, err = map[string]any{"asset": a, "deduplicated": d}, a.ID, a.Title, d, e
		case "url":
			r, e := b.Capture.CaptureURL(ctx, urlReq)
			res, id, ttl, dup, err = r, r.Asset.ID, r.Asset.Title, r.Deduplicated, e
		case "thought":
			r, e := b.Capture.CaptureThought(ctx, thoughtReq)
			res, id, ttl, dup, err = r, r.Asset.ID, r.Asset.Title, r.Deduplicated, e
		case "snippet":
			r, e := b.Capture.CaptureSnippet(ctx, snipReq)
			res, id, ttl, dup, err = r, r.Asset.ID, r.Asset.Title, r.Deduplicated, e
		default:
			return usageErr(stderr, "weft capture <file|url|thought|snippet>")
		}
	}
	if err != nil {
		return failErr(stderr, err)
	}
	return printAny(stdout, stderr, *jsonOut, res, fmt.Sprintf("captured %s (%s) deduplicated=%v\n", id, ttl, dup))
}

func runFind(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	fs := flag.NewFlagSet("find", flag.ContinueOnError)
	fs.SetOutput(stderr)
	limit := fs.Int("limit", 50, "")
	sortBy, stage, tag, mk := fs.String("sort", "newest", ""), fs.String("stage", "", ""), fs.String("tag", "", ""), fs.String("type", "", "")
	noDaemon, jsonOut := fs.Bool("no-daemon", false, ""), fs.Bool("json", false, "")
	if err := fs.Parse(reorderFlags(args, map[string]bool{"limit": true, "sort": true, "stage": true, "tag": true, "type": true})); err != nil {
		return flagExit(err)
	}
	q := strings.TrimSpace(strings.Join(fs.Args(), " "))
	type row struct{ id, stage, kind, title string }
	var (
		payload any
		rows    []row
		total   int
		qms     float64
	)
	if cli := tryLeader(ctx, *noDaemon); cli != nil {
		defer cli.CloseIdleConnections()
		res, err := cli.ListAssets(ctx, client.ListAssetsOptions{Query: q, Stage: *stage, Tag: *tag, MediaKind: *mk, Sort: *sortBy, Limit: *limit})
		if err != nil {
			return failErr(stderr, err)
		}
		payload, total, qms = res, res.Total, res.QueryMS
		for _, a := range res.Items {
			k := ""
			if a.Blob != nil {
				k = a.Blob.MediaKind
			}
			rows = append(rows, row{a.ID, a.Stage, k, a.Title})
		}
	} else {
		b, err := app.OpenLocal(ctx, "", true)
		if err != nil {
			return failErr(stderr, err)
		}
		defer b.Close()
		res := b.Index.Search(index.SearchRequest{Query: q, Stage: *stage, Tag: *tag, MediaKind: *mk, Sort: *sortBy, Limit: *limit, IncludeUserPrivate: true})
		payload, total, qms = res, res.Total, res.QueryMS
		for _, a := range res.Items {
			k := ""
			if a.Blob != nil {
				k = a.Blob.MediaKind
			}
			rows = append(rows, row{a.ID, string(a.Stage), k, a.Title})
		}
	}
	if *jsonOut {
		return writeJSON(stdout, stderr, payload)
	}
	for _, r := range rows {
		fmt.Fprintf(stdout, "%-26s %-10s %-11s %s\n", r.id, r.stage, r.kind, r.title)
	}
	fmt.Fprintf(stdout, "\nTotal: %d (%.2f ms)\n", total, qms)
	return 0
}

func runTag(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		return usageErr(stderr, "weft tag <ls|add|rm|rename|merge> ...")
	}
	sub := args[0]
	fs := flag.NewFlagSet("tag", flag.ContinueOnError)
	fs.SetOutput(stderr)
	noDaemon, jsonOut := fs.Bool("no-daemon", false, ""), fs.Bool("json", false, "")
	if err := fs.Parse(reorderFlags(args[1:], nil)); err != nil {
		return flagExit(err)
	}
	pos := fs.Args()
	if (sub == "add" || sub == "rm" || sub == "merge") && len(pos) < 2 {
		return usageErr(stderr, "weft tag "+sub+" <args...>")
	}
	if sub == "rename" && len(pos) != 2 {
		return usageErr(stderr, "weft tag rename <from> <to>")
	}
	if cli := tryLeader(ctx, *noDaemon); cli != nil {
		defer cli.CloseIdleConnections()
		switch sub {
		case "ls":
			r, err := cli.ListTags(ctx)
			if err != nil {
				return failErr(stderr, err)
			}
			if *jsonOut {
				return writeJSON(stdout, stderr, r)
			}
			for _, t := range r.Items {
				fmt.Fprintf(stdout, "%-28s %d\n", t.Key, t.Count)
			}
			return 0
		case "add", "rm":
			req := apitypes.BatchAssetsRequest{AssetIDs: []string{pos[0]}}
			if sub == "add" {
				req.AddTags = pos[1:]
			} else {
				req.RemoveTags = pos[1:]
			}
			r, err := cli.BatchAssets(ctx, req)
			if err != nil {
				return failErr(stderr, err)
			}
			return printAny(stdout, stderr, *jsonOut, r, fmt.Sprintf("updated=%d change=%s\n", r.Updated, r.ChangeID))
		case "rename":
			r, err := cli.RenameTag(ctx, pos[0], pos[1])
			if err != nil {
				return failErr(stderr, err)
			}
			return printAny(stdout, stderr, *jsonOut, r, fmt.Sprintf("affected=%d change=%s\n", r.Affected, r.ChangeID))
		case "merge":
			r, err := cli.MergeTags(ctx, pos[:len(pos)-1], pos[len(pos)-1])
			if err != nil {
				return failErr(stderr, err)
			}
			return printAny(stdout, stderr, *jsonOut, r, fmt.Sprintf("affected=%d change=%s\n", r.Affected, r.ChangeID))
		}
	}
	b, err := app.OpenLocal(ctx, "", sub == "ls")
	if err != nil {
		return failErr(stderr, err)
	}
	defer b.Close()
	switch sub {
	case "ls":
		f, _ := b.Index.Facets()
		if *jsonOut {
			return writeJSON(stdout, stderr, f.Tags)
		}
		for _, t := range f.Tags {
			fmt.Fprintf(stdout, "%-28s %d\n", t.Value, t.Count)
		}
		return 0
	case "add", "rm":
		spec := store.BatchMutationSpec{Actor: "cli", AssetIDs: []string{pos[0]}}
		if sub == "add" {
			spec.AddTags = parseDomainTags(pos[1:])
		} else {
			spec.RemoveTags = parseDomainTags(pos[1:])
		}
		r, err := b.Vault.Store().BatchMutateAssets(ctx, spec)
		if err != nil {
			return failErr(stderr, err)
		}
		return printAny(stdout, stderr, *jsonOut, r, fmt.Sprintf("updated=%d change=%s\n", len(r.UpdatedIDs), r.ChangeID))
	case "rename":
		n, chg, _, err := b.Vault.Store().RenameTag(ctx, pos[0], pos[1], "cli")
		if err != nil {
			return failErr(stderr, err)
		}
		return printAny(stdout, stderr, *jsonOut, map[string]any{"affected": n, "change_id": chg}, fmt.Sprintf("affected=%d change=%s\n", n, chg))
	case "merge":
		n, chg, _, err := b.Vault.Store().MergeTags(ctx, pos[:len(pos)-1], pos[len(pos)-1], "cli")
		if err != nil {
			return failErr(stderr, err)
		}
		return printAny(stdout, stderr, *jsonOut, map[string]any{"affected": n, "change_id": chg}, fmt.Sprintf("affected=%d change=%s\n", n, chg))
	default:
		return usageErr(stderr, "weft tag <ls|add|rm|rename|merge>")
	}
}

func runInsight(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	fs := flag.NewFlagSet("insight", flag.ContinueOnError)
	fs.SetOutput(stderr)
	noDaemon, jsonOut := fs.Bool("no-daemon", false, ""), fs.Bool("json", false, "")
	if err := fs.Parse(args); err != nil {
		return flagExit(err)
	}
	var ins apitypes.CreatorInsightsResponse
	if cli := tryLeader(ctx, *noDaemon); cli != nil {
		defer cli.CloseIdleConnections()
		r, err := cli.Insights(ctx)
		if err != nil {
			return failErr(stderr, err)
		}
		ins = r
	} else {
		b, err := app.OpenLocal(ctx, "", true)
		if err != nil {
			return failErr(stderr, err)
		}
		defer b.Close()
		ins, _ = b.Index.Insights()
		p := b.Vault.Store().StudioPulse(ctx)
		ins.StudioPulse = &apitypes.StudioPulseDTO{
			TasksTotal:            p.TasksTotal,
			TasksDone:             p.TasksDone,
			TasksInProgress:       p.TasksInProgress,
			CanvasBoards:          p.CanvasBoards,
			CanvasNodes:           p.CanvasNodes,
			CanvasEdges:           p.CanvasEdges,
			ResearchWatchesActive: p.ResearchWatchesActive,
			ResearchDigestsTotal:  p.ResearchDigestsTotal,
			ResearchUnread:        p.ResearchUnread,
			RemoteACPNodes:        p.RemoteACPNodes,
			RemoteACPOnline:       p.RemoteACPOnline,
			RemoteACPRedactions:   p.RemoteACPRedactions,
			AutomationRuns7D:      p.AutomationRuns7D,
		}
	}
	if *jsonOut {
		return writeJSON(stdout, stderr, ins)
	}
	fmt.Fprintf(stdout, "Assets: %d (tagged %d%%, untagged %d)\n", ins.Distribution.TotalAssets, ins.Distribution.TaggedPct, ins.Distribution.UntaggedCount)
	for _, st := range ins.Funnel.Stages {
		fmt.Fprintf(stdout, "  %-10s %d (%d%%)\n", st.Stage, st.Count, st.Pct)
	}
	return 0
}

func runSkill(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		return usageErr(stderr, "weft skill <ls|run|validate> [slug|path] [flags]")
	}
	sub := args[0]
	if sub == "validate" {
		return runSkillValidateCLI(args[1:], stdout, stderr)
	}
	fs := flag.NewFlagSet("skill", flag.ContinueOnError)
	fs.SetOutput(stderr)
	query, projectID, prompt := fs.String("query", "", ""), fs.String("project", "", ""), fs.String("prompt", "", "")
	apply, noDaemon, jsonOut := fs.Bool("apply", false, ""), fs.Bool("no-daemon", false, ""), fs.Bool("json", false, "")
	var assets strList
	fs.Var(&assets, "asset", "")
	if err := fs.Parse(reorderFlags(args[1:], map[string]bool{"query": true, "asset": true, "project": true, "prompt": true})); err != nil {
		return flagExit(err)
	}
	if sub == "run" && fs.NArg() == 0 {
		return usageErr(stderr, "weft skill run <slug>")
	}
	req := apitypes.RunSkillRequest{Prompt: *prompt, Query: *query, AssetIDs: assets, ProjectID: *projectID}
	if cli := tryLeader(ctx, *noDaemon); cli != nil {
		defer cli.CloseIdleConnections()
		if sub == "ls" {
			items, err := cli.ListSkills(ctx)
			if err != nil {
				return failErr(stderr, err)
			}
			if *jsonOut {
				return writeJSON(stdout, stderr, items)
			}
			for _, s := range items {
				fmt.Fprintf(stdout, "%-20s %s\n", s.Slug, s.Name)
			}
			return 0
		}
		if sub == "run" {
			run, err := cli.RunSkill(ctx, fs.Arg(0), req)
			if err != nil {
				return failErr(stderr, err)
			}
			if *apply {
				for _, p := range run.Proposals {
					if resp, err := cli.ApplyProposal(ctx, run.ID, p.ID); err == nil {
						run = resp.Run
					}
				}
			}
			return printAny(stdout, stderr, *jsonOut, run, fmt.Sprintf("[%s] mode=%s proposals=%d applied=%d\n%s\n", run.SkillID, run.Mode, len(run.Proposals), run.AppliedCount, run.ResponseMarkdown))
		}
	}
	b, err := app.OpenLocal(ctx, "", sub == "ls")
	if err != nil {
		return failErr(stderr, err)
	}
	defer b.Close()
	switch sub {
	case "ls":
		items, err := b.Vault.Store().Profiles(ctx)
		if err != nil {
			return failErr(stderr, err)
		}
		if *jsonOut {
			return writeJSON(stdout, stderr, items)
		}
		for _, s := range items {
			fmt.Fprintf(stdout, "%-20s %s\n", s.Slug, s.Name)
		}
		return 0
	case "run":
		run, err := b.Skills.Run(ctx, fs.Arg(0), req)
		if err != nil {
			return failErr(stderr, err)
		}
		if *apply {
			for _, p := range run.Proposals {
				if upd, _, _, aErr := b.Skills.ApplyProposal(ctx, run.ID, p.ID); aErr == nil {
					run = upd
				}
			}
		}
		return printAny(stdout, stderr, *jsonOut, run, fmt.Sprintf("[%s] mode=%s proposals=%d applied=%d\n%s\n", run.AgentID, run.Mode, len(run.Proposals), run.AppliedCount, run.ResponseMarkdown))
	default:
		return usageErr(stderr, "weft skill <ls|run>")
	}
}

func runPack(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		return usageErr(stderr, "weft pack <export|import> ...")
	}
	sub := args[0]
	fs := flag.NewFlagSet("pack", flag.ContinueOnError)
	fs.SetOutput(stderr)
	outFile, projectID, colID := fs.String("o", "", ""), fs.String("project", "", ""), fs.String("collection", "", "")
	includePriv, dryRun, jsonOut := fs.Bool("include-private", false, ""), fs.Bool("dry-run", false, ""), fs.Bool("json", false, "")
	if err := fs.Parse(reorderFlags(args[1:], map[string]bool{"o": true, "project": true, "collection": true})); err != nil {
		return flagExit(err)
	}
	b, err := app.OpenLocal(ctx, "", sub == "export" || *dryRun)
	if err != nil {
		return failErr(stderr, err)
	}
	defer b.Close()
	packer, err := pack.NewPackerFromService(b.Vault)
	if err != nil {
		return failErr(stderr, err)
	}
	switch sub {
	case "export":
		target := strings.TrimSpace(*outFile)
		if target == "" && fs.NArg() > 0 {
			target = fs.Arg(0)
		}
		res, err := packer.Export(ctx, pack.ExportOptions{ProjectID: *projectID, CollectionID: *colID, OutputPath: target, IncludePrivate: *includePriv})
		if err != nil {
			return failErr(stderr, err)
		}
		return printAny(stdout, stderr, *jsonOut, res, fmt.Sprintf("exported assets=%d blobs=%d bytes=%d\n", res.AssetCount, res.BlobCount, res.BytesWritten))
	case "import":
		if fs.NArg() == 0 {
			return usageErr(stderr, "weft pack import <file.weftpack>")
		}
		res, err := packer.Import(ctx, pack.ImportOptions{InputPath: fs.Arg(0), DryRun: *dryRun})
		if err != nil {
			return failErr(stderr, err)
		}
		return printAny(stdout, stderr, *jsonOut, res, fmt.Sprintf("imported=%d blobs=%d deduplicated=%d\n", res.Imported, res.BlobsImported, res.Deduplicated))
	default:
		return usageErr(stderr, "weft pack <export|import>")
	}
}

func runVault(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		return usageErr(stderr, "weft vault <gc|duplicates|blobs>")
	}
	sub := args[0]
	fs := flag.NewFlagSet("vault", flag.ContinueOnError)
	fs.SetOutput(stderr)
	retention := fs.Duration("retention", 24*time.Hour, "")
	minGroup, maxDist, jsonOut := fs.Int("min-group", 2, ""), fs.Int("max-distance", 6, ""), fs.Bool("json", false, "")
	if err := fs.Parse(reorderFlags(args[1:], map[string]bool{"retention": true, "min-group": true, "max-distance": true})); err != nil {
		return flagExit(err)
	}
	b, err := app.OpenLocal(ctx, "", sub != "gc")
	if err != nil {
		return failErr(stderr, err)
	}
	defer b.Close()
	switch sub {
	case "gc":
		swept, err := b.Vault.SweepUnreferencedBlobs(ctx, *retention)
		if err != nil {
			return failErr(stderr, err)
		}
		return printAny(stdout, stderr, *jsonOut, map[string]any{"swept_count": len(swept), "swept_blobs": swept}, fmt.Sprintf("swept %d blobs\n", len(swept)))
	case "duplicates":
		snap, err := b.Vault.Store().HydrateAllForIndex(ctx)
		if err != nil {
			return failErr(stderr, err)
		}
		groups, seen := [][]string{}, map[string]bool{}
		for _, a := range snap.Assets {
			if seen[a.ID] || a.Blob == nil || a.Blob.PHash == nil {
				continue
			}
			dups, err := phash.FindNearDuplicates(ctx, b.Vault.Store(), *a.Blob.PHash, *maxDist, a.ID)
			if err != nil || len(dups)+1 < *minGroup {
				continue
			}
			grp := []string{a.ID}
			seen[a.ID] = true
			for _, d := range dups {
				seen[d.AssetID] = true
				grp = append(grp, d.AssetID)
			}
			groups = append(groups, grp)
		}
		return printAny(stdout, stderr, *jsonOut, map[string]any{"groups": groups}, fmt.Sprintf("found %d duplicate group(s)\n", len(groups)))
	case "blobs":
		rows, err := b.Vault.Store().DB().QueryContext(ctx, `SELECT sha256, mime, size FROM blobs ORDER BY created_at DESC LIMIT 200`)
		if err != nil {
			return failErr(stderr, err)
		}
		defer rows.Close()
		type row struct {
			SHA256 string `json:"sha256"`
			MIME   string `json:"mime"`
			Size   int64  `json:"size"`
		}
		blobs := []row{}
		for rows.Next() {
			var r row
			if rows.Scan(&r.SHA256, &r.MIME, &r.Size) == nil {
				blobs = append(blobs, r)
			}
		}
		return printAny(stdout, stderr, *jsonOut, map[string]any{"count": len(blobs), "blobs": blobs}, fmt.Sprintf("blobs: %d\n", len(blobs)))
	default:
		return usageErr(stderr, "weft vault <gc|duplicates|blobs>")
	}
}

func runMCP(ctx context.Context, args []string, stdin io.Reader, stdout, stderr io.Writer) int {
	if len(args) > 0 && args[0] == "client" {
		return runMCPClientCLI(ctx, args[1:], stdout, stderr)
	}
	if len(args) > 0 && args[0] == "setup" {
		fs := flag.NewFlagSet("mcp setup", flag.ContinueOnError)
		fs.SetOutput(stderr)
		cliName, httpMode, allowWrite := fs.String("client", "claude", ""), fs.Bool("http", false, ""), fs.Bool("allow-write", false, "")
		installFlag, cfgPath, toolset := fs.Bool("install", false, ""), fs.String("config", "", ""), fs.String("toolset", "full", "")
		if err := fs.Parse(reorderFlags(args[1:], map[string]bool{"client": true, "config": true, "toolset": true})); err != nil {
			return flagExit(err)
		}
		endpoint := "http://127.0.0.1:17788/api/v1/mcp"
		if *installFlag {
			targetPath := *cfgPath
			if strings.TrimSpace(targetPath) == "" {
				var pErr error
				targetPath, pErr = mcpserver.DefaultClientConfigPath(*cliName, "")
				if pErr != nil {
					return failErr(stderr, pErr)
				}
			}
			bak, iErr := mcpserver.InstallClientConfig(*cliName, targetPath, endpoint, *httpMode || *cliName == "http", *allowWrite, *toolset)
			if iErr != nil {
				return failErr(stderr, iErr)
			}
			fmt.Fprintf(stdout, "Installed Weft MCP config for %s -> %s\n", *cliName, targetPath)
			if bak != "" {
				fmt.Fprintf(stdout, "Backup saved at %s\n", bak)
			}
			return 0
		}
		sn, err := mcpserver.ClientSnippet(*cliName, endpoint, *httpMode || *cliName == "http", *allowWrite)
		if err != nil {
			return failErr(stderr, err)
		}
		fmt.Fprintln(stdout, sn)
		return 0
	}
	isCall := len(args) > 0 && args[0] == "call"
	parseArgs := args
	if isCall {
		parseArgs = reorderFlags(args[1:], map[string]bool{"args": true, "allow-ingest-dir": true, "toolset": true})
	} else {
		parseArgs = reorderFlags(args, map[string]bool{"args": true, "allow-ingest-dir": true, "toolset": true})
	}
	fs := flag.NewFlagSet("mcp", flag.ContinueOnError)
	fs.SetOutput(stderr)
	rawArgs, allowWrite, listTools, jsonOut := fs.String("args", "{}", ""), fs.Bool("allow-write", false, ""), fs.Bool("list-tools", false, ""), fs.Bool("json", false, "")
	toolset := fs.String("toolset", "full", "")
	var dirs strList
	fs.Var(&dirs, "allow-ingest-dir", "")
	if err := fs.Parse(parseArgs); err != nil {
		return flagExit(err)
	}
	if !isCall && *listTools {
		tools := mcpserver.ListToolSchemasForProfile(*allowWrite, *toolset)
		if *jsonOut {
			return writeJSON(stdout, stderr, tools)
		}
		for _, t := range tools {
			fmt.Fprintf(stdout, "%-24s ro=%-5v %s\n", t.Name, t.ReadOnly, t.Description)
		}
		return 0
	}
	b, err := app.OpenLocal(ctx, "", !*allowWrite)
	if err != nil {
		return failErr(stderr, err)
	}
	defer b.Close()
	srv, err := app.NewLocalMCPServerWithToolset(b, *allowWrite, dirs, *toolset)
	if err != nil {
		return failErr(stderr, err)
	}
	if isCall {
		if fs.NArg() == 0 {
			return usageErr(stderr, "weft mcp call <tool> --args '{...}'")
		}
		reqBytes, _ := json.Marshal(map[string]any{"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": map[string]any{"name": fs.Arg(0), "arguments": json.RawMessage(*rawArgs)}})
		resp, _ := srv.HandleJSONRPC(ctx, reqBytes)
		if *jsonOut {
			var parsed any
			if json.Unmarshal(resp, &parsed) == nil {
				return writeJSON(stdout, stderr, parsed)
			}
		}
		fmt.Fprintln(stdout, string(resp))
		return 0
	}
	if err := srv.ServeStdio(ctx, stdin, stdout); err != nil {
		return failErr(stderr, err)
	}
	return 0
}

func splitCSV(raw string) []string {
	var out []string
	for _, p := range strings.Split(raw, ",") {
		if t := strings.TrimSpace(p); t != "" {
			out = append(out, t)
		}
	}
	return out
}

func parseDomainTags(raw []string) []domain.AssetTag {
	out := make([]domain.AssetTag, 0, len(raw))
	for _, s := range raw {
		if t, err := domain.ParseTag(s); err == nil {
			out = append(out, t)
		}
	}
	return out
}

func flagExit(err error) int {
	if errors.Is(err, flag.ErrHelp) {
		return 0
	}
	return 2
}
func failErr(w io.Writer, err error) int   { fmt.Fprintf(w, "error: %v\n", err); return 1 }
func usageErr(w io.Writer, msg string) int { fmt.Fprintf(w, "usage: %s\n", msg); return 2 }

func printAny(stdout, stderr io.Writer, jsonOut bool, payload any, text string) int {
	if jsonOut {
		return writeJSON(stdout, stderr, payload)
	}
	fmt.Fprint(stdout, text)
	return 0
}

func writeJSON(stdout, stderr io.Writer, v any) int {
	enc := json.NewEncoder(stdout)
	enc.SetEscapeHTML(false)
	enc.SetIndent("", "  ")
	if err := enc.Encode(v); err != nil {
		return failErr(stderr, err)
	}
	return 0
}

// parseAnywhere takes options before, between and after the arguments, as the usage texts write them.
func parseAnywhere(fs *flag.FlagSet, args []string) error {
	takesValue := map[string]bool{}
	fs.VisitAll(func(f *flag.Flag) {
		yesNo, ok := f.Value.(interface{ IsBoolFlag() bool })
		takesValue[f.Name] = !ok || !yesNo.IsBoolFlag()
	})
	return fs.Parse(reorderFlags(args, takesValue))
}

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

func openBrowserBestEffort(u string) {
	cmds := map[string][]string{"darwin": {"open", u}, "linux": {"xdg-open", u}, "windows": {"rundll32", "url.dll,FileProtocolHandler", u}}
	if c, ok := cmds[runtime.GOOS]; ok {
		_ = exec.Command(c[0], c[1:]...).Start()
	}
}
