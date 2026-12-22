package main

import (
	"context"
	"encoding/binary"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/app"
	"github.com/yeisme/weft/internal/daemon"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/pkg/apitypes"
)

const (
	nativeHostName          = "com.yeisme.weft"
	maxNativeHostFrameBytes = 1 << 20 // 1 MiB strict frame cap
)

var (
	strictChromeExtIDRe = regexp.MustCompile(`^[a-p]{32}$`)
	nativeHostHomeDirFn = os.UserHomeDir
)

type nativeHostRequest struct {
	Action string `json:"action"`
	Client string `json:"client,omitempty"`
}

type nativeHostResponse struct {
	OK       bool   `json:"ok"`
	Running  bool   `json:"running"`
	Endpoint string `json:"endpoint,omitempty"`
	API      int    `json:"api"`
	Version  string `json:"version"`
	Error    string `json:"error,omitempty"`
}

type nativeHostManifest struct {
	Name           string   `json:"name"`
	Description    string   `json:"description"`
	Path           string   `json:"path"`
	Type           string   `json:"type"`
	AllowedOrigins []string `json:"allowed_origins"`
}

func runClipperCLI(ctx context.Context, args []string, stdin io.Reader, stdout, stderr io.Writer) int {
	if len(args) == 0 || args[0] == "-h" || args[0] == "--help" {
		return usageErr(stderr, "weft clipper <pair|install-host|native-host|clients|revoke> [flags]")
	}
	sub := args[0]
	fs := flag.NewFlagSet("clipper", flag.ContinueOnError)
	fs.SetOutput(stderr)
	name := fs.String("name", "Weft Clipper CLI", "companion client display name")
	kind := fs.String("kind", "clipper", "companion client kind (clipper|raycast|shortcuts|custom)")
	scopesCSV := fs.String("scopes", "capture,read,tag", "requested companion scopes")
	extID := fs.String("extension-id", "", "32-char lowercase [a-p] Chrome extension ID")
	browser := fs.String("browser", "chrome", "target browser (chrome|arc|brave|edge|all)")
	binaryPath := fs.String("binary", "", "path to weft binary (defaults to current executable)")
	timeout := fs.Duration("timeout", 120*time.Second, "pairing wait timeout")
	pollInterval := fs.Duration("poll-interval", 1500*time.Millisecond, "pairing poll interval")
	includeRevoked := fs.Bool("include-revoked", false, "include revoked companion clients")
	dryRun := fs.Bool("dry-run", false, "print native messaging manifests without writing files")
	noDaemon := fs.Bool("no-daemon", false, "bypass running daemon")
	jsonOut := fs.Bool("json", false, "output JSON")
	if err := fs.Parse(reorderFlags(args[1:], map[string]bool{
		"name": true, "kind": true, "scopes": true, "extension-id": true,
		"browser": true, "binary": true, "timeout": true, "poll-interval": true,
	})); err != nil {
		return flagExit(err)
	}

	switch sub {
	case "native-host":
		paths, err := app.ResolvePaths("")
		if err != nil {
			return failErr(stderr, err)
		}
		if err := serveNativeMessagingHost(ctx, paths.DataDir, stdin, stdout); err != nil {
			return failErr(stderr, err)
		}
		return 0

	case "install-host":
		id := strings.TrimSpace(*extID)
		if id == "" && fs.NArg() > 0 {
			id = strings.TrimSpace(fs.Arg(0))
		}
		res, err := installNativeHostManifests(id, *browser, *binaryPath, *dryRun)
		if err != nil {
			return failErr(stderr, err)
		}
		if *jsonOut {
			return writeJSON(stdout, stderr, res)
		}
		action := "installed"
		if *dryRun {
			action = "planned (dry-run)"
		}
		fmt.Fprintf(stdout, "%s Native Messaging host %s for %s\n", action, nativeHostName, strings.Join(res.Browsers, ", "))
		for _, p := range res.ManifestPaths {
			fmt.Fprintf(stdout, "  %s\n", p)
		}
		return 0

	case "pair":
		cli := tryLeader(ctx, false)
		if cli == nil {
			return failErr(stderr, domain.NewError(domain.ErrDaemonRequired, "weft daemon is not running; start with `weft up` first"))
		}
		defer cli.CloseIdleConnections()
		ch, err := cli.StartCompanionPairing(ctx, apitypes.CreatePairingChallengeRequest{
			Name:   strings.TrimSpace(*name),
			Kind:   strings.TrimSpace(*kind),
			Scopes: splitCSV(*scopesCSV),
		})
		if err != nil {
			return failErr(stderr, err)
		}
		if !*jsonOut {
			fmt.Fprintf(stdout, "Pairing code: %s (challenge=%s)\nApprove this request in Weft Studio...\n", ch.Code, ch.ChallengeID)
		}
		deadline := time.Now().Add(*timeout)
		interval := *pollInterval
		if interval <= 0 {
			interval = 1500 * time.Millisecond
		}
		for {
			if time.Now().After(deadline) {
				return failErr(stderr, domain.NewError(domain.ErrInvalidArgument, "pairing timed out waiting for Studio approval"))
			}
			select {
			case <-ctx.Done():
				return failErr(stderr, ctx.Err())
			case <-time.After(interval):
			}
			polled, pErr := cli.PollCompanionPairing(ctx, ch.ChallengeID)
			if pErr != nil {
				return failErr(stderr, pErr)
			}
			switch polled.Status {
			case "approved":
				if polled.Token != "" {
					return printAny(stdout, stderr, *jsonOut, polled, fmt.Sprintf("paired client=%s token=%s\n", polled.ClientID, polled.Token))
				}
			case "denied":
				return failErr(stderr, domain.NewError(domain.ErrForbiddenOrigin, "pairing request was denied in Studio"))
			case "expired":
				return failErr(stderr, domain.NewError(domain.ErrInvalidArgument, "pairing challenge expired"))
			case "claimed":
				return failErr(stderr, domain.NewError(domain.ErrRevisionConflict, "pairing token was already claimed"))
			}
		}

	case "clients", "ls":
		var resp apitypes.ListCompanionClientsResponse
		if cli := tryLeader(ctx, *noDaemon); cli != nil {
			defer cli.CloseIdleConnections()
			r, err := cli.ListCompanionClients(ctx, *includeRevoked)
			if err != nil {
				return failErr(stderr, err)
			}
			resp = r
		} else {
			b, err := app.OpenLocal(ctx, "", true)
			if err != nil {
				return failErr(stderr, err)
			}
			defer b.Close()
			list, err := b.Vault.Store().ListCompanionClients(ctx, *includeRevoked)
			if err != nil {
				return failErr(stderr, err)
			}
			items := make([]apitypes.CompanionClientDTO, len(list))
			for i, c := range list {
				scopes := make([]string, len(c.Scopes))
				for j, s := range c.Scopes {
					scopes[j] = string(s)
				}
				items[i] = apitypes.CompanionClientDTO{
					ID:            c.ID,
					Name:          c.Name,
					Kind:          string(c.Kind),
					AllowedOrigin: c.AllowedOrigin,
					Scopes:        scopes,
					CreatedAt:     c.CreatedAt,
					LastUsedAt:    c.LastUsedAt,
					RevokedAt:     c.RevokedAt,
				}
			}
			resp = apitypes.ListCompanionClientsResponse{Items: items}
		}
		if *jsonOut {
			return writeJSON(stdout, stderr, resp)
		}
		for _, c := range resp.Items {
			status := "active"
			if c.RevokedAt != nil {
				status = "revoked"
			}
			fmt.Fprintf(stdout, "%-28s %-10s %-8s scopes=%-18s %s\n", c.ID, c.Kind, status, strings.Join(c.Scopes, ","), c.Name)
		}
		fmt.Fprintf(stdout, "\nTotal: %d\n", len(resp.Items))
		return 0

	case "revoke":
		if fs.NArg() == 0 {
			return usageErr(stderr, "weft clipper revoke <client_id> [--no-daemon] [--json]")
		}
		clientID := strings.TrimSpace(fs.Arg(0))
		if cli := tryLeader(ctx, *noDaemon); cli != nil {
			defer cli.CloseIdleConnections()
			if err := cli.RevokeCompanionClient(ctx, clientID); err != nil {
				return failErr(stderr, err)
			}
		} else {
			b, err := app.OpenLocal(ctx, "", false)
			if err != nil {
				return failErr(stderr, err)
			}
			defer b.Close()
			if err := b.Vault.Store().RevokeCompanionClient(ctx, clientID); err != nil {
				return failErr(stderr, err)
			}
		}
		return printAny(stdout, stderr, *jsonOut, map[string]any{"revoked": true, "id": clientID}, fmt.Sprintf("revoked companion client %s\n", clientID))

	default:
		return usageErr(stderr, "weft clipper <pair|install-host|native-host|clients|revoke> [flags]")
	}
}

