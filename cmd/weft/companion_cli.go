package main

import (
	"bytes"
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"net/url"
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
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/watch"
	"github.com/yeisme/weft/pkg/apitypes"
)

type clipboardPayload struct {
	ImagePNG []byte
	Text     string
}

var (
	clipScreenshotFn = defaultCaptureScreenshotPNG
	clipClipboardFn  = defaultReadClipboardPayload
	openURLFn        = openBrowserBestEffort
)

var allowedOpenRouteRoots = map[string]bool{
	"library": true, "search": true, "tags": true, "tasks": true, "topics": true,
	"build": true, "monetize": true, "share": true, "insights": true, "ai": true,
	"sync": true, "music": true, "prototypes": true, "playbook": true,
}

func runClip(ctx context.Context, args []string, stdin io.Reader, stdout, stderr io.Writer) int {
	fs := flag.NewFlagSet("clip", flag.ContinueOnError)
	fs.SetOutput(stderr)
	screenshot := fs.Bool("screenshot", false, "capture an interactive screen region screenshot")
	clipboard := fs.Bool("clipboard", false, "capture current clipboard image, URL, or text")
	textVal := fs.String("text", "", "capture raw text thought (use '-' to read stdin)")
	urlVal := fs.String("url", "", "capture a web URL")
	folder := fs.String("folder", "", "target folder ID or name")
	tagsCSV := fs.String("tags", "", "comma-separated tags")
	stage := fs.String("stage", "spark", "asset stage (spark|curated|building|realized|monetized)")
	title := fs.String("title", "", "optional asset title")
	noDaemon := fs.Bool("no-daemon", false, "bypass running daemon and write directly to local vault")
	jsonOut := fs.Bool("json", false, "output JSON")
	if err := fs.Parse(reorderFlags(args, map[string]bool{
		"text": true, "url": true, "folder": true, "tags": true, "stage": true, "title": true,
	})); err != nil {
		return flagExit(err)
	}

	modes := 0
	if *screenshot {
		modes++
	}
	if *clipboard {
		modes++
	}
	if strings.TrimSpace(*textVal) != "" {
		modes++
	}
	if strings.TrimSpace(*urlVal) != "" {
		modes++
	}
	if modes > 1 {
		return usageErr(stderr, "weft clip: specify at most one of --screenshot, --clipboard, --text, or --url")
	}

	rawPos := strings.TrimSpace(strings.Join(fs.Args(), " "))
	if modes == 0 {
		if strings.HasPrefix(rawPos, "http://") || strings.HasPrefix(rawPos, "https://") {
			*urlVal = rawPos
		} else if rawPos != "" {
			*textVal = rawPos
		} else {
			return usageErr(stderr, "weft clip [--screenshot | --clipboard | --text S | --url U] [--folder F] [--tags a,b] [--stage S] [--no-daemon] [--json]")
		}
	}

	tags := splitCSV(*tagsCSV)
	normStage := strings.TrimSpace(*stage)
	if normStage == "" {
		normStage = "spark"
	}
	if !domain.AssetStage(normStage).Valid() {
		return failErr(stderr, domain.NewError(domain.ErrInvalidArgument, "invalid stage: "+normStage))
	}

	// Acquire payload before opening local store / talking to daemon so cancelled screenshots do zero work.
	var (
		imgBytes    []byte
		imgFilename string
		sourceLabel string
		clipURL     = strings.TrimSpace(*urlVal)
		clipText    = strings.TrimSpace(*textVal)
		assetTitle  = strings.TrimSpace(*title)
	)
	switch {
	case *screenshot:
		pngBytes, cancelled, err := clipScreenshotFn(ctx)
		if err != nil {
			return failErr(stderr, err)
		}
		if cancelled || len(pngBytes) == 0 {
			return printAny(stdout, stderr, *jsonOut, map[string]any{"cancelled": true}, "cancelled\n")
		}
		imgBytes = pngBytes
		stamp := time.Now().Format("2006-01-02 15:04:05")
		imgFilename = "screenshot-" + time.Now().Format("20060102-150405") + ".png"
		sourceLabel = "screenshot"
		if assetTitle == "" {
			assetTitle = "Screenshot " + stamp
		}
	case *clipboard:
		payload, err := clipClipboardFn(ctx)
		if err != nil {
			return failErr(stderr, err)
		}
		if len(payload.ImagePNG) > 0 {
			imgBytes = payload.ImagePNG
			imgFilename = "clipboard-" + time.Now().Format("20060102-150405") + ".png"
			sourceLabel = "clipboard"
			if assetTitle == "" {
				assetTitle = "Clipboard Image " + time.Now().Format("15:04:05")
			}
		} else {
			trimmed := strings.TrimSpace(payload.Text)
			if trimmed == "" {
				return failErr(stderr, domain.NewError(domain.ErrInvalidArgument, "clipboard is empty"))
			}
			if isSingleLineHTTPURL(trimmed) {
				clipURL = trimmed
			} else {
				clipText = payload.Text
			}
		}
	case clipText == "-":
		raw, err := io.ReadAll(io.LimitReader(stdin, 8<<20))
		if err != nil {
			return failErr(stderr, err)
		}
		clipText = strings.TrimSpace(string(raw))
		if clipText == "" {
			return failErr(stderr, domain.NewError(domain.ErrInvalidArgument, "stdin text is empty"))
		}
	}

	var (
		res       any
		assetID   string
		outTitle  string
		dedupeHit bool
		err       error
	)

	if cli := tryLeader(ctx, *noDaemon); cli != nil {
		defer cli.CloseIdleConnections()
		colID, rErr := resolveFolderIDDaemon(ctx, cli, *folder)
		if rErr != nil {
			return failErr(stderr, rErr)
		}
		switch {
		case len(imgBytes) > 0:
			r, e := cli.IngestAsset(ctx, bytes.NewReader(imgBytes), imgFilename, client.IngestAssetOptions{
				Title: assetTitle, Stage: normStage, SourceType: "cli", SourceLabel: sourceLabel,
				Tags: tags, CollectionID: colID,
			})
			res, assetID, outTitle, dedupeHit, err = r, r.Asset.ID, r.Asset.Title, r.Deduplicated, e
		case clipURL != "":
			r, e := cli.CaptureURL(ctx, apitypes.CaptureURLRequest{
				URL: clipURL, Title: assetTitle, Tags: tags, Stage: normStage, CollectionID: colID, AutoTag: true,
			})
			res, assetID, outTitle, dedupeHit, err = r, r.Asset.ID, r.Asset.Title, r.Deduplicated, e
		default:
			r, e := cli.CaptureThought(ctx, apitypes.CaptureThoughtRequest{
				Title: assetTitle, Content: clipText, SourceType: "cli", Tags: tags, Stage: normStage,
				CollectionID: colID, AutoTag: true, AutoSummarize: true,
			})
			res, assetID, outTitle, dedupeHit, err = r, r.Asset.ID, r.Asset.Title, r.Deduplicated, e
		}
	} else {
		b, oErr := app.OpenLocal(ctx, "", false)
		if oErr != nil {
			return failErr(stderr, oErr)
		}
		defer b.Close()
		colID, rErr := resolveFolderIDLocal(ctx, b, *folder)
		if rErr != nil {
			return failErr(stderr, rErr)
		}
		switch {
		case len(imgBytes) > 0:
			a, d, e := b.Vault.IngestAsset(ctx, kernel.IngestAssetInput{
				FilenameHint: imgFilename, Reader: bytes.NewReader(imgBytes), Title: assetTitle,
				Stage: domain.AssetStage(normStage), SourceType: domain.SourceCLI, SourceLabel: sourceLabel,
				Tags: parseDomainTags(tags), CollectionID: colID,
			})
			res, assetID, outTitle, dedupeHit, err = map[string]any{"asset": a, "deduplicated": d}, a.ID, a.Title, d, e
		case clipURL != "":
			r, e := b.Capture.CaptureURL(ctx, apitypes.CaptureURLRequest{
				URL: clipURL, Title: assetTitle, Tags: tags, Stage: normStage, CollectionID: colID, AutoTag: true,
			})
			res, assetID, outTitle, dedupeHit, err = r, r.Asset.ID, r.Asset.Title, r.Deduplicated, e
		default:
			r, e := b.Capture.CaptureThought(ctx, apitypes.CaptureThoughtRequest{
				Title: assetTitle, Content: clipText, SourceType: "cli", Tags: tags, Stage: normStage,
				CollectionID: colID, AutoTag: true, AutoSummarize: true,
			})
			res, assetID, outTitle, dedupeHit, err = r, r.Asset.ID, r.Asset.Title, r.Deduplicated, e
		}
	}
	if err != nil {
		return failErr(stderr, err)
	}
	return printAny(stdout, stderr, *jsonOut, res, fmt.Sprintf("clipped %s (%s) deduplicated=%v\n", assetID, outTitle, dedupeHit))
}

