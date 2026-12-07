package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	"github.com/yeisme/weft/internal/app"
	"github.com/yeisme/weft/internal/client"
	"github.com/yeisme/weft/internal/daemon"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/evidence"
	"github.com/yeisme/weft/internal/httpapi"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/mcpserver"
	"github.com/yeisme/weft/internal/platform"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/internal/vault/pack"
	"github.com/yeisme/weft/internal/vault/phash"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

// --- weft mcp ---

func runMCP(ctx context.Context, args []string, stdin io.Reader, stdout, stderr io.Writer) int {
	reordered := reorderFlags(args, map[string]bool{
		"allow-ingest-dir": true,
		"data-dir":         true,
	})

	fs := flag.NewFlagSet("mcp", flag.ContinueOnError)
	fs.SetOutput(stderr)
	allowWrite := fs.Bool("allow-write", false, "Enable mutating MCP tools")
	var ingestDirs stringListFlag
	fs.Var(&ingestDirs, "allow-ingest-dir", "Allowlisted local directory for weft_asset_ingest local_path (repeatable)")
	listTools := fs.Bool("list-tools", false, "List the closed 14-tool MCP schema whitelist and exit")
	jsonOut := fs.Bool("json", false, "Emit JSON output (for --list-tools)")
	dataDirFlag := fs.String("data-dir", "", "Override WEFT_DATA directory")

	if err := fs.Parse(reordered); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return 0
		}
		return 2
	}

	if *listTools {
		tools := mcpserver.ListToolSchemas(*allowWrite)
		if *jsonOut {
			return writeJSON(stdout, stderr, tools)
		}
		for _, t := range tools {
			fmt.Fprintf(stdout, "%-24s %s\n", t.Name, t.Description)
		}
		return 0
	}

	paths, err := resolveCLIDataPaths(*dataDirFlag)
	if err != nil {
		fmt.Fprintf(stderr, "error: resolve data directory: %s\n", httpapi.SanitizeString(err.Error()))
		return 1
	}
	if err := os.MkdirAll(paths.LogsDir, 0o700); err != nil {
		fmt.Fprintf(stderr, "error: prepare logs directory: %s\n", httpapi.SanitizeString(err.Error()))
		return 1
	}

	auditLogger, err := mcpserver.NewFileAuditLogger(filepath.Join(paths.LogsDir, "mcp-audit.jsonl"))
	if err != nil {
		fmt.Fprintf(stderr, "error: open mcp audit log: %s\n", httpapi.SanitizeString(err.Error()))
		return 1
	}
	defer func() { _ = auditLogger.Close() }()

	// Validate --allow-ingest-dir before opening any vault/daemon backend.
	if _, err := phash.CanonicalizeAllowedDirs(ingestDirs); err != nil {
		fmt.Fprintf(stderr, "error: invalid --allow-ingest-dir: %s\n", httpapi.SanitizeString(err.Error()))
		return 2
	}

	var (
		core           *kernel.CoreService
		leader         *client.Client
		vaultStore     kernel.AssetStore
		evStore        kernel.EvidenceStore
		digestResolver evidence.DigestResolver
		cleanups       []func()
	)
	defer func() {
		for i := len(cleanups) - 1; i >= 0; i-- {
			cleanups[i]()
		}
	}()

	if cli, _, ok := app.ConnectLeader(ctx, paths.DataDir); ok {
		cleanups = append(cleanups, cli.CloseIdleConnections)
		leader = cli
		adapter := &daemonMCPAdapter{cli: cli}
		vaultStore = adapter
		evStore = adapter
		digestResolver = adapter
	} else {
		localSvc, svcErr := app.OpenLocalService(app.LocalConfig{
			DataDir:  paths.DataDir,
			ReadOnly: !*allowWrite,
		})
		if svcErr == nil {
			cleanups = append(cleanups, func() { _ = localSvc.Close() })
			core = localSvc
			digestResolver = app.NewSolutionDigestResolver(localSvc)
		}

		if *allowWrite {
			if err := platform.EnsureDirs(paths); err != nil {
				fmt.Fprintf(stderr, "error: prepare data directory: %s\n", httpapi.SanitizeString(err.Error()))
				return 1
			}
			lk, lockErr := daemon.AcquireLock(paths.LockPath)
			if lockErr != nil {
				// Retry attaching to leader daemon if another process acquired lock concurrently.
				if errors.Is(lockErr, daemon.ErrLockHeld) {
					if cli, _, ok := app.ConnectLeader(ctx, paths.DataDir); ok {
						cleanups = append(cleanups, cli.CloseIdleConnections)
						leader = cli
						adapter := &daemonMCPAdapter{cli: cli}
						vaultStore = adapter
						evStore = adapter
						digestResolver = adapter
					}
				}
				if vaultStore == nil {
					fmt.Fprintf(stderr, "error: %s: unable to acquire single-writer vault lock\n", domain.ErrDaemonRequired)
					return 1
				}
			} else {
				cleanups = append(cleanups, func() { _ = lk.Release() })
				vSvc, vErr := app.OpenLocalVault(ctx, paths.DataDir, false)
				if vErr != nil {
					fmt.Fprintf(stderr, "error: open local vault: %s\n", httpapi.SanitizeString(vErr.Error()))
					return 1
				}
				cleanups = append(cleanups, func() { _ = vSvc.Close() })
				eStore, eErr := evidence.NewStore(vSvc.Store(), evidence.Options{DigestResolver: digestResolver})
				if eErr != nil {
					fmt.Fprintf(stderr, "error: open evidence store: %s\n", httpapi.SanitizeString(eErr.Error()))
					return 1
				}
				vaultStore = vSvc
				evStore = eStore
			}
		} else {
			vSvc, vErr := openStudioReadVault(ctx, paths)
			if vErr != nil {
				if apiErr, ok := domain.AsAPIError(vErr); ok && apiErr.Code == domain.ErrNotFound {
					vaultStore = emptyReadOnlyVault{}
					evStore = emptyReadOnlyEvidence{}
				} else {
					fmt.Fprintf(stderr, "error: open local read-only vault: %s\n", httpapi.SanitizeString(vErr.Error()))
					return 1
				}
			} else {
				cleanups = append(cleanups, func() { _ = vSvc.Close() })
				eStore, eErr := evidence.NewStore(vSvc.Store(), evidence.Options{DigestResolver: digestResolver})
				if eErr != nil {
					fmt.Fprintf(stderr, "error: open evidence store: %s\n", httpapi.SanitizeString(eErr.Error()))
					return 1
				}
				vaultStore = vSvc
				evStore = eStore
			}
		}
	}

	var studio mcpserver.StudioFunc
	if leader != nil {
		studio = leader.StudioOperation
	} else if core != nil {
		v, _ := vaultStore.(kernel.VaultStore)
		local := httpapi.NewServer(cliStudio{core, v, evStore}, httpapi.Options{DataDir: paths.DataDir, DigestResolver: digestResolver, OnTelemetry: cliTelemetry(paths.DBPath)})
		studio = local.StudioOperation
	}
	activity := func(ctx context.Context, name, status string, d time.Duration) {
		// Studio tools forwarded to the leader already record their own call.
		if leader != nil && !mcpserver.IsVaultTool(name) && name != "initialize" && name != "ping" && name != "tools/list" {
			return
		}
		_ = store.AppendTelemetry(ctx, paths.DBPath, store.NewTelemetry("mcp_call", name, status, d, ""))
	}
	srv, err := mcpserver.NewServer(mcpserver.Config{Studio: studio, Telemetry: activity,
		Version:           app.Version,
		Vault:             vaultStore,
		Evidence:          evStore,
		DigestResolver:    digestResolver,
		AllowWrite:        *allowWrite,
		AllowedIngestDirs: ingestDirs,
		Audit:             auditLogger,
	})
	if err != nil {
		fmt.Fprintf(stderr, "error: initialize mcp server: %s\n", httpapi.SanitizeString(err.Error()))
		return 1
	}

	sigCtx, stop := signal.NotifyContext(ctx, syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	if stdin == nil {
		stdin = os.Stdin
	}
	if err := srv.ServeStdio(sigCtx, stdin, stdout); err != nil && !errors.Is(err, context.Canceled) {
		fmt.Fprintf(stderr, "error: mcp stdio server: %s\n", httpapi.SanitizeString(err.Error()))
		return 1
	}
	return 0
}

