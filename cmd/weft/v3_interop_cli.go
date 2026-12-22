package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/yeisme/weft/internal/app"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/mcpserver"
	"github.com/yeisme/weft/internal/plugins"
	"github.com/yeisme/weft/internal/prototype"
)

func runConnectCLI(args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 || args[0] == "-h" || args[0] == "--help" {
		fmt.Fprintln(stdout, "Usage:")
		fmt.Fprintln(stdout, "  weft connect list [--json]")
		fmt.Fprintln(stdout, "  weft connect host-check [--host <name>] [--endpoint <url>] [--json]")
		fmt.Fprintln(stdout, "  weft connect <host> [--install] [--print-form] [--http] [--allow-write] [--toolset core|creator|full] [--dry-run] [--config <path>] [--endpoint <url>] [--json]")
		return 0
	}

	switch args[0] {
	case "list":
		fs := flag.NewFlagSet("connect list", flag.ContinueOnError)
		fs.SetOutput(stderr)
		jsonOut := fs.Bool("json", false, "")
		if err := fs.Parse(args[1:]); err != nil {
			return flagExit(err)
		}
		hosts := mcpserver.SupportedConnectHosts()
		if *jsonOut {
			return writeJSON(stdout, stderr, map[string]any{"hosts": hosts, "total": len(hosts)})
		}
		for _, h := range hosts {
			fmt.Fprintf(stdout, "%-12s %-10s %-6s ui=%-8s %s\n", h.ID, h.Category, h.Format, h.UISupport, h.ConfigPathHint)
		}
		return 0

	case "host-check":
		fs := flag.NewFlagSet("connect host-check", flag.ContinueOnError)
		fs.SetOutput(stderr)
		hostName := fs.String("host", "", "")
		endpoint := fs.String("endpoint", "", "")
		jsonOut := fs.Bool("json", false, "")
		if err := fs.Parse(reorderFlags(args[1:], map[string]bool{"host": true, "endpoint": true})); err != nil {
			return flagExit(err)
		}
		if strings.TrimSpace(*hostName) != "" {
			chk := mcpserver.CheckHostConnect(*hostName, *endpoint)
			if *jsonOut {
				return writeJSON(stdout, stderr, chk)
			}
			fmt.Fprintf(stdout, "%s: connected=%v status=%s ui=%s protocol=%s — %s\n", chk.Host, chk.Connected, chk.Status, chk.UISupport, chk.Protocol, chk.Hint)
			if !chk.Connected {
				return 1
			}
			return 0
		}
		hosts := mcpserver.SupportedConnectHosts()
		checks := make([]mcpserver.HostCheck, 0, len(hosts))
		for _, h := range hosts {
			checks = append(checks, mcpserver.CheckHostConnect(h.ID, *endpoint))
		}
		if *jsonOut {
			return writeJSON(stdout, stderr, map[string]any{"items": checks, "total": len(checks)})
		}
		for _, chk := range checks {
			fmt.Fprintf(stdout, "%-12s connected=%-5v status=%-21s ui=%-8s %s\n", chk.Host, chk.Connected, chk.Status, chk.UISupport, chk.Hint)
		}
		return 0
	}

	host := args[0]
	fs := flag.NewFlagSet("connect", flag.ContinueOnError)
	fs.SetOutput(stderr)
	install := fs.Bool("install", false, "")
	printForm := fs.Bool("print-form", false, "")
	httpMode := fs.Bool("http", false, "")
	allowWrite := fs.Bool("allow-write", false, "")
	toolset := fs.String("toolset", "full", "")
	dryRun := fs.Bool("dry-run", false, "")
	cfgPath := fs.String("config", "", "")
	endpoint := fs.String("endpoint", "", "")
	jsonOut := fs.Bool("json", false, "")
	if err := fs.Parse(reorderFlags(args[1:], map[string]bool{"toolset": true, "config": true, "endpoint": true})); err != nil {
		return flagExit(err)
	}
	opts := mcpserver.ConnectOptions{
		Host:       host,
		ConfigPath: *cfgPath,
		Endpoint:   *endpoint,
		HTTPMode:   *httpMode,
		AllowWrite: *allowWrite,
		Toolset:    *toolset,
	}

	if *install && !*dryRun {
		res, err := mcpserver.ApplyConnect(opts)
		if err != nil {
			return failErr(stderr, err)
		}
		if *jsonOut {
			return writeJSON(stdout, stderr, res)
		}
		if res.ManualRequired {
			fmt.Fprint(stdout, res.Plan.Preview)
			return 0
		}
		fmt.Fprintf(stdout, "Connected %s (%s)\n", res.Plan.Host, res.Plan.ConfigPathHint)
		if res.BackedUp {
			fmt.Fprintln(stdout, "Previous config backed up with timestamped .bak-* suffix.")
		}
		return 0
	}

	plan, err := mcpserver.PlanConnect(opts)
	if err != nil {
		return failErr(stderr, err)
	}
	if *jsonOut {
		return writeJSON(stdout, stderr, plan)
	}
	if *printForm && len(plan.PrintFormFields) > 0 {
		for _, f := range plan.PrintFormFields {
			fmt.Fprintf(stdout, "%s: %s\n", f.Label, f.Value)
		}
		return 0
	}
	fmt.Fprint(stdout, plan.Preview)
	return 0
}

