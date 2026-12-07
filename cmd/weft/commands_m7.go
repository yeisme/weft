package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"

	"github.com/yeisme/weft/internal/app"
	"github.com/yeisme/weft/internal/daemon"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/httpapi"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/mcpserver"
	"github.com/yeisme/weft/internal/platform"
	"github.com/yeisme/weft/internal/remotes"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/internal/vault/migrate"
	"github.com/yeisme/weft/internal/vault/store"
)

type cliStudio struct {
	*kernel.CoreService
	vault    kernel.VaultStore
	evidence kernel.EvidenceStore
}

func (c cliStudio) Vault() kernel.VaultStore       { return c.vault }
func (c cliStudio) Evidence() kernel.EvidenceStore { return c.evidence }

type studioCall func(context.Context, string, string, any) (json.RawMessage, error)

func openCLIStudio(ctx context.Context, dir string, write bool) (studioCall, func(), error) {
	paths, e := resolveCLIDataPaths(dir)
	if e != nil {
		return nil, nil, e
	}
	if c, _, ok := app.ConnectLeader(ctx, paths.DataDir); ok {
		return c.StudioJSON, c.CloseIdleConnections, nil
	}
	if e = platform.EnsureDirs(paths); e != nil {
		return nil, nil, e
	}
	var lock *daemon.Lock
	if write {
		lock, e = daemon.AcquireLock(paths.LockPath)
		if e != nil {
			return nil, nil, e
		}
	}
	closeLock := func() {
		if lock != nil {
			_ = lock.Release()
		}
	}
	core, e := app.OpenLocalService(app.LocalConfig{DataDir: paths.DataDir, ReadOnly: !write})
	if e != nil {
		closeLock()
		return nil, nil, e
	}
	var v *ingest.Service
	if write {
		v, e = app.OpenLocalVault(ctx, paths.DataDir, false)
	} else {
		v, e = openStudioReadVault(ctx, paths)
	}
	if e != nil {
		core.Close()
		closeLock()
		return nil, nil, e
	}
	ev, e := app.OpenLocalEvidence(v, core)
	if e != nil {
		v.Close()
		core.Close()
		closeLock()
		return nil, nil, e
	}
	svc := cliStudio{core, v, ev}
	server := httpapi.NewServer(svc, httpapi.Options{DataDir: paths.DataDir, DigestResolver: app.NewSolutionDigestResolver(core), OnTelemetry: cliTelemetry(paths.DBPath)})
	call := func(ctx context.Context, method, path string, body any) (json.RawMessage, error) {
		var buf bytes.Buffer
		if body != nil {
			if e := json.NewEncoder(&buf).Encode(body); e != nil {
				return nil, e
			}
		}
		req, e := http.NewRequestWithContext(ctx, method, "http://localhost"+path, &buf)
		if e != nil {
			return nil, e
		}
		rec := httptest.NewRecorder()
		server.ServeHTTP(rec, req)
		if rec.Code >= 400 {
			return nil, fmt.Errorf("studio API %d: %s", rec.Code, strings.TrimSpace(rec.Body.String()))
		}
		return rec.Body.Bytes(), nil
	}
	return call, func() { v.Close(); core.Close(); closeLock() }, nil
}

type cliM7Options struct {
	dataDir, repo, vars, role, locale, target, output, newID, newPkg, destRepo, client, args, endpoint string
	json, http, write                                                                                  bool
}