// --- weft vault export ---

func runVaultExport(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	reordered := reorderFlags(args, map[string]bool{
		"kit":      true,
		"o":        true,
		"output":   true,
		"data-dir": true,
	})

	fs := flag.NewFlagSet("vault export", flag.ContinueOnError)
	fs.SetOutput(stderr)
	kit := fs.String("kit", "", "Optional subject_kit / collection ID or name to export")
	outShort := fs.String("o", "", "Output .weftpack file path")
	outLong := fs.String("output", "", "Output .weftpack file path (alias for -o)")
	includePrivate := fs.Bool("include-private", false, "Include user-private and non-normal sensitivity assets")
	dataDirFlag := fs.String("data-dir", "", "Override WEFT_DATA directory")
	jsonOut := fs.Bool("json", false, "Emit JSON output")

	if err := fs.Parse(reordered); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return 0
		}
		return 2
	}

	outPath := strings.TrimSpace(*outShort)
	if outPath == "" {
		outPath = strings.TrimSpace(*outLong)
	}
	if outPath == "" && fs.NArg() > 0 {
		outPath = strings.TrimSpace(fs.Arg(0))
	}
	if outPath == "" {
		fmt.Fprintln(stderr, "error: -o <out.weftpack> is required")
		return 2
	}

	paths, err := resolveCLIDataPaths(*dataDirFlag)
	if err != nil {
		fmt.Fprintf(stderr, "error: resolve data directory: %s\n", httpapi.SanitizeString(err.Error()))
		return 1
	}

	// SQLite WAL allows safe concurrent read-only export even while a leader daemon is active.
	vaultSvc, err := app.OpenLocalVault(ctx, paths.DataDir, true)
	if err != nil {
		fmt.Fprintf(stderr, "error: open vault for export: %s\n", httpapi.SanitizeString(err.Error()))
		return 1
	}
	defer func() { _ = vaultSvc.Close() }()

	packer, err := pack.NewPackerFromService(vaultSvc)
	if err != nil {
		fmt.Fprintf(stderr, "error: initialize packer: %s\n", httpapi.SanitizeString(err.Error()))
		return 1
	}

	res, err := packer.Export(ctx, pack.ExportOptions{
		Kit:            strings.TrimSpace(*kit),
		OutputPath:     outPath,
		IncludePrivate: *includePrivate,
	})
	if err != nil {
		fmt.Fprintf(stderr, "error: vault export failed: %s\n", httpapi.SanitizeString(err.Error()))
		return 1
	}

	if *jsonOut {
		return writeJSON(stdout, stderr, res)
	}
	fmt.Fprintf(stdout, "exported weftpack (schema=%s kit=%q assets=%d blobs=%d links=%d collections=%d evidence=%d bytes=%d)\n",
		res.Schema, res.Kit, res.AssetCount, res.BlobCount, res.LinkCount, res.CollectionCount, res.EvidenceCount, res.BytesWritten)
	return 0
}

// --- weft vault import ---

func runVaultImport(ctx context.Context, args []string, stdin io.Reader, stdout, stderr io.Writer) int {
	reordered := reorderFlags(args, map[string]bool{
		"file":     true,
		"data-dir": true,
	})

	fs := flag.NewFlagSet("vault import", flag.ContinueOnError)
	fs.SetOutput(stderr)
	fileFlag := fs.String("file", "", "Input .weftpack file path")
	useStdin := fs.Bool("stdin", false, "Read .weftpack archive from stdin")
	dryRun := fs.Bool("dry-run", false, "Validate archive and preview deduplication/remaps without writing")
	dataDirFlag := fs.String("data-dir", "", "Override WEFT_DATA directory")
	jsonOut := fs.Bool("json", false, "Emit JSON output")

	if err := fs.Parse(reordered); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return 0
		}
		return 2
	}

	inPath := strings.TrimSpace(*fileFlag)
	if inPath == "" && fs.NArg() > 0 {
		inPath = strings.TrimSpace(fs.Arg(0))
	}
	if *useStdin && inPath != "" {
		fmt.Fprintln(stderr, "error: cannot combine --stdin with a file path")
		return 2
	}
	if !*useStdin && inPath == "" {
		fmt.Fprintln(stderr, "error: provide <in.weftpack> or --stdin")
		return 2
	}

	paths, err := resolveCLIDataPaths(*dataDirFlag)
	if err != nil {
		fmt.Fprintf(stderr, "error: resolve data directory: %s\n", httpapi.SanitizeString(err.Error()))
		return 1
	}

	var (
		vaultSvc *ingest.Service
		cleanups []func()
	)
	defer func() {
		for i := len(cleanups) - 1; i >= 0; i-- {
			cleanups[i]()
		}
	}()

	if *dryRun {
		vSvc, vErr := openStudioReadVault(ctx, paths)
		if vErr != nil {
			if apiErr, ok := domain.AsAPIError(vErr); ok && apiErr.Code == domain.ErrNotFound {
				// Pure dry-run on an uninitialized target directory: validate against
				// a disposable scratch vault so target dataDir stays untouched.
				scratchDir, tmpErr := os.MkdirTemp("", "weft-dryrun-*")
				if tmpErr != nil {
					fmt.Fprintf(stderr, "error: create dry-run scratch dir: %s\n", httpapi.SanitizeString(tmpErr.Error()))
					return 1
				}
				cleanups = append(cleanups, func() { _ = os.RemoveAll(scratchDir) })
				vSvc, vErr = app.OpenLocalVault(ctx, scratchDir, false)
			}
			if vErr != nil {
				fmt.Fprintf(stderr, "error: open vault for dry-run import: %s\n", httpapi.SanitizeString(vErr.Error()))
				return 1
			}
		}
		cleanups = append(cleanups, func() { _ = vSvc.Close() })
		vaultSvc = vSvc
	} else {
		if err := platform.EnsureDirs(paths); err != nil {
			fmt.Fprintf(stderr, "error: prepare data directory: %s\n", httpapi.SanitizeString(err.Error()))
			return 1
		}
		lk, lErr := daemon.AcquireLock(paths.LockPath)
		if lErr != nil {
			fmt.Fprintf(stderr, "error: %s: unable to acquire single-writer vault lock (stop daemon before local vault import)\n", domain.ErrDaemonRequired)
			return 1
		}
		cleanups = append(cleanups, func() { _ = lk.Release() })

		vSvc, vErr := app.OpenLocalVault(ctx, paths.DataDir, false)
		if vErr != nil {
			fmt.Fprintf(stderr, "error: open local vault: %s\n", httpapi.SanitizeString(vErr.Error()))
			return 1
		}
		cleanups = append(cleanups, func() { _ = vSvc.Close() })
		vaultSvc = vSvc
	}

	packer, err := pack.NewPackerFromService(vaultSvc)
	if err != nil {
		fmt.Fprintf(stderr, "error: initialize packer: %s\n", httpapi.SanitizeString(err.Error()))
		return 1
	}

	var res pack.ImportResult
	if *useStdin {
		if stdin == nil {
			stdin = os.Stdin
		}
		res, err = packer.ImportFromReader(ctx, stdin, pack.ImportOptions{DryRun: *dryRun})
	} else {
		res, err = packer.Import(ctx, pack.ImportOptions{
			InputPath: inPath,
			DryRun:    *dryRun,
		})
	}
	if err != nil {
		fmt.Fprintf(stderr, "error: vault import failed: %s\n", httpapi.SanitizeString(err.Error()))
		return 1
	}

	if *jsonOut {
		return writeJSON(stdout, stderr, res)
	}
	fmt.Fprintf(stdout, "vault import complete (dry_run=%v imported=%d deduplicated=%d remapped=%d conflicts=%d blobs_verified=%d)\n",
		res.DryRun, res.Imported, res.Deduplicated, res.Remapped, res.Conflicts, res.BlobsVerified)
	return 0
}