// serveNativeMessagingHost implements the standard Chrome/Chromium 4-byte LE
// length-prefixed stdio Native Messaging protocol with a strict 1 MiB frame cap.
// It NEVER returns master API tokens or filesystem secret paths.
func serveNativeMessagingHost(ctx context.Context, dataDir string, r io.Reader, w io.Writer) error {
	for {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		var frameLen uint32
		if err := binary.Read(r, binary.LittleEndian, &frameLen); err != nil {
			if errors.Is(err, io.EOF) || errors.Is(err, io.ErrUnexpectedEOF) {
				return nil
			}
			return err
		}
		if frameLen == 0 || frameLen > maxNativeHostFrameBytes {
			return domain.NewError(domain.ErrPayloadTooLarge, fmt.Sprintf("native messaging frame size %d exceeds allowed bounds (1..%d)", frameLen, maxNativeHostFrameBytes))
		}
		buf := make([]byte, frameLen)
		if _, err := io.ReadFull(r, buf); err != nil {
			return err
		}
		var req nativeHostRequest
		if err := json.Unmarshal(buf, &req); err != nil {
			resp := nativeHostResponse{OK: false, API: apitypes.APIVersion, Version: app.Version, Error: "invalid_json"}
			if wErr := writeNativeFrame(w, resp); wErr != nil {
				return wErr
			}
			continue
		}
		resp := handleNativeHostRequest(ctx, dataDir, req)
		if err := writeNativeFrame(w, resp); err != nil {
			return err
		}
	}
}