func runWatchCLI(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 || args[0] == "-h" || args[0] == "--help" {
		return usageErr(stderr, "weft watch <ls|add|rm|enable|disable|run> [DIR|ID] [--folder F] [--tags a,b] [--stage S] [--recursive] [--interval 5s] [--once] [--no-daemon] [--json]")
	}
	sub := args[0]
	fs := flag.NewFlagSet("watch", flag.ContinueOnError)
	fs.SetOutput(stderr)
	folder := fs.String("folder", "", "target folder ID or name")
	tagsCSV := fs.String("tags", "", "comma-separated tags")
	stage := fs.String("stage", "spark", "asset stage")
	recursive := fs.Bool("recursive", false, "watch subdirectories recursively")
	interval := fs.Duration("interval", watch.DefaultPollInterval, "poll interval for weft watch run")
	once := fs.Bool("once", false, "run a single scan pass and exit")
	noDaemon := fs.Bool("no-daemon", false, "bypass running daemon and operate on host-local watch_folders.json")
	jsonOut := fs.Bool("json", false, "output JSON")
	if err := fs.Parse(reorderFlags(args[1:], map[string]bool{
		"folder": true, "tags": true, "stage": true, "interval": true,
	})); err != nil {
		return flagExit(err)
	}

	paths, err := app.ResolvePaths("")
	if err != nil {
		return failErr(stderr, err)
	}
	cfgStore := watch.NewConfigStore(paths.DataDir)

	switch sub {
	case "ls", "list":
		var resp apitypes.ListWatchFoldersResponse
		if cli := tryLeader(ctx, *noDaemon); cli != nil {
			defer cli.CloseIdleConnections()
			r, err := cli.ListWatchFolders(ctx)
			if err != nil {
				return failErr(stderr, err)
			}
			resp = r
		} else {
			rules, err := cfgStore.List()
			if err != nil {
				return failErr(stderr, err)
			}
			items := make([]apitypes.WatchFolderConfigDTO, len(rules))
			for i, r := range rules {
				items[i] = r.ToDTO()
			}
			resp = apitypes.ListWatchFoldersResponse{Items: items}
		}
		if *jsonOut {
			return writeJSON(stdout, stderr, resp)
		}
		for _, f := range resp.Items {
			fmt.Fprintf(stdout, "%-28s enabled=%-5v recursive=%-5v imported=%-4d %s\n", f.ID, f.Enabled, f.Recursive, f.ImportedCount, f.Path)
		}
		fmt.Fprintf(stdout, "\nTotal: %d\n", len(resp.Items))
		return 0

	case "add":
		if fs.NArg() == 0 {
			return usageErr(stderr, "weft watch add <DIR> [--folder F] [--tags a,b] [--stage S] [--recursive] [--no-daemon] [--json]")
		}
		targetDir := strings.TrimSpace(fs.Arg(0))
		tags := splitCSV(*tagsCSV)
		var created apitypes.WatchFolderConfigDTO
		if cli := tryLeader(ctx, *noDaemon); cli != nil {
			defer cli.CloseIdleConnections()
			colID, rErr := resolveFolderIDDaemon(ctx, cli, *folder)
			if rErr != nil {
				return failErr(stderr, rErr)
			}
			r, err := cli.AddWatchFolder(ctx, apitypes.CreateWatchFolderRequest{
				Path: targetDir, CollectionID: colID, Tags: tags, Stage: strings.TrimSpace(*stage), Recursive: *recursive,
			})
			if err != nil {
				return failErr(stderr, err)
			}
			created = r
		} else {
			colID := strings.TrimSpace(*folder)
			if colID != "" && !strings.HasPrefix(colID, "col_") {
				if b, bErr := app.OpenLocal(ctx, "", true); bErr == nil {
					if resolved, rErr := resolveFolderIDLocal(ctx, b, colID); rErr == nil {
						colID = resolved
					}
					_ = b.Close()
				}
			}
			rule, err := cfgStore.Add(watch.AddRuleInput{
				Path: targetDir, CollectionID: colID, Tags: tags, Stage: strings.TrimSpace(*stage), Recursive: *recursive,
			})
			if err != nil {
				return failErr(stderr, err)
			}
			created = rule.ToDTO()
		}
		return printAny(stdout, stderr, *jsonOut, created, fmt.Sprintf("added watch %s -> %s (recursive=%v)\n", created.ID, created.Path, created.Recursive))

	case "rm", "remove", "delete":
		if fs.NArg() == 0 {
			return usageErr(stderr, "weft watch rm <ID|DIR> [--no-daemon] [--json]")
		}
		target := strings.TrimSpace(fs.Arg(0))
		if cli := tryLeader(ctx, *noDaemon); cli != nil {
			defer cli.CloseIdleConnections()
			id := target
			if !strings.HasPrefix(id, "wfd_") {
				if list, lErr := cli.ListWatchFolders(ctx); lErr == nil {
					absTarget, _ := filepath.Abs(target)
					if realTarget, eErr := filepath.EvalSymlinks(absTarget); eErr == nil {
						absTarget = realTarget
					}
					for _, item := range list.Items {
						if item.Path == absTarget || item.Path == target {
							id = item.ID
							break
						}
					}
				}
			}
			if err := cli.DeleteWatchFolder(ctx, id); err != nil {
				return failErr(stderr, err)
			}
			return printAny(stdout, stderr, *jsonOut, map[string]any{"deleted": true, "id": id}, fmt.Sprintf("removed watch %s\n", id))
		}
		removed, err := cfgStore.Remove(target)
		if err != nil {
			return failErr(stderr, err)
		}
		return printAny(stdout, stderr, *jsonOut, map[string]any{"deleted": true, "id": removed.ID}, fmt.Sprintf("removed watch %s (%s)\n", removed.ID, removed.Path))

	case "enable", "disable":
		if fs.NArg() == 0 {
			return usageErr(stderr, "weft watch "+sub+" <ID> [--no-daemon] [--json]")
		}
		id := strings.TrimSpace(fs.Arg(0))
		en := sub == "enable"
		var updated apitypes.WatchFolderConfigDTO
		if cli := tryLeader(ctx, *noDaemon); cli != nil {
			defer cli.CloseIdleConnections()
			r, err := cli.UpdateWatchFolder(ctx, id, apitypes.UpdateWatchFolderRequest{Enabled: &en})
			if err != nil {
				return failErr(stderr, err)
			}
			updated = r
		} else {
			r, err := cfgStore.Update(id, watch.UpdateRulePatch{Enabled: &en})
			if err != nil {
				return failErr(stderr, err)
			}
			updated = r.ToDTO()
		}
		return printAny(stdout, stderr, *jsonOut, updated, fmt.Sprintf("watch %s enabled=%v\n", updated.ID, updated.Enabled))

	case "run":
		if *interval <= 0 {
			*interval = watch.DefaultPollInterval
		}
		b, err := app.OpenLocal(ctx, "", false)
		if err != nil {
			return failErr(stderr, err)
		}
		defer b.Close()

		var adHoc *watch.FolderRule
		if fs.NArg() > 0 {
			colID, rErr := resolveFolderIDLocal(ctx, b, *folder)
			if rErr != nil {
				return failErr(stderr, rErr)
			}
			canon, vErr := watch.ValidateWatchDir(fs.Arg(0), paths.DataDir)
			if vErr != nil {
				return failErr(stderr, vErr)
			}
			adHoc = &watch.FolderRule{
				Path:         canon,
				CollectionID: colID,
				Tags:         splitCSV(*tagsCSV),
				Stage:        strings.TrimSpace(*stage),
				Recursive:    *recursive,
				Enabled:      true,
			}
		}

		svc := watch.NewService(paths.DataDir, b.Vault, b.Index, nil, watch.Options{
			PollInterval: *interval,
		})
		if *once {
			var res apitypes.WatchScanResultDTO
			if adHoc != nil {
				res, err = svc.ScanAdHoc(ctx, *adHoc, true)
			} else {
				res, err = svc.ScanAll(ctx, true)
			}
			if err != nil {
				return failErr(stderr, err)
			}
			return printAny(stdout, stderr, *jsonOut, res, fmt.Sprintf("scanned=%d ingested=%d deduplicated=%d skipped=%d rejected=%d errors=%d\n",
				res.Scanned, res.Ingested, res.Deduplicated, res.Skipped, res.Rejected, res.Errors))
		}

		sigCtx, stop := signal.NotifyContext(ctx, syscall.SIGINT, syscall.SIGTERM)
		defer stop()
		if adHoc != nil {
			ticker := time.NewTicker(*interval)
			defer ticker.Stop()
			for {
				_, _ = svc.ScanAdHoc(sigCtx, *adHoc, false)
				select {
				case <-sigCtx.Done():
					return 0
				case <-ticker.C:
				}
			}
		}
		if err := svc.Run(sigCtx); err != nil && !errors.Is(err, context.Canceled) {
			return failErr(stderr, err)
		}
		return 0

	default:
		return usageErr(stderr, "weft watch <ls|add|rm|enable|disable|run> [DIR|ID] [flags]")
	}
}

