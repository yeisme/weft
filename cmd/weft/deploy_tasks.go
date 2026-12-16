package main

import (
	"context"
	"flag"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/client"
	"github.com/yeisme/weft/internal/app"
	"github.com/yeisme/weft/internal/deploy"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

func runDeploy(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		return usageErr(stderr, "weft deploy <bundle|providers|history> [flags]")
	}
	sub := args[0]
	fs := flag.NewFlagSet("deploy", flag.ContinueOnError)
	fs.SetOutput(stderr)
	target := fs.String("target", "hub", "")
	projectID := fs.String("project", "", "")
	locale := fs.String("locale", "bilingual", "")
	siteName := fs.String("site-name", "", "")
	outPath := fs.String("out", "", "")
	outShort := fs.String("o", "", "")
	limit := fs.Int("limit", 30, "")
	noDaemon := fs.Bool("no-daemon", false, "")
	jsonOut := fs.Bool("json", false, "")
	if err := fs.Parse(reorderFlags(args[1:], map[string]bool{
		"target": true, "project": true, "locale": true, "site-name": true, "out": true, "o": true, "limit": true,
	})); err != nil {
		return flagExit(err)
	}

	switch sub {
	case "bundle":
		dest := strings.TrimSpace(*outPath)
		if dest == "" {
			dest = strings.TrimSpace(*outShort)
		}
		if dest == "" && fs.NArg() > 0 {
			dest = strings.TrimSpace(fs.Arg(0))
		}

		var (
			zipBytes []byte
			filename string
			summary  string
			err      error
		)
		if cli := tryLeader(ctx, *noDaemon); cli != nil {
			defer cli.CloseIdleConnections()
			q := url.Values{}
			q.Set("target", strings.TrimSpace(*target))
			if strings.TrimSpace(*projectID) != "" {
				q.Set("project_id", strings.TrimSpace(*projectID))
			}
			if strings.TrimSpace(*locale) != "" {
				q.Set("locale", strings.TrimSpace(*locale))
			}
			if strings.TrimSpace(*siteName) != "" {
				q.Set("site_name", strings.TrimSpace(*siteName))
			}
			zipBytes, err = daemonRawBytes(ctx, cli, http.MethodGet, "/api/v1/deploy/bundle.zip?"+q.Encode())
			if err != nil {
				return failErr(stderr, err)
			}
			filename = deploy.SanitizeSiteName(*siteName, "weft-deploy") + "-deploy-bundle.zip"
			summary = fmt.Sprintf("Downloaded static deploy bundle (%d bytes)", len(zipBytes))
		} else {
			b, oErr := openLocalForAgent(ctx, true)
			if oErr != nil {
				return failErr(stderr, oErr)
			}
			defer b.Close()
			filename, zipBytes, summary, err = b.Deploy.BuildDeployZip(ctx, deploy.BundleOptions{
				TargetKind: domain.DeployTargetKind(strings.ToLower(strings.TrimSpace(*target))),
				ProjectID:  strings.TrimSpace(*projectID),
				SiteName:   strings.TrimSpace(*siteName),
				Locale:     strings.TrimSpace(*locale),
			})
			if err != nil {
				return failErr(stderr, err)
			}
		}

		if dest == "" {
			dest = filename
		}
		if err := os.MkdirAll(filepath.Dir(dest), 0o755); err != nil && filepath.Dir(dest) != "." {
			return failErr(stderr, err)
		}
		if err := os.WriteFile(dest, zipBytes, 0o644); err != nil {
			return failErr(stderr, err)
		}
		return printAny(stdout, stderr, *jsonOut, map[string]any{
			"out":     dest,
			"target":  *target,
			"locale":  deploy.NormalizeLocale(*locale),
			"bytes":   len(zipBytes),
			"summary": summary,
		}, fmt.Sprintf("wrote %s (%d bytes) — %s\n", dest, len(zipBytes), summary))

	case "providers":
		var resp apitypes.ListDeployProvidersResponse
		if cli := tryLeader(ctx, *noDaemon); cli != nil {
			defer cli.CloseIdleConnections()
			if err := daemonJSON(ctx, cli, http.MethodGet, "/api/v1/deploy/providers", nil, &resp); err != nil {
				return failErr(stderr, err)
			}
		} else {
			b, err := openLocalForAgent(ctx, true)
			if err != nil {
				return failErr(stderr, err)
			}
			defer b.Close()
			resp.Items = b.Deploy.ListProviders(ctx)
		}
		if *jsonOut {
			return writeJSON(stdout, stderr, resp)
		}
		for _, p := range resp.Items {
			fmt.Fprintf(stdout, "%-12s connected=%-5v source=%-6s cli=%-5v %s\n",
				p.Provider, p.Connected, p.AuthSource, p.CLIInstalled, p.AccountLabel)
		}
		return 0

	case "history", "ls":
		var resp apitypes.ListDeploymentsResponse
		if cli := tryLeader(ctx, *noDaemon); cli != nil {
			defer cli.CloseIdleConnections()
			if err := daemonJSON(ctx, cli, http.MethodGet, "/api/v1/deploy/history?limit="+strconv.Itoa(*limit), nil, &resp); err != nil {
				return failErr(stderr, err)
			}
		} else {
			b, err := openLocalForAgent(ctx, true)
			if err != nil {
				return failErr(stderr, err)
			}
			defer b.Close()
			list, err := b.Vault.Store().ListDeployments(ctx, *limit)
			if err != nil {
				return failErr(stderr, err)
			}
			resp.Items = make([]apitypes.DeploymentDTO, len(list))
			for i, d := range list {
				resp.Items[i] = apitypes.DeploymentDTO{
					ID: d.ID, Provider: string(d.Provider), TargetKind: string(d.TargetKind),
					ProjectID: d.ProjectID, SiteName: d.SiteName, Locale: d.Locale, Status: string(d.Status),
					URL: d.URL, InspectURL: d.InspectURL, AccountName: d.AccountName, Summary: d.Summary,
					ErrorMessage: d.ErrorMessage, DurationMS: d.DurationMS, CreatedAt: d.CreatedAt, UpdatedAt: d.UpdatedAt,
				}
			}
		}
		if *jsonOut {
			return writeJSON(stdout, stderr, resp)
		}
		for _, d := range resp.Items {
			fmt.Fprintf(stdout, "%-26s %-10s %-8s %-8s %s\n", d.ID, d.Provider, d.TargetKind, d.Status, d.URL)
		}
		return 0

	default:
		return usageErr(stderr, "weft deploy <bundle|providers|history> [flags]")
	}
}