// --- weft vault push ---

func runVaultPush(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	reordered := reorderFlags(args, map[string]bool{
		"remote-path": true,
		"remote-bin":  true,
		"kit":         true,
		"timeout":     true,
		"data-dir":    true,
		"host":        true,
	})

	fs := flag.NewFlagSet("vault push", flag.ContinueOnError)
	fs.SetOutput(stderr)
	hostFlag := fs.String("host", "", "Remote SSH host alias (or pass as first positional arg)")
	remotePath := fs.String("remote-path", "", "Remote WEFT_DATA path on the SSH host (required)")
	remoteBin := fs.String("remote-bin", "weft", "Remote weft binary name/path")
	kit := fs.String("kit", "", "Optional subject_kit / collection ID or name to push")
	includePrivate := fs.Bool("include-private", false, "Include user-private and non-normal sensitivity assets")
	dryRun := fs.Bool("dry-run", false, "Run remote import in --dry-run mode")
	timeout := fs.Duration("timeout", 2*time.Minute, "SSH command timeout")
	dataDirFlag := fs.String("data-dir", "", "Override local WEFT_DATA directory")
	jsonOut := fs.Bool("json", false, "Emit JSON output")

	if err := fs.Parse(reordered); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return 0
		}
		return 2
	}

	remoteHost := strings.TrimSpace(*hostFlag)
	if remoteHost == "" && fs.NArg() > 0 {
		remoteHost = strings.TrimSpace(fs.Arg(0))
	}
	if remoteHost == "" {
		fmt.Fprintln(stderr, "error: <remote-host> is required")
		return 2
	}
	if strings.TrimSpace(*remotePath) == "" {
		fmt.Fprintln(stderr, "error: --remote-path is required")
		return 2
	}

	paths, err := resolveCLIDataPaths(*dataDirFlag)
	if err != nil {
		fmt.Fprintf(stderr, "error: resolve data directory: %s\n", httpapi.SanitizeString(err.Error()))
		return 1
	}

	vaultSvc, err := app.OpenLocalVault(ctx, paths.DataDir, true)
	if err != nil {
		fmt.Fprintf(stderr, "error: open local vault: %s\n", httpapi.SanitizeString(err.Error()))
		return 1
	}
	defer func() { _ = vaultSvc.Close() }()

	packer, err := pack.NewPackerFromService(vaultSvc)
	if err != nil {
		fmt.Fprintf(stderr, "error: initialize packer: %s\n", httpapi.SanitizeString(err.Error()))
		return 1
	}

	res, err := packer.PushS101(ctx, pack.PushOptions{
		RemoteHost:     remoteHost,
		RemotePath:     strings.TrimSpace(*remotePath),
		RemoteWeftBin:  strings.TrimSpace(*remoteBin),
		Kit:            strings.TrimSpace(*kit),
		IncludePrivate: *includePrivate,
		DryRun:         *dryRun,
		Timeout:        *timeout,
	})
	if err != nil {
		fmt.Fprintf(stderr, "error: vault push failed: %s\n", httpapi.SanitizeString(err.Error()))
		return 1
	}

	if *jsonOut {
		return writeJSON(stdout, stderr, res)
	}
	fmt.Fprintf(stdout, "pushed vault to %s (dry_run=%v assets=%d blobs_sent=%d skipped_remote=%d bytes=%d)\n",
		res.RemoteHost, res.DryRun, res.ExportedAssets, res.BlobsSent, res.BlobsSkippedRemote, res.BytesSent)
	return 0
}

// --- weft vault blobs ---

func runVaultBlobs(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	reordered := reorderFlags(args, map[string]bool{
		"data-dir": true,
	})

	fs := flag.NewFlagSet("vault blobs", flag.ContinueOnError)
	fs.SetOutput(stderr)
	dataDirFlag := fs.String("data-dir", "", "Override WEFT_DATA directory")
	jsonOut := fs.Bool("json", false, "Emit JSON output")

	if err := fs.Parse(reordered); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return 0
		}
		return 2
	}

	paths, err := resolveCLIDataPaths(*dataDirFlag)
	if err != nil {
		fmt.Fprintf(stderr, "error: resolve data directory: %s\n", httpapi.SanitizeString(err.Error()))
		return 1
	}

	blobs := []string{}
	vaultSvc, err := app.OpenLocalVault(ctx, paths.DataDir, true)
	if err != nil {
		if apiErr, ok := domain.AsAPIError(err); !(ok && apiErr.Code == domain.ErrNotFound) {
			fmt.Fprintf(stderr, "error: open local vault: %s\n", httpapi.SanitizeString(err.Error()))
			return 1
		}
	} else {
		defer func() { _ = vaultSvc.Close() }()
		packer, pErr := pack.NewPackerFromService(vaultSvc)
		if pErr != nil {
			fmt.Fprintf(stderr, "error: initialize packer: %s\n", httpapi.SanitizeString(pErr.Error()))
			return 1
		}
		list, lErr := packer.ListLocalBlobSHA256s(ctx)
		if lErr != nil {
			fmt.Fprintf(stderr, "error: list local blobs: %s\n", httpapi.SanitizeString(lErr.Error()))
			return 1
		}
		if list != nil {
			blobs = list
		}
	}

	if *jsonOut {
		return writeJSON(stdout, stderr, map[string]any{
			"blobs": blobs,
		})
	}
	for _, sha := range blobs {
		fmt.Fprintln(stdout, sha)
	}
	return 0
}