func runOpenCLI(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	fs := flag.NewFlagSet("open", flag.ContinueOnError)
	fs.SetOutput(stderr)
	regionID := fs.String("region", "", "optional asset region ID (#region=<rid>)")
	browser := fs.Bool("browser", false, "open in local Studio HTTP URL instead of weft:// deep link")
	dryRun := fs.Bool("dry-run", false, "print target URL without launching browser/app")
	jsonOut := fs.Bool("json", false, "output JSON")
	if err := fs.Parse(reorderFlags(args, map[string]bool{"region": true})); err != nil {
		return flagExit(err)
	}
	if fs.NArg() == 0 {
		return usageErr(stderr, "weft open <asset_id|route> [--region RID] [--browser] [--dry-run] [--json]")
	}

	rawTarget := strings.TrimSpace(fs.Arg(0))
	rid := strings.TrimSpace(*regionID)
	if strings.ContainsAny(rawTarget, "\r\n\x00") || strings.ContainsAny(rid, "\r\n\x00/?#&") {
		return failErr(stderr, domain.NewError(domain.ErrInvalidArgument, "invalid open target or region id"))
	}

	targetURL, mode, err := buildOpenTargetURL(ctx, rawTarget, rid, *browser)
	if err != nil {
		return failErr(stderr, err)
	}
	opened := false
	if !*dryRun {
		openURLFn(targetURL)
		opened = true
	}
	return printAny(stdout, stderr, *jsonOut, map[string]any{
		"url":    targetURL,
		"mode":   mode,
		"opened": opened,
	}, targetURL+"\n")
}