func runTask(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		return usageErr(stderr, "weft task <list|add|done> [--title T] [--status S] [--priority P] [--topic ID] [--project ID] [--json]")
	}
	sub := args[0]
	fs := flag.NewFlagSet("task", flag.ContinueOnError)
	fs.SetOutput(stderr)
	title := fs.String("title", "", "")
	status := fs.String("status", "", "")
	priority := fs.String("priority", "", "")
	topicID := fs.String("topic", "", "")
	moduleID := fs.String("module", "", "")
	projectID := fs.String("project", "", "")
	assignee := fs.String("assignee", "", "")
	tag := fs.String("tag", "", "")
	noDaemon := fs.Bool("no-daemon", false, "")
	jsonOut := fs.Bool("json", false, "")
	if err := fs.Parse(reorderFlags(args[1:], map[string]bool{
		"title": true, "status": true, "priority": true, "topic": true, "module": true, "project": true, "assignee": true, "tag": true,
	})); err != nil {
		return flagExit(err)
	}

	switch sub {
	case "add", "create":
		tTitle := strings.TrimSpace(*title)
		if tTitle == "" && fs.NArg() > 0 {
			tTitle = strings.TrimSpace(strings.Join(fs.Args(), " "))
		}
		if tTitle == "" {
			return usageErr(stderr, "weft task add <title> [--priority p1|p2|p3] [--project ID] [--topic ID]")
		}
		b, err := app.OpenLocal(ctx, "", false)
		if err != nil {
			return failErr(stderr, err)
		}
		defer b.Close()
		prio := domain.TaskPriority(strings.TrimSpace(*priority))
		if !prio.Valid() {
			prio = domain.TaskPriority("p2")
		}
		tk, err := b.Vault.Store().CreateTask(ctx, domain.CreatorTask{
			Title:     tTitle,
			Status:    domain.TaskTodo,
			Priority:  prio,
			ProjectID: strings.TrimSpace(*projectID),
			TopicID:   strings.TrimSpace(*topicID),
		})
		if err != nil {
			return failErr(stderr, err)
		}
		return printAny(stdout, stderr, *jsonOut, tk, fmt.Sprintf("created task %s [%s] %s\n", tk.ID, tk.Priority, tk.Title))
	case "done", "complete":
		if fs.NArg() == 0 {
			return usageErr(stderr, "weft task done <task-id>")
		}
		b, err := app.OpenLocal(ctx, "", false)
		if err != nil {
			return failErr(stderr, err)
		}
		defer b.Close()
		doneSt := domain.TaskDone
		tk, err := b.Vault.Store().UpdateTask(ctx, fs.Arg(0), store.TaskPatch{Status: &doneSt})
		if err != nil {
			return failErr(stderr, err)
		}
		return printAny(stdout, stderr, *jsonOut, tk, fmt.Sprintf("completed task %s (%s)\n", tk.ID, tk.Title))
	case "list", "ls":
		var resp apitypes.ListTasksResponse
		if cli := tryLeader(ctx, *noDaemon); cli != nil {
			defer cli.CloseIdleConnections()
			q := url.Values{}
			if *status != "" {
				q.Set("status", *status)
			}
			if *priority != "" {
				q.Set("priority", *priority)
			}
			if *topicID != "" {
				q.Set("topic_id", *topicID)
			}
			if *moduleID != "" {
				q.Set("module_id", *moduleID)
			}
			if *projectID != "" {
				q.Set("project_id", *projectID)
			}
			if *assignee != "" {
				q.Set("assignee_kind", *assignee)
			}
			if *tag != "" {
				q.Set("tag", *tag)
			}
			path := "/api/v1/tasks"
			if enc := q.Encode(); enc != "" {
				path += "?" + enc
			}
			if err := daemonJSON(ctx, cli, http.MethodGet, path, nil, &resp); err != nil {
				return failErr(stderr, err)
			}
		} else {
			b, err := openLocalForAgent(ctx, true)
			if err != nil {
				return failErr(stderr, err)
			}
			defer b.Close()
			list, err := b.Vault.Store().ListTasks(ctx, store.TaskFilter{
				Status:       domain.TaskStatus(*status),
				Priority:     domain.TaskPriority(*priority),
				TopicID:      *topicID,
				ModuleID:     *moduleID,
				ProjectID:    *projectID,
				AssigneeKind: domain.AssigneeKind(*assignee),
				Tag:          *tag,
			})
			if err != nil {
				return failErr(stderr, err)
			}
			resp.Items = make([]apitypes.TaskDTO, len(list))
			for i, t := range list {
				resp.Items[i] = apitypes.TaskDTO{
					ID: t.ID, Title: t.Title, DescriptionMD: t.DescriptionMD, Status: string(t.Status),
					Priority: string(t.Priority), DueAt: t.DueAt, TopicID: t.TopicID, ModuleID: t.ModuleID,
					ProjectID: t.ProjectID, AssetIDs: t.AssetIDs, Tags: t.Tags, AssigneeKind: string(t.AssigneeKind),
					AssigneeAgentID: t.AssigneeAgentID, SourceMDLine: t.SourceMDLine, SortOrder: t.SortOrder,
					CreatedAt: t.CreatedAt, UpdatedAt: t.UpdatedAt,
				}
			}
		}
		if *jsonOut {
			return writeJSON(stdout, stderr, resp)
		}
		for _, t := range resp.Items {
			fmt.Fprintf(stdout, "%-28s %-11s %-3s %-6s %s\n", t.ID, t.Status, strings.ToUpper(t.Priority), t.AssigneeKind, t.Title)
		}
		fmt.Fprintf(stdout, "\nTotal: %d\n", len(resp.Items))
		return 0
	default:
		return usageErr(stderr, "weft task <list> [flags]")
	}
}

func daemonRawBytes(ctx context.Context, cli *client.Client, method, path string) ([]byte, error) {
	reqCtx, cancel := context.WithTimeout(ctx, 60*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(reqCtx, method, cli.BaseURL()+path, nil)
	if err != nil {
		return nil, err
	}
	if tok := cli.Token(); tok != "" {
		req.Header.Set(client.TokenHeaderName, tok)
	}
	hc := &http.Client{Transport: cli.Transport()}
	resp, err := hc.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	raw, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, err
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(raw)))
	}
	return raw, nil
}