// --- weft vault duplicates ---

func runVaultDuplicates(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	reordered := reorderFlags(args, map[string]bool{
		"max-dist": true,
		"asset":    true,
		"data-dir": true,
	})

	fs := flag.NewFlagSet("vault duplicates", flag.ContinueOnError)
	fs.SetOutput(stderr)
	assetFlag := fs.String("asset", "", "Target asset ID (or pass as first positional arg)")
	maxDist := fs.Int("max-dist", phash.DefaultMaxDistance, "Maximum 64-bit DCT pHash Hamming distance (default 8)")
	dataDirFlag := fs.String("data-dir", "", "Override WEFT_DATA directory")
	jsonOut := fs.Bool("json", false, "Emit JSON output")

	if err := fs.Parse(reordered); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return 0
		}
		return 2
	}
	if *maxDist < 0 || *maxDist > 64 {
		fmt.Fprintln(stderr, "error: --max-dist must be between 0 and 64")
		return 2
	}

	assetID := strings.TrimSpace(*assetFlag)
	if assetID == "" && fs.NArg() > 0 {
		assetID = strings.TrimSpace(fs.Arg(0))
	}
	if assetID == "" {
		fmt.Fprintln(stderr, "error: <asset-id> is required")
		return 2
	}

	paths, err := resolveCLIDataPaths(*dataDirFlag)
	if err != nil {
		fmt.Fprintf(stderr, "error: resolve data directory: %s\n", httpapi.SanitizeString(err.Error()))
		return 1
	}

	vaultSvc, err := app.OpenLocalVault(ctx, paths.DataDir, true)
	if err != nil {
		fmt.Fprintf(stderr, "error: open local vault: %s\n", httpapi.SanitizeString(err.Error()))
		return 1
	}
	defer func() { _ = vaultSvc.Close() }()

	asset, err := vaultSvc.GetAsset(ctx, assetID)
	if err != nil {
		fmt.Fprintf(stderr, "error: lookup asset: %s\n", httpapi.SanitizeString(err.Error()))
		return 1
	}

	var targetHash uint64
	if asset.Blob != nil && asset.Blob.PHash != nil {
		targetHash = *asset.Blob.PHash
	} else {
		f, oErr := vaultSvc.CAS().OpenObject(asset.BlobSHA256)
		if oErr != nil {
			fmt.Fprintf(stderr, "error: open asset blob: %s\n", httpapi.SanitizeString(oErr.Error()))
			return 1
		}
		h, hErr := phash.ComputeDCT64FromReader(f)
		_ = f.Close()
		if hErr != nil {
			fmt.Fprintf(stderr, "error: compute phash: %s\n", httpapi.SanitizeString(hErr.Error()))
			return 1
		}
		targetHash = h
	}

	matches, err := phash.FindNearDuplicates(ctx, vaultSvc.Store(), targetHash, *maxDist, asset.ID)
	if err != nil {
		fmt.Fprintf(stderr, "error: find near duplicates: %s\n", httpapi.SanitizeString(err.Error()))
		return 1
	}
	if matches == nil {
		matches = []phash.NearDuplicate{}
	}
	for i := range matches {
		matches[i].Title = httpapi.SanitizeString(matches[i].Title)
	}

	type duplicatesEnvelope struct {
		AssetID string                `json:"asset_id"`
		PHash   uint64                `json:"phash"`
		MaxDist int                   `json:"max_dist"`
		Count   int                   `json:"count"`
		Items   []phash.NearDuplicate `json:"items"`
	}
	env := duplicatesEnvelope{
		AssetID: asset.ID,
		PHash:   targetHash,
		MaxDist: *maxDist,
		Count:   len(matches),
		Items:   matches,
	}
	if *jsonOut {
		return writeJSON(stdout, stderr, env)
	}
	if len(matches) == 0 {
		fmt.Fprintf(stdout, "No near-duplicates found for %s (max_dist=%d).\n", asset.ID, *maxDist)
		return 0
	}
	for _, m := range matches {
		fmt.Fprintf(stdout, "%-32s dist=%-2d %-18s %s\n", m.AssetID, m.Distance, m.Slot, m.Title)
	}
	return 0
}

// --- weft vault kit <create|list> ---

func runVaultKit(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		fmt.Fprintln(stderr, "usage: weft vault kit <create|list> [flags]")
		return 2
	}
	switch args[0] {
	case "create", "add":
		return runVaultKitCreate(ctx, args[1:], stdout, stderr)
	case "list", "ls":
		return runVaultKitList(ctx, args[1:], stdout, stderr)
	case "-h", "--help", "help":
		fmt.Fprintln(stdout, `Usage:
  weft vault kit create --name NAME [--id ID] [--kind subject_kit|board] [--asset AST_ID]... [--data-dir DIR] [--json]
  weft vault kit list [--kind subject_kit|board] [--data-dir DIR] [--json]`)
		return 0
	default:
		fmt.Fprintf(stderr, "unknown vault kit subcommand %q (expected: create, list)\n", args[0])
		return 2
	}
}