func buildOpenTargetURL(ctx context.Context, rawTarget, regionID string, browser bool) (string, string, error) {
	if strings.HasPrefix(rawTarget, "weft://") {
		u, err := url.Parse(rawTarget)
		if err != nil || u.Scheme != "weft" {
			return "", "", domain.NewError(domain.ErrInvalidArgument, "invalid weft:// URL")
		}
		return rawTarget, "deeplink", nil
	}

	isRoute := strings.HasPrefix(rawTarget, "/") || allowedOpenRouteRoots[strings.ToLower(rawTarget)]
	var routePath, assetID string
	if isRoute {
		routePath = rawTarget
		if !strings.HasPrefix(routePath, "/") {
			routePath = "/" + strings.ToLower(routePath)
		}
		if strings.Contains(routePath, "..") || strings.Contains(routePath, "\\") {
			return "", "", domain.NewError(domain.ErrInvalidArgument, "invalid route path")
		}
		rootSeg := strings.Split(strings.TrimPrefix(routePath, "/"), "/")[0]
		if !allowedOpenRouteRoots[strings.ToLower(rootSeg)] {
			return "", "", domain.NewError(domain.ErrInvalidArgument, fmt.Sprintf("unsupported Studio route %q", routePath))
		}
	} else {
		// Treat as asset ID (may optionally carry #region=<rid>).
		if aID, frag, hasHash := strings.Cut(rawTarget, "#"); hasHash {
			assetID = strings.TrimSpace(aID)
			if regionID == "" && strings.HasPrefix(frag, "region=") {
				regionID = strings.TrimSpace(strings.TrimPrefix(frag, "region="))
			}
		} else {
			assetID = rawTarget
		}
		if assetID == "" || strings.ContainsAny(assetID, "/\\ ?#&") {
			return "", "", domain.NewError(domain.ErrInvalidArgument, "invalid asset id")
		}
		routePath = "/library"
	}

	if browser {
		endpoint := "http://127.0.0.1:17788"
		if cli, disc, ok := app.ConnectLeader(ctx, ""); ok {
			cli.CloseIdleConnections()
			if strings.HasPrefix(disc.Endpoint, "http://") || strings.HasPrefix(disc.Endpoint, "https://") {
				endpoint = strings.TrimRight(disc.Endpoint, "/")
			}
		}
		q := url.Values{}
		if assetID != "" {
			q.Set("asset", assetID)
		}
		if regionID != "" {
			q.Set("region", regionID)
		}
		full := endpoint + routePath
		if enc := q.Encode(); enc != "" {
			full += "?" + enc
		}
		return full, "browser", nil
	}

	q := url.Values{}
	q.Set("route", routePath)
	if assetID != "" {
		q.Set("asset", assetID)
	}
	if regionID != "" {
		q.Set("region", regionID)
	}
	return "weft://open?" + q.Encode(), "deeplink", nil
}