func handleNativeHostRequest(ctx context.Context, dataDir string, req nativeHostRequest) nativeHostResponse {
	action := strings.ToLower(strings.TrimSpace(req.Action))
	switch action {
	case "", "discover", "ping":
		paths, err := app.ResolvePaths(dataDir)
		if err != nil {
			return nativeHostResponse{OK: false, API: apitypes.APIVersion, Version: app.Version, Error: "paths_unavailable"}
		}
		disc, err := daemon.ReadDiscovery(paths.DiscoveryPath)
		if err != nil {
			return nativeHostResponse{OK: false, Running: false, API: apitypes.APIVersion, Version: app.Version, Error: "daemon_offline"}
		}
		ver := strings.TrimSpace(disc.Version)
		if ver == "" {
			ver = app.Version
		}
		apiVer := disc.API
		if apiVer <= 0 {
			apiVer = apitypes.APIVersion
		}
		ep := strings.TrimSpace(disc.Endpoint)
		// Never expose UDS filesystem paths as an HTTP endpoint; only return loopback HTTP(S) origins.
		if !strings.HasPrefix(ep, "http://") && !strings.HasPrefix(ep, "https://") {
			return nativeHostResponse{OK: false, Running: true, API: apiVer, Version: ver, Error: "daemon_uds_only"}
		}
		if cli, _, ok := app.ConnectLeader(ctx, dataDir); ok {
			cli.CloseIdleConnections()
			return nativeHostResponse{
				OK:       true,
				Running:  true,
				Endpoint: strings.TrimRight(ep, "/"),
				API:      apiVer,
				Version:  ver,
			}
		}
		return nativeHostResponse{OK: false, Running: false, API: apiVer, Version: ver, Error: "daemon_unreachable"}
	default:
		return nativeHostResponse{OK: false, API: apitypes.APIVersion, Version: app.Version, Error: "unsupported_action"}
	}
}

func writeNativeFrame(w io.Writer, payload any) error {
	raw, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	if len(raw) > maxNativeHostFrameBytes {
		return domain.NewError(domain.ErrPayloadTooLarge, "native messaging response exceeds 1 MiB cap")
	}
	if err := binary.Write(w, binary.LittleEndian, uint32(len(raw))); err != nil {
		return err
	}
	_, err = w.Write(raw)
	return err
}

type nativeHostInstallResult struct {
	HostName      string             `json:"host_name"`
	ExtensionID   string             `json:"extension_id"`
	Browsers      []string           `json:"browsers"`
	WrapperPath   string             `json:"wrapper_path"`
	ManifestPaths []string           `json:"manifest_paths"`
	DryRun        bool               `json:"dry_run"`
	Manifest      nativeHostManifest `json:"manifest"`
}

func validateChromeExtensionID(raw string) (string, error) {
	id := strings.TrimSpace(raw)
	if id == "" || id == "*" || !strictChromeExtIDRe.MatchString(id) {
		return "", domain.NewError(domain.ErrInvalidArgument, "valid 32-character lowercase [a-p] --extension-id is required (wildcards are forbidden)")
	}
	return id, nil
}