func runVaultKitCreate(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	reordered := reorderFlags(args, map[string]bool{
		"name":     true,
		"id":       true,
		"kind":     true,
		"asset":    true,
		"data-dir": true,
	})

	fs := flag.NewFlagSet("vault kit create", flag.ContinueOnError)
	fs.SetOutput(stderr)
	name := fs.String("name", "", "Subject kit / collection name (required)")
	id := fs.String("id", "", "Optional explicit collection ID")
	kind := fs.String("kind", string(domain.CollectionSubjectKit), "Collection kind (subject_kit|board)")
	var assets stringListFlag
	fs.Var(&assets, "asset", "Optional asset ID to attach to the kit (repeatable)")
	dataDirFlag := fs.String("data-dir", "", "Override WEFT_DATA directory")
	jsonOut := fs.Bool("json", false, "Emit JSON output")

	if err := fs.Parse(reordered); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return 0
		}
		return 2
	}

	kitName := strings.TrimSpace(*name)
	if kitName == "" && fs.NArg() > 0 {
		kitName = strings.TrimSpace(fs.Arg(0))
	}
	if kitName == "" {
		fmt.Fprintln(stderr, "error: --name is required")
		return 2
	}
	colKind := domain.CollectionKind(strings.TrimSpace(*kind))
	if !colKind.Valid() {
		fmt.Fprintf(stderr, "error: invalid --kind %q (expected: subject_kit or board)\n", *kind)
		return 2
	}

	assetIDs := flattenCommaList(assets)

	paths, err := resolveCLIDataPaths(*dataDirFlag)
	if err != nil {
		fmt.Fprintf(stderr, "error: resolve data directory: %s\n", httpapi.SanitizeString(err.Error()))
		return 1
	}

	var outDTO apitypes.CollectionDTO
	usedDaemon := false
	if strings.TrimSpace(*id) == "" {
		if cli, _, ok := app.ConnectLeader(ctx, paths.DataDir); ok {
			defer cli.CloseIdleConnections()
			created, cErr := cli.CreateCollection(ctx, apitypes.CreateCollectionRequest{
				Kind: string(colKind),
				Name: kitName,
			})
			if cErr != nil {
				fmt.Fprintf(stderr, "error: create kit via daemon: %s\n", httpapi.SanitizeString(cErr.Error()))
				return 1
			}
			outDTO = created
			for i, astID := range assetIDs {
				updated, uErr := cli.UpsertCollectionItem(ctx, created.ID, apitypes.UpsertCollectionItemRequest{
					AssetID:  astID,
					Position: float64(i + 1),
				})
				if uErr != nil {
					fmt.Fprintf(stderr, "error: attach asset %q to kit: %s\n", astID, httpapi.SanitizeString(uErr.Error()))
					return 1
				}
				outDTO = updated
			}
			usedDaemon = true
		}
	}

	if !usedDaemon {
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

		created, cErr := vaultSvc.CreateCollection(ctx, domain.Collection{
			ID:   strings.TrimSpace(*id),
			Kind: colKind,
			Name: httpapi.SanitizeString(kitName),
		})
		if cErr != nil {
			fmt.Fprintf(stderr, "error: create kit: %s\n", httpapi.SanitizeString(cErr.Error()))
			return 1
		}
		for i, astID := range assetIDs {
			if uErr := vaultSvc.UpsertCollectionItem(ctx, domain.CollectionItem{
				CollectionID: created.ID,
				AssetID:      astID,
				Position:     float64(i + 1),
			}); uErr != nil {
				fmt.Fprintf(stderr, "error: attach asset %q to kit: %s\n", astID, httpapi.SanitizeString(uErr.Error()))
				return 1
			}
		}
		reloaded, gErr := vaultSvc.GetCollection(ctx, created.ID)
		if gErr == nil {
			created = reloaded
		}
		outDTO = collectionDomainToDTO(created)
	}

	if *jsonOut {
		return writeJSON(stdout, stderr, outDTO)
	}
	fmt.Fprintf(stdout, "created %s %s (%q, items=%d)\n", outDTO.Kind, outDTO.ID, outDTO.Name, len(outDTO.Items))
	return 0
}

func runVaultKitList(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	reordered := reorderFlags(args, map[string]bool{
		"kind":     true,
		"data-dir": true,
	})

	fs := flag.NewFlagSet("vault kit list", flag.ContinueOnError)
	fs.SetOutput(stderr)
	kind := fs.String("kind", string(domain.CollectionSubjectKit), "Filter by collection kind (subject_kit|board|all)")
	dataDirFlag := fs.String("data-dir", "", "Override WEFT_DATA directory")
	jsonOut := fs.Bool("json", false, "Emit JSON output")

	if err := fs.Parse(reordered); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return 0
		}
		return 2
	}

	kindFilter := strings.TrimSpace(*kind)
	if kindFilter == "all" {
		kindFilter = ""
	}

	paths, err := resolveCLIDataPaths(*dataDirFlag)
	if err != nil {
		fmt.Fprintf(stderr, "error: resolve data directory: %s\n", httpapi.SanitizeString(err.Error()))
		return 1
	}

	var items []apitypes.CollectionDTO
	if cli, _, ok := app.ConnectLeader(ctx, paths.DataDir); ok {
		defer cli.CloseIdleConnections()
		resp, lErr := cli.ListCollections(ctx, kindFilter)
		if lErr != nil {
			fmt.Fprintf(stderr, "error: list kits: %s\n", httpapi.SanitizeString(lErr.Error()))
			return 1
		}
		items = resp.Items
	} else {
		vaultSvc, vErr := app.OpenLocalVault(ctx, paths.DataDir, true)
		if vErr != nil {
			if apiErr, ok := domain.AsAPIError(vErr); ok && apiErr.Code == domain.ErrNotFound {
				items = []apitypes.CollectionDTO{}
			} else {
				fmt.Fprintf(stderr, "error: open local vault: %s\n", httpapi.SanitizeString(vErr.Error()))
				return 1
			}
		} else {
			defer func() { _ = vaultSvc.Close() }()
			cols, lErr := vaultSvc.ListCollections(ctx, domain.CollectionKind(kindFilter))
			if lErr != nil {
				fmt.Fprintf(stderr, "error: list kits: %s\n", httpapi.SanitizeString(lErr.Error()))
				return 1
			}
			items = make([]apitypes.CollectionDTO, 0, len(cols))
			for _, c := range cols {
				items = append(items, collectionDomainToDTO(c))
			}
		}
	}
	if items == nil {
		items = []apitypes.CollectionDTO{}
	}

	if *jsonOut {
		return writeJSON(stdout, stderr, apitypes.ListCollectionsResponse{Items: items})
	}
	if len(items) == 0 {
		fmt.Fprintln(stdout, "No kits or collections in vault.")
		return 0
	}
	for _, c := range items {
		fmt.Fprintf(stdout, "%-32s %-14s items=%-3d %s\n", c.ID, c.Kind, len(c.Items), c.Name)
	}
	return 0
}

// --- Helpers & Daemon-backed MCP adapters ---

func resolveCLIDataPaths(override string) (platform.Paths, error) {
	if d := strings.TrimSpace(override); d != "" {
		return platform.ResolvePathsFor(d), nil
	}
	return platform.ResolvePaths()
}

func flattenCommaList(values []string) []string {
	var out []string
	for _, raw := range values {
		for _, part := range strings.Split(raw, ",") {
			if s := strings.TrimSpace(part); s != "" {
				out = append(out, s)
			}
		}
	}
	return out
}

func collectionDomainToDTO(c domain.Collection) apitypes.CollectionDTO {
	items := make([]apitypes.CollectionItemDTO, len(c.Items))
	for i, it := range c.Items {
		items[i] = apitypes.CollectionItemDTO{
			AssetID:     it.AssetID,
			Position:    it.Position,
			BindingRole: httpapi.SanitizeString(it.BindingRole),
			InheritJSON: it.InheritJSON,
			ForbidJSON:  it.ForbidJSON,
		}
	}
	return apitypes.CollectionDTO{
		ID:           c.ID,
		Kind:         string(c.Kind),
		Name:         httpapi.SanitizeString(c.Name),
		DefaultsJSON: c.DefaultsJSON,
		Items:        items,
		Revision:     c.Revision,
		ETag:         fmt.Sprintf(`W/"%d"`, c.Revision),
		CreatedAt:    c.CreatedAt,
		UpdatedAt:    c.UpdatedAt,
	}
}

type bytesReadSeekCloser struct {
	*bytes.Reader
}

func (bytesReadSeekCloser) Close() error { return nil }