func runM7(ctx context.Context, group string, args []string, out, errOut io.Writer) int {
	if len(args) == 0 {
		fmt.Fprintf(errOut, "missing %s subcommand\n", group)
		return 2
	}
	op := group + " " + args[0]
	fs := flag.NewFlagSet(op, flag.ContinueOnError)
	fs.SetOutput(errOut)
	var o cliM7Options
	stringsFlags := map[string]*string{"data-dir": &o.dataDir, "repo": &o.repo, "vars": &o.vars, "role": &o.role, "locale": &o.locale, "target": &o.target, "o": &o.output, "new-id": &o.newID, "new-package": &o.newPkg, "target-repo": &o.destRepo, "client": &o.client, "args": &o.args, "endpoint": &o.endpoint}
	takesValue := map[string]bool{}
	for k, dst := range stringsFlags {
		fs.StringVar(dst, k, "", k)
		takesValue[k] = true
	}
	fs.BoolVar(&o.json, "json", false, "JSON output")
	fs.BoolVar(&o.http, "http", false, "HTTP transport")
	fs.BoolVar(&o.write, "allow-write", false, "enable mutating MCP tools")
	if e := fs.Parse(reorderFlags(args[1:], takesValue)); e != nil {
		if errors.Is(e, flag.ErrHelp) {
			return 0
		}
		return 2
	}
	if op == "mcp setup" {
		return cliMCPSetup(ctx, o, out, errOut)
	}
	if op == "mcp call" {
		return cliMCPCall(ctx, fs.Args(), o, out, errOut)
	}
	method, path, body, e := commandRoute(op, fs.Args(), o)
	if e != nil {
		fmt.Fprintln(errOut, e)
		return 2
	}
	write := op == "drama seed" || op == "remote sync" || op == "template fork"
	call, close, e := openCLIStudio(ctx, o.dataDir, write)
	if e != nil {
		fmt.Fprintln(errOut, httpapi.SanitizeString(e.Error()))
		return 1
	}
	defer close()
	result, e := call(ctx, method, "/api/v1/"+path, body)
	if e != nil {
		fmt.Fprintln(errOut, httpapi.SanitizeString(e.Error()))
		return 1
	}
	if op == "drama export" {
		var exp struct{ Content string }
		if e := json.Unmarshal(result, &exp); e != nil {
			fmt.Fprintln(errOut, e)
			return 1
		}
		if o.output != "" {
			if e := os.WriteFile(o.output, []byte(exp.Content), 0600); e != nil {
				fmt.Fprintln(errOut, "cannot write output file")
				return 1
			}
		}
		if !o.json {
			if o.output == "" {
				fmt.Fprint(out, exp.Content)
			} else {
				fmt.Fprintln(out, "Export saved")
			}
			return 0
		}
	}
	return printStudioResult(out, errOut, result, o.json)
}

func commandRoute(op string, args []string, o cliM7Options) (method, path string, body any, err error) {
	arg := ""
	if len(args) > 0 {
		arg = args[0]
	}
	id := url.PathEscape(arg)
	method = "GET"
	switch op {
	case "drama ls":
		path = "drama/projects"
	case "drama seed":
		method, path, body = "POST", "drama/projects:seed-demo", map[string]any{}
	case "drama show", "drama export":
		if !domain.ValidRemoteID(arg) {
			err = errors.New("project ID required")
			return
		}
		path = "drama/projects/" + id
		if op == "drama export" {
			if o.target == "" {
				o.target = "production_markdown"
			}
			method, path, body = "POST", path+":compile-export", map[string]string{"target": o.target}
		}
	case "remote ls":
		path = "remotes"
	case "remote catalog", "remote sync":
		if arg == "" && op == "remote catalog" {
			id = remotes.BuiltinID
		} else if !domain.ValidRemoteID(arg) {
			err = errors.New("source ID required")
			return
		}
		path = "remotes/" + id + "/catalog"
		if op == "remote sync" {
			method, path, body = "POST", "remotes/"+id+":sync", map[string]any{}
		}
	case "template search":
		method, path, body = "POST", "mcp", map[string]any{"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": map[string]any{"name": "weft_template_search", "arguments": map[string]any{"repo_id": o.repo, "query": strings.Join(args, " ")}}}
	case "template show", "template render", "template demos", "template fork":
		p := strings.Split(arg, "/")
		if len(p) != 3 || !domain.ValidRemoteID(p[0]) || !domain.ValidRemoteID(p[1]) || !domain.ValidRemoteID(p[2]) {
			err = errors.New("expected repo/package/solution")
			return
		}
		path = "repos/" + p[0] + "/solutions/" + p[1] + "/" + p[2]
		switch op {
		case "template demos":
			path = "demos?" + url.Values{"repo_id": {p[0]}, "package": {p[1]}, "solution_id": {p[2]}}.Encode()
		case "template render":
			vars := map[string]any{}
			if o.vars != "" && json.Unmarshal([]byte(o.vars), &vars) != nil {
				err = errors.New("invalid --vars JSON object")
				return
			}
			method, path, body = "POST", "repos/"+p[0]+"/preview", map[string]any{"package": p[1], "solution_id": p[2], "role": o.role, "locale": o.locale, "variables": vars}
		case "template fork":
			if o.newID == "" && len(args) > 1 {
				o.newID = args[1]
			}
			if !domain.ValidRemoteID(o.newID) {
				err = errors.New("--new-id is required")
				return
			}
			method, path, body = "POST", path+":fork", map[string]any{"new_id": o.newID, "target_repo_id": o.destRepo, "new_package": o.newPkg}
		}
	default:
		err = errors.New("unknown studio subcommand")
	}
	return
}