func resolveFolderIDDaemon(ctx context.Context, cli *client.Client, raw string) (string, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return "", nil
	}
	cols, err := cli.ListCollections(ctx)
	if err != nil {
		if strings.HasPrefix(raw, "col_") {
			return raw, nil
		}
		return "", err
	}
	for _, c := range cols.Items {
		if c.ID == raw {
			return c.ID, nil
		}
	}
	for _, c := range cols.Items {
		if strings.EqualFold(strings.TrimSpace(c.Name), raw) {
			return c.ID, nil
		}
	}
	if strings.HasPrefix(raw, "col_") {
		return raw, nil
	}
	return "", domain.NewError(domain.ErrNotFound, fmt.Sprintf("folder %q not found", raw))
}

func resolveFolderIDLocal(ctx context.Context, b *app.LocalBundle, raw string) (string, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return "", nil
	}
	cols, err := b.Vault.Store().ListCollections(ctx, "")
	if err != nil {
		if strings.HasPrefix(raw, "col_") {
			return raw, nil
		}
		return "", err
	}
	for _, c := range cols {
		if c.ID == raw {
			return c.ID, nil
		}
	}
	for _, c := range cols {
		if strings.EqualFold(strings.TrimSpace(c.Name), raw) {
			return c.ID, nil
		}
	}
	if strings.HasPrefix(raw, "col_") {
		return raw, nil
	}
	return "", domain.NewError(domain.ErrNotFound, fmt.Sprintf("folder %q not found", raw))
}