// daemonMCPAdapter bridges *client.Client over UDS/loopback HTTP into
// kernel.AssetStore, kernel.EvidenceStore, and evidence.DigestResolver so
// `weft mcp` seamlessly attaches to a running single-writer leader daemon.
type daemonMCPAdapter struct {
	cli *client.Client
}

var (
	_ kernel.AssetStore       = (*daemonMCPAdapter)(nil)
	_ kernel.EvidenceStore    = (*daemonMCPAdapter)(nil)
	_ evidence.DigestResolver = (*daemonMCPAdapter)(nil)
)

func mapClientErr(err error) error {
	if err == nil {
		return nil
	}
	var apiErr *client.APIError
	if errors.As(err, &apiErr) {
		code := domain.ErrorCode(strings.TrimSpace(apiErr.Code))
		if code == "" {
			code = domain.ErrInternal
		}
		return domain.NewError(code, httpapi.SanitizeString(apiErr.Message)).WithDetails(apiErr.Details)
	}
	return domain.WrapError(domain.ErrInternal, "daemon request failed", err)
}

func (a *daemonMCPAdapter) IngestAsset(ctx context.Context, in kernel.IngestAssetInput) (domain.Asset, bool, error) {
	tags := make([]apitypes.AssetTagDTO, len(in.Tags))
	for i, t := range in.Tags {
		tags[i] = apitypes.AssetTagDTO{NS: t.NS, Value: t.Value}
	}
	name := in.FilenameHint
	if name == "" {
		name = strings.TrimSpace(in.Title)
	}
	if name == "" {
		name = "mcp_upload.bin"
	}
	resp, err := a.cli.IngestAsset(ctx, in.Reader, name, client.IngestAssetOptions{
		Kind:        string(in.Kind),
		Slot:        string(in.Slot),
		ViewID:      string(in.ViewID),
		Title:       in.Title,
		Note:        in.Note,
		Rights:      string(in.Rights),
		Sensitivity: string(in.Sensitivity),
		SourceLabel: in.SourceLabel,
		Tags:        tags,
	})
	if err != nil {
		return domain.Asset{}, false, mapClientErr(err)
	}
	return assetDTOToDomain(resp.Asset), resp.DedupeHit, nil
}

func (a *daemonMCPAdapter) GetAsset(ctx context.Context, id string) (domain.Asset, error) {
	dto, _, err := a.cli.GetAsset(ctx, id)
	if err != nil {
		return domain.Asset{}, mapClientErr(err)
	}
	return assetDTOToDomain(dto), nil
}

func (a *daemonMCPAdapter) ListAssets(ctx context.Context, q kernel.ListAssetsQuery) (kernel.AssetPage, error) {
	tagParam := ""
	if q.TagNS != "" && q.TagValue != "" {
		tagParam = q.TagNS + ":" + q.TagValue
	} else if q.TagValue != "" {
		tagParam = q.TagValue
	}
	resp, err := a.cli.ListAssets(ctx, client.ListAssetsOptions{
		Query:  q.Query,
		Slot:   string(q.Slot),
		Tag:    tagParam,
		QA:     string(q.QAStatus),
		Kind:   string(q.Kind),
		Cursor: q.Cursor,
		Limit:  q.Limit,
	})
	if err != nil {
		return kernel.AssetPage{}, mapClientErr(err)
	}
	items := make([]domain.Asset, len(resp.Items))
	for i, dto := range resp.Items {
		items[i] = assetDTOToDomain(dto)
	}
	return kernel.AssetPage{
		Items:      items,
		Total:      resp.Total,
		NextCursor: resp.NextCursor,
	}, nil
}

func (a *daemonMCPAdapter) UpdateAsset(_ context.Context, _ string, _ int64, _ kernel.UpdateAssetPatch) (domain.Asset, error) {
	return domain.Asset{}, domain.NewError(domain.ErrInvalidArgument, "asset update is not exposed via MCP")
}

func (a *daemonMCPAdapter) DeleteAsset(_ context.Context, _ string, _ int64) error {
	return domain.NewError(domain.ErrInvalidArgument, "asset delete is not exposed via MCP")
}

func (a *daemonMCPAdapter) OpenAssetContent(ctx context.Context, id string, variant string) (io.ReadSeekCloser, string, int64, error) {
	stream, err := a.cli.OpenAssetContent(ctx, id, variant)
	if err != nil {
		return nil, "", 0, mapClientErr(err)
	}
	defer func() { _ = stream.Close() }()
	raw, err := io.ReadAll(io.LimitReader(stream.Body, (8<<20)+1))
	if err != nil {
		return nil, "", 0, domain.WrapError(domain.ErrInternal, "failed reading asset content stream", err)
	}
	return bytesReadSeekCloser{bytes.NewReader(raw)}, stream.ContentType, int64(len(raw)), nil
}

func (a *daemonMCPAdapter) ListCollections(ctx context.Context, kind domain.CollectionKind) ([]domain.Collection, error) {
	resp, err := a.cli.ListCollections(ctx, string(kind))
	if err != nil {
		return nil, mapClientErr(err)
	}
	out := make([]domain.Collection, len(resp.Items))
	for i, dto := range resp.Items {
		out[i] = collectionDTOToDomain(dto)
	}
	return out, nil
}

func (a *daemonMCPAdapter) GetCollection(ctx context.Context, id string) (domain.Collection, error) {
	dto, err := a.cli.GetCollection(ctx, id)
	if err != nil {
		return domain.Collection{}, mapClientErr(err)
	}
	return collectionDTOToDomain(dto), nil
}

func (a *daemonMCPAdapter) CreateCollection(_ context.Context, _ domain.Collection) (domain.Collection, error) {
	return domain.Collection{}, domain.NewError(domain.ErrInvalidArgument, "collection create is not exposed via MCP")
}

func (a *daemonMCPAdapter) UpdateCollection(context.Context, string, int64, kernel.UpdateCollectionPatch) (domain.Collection, error) {
	return domain.Collection{}, domain.NewError(domain.ErrInvalidArgument, "collection mutation is not exposed via MCP")
}
func (a *daemonMCPAdapter) DeleteCollection(context.Context, string, int64) error {
	return domain.NewError(domain.ErrInvalidArgument, "collection mutation is not exposed via MCP")
}
func (a *daemonMCPAdapter) UpsertCollectionItem(_ context.Context, _ domain.CollectionItem) error {
	return domain.NewError(domain.ErrInvalidArgument, "collection mutation is not exposed via MCP")
}

func (a *daemonMCPAdapter) RemoveCollectionItem(_ context.Context, _, _ string) error {
	return domain.NewError(domain.ErrInvalidArgument, "collection mutation is not exposed via MCP")
}

func (a *daemonMCPAdapter) CreateLink(_ context.Context, _ domain.TemplateAssetLink) (domain.TemplateAssetLink, error) {
	return domain.TemplateAssetLink{}, domain.NewError(domain.ErrInvalidArgument, "link create is not exposed via MCP")
}

