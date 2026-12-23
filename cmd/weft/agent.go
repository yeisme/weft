package main

import (
	"bytes"
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/acp"
	"github.com/yeisme/weft/internal/app"
	"github.com/yeisme/weft/internal/client"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/pkg/apitypes"
)

func runAgent(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		return usageErr(stderr, "weft agent <list|health|run> [slug] [flags]")
	}
	sub := args[0]
	fs := flag.NewFlagSet("agent", flag.ContinueOnError)
	fs.SetOutput(stderr)
	prompt := fs.String("prompt", "", "")
	query := fs.String("query", "", "")
	projectID := fs.String("project", "", "")
	locale := fs.String("locale", "en", "")
	headless := fs.Bool("headless", false, "")
	noDaemon := fs.Bool("no-daemon", false, "")
	jsonOut := fs.Bool("json", false, "")
	var assets strList
	fs.Var(&assets, "asset", "")
	if err := fs.Parse(reorderFlags(args[1:], map[string]bool{"prompt": true, "query": true, "asset": true, "project": true, "locale": true})); err != nil {
		return flagExit(err)
	}

	switch sub {
	case "list", "ls":
		if cli := tryLeader(ctx, *noDaemon); cli != nil {
			defer cli.CloseIdleConnections()
			var resp apitypes.ListACPAgentsResponse
			if err := daemonJSON(ctx, cli, http.MethodGet, "/api/v1/acp/agents", nil, &resp); err != nil {
				return failErr(stderr, err)
			}
			return renderAgentList(stdout, stderr, *jsonOut, resp)
		}
		b, err := openLocalForAgent(ctx, true)
		if err != nil {
			return failErr(stderr, err)
		}
		defer b.Close()
		list, err := b.Vault.Store().ListACPAgents(ctx)
		if err != nil {
			return failErr(stderr, err)
		}
		items := make([]apitypes.ACPAgentDTO, len(list))
		for i, a := range list {
			items[i] = apitypes.ACPAgentDTO{
				ID: a.ID, Slug: a.Slug, Name: a.Name, Kind: string(a.Kind), Command: a.Command,
				Args: a.Args, Workdir: a.Workdir, SandboxMode: string(a.SandboxMode),
				MaxConcurrency: a.MaxConcurrency, TimeoutSec: a.TimeoutSec,
				AllowedDirs: a.AllowedDirs, EnvAllowlist: a.EnvAllowlist,
				Enabled: a.Enabled, Builtin: a.Builtin, Status: a.Status,
				LastHealthAt: a.LastHealthAt, LastError: a.LastError,
				CreatedAt: a.CreatedAt, UpdatedAt: a.UpdatedAt,
				PermissionSupport: acp.PermissionSupport(a),
			}
		}
		return renderAgentList(stdout, stderr, *jsonOut, apitypes.ListACPAgentsResponse{
			Items:      items,
			Discovered: b.ACP.DiscoverLocalCLIs(ctx),
		})

	case "health":
		if fs.NArg() == 0 {
			return usageErr(stderr, "weft agent health <slug>")
		}
		slug := fs.Arg(0)
		if cli := tryLeader(ctx, *noDaemon); cli != nil {
			defer cli.CloseIdleConnections()
			var resp apitypes.ACPAgentHealthResponse
			if err := daemonJSON(ctx, cli, http.MethodPost, "/api/v1/acp/agents/"+url.PathEscape(slug)+":health", nil, &resp); err != nil {
				return failErr(stderr, err)
			}
			return printAny(stdout, stderr, *jsonOut, resp, fmt.Sprintf("%s ok=%v status=%s latency=%dms (%s)\n", resp.Slug, resp.OK, resp.Status, resp.LatencyMS, resp.Message))
		}
		b, err := openLocalForAgent(ctx, false)
		if err != nil {
			return failErr(stderr, err)
		}
		defer b.Close()
		resp, err := b.ACP.CheckHealth(ctx, slug)
		if err != nil {
			return failErr(stderr, err)
		}
		return printAny(stdout, stderr, *jsonOut, resp, fmt.Sprintf("%s ok=%v status=%s latency=%dms (%s)\n", resp.Slug, resp.OK, resp.Status, resp.LatencyMS, resp.Message))

	case "run":
		if fs.NArg() == 0 {
			return usageErr(stderr, `weft agent run <slug> --prompt "..." [--query "..."] [--headless]`)
		}
		slug := fs.Arg(0)
		if strings.TrimSpace(*prompt) == "" {
			return usageErr(stderr, `weft agent run <slug> --prompt "..."`)
		}
		if cli := tryLeader(ctx, *noDaemon); cli != nil {
			defer cli.CloseIdleConnections()
			var sess apitypes.AgentSessionDTO
			if err := daemonJSON(ctx, cli, http.MethodPost, "/api/v1/agent/sessions", apitypes.CreateAgentSessionRequest{
				AgentSlug: slug, AssetIDs: assets, ProjectID: *projectID, Query: *query, Locale: *locale, Headless: *headless,
			}, &sess); err != nil {
				return failErr(stderr, err)
			}
			var runResp apitypes.AgentPromptResponse
			if err := daemonJSON(ctx, cli, http.MethodPost, "/api/v1/agent/sessions/"+url.PathEscape(sess.ID)+":prompt", apitypes.AgentPromptRequest{
				Prompt: *prompt, AssetIDs: assets, ProjectID: *projectID, Query: *query, Locale: *locale, Headless: *headless,
			}, &runResp); err != nil {
				return failErr(stderr, err)
			}
			if runResp.Queued {
				return printAny(stdout, stderr, *jsonOut, runResp, fmt.Sprintf("queued session=%s agent=%s status=%s\n", runResp.Session.ID, runResp.Session.AgentSlug, runResp.Session.Status))
			}
			body := ""
			mode := ""
			if runResp.Message != nil {
				body, mode = runResp.Message.ContentMarkdown, runResp.Message.ProviderMode
			}
			return printAny(stdout, stderr, *jsonOut, runResp, fmt.Sprintf("[%s] mode=%s session=%s\n%s\n", runResp.Session.AgentSlug, mode, runResp.Session.ID, body))
		}
		b, err := openLocalForAgent(ctx, false)
		if err != nil {
			return failErr(stderr, err)
		}
		defer b.Close()
		ag, err := b.Vault.Store().GetACPAgent(ctx, slug)
		if err != nil {
			return failErr(stderr, err)
		}
		sess, err := b.Vault.Store().CreateAgentSession(ctx, domain.AgentSession{
			AgentID: ag.ID, AgentSlug: ag.Slug, AssetIDs: assets, ProjectID: *projectID, Query: *query, Locale: *locale, Headless: false,
		})
		if err != nil {
			return failErr(stderr, err)
		}
		updated, msg, _, err := b.ACP.PromptSession(ctx, sess.ID, apitypes.AgentPromptRequest{
			Prompt: *prompt, AssetIDs: assets, ProjectID: *projectID, Query: *query, Locale: *locale, Headless: false,
		})
		if err != nil && msg == nil {
			return failErr(stderr, err)
		}
		outObj := map[string]any{"session": updated, "message": msg, "headless_requested": *headless}
		body, mode := "", ""
		if msg != nil {
			body, mode = msg.ContentMarkdown, msg.ProviderMode
		}
		return printAny(stdout, stderr, *jsonOut, outObj, fmt.Sprintf("[%s] mode=%s session=%s\n%s\n", updated.AgentSlug, mode, updated.ID, body))

	default:
		return usageErr(stderr, "weft agent <list|health|run>")
	}
}