func runPluginCLI(args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 || args[0] == "-h" || args[0] == "--help" {
		fmt.Fprintln(stdout, "Usage: weft plugin <ls|reload|enable <id>|disable <id>|doctor> [--json]")
		return 0
	}
	sub := args[0]
	fs := flag.NewFlagSet("plugin "+sub, flag.ContinueOnError)
	fs.SetOutput(stderr)
	jsonOut := fs.Bool("json", false, "")
	if err := fs.Parse(reorderFlags(args[1:], nil)); err != nil {
		return flagExit(err)
	}
	paths, err := app.ResolvePaths("")
	if err != nil {
		return failErr(stderr, err)
	}
	mgr := plugins.NewManager(paths.DataDir)

	switch sub {
	case "ls", "list":
		plugs, err := mgr.ListPlugins()
		if err != nil {
			return failErr(stderr, err)
		}
		packs, _ := mgr.Packs().ListPacks()
		guides, _ := mgr.Packs().LoadStyleGuides()
		payload := map[string]any{
			"plugins":      mcpserver.SanitizeValue(plugs),
			"packs":        mcpserver.SanitizeValue(packs),
			"style_guides": mcpserver.SanitizeValue(guides),
		}
		if *jsonOut {
			return writeJSON(stdout, stderr, payload)
		}
		fmt.Fprintf(stdout, "Plugins: %d | Packs: %d | Style Guides: %d\n", len(plugs), len(packs), len(guides))
		for _, p := range plugs {
			fmt.Fprintf(stdout, "  %-24s enabled=%-5v runtime=%s\n", p.ID, p.Enabled, p.Runtime)
		}
		return 0

	case "reload":
		plugs, err := mgr.ListPlugins()
		if err != nil {
			return failErr(stderr, err)
		}
		packs, _ := mgr.Packs().ListPacks()
		payload := map[string]any{
			"reloaded": true,
			"plugins":  mcpserver.SanitizeValue(plugs),
			"packs":    mcpserver.SanitizeValue(packs),
		}
		if *jsonOut {
			return writeJSON(stdout, stderr, payload)
		}
		fmt.Fprintf(stdout, "Reloaded %d plugins and %d packs.\n", len(plugs), len(packs))
		return 0

	case "enable", "disable":
		if fs.NArg() == 0 {
			return usageErr(stderr, fmt.Sprintf("weft plugin %s <id> [--json]", sub))
		}
		id := fs.Arg(0)
		updated, err := mgr.SetEnabled(id, sub == "enable")
		if err != nil {
			return failErr(stderr, err)
		}
		if *jsonOut {
			return writeJSON(stdout, stderr, map[string]any{"plugin": mcpserver.SanitizeValue(updated)})
		}
		fmt.Fprintf(stdout, "Plugin %s enabled=%v\n", updated.ID, updated.Enabled)
		return 0

	case "doctor":
		plugs, pErr := mgr.ListPlugins()
		packs, pkErr := mgr.Packs().ListPacks()
		guides, gErr := mgr.Packs().LoadStyleGuides()
		templates, _ := mgr.Packs().LoadTemplates()
		tokenSets, _ := mgr.Packs().LoadTokenSets()
		ok := pErr == nil && pkErr == nil && gErr == nil
		report := map[string]any{
			"ok":           ok,
			"plugins":      len(plugs),
			"packs":        len(packs),
			"style_guides": len(guides),
			"templates":    len(templates),
			"token_sets":   len(tokenSets),
		}
		if *jsonOut {
			return writeJSON(stdout, stderr, report)
		}
		fmt.Fprintf(stdout, "plugin doctor: ok=%v plugins=%d packs=%d style_guides=%d templates=%d token_sets=%d\n",
			ok, len(plugs), len(packs), len(guides), len(templates), len(tokenSets))
		if !ok {
			return 1
		}
		return 0

	default:
		return usageErr(stderr, "weft plugin <ls|reload|enable <id>|disable <id>|doctor> [--json]")
	}
}