func resolveNativeHostTargets(browser, goos, home string) ([]string, []string, error) {
	b := strings.ToLower(strings.TrimSpace(browser))
	if b == "" {
		b = "chrome"
	}
	var browsers []string
	switch b {
	case "chrome", "arc", "brave", "edge":
		browsers = []string{b}
	case "all":
		browsers = []string{"chrome", "arc", "brave", "edge"}
	default:
		return nil, nil, domain.NewError(domain.ErrInvalidArgument, "unsupported --browser (expected chrome|arc|brave|edge|all)")
	}

	paths := make([]string, 0, len(browsers))
	selected := make([]string, 0, len(browsers))
	for _, name := range browsers {
		var dir string
		switch goos {
		case "darwin":
			appSupport := filepath.Join(home, "Library", "Application Support")
			switch name {
			case "chrome":
				dir = filepath.Join(appSupport, "Google", "Chrome", "NativeMessagingHosts")
			case "arc":
				dir = filepath.Join(appSupport, "Arc", "User Data", "NativeMessagingHosts")
			case "brave":
				dir = filepath.Join(appSupport, "BraveSoftware", "Brave-Browser", "NativeMessagingHosts")
			case "edge":
				dir = filepath.Join(appSupport, "Microsoft Edge", "NativeMessagingHosts")
			}
		case "linux":
			cfgDir := filepath.Join(home, ".config")
			switch name {
			case "chrome":
				dir = filepath.Join(cfgDir, "google-chrome", "NativeMessagingHosts")
			case "brave":
				dir = filepath.Join(cfgDir, "BraveSoftware", "Brave-Browser", "NativeMessagingHosts")
			case "edge":
				dir = filepath.Join(cfgDir, "microsoft-edge", "NativeMessagingHosts")
			case "arc":
				continue
			}
		default:
			dir = filepath.Join(home, ".weft", "native-messaging", name)
		}
		if dir != "" {
			selected = append(selected, name)
			paths = append(paths, filepath.Join(dir, nativeHostName+".json"))
		}
	}
	if len(paths) == 0 {
		return nil, nil, domain.NewError(domain.ErrInvalidArgument, fmt.Sprintf("browser %q has no NativeMessagingHosts target on %s", browser, goos))
	}
	return selected, paths, nil
}

func installNativeHostManifests(rawExtID, browser, binaryOverride string, dryRun bool) (nativeHostInstallResult, error) {
	extID, err := validateChromeExtensionID(rawExtID)
	if err != nil {
		return nativeHostInstallResult{}, err
	}
	home, err := nativeHostHomeDirFn()
	if err != nil || strings.TrimSpace(home) == "" {
		return nativeHostInstallResult{}, domain.NewError(domain.ErrInternal, "cannot resolve user home directory")
	}
	paths, err := app.ResolvePaths("")
	if err != nil {
		return nativeHostInstallResult{}, err
	}
	binPath := strings.TrimSpace(binaryOverride)
	if binPath == "" {
		exe, exeErr := os.Executable()
		if exeErr != nil {
			return nativeHostInstallResult{}, exeErr
		}
		binPath = exe
	}
	if absBin, aErr := filepath.Abs(binPath); aErr == nil {
		binPath = absBin
	}

	browsers, manifestPaths, err := resolveNativeHostTargets(browser, runtime.GOOS, home)
	if err != nil {
		return nativeHostInstallResult{}, err
	}

	wrapperName := "weft-native-host.sh"
	if runtime.GOOS == "windows" {
		wrapperName = "weft-native-host.cmd"
	}
	wrapperPath := filepath.Join(paths.DataDir, "bin", wrapperName)

	manifest := nativeHostManifest{
		Name:           nativeHostName,
		Description:    "Weft Companion Native Messaging Host",
		Path:           wrapperPath,
		Type:           "stdio",
		AllowedOrigins: []string{"chrome-extension://" + extID + "/"},
	}
	res := nativeHostInstallResult{
		HostName:      nativeHostName,
		ExtensionID:   extID,
		Browsers:      browsers,
		WrapperPath:   wrapperPath,
		ManifestPaths: manifestPaths,
		DryRun:        dryRun,
		Manifest:      manifest,
	}
	if dryRun {
		return res, nil
	}

	if err := os.MkdirAll(filepath.Dir(wrapperPath), 0o700); err != nil {
		return nativeHostInstallResult{}, err
	}
	var wrapperBody string
	if runtime.GOOS == "windows" {
		wrapperBody = fmt.Sprintf("@echo off\r\n\"%s\" clipper native-host %%*\r\n", strings.ReplaceAll(binPath, "\"", ""))
	} else {
		quoted := "'" + strings.ReplaceAll(binPath, "'", "'\\''") + "'"
		wrapperBody = fmt.Sprintf("#!/bin/sh\nexec %s clipper native-host\n", quoted)
	}
	if err := os.WriteFile(wrapperPath, []byte(wrapperBody), 0o755); err != nil {
		return nativeHostInstallResult{}, err
	}

	rawManifest, err := json.MarshalIndent(manifest, "", "  ")
	if err != nil {
		return nativeHostInstallResult{}, err
	}
	rawManifest = append(rawManifest, '\n')
	for _, mp := range manifestPaths {
		if err := os.MkdirAll(filepath.Dir(mp), 0o755); err != nil {
			return nativeHostInstallResult{}, err
		}
		if err := os.WriteFile(mp, rawManifest, 0o644); err != nil {
			return nativeHostInstallResult{}, err
		}
	}
	return res, nil
}