func (a *daemonMCPAdapter) ListLinks(ctx context.Context, solutionRef, role, locale string) ([]domain.TemplateAssetLink, error) {
	resp, err := a.cli.ListLinks(ctx, client.ListLinksOptions{
		SolutionRef: solutionRef,
		Role:        role,
		Locale:      locale,
	})
	if err != nil {
		return nil, mapClientErr(err)
	}
	out := make([]domain.TemplateAssetLink, len(resp.Items))
	for i, dto := range resp.Items {
		out[i] = domain.TemplateAssetLink{
			ID:                   dto.ID,
			AssetID:              dto.AssetID,
			RepoID:               dto.RepoID,
			SolutionRef:          dto.SolutionRef,
			Role:                 dto.Role,
			Locale:               dto.Locale,
			Purpose:              domain.LinkPurpose(dto.Purpose),
			PinnedTemplateDigest: dto.PinnedTemplateDigest,
			TemplateDrifted:      dto.TemplateDrifted,
			BindingJSON:          dto.BindingJSON,
			CreatedAt:            dto.CreatedAt,
		}
	}
	return out, nil
}

func (a *daemonMCPAdapter) DeleteLink(_ context.Context, _ string) error {
	return domain.NewError(domain.ErrInvalidArgument, "link delete is not exposed via MCP")
}

func (a *daemonMCPAdapter) RecordEvidence(ctx context.Context, ev domain.RenderEvidence, forceStale bool) (domain.RenderEvidence, error) {
	vars := map[string]any{}
	if len(bytes.TrimSpace(ev.VariablesRedactedJSON)) > 0 {
		_ = json.Unmarshal(ev.VariablesRedactedJSON, &vars)
	}
	dto, err := a.cli.RecordEvidence(ctx, apitypes.RecordEvidenceRequest{
		OutputAssetID:      ev.OutputAssetID,
		SolutionRef:        ev.SolutionRef,
		Role:               ev.Role,
		Locale:             ev.Locale,
		TemplateDigest:     ev.TemplateDigest,
		ContractDigest:     ev.ContractDigest,
		Variables:          vars,
		InputAssetIDs:      ev.InputAssetIDs,
		Provider:           ev.Provider,
		Model:              ev.Model,
		Seed:               ev.Seed,
		RunID:              ev.RunID,
		ResultID:           ev.ResultID,
		RegistrySessionRef: ev.RegistrySessionRef,
		Canonical:          ev.Canonical,
		QAStatus:           string(ev.QAStatus),
		FailureTags:        ev.FailureTags,
		ParentEvidenceID:   ev.ParentEvidenceID,
		ForceStale:         forceStale,
	})
	if err != nil {
		return domain.RenderEvidence{}, mapClientErr(err)
	}
	return evidenceDTOToDomain(dto), nil
}

func (a *daemonMCPAdapter) GetEvidence(ctx context.Context, id string) (domain.RenderEvidence, error) {
	dto, err := a.cli.GetEvidence(ctx, id)
	if err != nil {
		return domain.RenderEvidence{}, mapClientErr(err)
	}
	return evidenceDTOToDomain(dto), nil
}

func (a *daemonMCPAdapter) SummarizeEvidence(ctx context.Context, repoID string) ([]domain.SolutionEvidenceSummary, error) {
	res, err := a.cli.EvidenceSummary(ctx, repoID)
	if err != nil {
		return nil, mapClientErr(err)
	}
	items := make([]domain.SolutionEvidenceSummary, len(res.Items))
	for i, item := range res.Items {
		items[i] = domain.SolutionEvidenceSummary(item)
	}
	return items, nil
}

func (a *daemonMCPAdapter) ListEvidence(ctx context.Context, q kernel.ListEvidenceQuery) ([]domain.RenderEvidence, error) {
	resp, err := a.cli.ListEvidence(ctx, client.ListEvidenceOptions{
		SolutionRef: q.SolutionRef,
		Role:        q.Role,
		Locale:      q.Locale,
		Canonical:   q.Canonical,
		Limit:       q.Limit,
	})
	if err != nil {
		return nil, mapClientErr(err)
	}
	out := make([]domain.RenderEvidence, len(resp.Items))
	for i, dto := range resp.Items {
		out[i] = evidenceDTOToDomain(dto)
	}
	return out, nil
}

func (a *daemonMCPAdapter) ResolveTemplateDigest(ctx context.Context, solutionRef, role, locale string) (string, error) {
	key, _, qRole, qLocale, ok := app.ParseVersionedSolutionRef(solutionRef)
	if !ok {
		return "", nil
	}
	targetRole := strings.TrimSpace(role)
	if targetRole == "" {
		targetRole = qRole
	}
	if targetRole == "" {
		targetRole = "main"
	}
	targetLocale := strings.TrimSpace(locale)
	if targetLocale == "" {
		targetLocale = qLocale
	}
	if targetLocale == "" {
		targetLocale = "en"
	}

	detail, _, err := a.cli.GetSolution(ctx, key.Repo, key.Package, key.ID)
	if err != nil {
		return "", nil
	}
	for _, r := range detail.Roles {
		if r.Name != targetRole {
			continue
		}
		for _, tmpl := range r.Templates {
			if tmpl.Locale == targetLocale && strings.TrimSpace(tmpl.TemplateDigest) != "" {
				return strings.TrimSpace(tmpl.TemplateDigest), nil
			}
		}
		if r.Contract != nil && r.Contract.Locale == targetLocale && strings.TrimSpace(r.Contract.TemplateDigest) != "" {
			return strings.TrimSpace(r.Contract.TemplateDigest), nil
		}
	}
	return "", nil
}

func assetDTOToDomain(dto apitypes.AssetDTO) domain.Asset {
	var blob *domain.BlobMeta
	if dto.Blob != nil {
		blob = &domain.BlobMeta{
			SHA256: dto.Blob.SHA256,
			Size:   dto.Blob.Size,
			MIME:   dto.Blob.MIME, MediaKind: dto.Blob.MediaKind, DurationMS: dto.Blob.DurationMS,
			Width:            dto.Blob.Width,
			Height:           dto.Blob.Height,
			HasAlpha:         dto.Blob.HasAlpha,
			AlphaCoverage:    dto.Blob.AlphaCoverage,
			EdgeFringeRatio:  dto.Blob.EdgeFringeRatio,
			FakeAlphaSuspect: dto.Blob.FakeAlphaSuspect,
			Palette:          dto.Blob.Palette,
			AnalysisVersion:  dto.Blob.AnalysisVersion,
			CreatedAt:        dto.Blob.CreatedAt,
		}
	}
	var tags []domain.AssetTag
	if len(dto.Tags) > 0 {
		tags = make([]domain.AssetTag, len(dto.Tags))
		for i, t := range dto.Tags {
			tags[i] = domain.AssetTag{NS: t.NS, Value: t.Value}
		}
	}
	return domain.Asset{
		ID:          dto.ID,
		BlobSHA256:  dto.BlobSHA256,
		Blob:        blob,
		Kind:        domain.AssetKind(dto.Kind),
		Slot:        domain.AssetSlot(dto.Slot),
		ViewID:      domain.AssetViewID(dto.ViewID),
		Title:       dto.Title,
		Note:        dto.Note,
		Rights:      domain.AssetRights(dto.Rights),
		Sensitivity: domain.AssetSensitivity(dto.Sensitivity),
		QAStatus:    domain.QAStatus(dto.QAStatus),
		SourceLabel: dto.SourceLabel,
		Tags:        tags,
		Revision:    dto.Revision,
		CreatedAt:   dto.CreatedAt,
		UpdatedAt:   dto.UpdatedAt,
	}
}