func runSkillPackCLI(args []string, stdout, stderr io.Writer) int {
	fs := flag.NewFlagSet("skill pack", flag.ContinueOnError)
	fs.SetOutput(stderr)
	slug := fs.String("slug", "", "")
	hostTarget := fs.String("host", "aaif", "")
	outPath := fs.String("out", "", "")
	dirFlag := fs.String("dir", "", "")
	flat := fs.Bool("flat", false, "")
	jsonOut := fs.Bool("json", false, "")
	if err := fs.Parse(reorderFlags(args, map[string]bool{"slug": true, "host": true, "out": true, "dir": true})); err != nil {
		return flagExit(err)
	}
	if strings.TrimSpace(*slug) == "" || strings.TrimSpace(*outPath) == "" {
		return usageErr(stderr, "weft skill pack --slug <slug> --host <doubao|workbuddy|aaif> --out <file.zip> [--dir <dir>] [--flat] [--json]")
	}
	skillDir := strings.TrimSpace(*dirFlag)
	if skillDir == "" {
		if paths, err := app.ResolvePaths(""); err == nil {
			cand := filepath.Join(paths.DataDir, "skills", *slug)
			if st, statErr := os.Stat(cand); statErr == nil && st.IsDir() {
				skillDir = cand
			}
		}
		if skillDir == "" {
			if st, statErr := os.Stat(*slug); statErr == nil && st.IsDir() {
				skillDir = *slug
			} else {
				skillDir = "."
			}
		}
	}
	res, err := mcpserver.PackSkillZipWithOptions(skillDir, *slug, *hostTarget, *outPath, mcpserver.SkillZipOptions{Flat: *flat})
	if err != nil {
		return failErr(stderr, err)
	}
	if *jsonOut {
		return writeJSON(stdout, stderr, res)
	}
	fmt.Fprintf(stdout, "Packed skill %s (%s, flat=%v): %d files, %d bytes, sha256=%s\n", res.Slug, res.HostTarget, res.Flat, len(res.Files), res.Bytes, res.SHA256)
	return 0
}

func runDesignV3CLI(ctx context.Context, args []string, stdin io.Reader, stdout, stderr io.Writer) int {
	sub := args[0]
	fs := flag.NewFlagSet("design "+sub, flag.ContinueOnError)
	fs.SetOutput(stderr)
	nameFlag := fs.String("name", "", "")
	urlFlag := fs.String("url", "", "")
	htmlFileFlag := fs.String("html-file", "", "")
	jsonOut := fs.Bool("json", false, "")
	if err := fs.Parse(reorderFlags(args[1:], map[string]bool{"name": true, "url": true, "html-file": true})); err != nil {
		return flagExit(err)
	}

	switch sub {
	case "export-dtcg":
		if fs.NArg() == 0 {
			return usageErr(stderr, "weft design export-dtcg <id> [--json]")
		}
		b, err := app.OpenLocal(ctx, "", true)
		if err != nil {
			return failErr(stderr, err)
		}
		defer b.Close()
		ds, err := b.Vault.Store().GetDesignSystem(ctx, fs.Arg(0))
		if err != nil {
			return failErr(stderr, err)
		}
		snap := prototype.ExportDTCG(ds)
		return writeJSON(stdout, stderr, snap)

	case "import-dtcg":
		if fs.NArg() == 0 {
			return usageErr(stderr, "weft design import-dtcg <file> [--name <name>] [--json]")
		}
		var (
			raw []byte
			err error
		)
		if fs.Arg(0) == "-" {
			raw, err = io.ReadAll(io.LimitReader(stdin, 4<<20))
		} else {
			raw, err = os.ReadFile(fs.Arg(0))
		}
		if err != nil {
			return failErr(stderr, err)
		}
		ds, _, err := prototype.ImportDTCG(raw, strings.TrimSpace(*nameFlag))
		if err != nil {
			return failErr(stderr, err)
		}
		b, err := app.OpenLocal(ctx, "", false)
		if err != nil {
			return failErr(stderr, err)
		}
		defer b.Close()
		created, err := b.Vault.Store().CreateDesignSystem(ctx, ds)
		if err != nil {
			return failErr(stderr, err)
		}
		snap := prototype.ExportDTCG(created)
		if *jsonOut {
			return writeJSON(stdout, stderr, map[string]any{"design_system": created, "snapshot": snap})
		}
		fmt.Fprintf(stdout, "Imported DTCG design system %s (%s) sha256=%s\n", created.ID, created.Name, snap.SHA256)
		return 0

	case "brand-extract":
		var (
			ds   domain.DesignSystem
			snap domain.DesignTokenSnapshot
			err  error
		)
		if strings.TrimSpace(*htmlFileFlag) != "" {
			rawHTML, rErr := os.ReadFile(*htmlFileFlag)
			if rErr != nil {
				return failErr(stderr, rErr)
			}
			ds, snap = prototype.ExtractBrandKitFromHTML(rawHTML, strings.TrimSpace(*urlFlag), strings.TrimSpace(*nameFlag))
		} else if strings.TrimSpace(*urlFlag) != "" {
			ds, snap, err = prototype.ExtractBrandKitFromURL(ctx, strings.TrimSpace(*urlFlag), strings.TrimSpace(*nameFlag))
			if err != nil {
				return failErr(stderr, err)
			}
		} else {
			return usageErr(stderr, "weft design brand-extract --url <url> [--name <name>] [--json]")
		}
		b, err := app.OpenLocal(ctx, "", false)
		if err != nil {
			return failErr(stderr, err)
		}
		defer b.Close()
		created, err := b.Vault.Store().CreateDesignSystem(ctx, ds)
		if err != nil {
			return failErr(stderr, err)
		}
		snap = prototype.ExportDTCG(created)
		if *jsonOut {
			return writeJSON(stdout, stderr, map[string]any{"design_system": created, "snapshot": snap})
		}
		fmt.Fprintf(stdout, "Extracted BrandKit %s (%s) sha256=%s\n", created.ID, created.Name, snap.SHA256)
		return 0

	default:
		return usageErr(stderr, "weft design <export-dtcg <id>|import-dtcg <file>|brand-extract --url <url>> [--name <name>] [--json]")
	}
}