func isSingleLineHTTPURL(s string) bool {
	if strings.ContainsAny(s, "\r\n \t") {
		return false
	}
	u, err := url.Parse(s)
	return err == nil && (u.Scheme == "http" || u.Scheme == "https") && u.Host != ""
}

func defaultCaptureScreenshotPNG(ctx context.Context) ([]byte, bool, error) {
	tmpDir, err := os.MkdirTemp("", "weft-clip-shot-*")
	if err != nil {
		return nil, false, err
	}
	_ = os.Chmod(tmpDir, 0o700)
	defer os.RemoveAll(tmpDir)
	outPath := filepath.Join(tmpDir, "shot.png")

	switch runtime.GOOS {
	case "darwin":
		cmd := exec.CommandContext(ctx, "/usr/sbin/screencapture", "-i", "-s", "-x", outPath)
		if runErr := cmd.Run(); runErr != nil {
			// Esc cancel exits non-zero without producing a file.
			if _, sErr := os.Stat(outPath); errors.Is(sErr, os.ErrNotExist) {
				return nil, true, nil
			}
			return nil, false, runErr
		}
	case "linux":
		if slurp, err1 := exec.LookPath("slurp"); err1 == nil {
			if grim, err2 := exec.LookPath("grim"); err2 == nil {
				geomOut, gErr := exec.CommandContext(ctx, slurp).Output()
				geom := strings.TrimSpace(string(geomOut))
				if gErr != nil || geom == "" {
					return nil, true, nil
				}
				if err := exec.CommandContext(ctx, grim, "-g", geom, outPath).Run(); err != nil {
					return nil, false, err
				}
				break
			}
		}
		if gs, err1 := exec.LookPath("gnome-screenshot"); err1 == nil {
			if err := exec.CommandContext(ctx, gs, "-a", "-f", outPath).Run(); err != nil {
				if _, sErr := os.Stat(outPath); errors.Is(sErr, os.ErrNotExist) {
					return nil, true, nil
				}
				return nil, false, err
			}
			break
		}
		return nil, false, domain.NewError(domain.ErrInvalidArgument, "interactive screenshot requires grim+slurp or gnome-screenshot on Linux")
	default:
		return nil, false, domain.NewError(domain.ErrInvalidArgument, "interactive --screenshot is not supported on "+runtime.GOOS)
	}

	raw, err := os.ReadFile(outPath)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil, true, nil
		}
		return nil, false, err
	}
	if len(raw) == 0 {
		return nil, true, nil
	}
	return raw, false, nil
}