func cliMCPSetup(ctx context.Context, o cliM7Options, out, errOut io.Writer) int {
	if o.client == "" {
		o.client = "json"
	}
	endpoint := o.endpoint
	if o.http {
		if endpoint == "" {
			if c, _, ok := app.ConnectLeader(ctx, o.dataDir); ok {
				if strings.HasPrefix(c.Endpoint(), "http") {
					endpoint = c.Endpoint()
				}
				c.CloseIdleConnections()
			}
		}
		u, e := url.Parse(endpoint)
		if e != nil || u.Host == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || (u.Scheme != "http" && u.Scheme != "https") {
			fmt.Fprintln(errOut, "HTTP setup requires a running TCP daemon or --endpoint http://localhost:PORT")
			return 2
		}
		if u.Path == "" || u.Path == "/" {
			u.Path = "/api/v1/mcp"
		}
		endpoint = u.String()
	}
	snippet, e := mcpserver.ClientSnippet(o.client, endpoint, o.http, o.write)
	if e != nil {
		fmt.Fprintln(errOut, e)
		return 2
	}
	if o.json && !json.Valid([]byte(snippet)) {
		return writeJSON(out, errOut, map[string]string{"client": o.client, "snippet": snippet})
	}
	fmt.Fprintln(out, snippet)
	return 0
}

func cliMCPCall(ctx context.Context, args []string, o cliM7Options, out, errOut io.Writer) int {
	if len(args) != 1 || !mcpserver.IsWhitelistedTool(args[0]) {
		fmt.Fprintln(errOut, "expected one whitelisted tool name")
		return 2
	}
	raw := json.RawMessage(o.args)
	if len(raw) == 0 {
		raw = json.RawMessage("{}")
	}
	if !json.Valid(raw) {
		fmt.Fprintln(errOut, "invalid --args JSON")
		return 2
	}
	rpc, _ := json.Marshal(map[string]any{"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": map[string]any{"name": args[0], "arguments": raw}})
	var buf bytes.Buffer
	var flags []string
	if o.write {
		flags = append(flags, "--allow-write")
	}
	if o.dataDir != "" {
		flags = append(flags, "--data-dir", o.dataDir)
	}
	if code := runMCP(ctx, flags, bytes.NewReader(rpc), &buf, errOut); code != 0 {
		return code
	}
	return printStudioResult(out, errOut, buf.Bytes(), o.json)
}

func printStudioResult(out, errOut io.Writer, raw json.RawMessage, machine bool) int {
	var envelope struct {
		JSONRPC string
		Result  struct {
			StructuredContent json.RawMessage
			IsError           bool
		}
		Error json.RawMessage
	}
	if json.Unmarshal(raw, &envelope) == nil && envelope.JSONRPC != "" {
		if envelope.Result.IsError || len(envelope.Error) > 0 {
			fmt.Fprintln(errOut, string(envelope.Result.StructuredContent), string(envelope.Error))
			return 1
		}
		raw = envelope.Result.StructuredContent
	}
	if machine {
		return writeJSON(out, errOut, raw)
	}
	var list struct {
		Items []struct {
			ID, Name, Title string
			Key             struct{ Repo, Package, ID string }
		}
	}
	if json.Unmarshal(raw, &list) == nil && list.Items != nil {
		for _, item := range list.Items {
			if item.Key.ID != "" {
				fmt.Fprintf(out, "%s/%s/%s\n", item.Key.Repo, item.Key.Package, item.Key.ID)
			} else {
				label := item.Title
				if label == "" {
					label = item.Name
				}
				fmt.Fprintf(out, "%-28s %s\n", item.ID, label)
			}
		}
		if len(list.Items) == 0 {
			fmt.Fprintln(out, "No items")
		}
		return 0
	}
	var pretty bytes.Buffer
	if e := json.Indent(&pretty, raw, "", "  "); e != nil {
		fmt.Fprintln(errOut, e)
		return 1
	}
	fmt.Fprintln(out, pretty.String())
	return 0
}

func cliTelemetry(path string) func(context.Context, domain.TelemetryEvent) {
	return func(ctx context.Context, event domain.TelemetryEvent) { _ = store.AppendTelemetry(ctx, path, event) }
}

// Prepare a fresh or pre-M7 schema under the ordinary single-writer lock,
// then release it before serving an arbitrarily long read-only stdio session.
func openStudioReadVault(ctx context.Context, paths platform.Paths) (*ingest.Service, error) {
	v, e := app.OpenLocalVault(ctx, paths.DataDir, true)
	if e == nil {
		version, err := migrate.Version(ctx, v.Store().DB())
		if err != nil {
			v.Close()
			return nil, err
		}
		if version >= 4 {
			return v, nil
		}
		v.Close()
	} else if de, ok := domain.AsAPIError(e); !ok || de.Code != domain.ErrNotFound {
		return nil, e
	}
	lock, e := daemon.AcquireLock(paths.LockPath)
	if e != nil {
		return nil, e
	}
	defer lock.Release()
	st, e := store.Open(ctx, paths.DBPath)
	if e != nil {
		return nil, e
	}
	if e = st.Close(); e != nil {
		return nil, e
	}
	return app.OpenLocalVault(ctx, paths.DataDir, true)
}