func runProtoLintCLI(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	fs := flag.NewFlagSet("proto lint", flag.ContinueOnError)
	fs.SetOutput(stderr)
	screenFlag := fs.String("screen", "", "")
	jsonOut := fs.Bool("json", false, "")
	if err := fs.Parse(reorderFlags(args, map[string]bool{"screen": true})); err != nil {
		return flagExit(err)
	}
	if fs.NArg() == 0 {
		return usageErr(stderr, "weft proto lint <proto-id> [--screen <sid>] [--json]")
	}
	protoID := fs.Arg(0)
	b, err := app.OpenLocal(ctx, "", true)
	if err != nil {
		return failErr(stderr, err)
	}
	defer b.Close()
	st := b.Vault.Store()
	p, err := st.GetPrototype(ctx, protoID)
	if err != nil {
		return failErr(stderr, err)
	}
	var sc domain.PrototypeScreen
	targetSID := strings.TrimSpace(*screenFlag)
	if targetSID == "" {
		targetSID = p.EntryScreenID
	}
	if targetSID != "" {
		sc, err = st.GetPrototypeScreen(ctx, targetSID)
		if err != nil {
			return failErr(stderr, err)
		}
	} else if len(p.Screens) > 0 {
		sc = p.Screens[0]
	} else {
		return failErr(stderr, domain.NewError(domain.ErrNotFound, "prototype has no screens to lint"))
	}

	rawHTML := sc.HTML
	if sc.HTMLBlobSHA256 != "" && b.Vault.CAS() != nil {
		if objPath, pErr := b.Vault.CAS().ObjectPath(sc.HTMLBlobSHA256); pErr == nil {
			if blobBytes, rErr := os.ReadFile(objPath); rErr == nil && len(blobBytes) > 0 {
				rawHTML = string(blobBytes)
			}
		}
	}
	var dsPtr *domain.DesignSystem
	if strings.TrimSpace(p.DesignSystemID) != "" {
		if ds, dErr := st.GetDesignSystem(ctx, p.DesignSystemID); dErr == nil {
			dsPtr = &ds
		}
	}
	report := prototype.LintPrototypeScreen(p, sc, rawHTML, nil, dsPtr)
	if *jsonOut {
		return writeJSON(stdout, stderr, report)
	}
	fmt.Fprintf(stdout, "Lint %s/%s: passed=%v score=%.1f issues=%d\n", p.ID, sc.ID, report.Passed, report.CompositeScore, len(report.Issues))
	for _, iss := range report.Issues {
		fmt.Fprintf(stdout, "  [%s] %s (%s): %s\n", iss.Severity, iss.RuleID, iss.Locator, iss.Message)
	}
	return 0
}