func renderAgentList(stdout, stderr io.Writer, jsonOut bool, resp apitypes.ListACPAgentsResponse) int {
	if jsonOut {
		return writeJSON(stdout, stderr, resp)
	}
	for _, a := range resp.Items {
		fmt.Fprintf(stdout, "%-18s %-13s enabled=%-5v status=%-11s %s\n", a.Slug, a.Kind, a.Enabled, a.Status, a.Name)
	}
	if len(resp.Discovered) > 0 {
		fmt.Fprintln(stdout, "\nDiscovered local CLIs:")
		for _, d := range resp.Discovered {
			fmt.Fprintf(stdout, "  %-14s cmd=%-8s available=%-5v registered=%v\n", d.Slug, d.Command, d.Available, d.Registered)
		}
	}
	return 0
}

func openLocalForAgent(ctx context.Context, preferReadOnly bool) (*app.LocalBundle, error) {
	if preferReadOnly {
		if paths, err := app.ResolvePaths(""); err == nil {
			if _, statErr := os.Stat(paths.DBPath); statErr == nil {
				return app.OpenLocal(ctx, "", true)
			}
		}
	}
	return app.OpenLocal(ctx, "", false)
}

func daemonJSON(ctx context.Context, cli *client.Client, method, path string, body any, out any) error {
	reqCtx, cancel := context.WithTimeout(ctx, 120*time.Second)
	defer cancel()
	var r io.Reader
	if body != nil {
		raw, err := json.Marshal(body)
		if err != nil {
			return err
		}
		r = bytes.NewReader(raw)
	}
	req, err := http.NewRequestWithContext(reqCtx, method, cli.BaseURL()+path, r)
	if err != nil {
		return err
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if tok := cli.Token(); tok != "" {
		req.Header.Set(client.TokenHeaderName, tok)
	}
	hc := &http.Client{Transport: cli.Transport()}
	resp, err := hc.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	rawResp, err := io.ReadAll(resp.Body)
	if err != nil {
		return err
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(rawResp)))
	}
	if out != nil && len(bytes.TrimSpace(rawResp)) > 0 {
		return json.Unmarshal(rawResp, out)
	}
	return nil
}