func defaultReadClipboardPayload(ctx context.Context) (clipboardPayload, error) {
	switch runtime.GOOS {
	case "darwin":
		tmpDir, err := os.MkdirTemp("", "weft-clip-cb-*")
		if err == nil {
			_ = os.Chmod(tmpDir, 0o700)
			defer os.RemoveAll(tmpDir)
			pngPath := filepath.Join(tmpDir, "clip.png")
			script := `on run argv
try
  set outPath to POSIX file (item 1 of argv)
  set imgData to the clipboard as «class PNGf»
  set fRef to open for access outPath with write permission
  set eof of fRef to 0
  write imgData to fRef
  close access fRef
  return "png"
on error
  return "none"
end try
end run`
			if out, oErr := exec.CommandContext(ctx, "/usr/bin/osascript", "-e", script, pngPath).Output(); oErr == nil && strings.TrimSpace(string(out)) == "png" {
				if raw, rErr := os.ReadFile(pngPath); rErr == nil && len(raw) > 0 {
					return clipboardPayload{ImagePNG: raw}, nil
				}
			}
		}
		out, err := exec.CommandContext(ctx, "/usr/bin/pbpaste").Output()
		if err != nil {
			return clipboardPayload{}, err
		}
		return clipboardPayload{Text: string(out)}, nil
	case "linux":
		if p, err := exec.LookPath("wl-paste"); err == nil {
			if raw, rErr := exec.CommandContext(ctx, p, "--type", "image/png").Output(); rErr == nil && len(raw) > 0 {
				return clipboardPayload{ImagePNG: raw}, nil
			}
			if out, oErr := exec.CommandContext(ctx, p, "--no-newline").Output(); oErr == nil {
				return clipboardPayload{Text: string(out)}, nil
			}
		}
		if p, err := exec.LookPath("xclip"); err == nil {
			if out, oErr := exec.CommandContext(ctx, p, "-o", "-selection", "clipboard").Output(); oErr == nil {
				return clipboardPayload{Text: string(out)}, nil
			}
		}
		return clipboardPayload{}, domain.NewError(domain.ErrInvalidArgument, "clipboard capture requires wl-paste or xclip on Linux")
	default:
		return clipboardPayload{}, domain.NewError(domain.ErrInvalidArgument, "--clipboard is not supported on "+runtime.GOOS)
	}
}