func runCallCLI(ctx context.Context, args []string, stdin io.Reader, stdout, stderr io.Writer) int {
	fs := flag.NewFlagSet("call", flag.ContinueOnError)
	fs.SetOutput(stderr)
	allowWrite := fs.Bool("allow-write", false, "")
	jsonOut := fs.Bool("json", false, "")
	rawArgsFlag := fs.String("args", "", "")
	if err := fs.Parse(reorderFlags(args, map[string]bool{"args": true})); err != nil {
		return flagExit(err)
	}
	if fs.NArg() == 0 {
		return usageErr(stderr, "weft call <mcp_tool> [key=value ...] [--allow-write] [--json]")
	}
	toolName := strings.TrimSpace(fs.Arg(0))
	argMap := map[string]any{}
	if strings.TrimSpace(*rawArgsFlag) != "" {
		if err := json.Unmarshal([]byte(*rawArgsFlag), &argMap); err != nil {
			return usageErr(stderr, "invalid --args JSON: "+err.Error())
		}
	}
	var stdinConsumed bool
	var stdinBytes []byte
	for _, kv := range fs.Args()[1:] {
		k, v, ok := strings.Cut(kv, "=")
		if !ok || strings.TrimSpace(k) == "" {
			return usageErr(stderr, "arguments must be key=value pairs: "+kv)
		}
		k = strings.TrimSpace(k)
		var val any
		switch {
		case v == "-":
			if !stdinConsumed {
				var err error
				stdinBytes, err = io.ReadAll(io.LimitReader(stdin, 4<<20))
				if err != nil {
					return failErr(stderr, err)
				}
				stdinConsumed = true
			}
			val = parseCallValue(string(stdinBytes))
		case strings.HasPrefix(v, "@") && len(v) > 1:
			rawFile, err := os.ReadFile(v[1:])
			if err != nil {
				return failErr(stderr, err)
			}
			val = parseCallValue(string(rawFile))
		default:
			val = parseCallValue(v)
		}
		argMap[k] = val
	}

	b, err := app.OpenLocal(ctx, "", !*allowWrite)
	if err != nil {
		return failErr(stderr, err)
	}
	defer b.Close()
	srv, err := app.NewLocalMCPServerWithToolset(b, *allowWrite, nil, "full")
	if err != nil {
		return failErr(stderr, err)
	}
	argBytes, err := json.Marshal(argMap)
	if err != nil {
		return failErr(stderr, err)
	}
	reqBytes, _ := json.Marshal(map[string]any{
		"jsonrpc": "2.0",
		"id":      1,
		"method":  "tools/call",
		"params": map[string]any{
			"name":      toolName,
			"arguments": json.RawMessage(argBytes),
		},
	})
	resp, _ := srv.HandleJSONRPC(ctx, reqBytes)
	var envelope struct {
		Error  *struct{ Message string `json:"message"` } `json:"error"`
		Result *mcpserver.ToolResult                      `json:"result"`
	}
	_ = json.Unmarshal(resp, &envelope)

	if *jsonOut {
		var parsed any
		if json.Unmarshal(resp, &parsed) == nil {
			code := writeJSON(stdout, stderr, parsed)
			if code != 0 {
				return code
			}
		} else {
			fmt.Fprintln(stdout, string(resp))
		}
	} else if envelope.Result != nil && len(envelope.Result.Content) > 0 && envelope.Result.Content[0].Text != "" {
		fmt.Fprintln(stdout, envelope.Result.Content[0].Text)
	} else {
		fmt.Fprintln(stdout, string(resp))
	}

	if envelope.Error != nil || (envelope.Result != nil && envelope.Result.IsError) {
		return 1
	}
	return 0
}

func parseCallValue(raw string) any {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "true" {
		return true
	}
	if trimmed == "false" {
		return false
	}
	if strings.HasPrefix(trimmed, "{") || strings.HasPrefix(trimmed, "[") {
		var parsed any
		if json.Unmarshal([]byte(trimmed), &parsed) == nil {
			return parsed
		}
	}
	if n, err := strconv.ParseInt(trimmed, 10, 64); err == nil && strconv.FormatInt(n, 10) == trimmed {
		return n
	}
	if f, err := strconv.ParseFloat(trimmed, 64); err == nil && strings.Contains(trimmed, ".") {
		return f
	}
	return raw
}