func collectionDTOToDomain(dto apitypes.CollectionDTO) domain.Collection {
	items := make([]domain.CollectionItem, len(dto.Items))
	for i, it := range dto.Items {
		items[i] = domain.CollectionItem{
			CollectionID: dto.ID,
			AssetID:      it.AssetID,
			Position:     it.Position,
			BindingRole:  it.BindingRole,
			InheritJSON:  it.InheritJSON,
			ForbidJSON:   it.ForbidJSON,
		}
	}
	return domain.Collection{
		ID:           dto.ID,
		Kind:         domain.CollectionKind(dto.Kind),
		Name:         dto.Name,
		DefaultsJSON: dto.DefaultsJSON,
		Items:        items,
		Revision:     dto.Revision,
		CreatedAt:    dto.CreatedAt,
		UpdatedAt:    dto.UpdatedAt,
	}
}

func evidenceDTOToDomain(dto apitypes.RenderEvidenceDTO) domain.RenderEvidence {
	return domain.RenderEvidence{
		ID:                    dto.ID,
		OutputAssetID:         dto.OutputAssetID,
		SolutionRef:           dto.SolutionRef,
		Role:                  dto.Role,
		Locale:                dto.Locale,
		TemplateDigest:        dto.TemplateDigest,
		ContractDigest:        dto.ContractDigest,
		VariablesRedactedJSON: dto.VariablesRedactedJSON,
		VariablesDigest:       dto.VariablesDigest,
		InputAssetIDs:         dto.InputAssetIDs,
		Provider:              dto.Provider,
		Model:                 dto.Model,
		Seed:                  dto.Seed,
		RunID:                 dto.RunID,
		ResultID:              dto.ResultID,
		RegistrySessionRef:    dto.RegistrySessionRef,
		Canonical:             dto.Canonical,
		QAStatus:              domain.QAStatus(dto.QAStatus),
		FailureTags:           dto.FailureTags,
		ParentEvidenceID:      dto.ParentEvidenceID,
		StaleDigest:           dto.StaleDigest,
		CreatedAt:             dto.CreatedAt,
	}
}

// emptyReadOnlyVault allows read-only `weft mcp` to serve cleanly on a fresh
// WEFT_DATA directory before any assets have been ingested.
type emptyReadOnlyVault struct{}

var _ kernel.AssetStore = emptyReadOnlyVault{}

func (emptyReadOnlyVault) IngestAsset(context.Context, kernel.IngestAssetInput) (domain.Asset, bool, error) {
	return domain.Asset{}, false, domain.NewError(domain.ErrDaemonRequired, "vault is running in read-only mode")
}
func (emptyReadOnlyVault) GetAsset(context.Context, string) (domain.Asset, error) {
	return domain.Asset{}, domain.NewError(domain.ErrNotFound, "asset not found")
}
func (emptyReadOnlyVault) ListAssets(context.Context, kernel.ListAssetsQuery) (kernel.AssetPage, error) {
	return kernel.AssetPage{Items: []domain.Asset{}, Total: 0}, nil
}
func (emptyReadOnlyVault) UpdateAsset(context.Context, string, int64, kernel.UpdateAssetPatch) (domain.Asset, error) {
	return domain.Asset{}, domain.NewError(domain.ErrDaemonRequired, "vault is running in read-only mode")
}
func (emptyReadOnlyVault) DeleteAsset(context.Context, string, int64) error {
	return domain.NewError(domain.ErrDaemonRequired, "vault is running in read-only mode")
}
func (emptyReadOnlyVault) OpenAssetContent(context.Context, string, string) (io.ReadSeekCloser, string, int64, error) {
	return nil, "", 0, domain.NewError(domain.ErrNotFound, "asset not found")
}
func (emptyReadOnlyVault) ListCollections(context.Context, domain.CollectionKind) ([]domain.Collection, error) {
	return []domain.Collection{}, nil
}
func (emptyReadOnlyVault) GetCollection(context.Context, string) (domain.Collection, error) {
	return domain.Collection{}, domain.NewError(domain.ErrNotFound, "collection not found")
}
func (emptyReadOnlyVault) CreateCollection(context.Context, domain.Collection) (domain.Collection, error) {
	return domain.Collection{}, domain.NewError(domain.ErrDaemonRequired, "vault is running in read-only mode")
}
func (emptyReadOnlyVault) UpdateCollection(context.Context, string, int64, kernel.UpdateCollectionPatch) (domain.Collection, error) {
	return domain.Collection{}, domain.NewError(domain.ErrDaemonRequired, "vault is running in read-only mode")
}
func (emptyReadOnlyVault) DeleteCollection(context.Context, string, int64) error {
	return domain.NewError(domain.ErrDaemonRequired, "vault is running in read-only mode")
}
func (emptyReadOnlyVault) UpsertCollectionItem(context.Context, domain.CollectionItem) error {
	return domain.NewError(domain.ErrDaemonRequired, "vault is running in read-only mode")
}
func (emptyReadOnlyVault) RemoveCollectionItem(context.Context, string, string) error {
	return domain.NewError(domain.ErrDaemonRequired, "vault is running in read-only mode")
}
func (emptyReadOnlyVault) CreateLink(context.Context, domain.TemplateAssetLink) (domain.TemplateAssetLink, error) {
	return domain.TemplateAssetLink{}, domain.NewError(domain.ErrDaemonRequired, "vault is running in read-only mode")
}
func (emptyReadOnlyVault) ListLinks(context.Context, string, string, string) ([]domain.TemplateAssetLink, error) {
	return []domain.TemplateAssetLink{}, nil
}
func (emptyReadOnlyVault) DeleteLink(context.Context, string) error {
	return domain.NewError(domain.ErrDaemonRequired, "vault is running in read-only mode")
}

type emptyReadOnlyEvidence struct{}

var _ kernel.EvidenceStore = emptyReadOnlyEvidence{}

func (emptyReadOnlyEvidence) RecordEvidence(context.Context, domain.RenderEvidence, bool) (domain.RenderEvidence, error) {
	return domain.RenderEvidence{}, domain.NewError(domain.ErrDaemonRequired, "evidence store is running in read-only mode")
}
func (emptyReadOnlyEvidence) GetEvidence(context.Context, string) (domain.RenderEvidence, error) {
	return domain.RenderEvidence{}, domain.NewError(domain.ErrNotFound, "render evidence not found")
}
func (emptyReadOnlyEvidence) SummarizeEvidence(context.Context, string) ([]domain.SolutionEvidenceSummary, error) {
	return []domain.SolutionEvidenceSummary{}, nil
}
func (emptyReadOnlyEvidence) ListEvidence(context.Context, kernel.ListEvidenceQuery) ([]domain.RenderEvidence, error) {
	return []domain.RenderEvidence{}, nil
}
