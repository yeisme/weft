package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/yeisme/weft/internal/acp/remote"
	"github.com/yeisme/weft/internal/app"
	"github.com/yeisme/weft/internal/capture"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/httpapi"
	"github.com/yeisme/weft/internal/research"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/internal/webpage"
	"github.com/yeisme/weft/pkg/apitypes"
)

// DoctorReportM14 extends app.DoctorReport with additive M13/M14 health telemetry.
type DoctorReportM14 struct {
	RuntimeMode        string                 `json:"runtime_mode"`
	SyncPeers          int                    `json:"sync_peers"`
	OpenConflicts      int                    `json:"open_conflicts"`
	OK                 bool                   `json:"ok"`
	WeftVersion        string                 `json:"weft_version"`
	SchemaVersion      int                    `json:"schema_version"`
	IndexedAssets      int                    `json:"indexed_assets"`
	AudioTracks        int                    `json:"audio_tracks"`
	TrashCount         int                    `json:"trash_count"`
	CanvasBoards       int                    `json:"canvas_boards"`
	CanvasNodes        int                    `json:"canvas_nodes"`
	ResearchWatches    int                    `json:"research_watches"`
	RemoteACPEngines   int                    `json:"remote_acp_engines"`
	AGYLocalOnlyLocked bool                   `json:"agy_local_only_locked"`
	RemoteACPNodes     int                    `json:"remote_acp_nodes"`
	Daemon             app.DoctorDaemonStatus `json:"daemon"`
}

func runDoctorM14(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	fs := flag.NewFlagSet("doctor", flag.ContinueOnError)
	fs.SetOutput(stderr)
	jsonOut := fs.Bool("json", false, "")
	bundle := fs.Bool("bundle", false, "export a redacted diagnostic zip bundle")
	outPath := fs.String("out", "weft-diagnostics.zip", "output path for --bundle zip archive")
	if err := fs.Parse(reorderFlags(args, map[string]bool{"out": true})); err != nil {
		return flagExit(err)
	}
	base := app.Doctor(ctx, "")
	engines := remote.NewRegistry("").Discover()
	agyLocked := false
	for _, eng := range engines {
		if eng.EngineID == remote.EngineAGYACP && eng.LocalOnlyNonRoute {
			agyLocked = true
		}
	}
	rep := DoctorReportM14{
		OK: base.OK, RuntimeMode: base.RuntimeMode, SyncPeers: base.SyncPeers, OpenConflicts: base.OpenConflicts,
		WeftVersion:        base.WeftVersion,
		SchemaVersion:      base.SchemaVersion,
		IndexedAssets:      base.IndexedAssets,
		AudioTracks:        base.AudioTracks,
		TrashCount:         base.TrashCount,
		RemoteACPEngines:   len(engines),
		AGYLocalOnlyLocked: agyLocked,
		Daemon:             base.Daemon,
	}
	if cli := tryLeader(ctx, false); cli != nil {
		defer cli.CloseIdleConnections()
		var v apitypes.RuntimeInfoDTO
		if daemonJSON(ctx, cli, "GET", "/api/v1/runtime/info", nil, &v) == nil {
			rep.RuntimeMode, rep.SyncPeers, rep.OpenConflicts = v.Mode, v.PeerCount, v.OpenConflicts
		}
	}
	if paths, err := app.ResolvePaths(""); err == nil {
		if st, sErr := store.OpenReadOnly(ctx, paths.DBPath); sErr == nil {
			pulse := st.StudioPulse(ctx)
			rep.CanvasBoards = pulse.CanvasBoards
			rep.CanvasNodes = pulse.CanvasNodes
			rep.RemoteACPNodes = pulse.RemoteACPNodes
			var totalWatches int
			if st.DB().QueryRowContext(ctx, `SELECT COUNT(*) FROM research_watches`).Scan(&totalWatches) == nil {
				rep.ResearchWatches = totalWatches
			}
			if rep.IndexedAssets == 0 {
				var assetCnt int
				if st.DB().QueryRowContext(ctx, `SELECT COUNT(*) FROM assets WHERE deleted_at IS NULL`).Scan(&assetCnt) == nil {
					rep.IndexedAssets = assetCnt
				}
			}
			_ = st.Close()
		}
	}

	if *bundle {
		summary, err := writeDoctorBundle(ctx, rep, *outPath, "")
		if err != nil {
			return failErr(stderr, err)
		}
		if *jsonOut {
			return writeJSON(stdout, stderr, summary)
		}
		fmt.Fprintf(stdout, "wrote diagnostic bundle %s (files=%d, redacted=%d)\n", *outPath, len(summary.IncludedFiles), summary.RedactedFields)
		return 0
	}

	if *jsonOut {
		if c := writeJSON(stdout, stderr, rep); c != 0 {
			return c
		}
	} else {
		fmt.Fprintf(stdout,
			"weft: %s  schema: v%03d  indexed: %d  canvas: %d boards/%d nodes  watches: %d  remote_acp: %d engines (agy_local_only=%v) / %d nodes  daemon_running: %v\n",
			rep.WeftVersion, rep.SchemaVersion, rep.IndexedAssets,
			rep.CanvasBoards, rep.CanvasNodes, rep.ResearchWatches,
			rep.RemoteACPEngines, rep.AGYLocalOnlyLocked, rep.RemoteACPNodes,
			rep.Daemon.Running,
		)
	}
	if !rep.OK {
		return 1
	}
	return 0
}

// --- 1. weft search ---

func runSearch(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	fs := flag.NewFlagSet("search", flag.ContinueOnError)
	fs.SetOutput(stderr)
	scope := fs.String("scope", "all", "")
	limit := fs.Int("limit", 20, "")
	stage := fs.String("stage", "", "")
	tag := fs.String("tag", "", "")
	mediaKind := fs.String("type", "", "")
	noDaemon := fs.Bool("no-daemon", false, "")
	jsonOut := fs.Bool("json", false, "")
	if err := fs.Parse(reorderFlags(args, map[string]bool{
		"scope": true, "limit": true, "stage": true, "tag": true, "type": true,
	})); err != nil {
		return flagExit(err)
	}
	query := strings.TrimSpace(strings.Join(fs.Args(), " "))

	var resp apitypes.UnifiedSearchResponse
	if cli := tryLeader(ctx, *noDaemon); cli != nil {
		defer cli.CloseIdleConnections()
		q := url.Values{}
		if query != "" {
			q.Set("q", query)
		}
		if strings.TrimSpace(*scope) != "" {
			q.Set("scope", strings.TrimSpace(*scope))
		}
		if *limit > 0 {
			q.Set("limit", strconv.Itoa(*limit))
		}
		if strings.TrimSpace(*stage) != "" {
			q.Set("stage", strings.TrimSpace(*stage))
		}
		if strings.TrimSpace(*tag) != "" {
			q.Set("tag", strings.TrimSpace(*tag))
		}
		if strings.TrimSpace(*mediaKind) != "" {
			q.Set("media_kind", strings.TrimSpace(*mediaKind))
		}
		path := "/api/v1/search"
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
		r, err := httpapi.ExecuteUnifiedSearch(ctx, b.Vault.Store(), b.Index, httpapi.UnifiedSearchOptions{
			Query:     query,
			Scope:     *scope,
			Stage:     *stage,
			MediaKind: *mediaKind,
			Tag:       *tag,
			Limit:     *limit,
		})
		if err != nil {
			return failErr(stderr, err)
		}
		resp = r
	}

	if *jsonOut {
		return writeJSON(stdout, stderr, resp)
	}
	for _, h := range resp.Hits {
		fmt.Fprintf(stdout, "[%-7s] %-26s %-36s %s\n", h.EntityKind, h.ID, h.Title, h.Route)
	}
	fmt.Fprintf(stdout, "\nTotal: %d (assets=%d tasks=%d topics=%d projects=%d digests=%d tags=%d)\n",
		resp.Total, resp.Counts.Assets, resp.Counts.Tasks, resp.Counts.Topics,
		resp.Counts.Projects, resp.Counts.Digests, resp.Counts.Tags)
	return 0
}

// --- 2. weft research ---

func runResearch(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		return usageErr(stderr, "weft research link <url>... | weft research <list|add|run|digests> [--topic ID | --asset ID] [--name N] [--url U]... [--schedule manual|6h|daily|weekly] [--force] [--no-daemon] [--json]")
	}
	sub := args[0]
	if sub == "link" {
		return runResearchLink(ctx, args[1:], stdout, stderr)
	}
	fs := flag.NewFlagSet("research", flag.ContinueOnError)
	fs.SetOutput(stderr)
	topicID := fs.String("topic", "", "")
	assetID := fs.String("asset", "", "")
	watchID := fs.String("watch", "", "")
	name := fs.String("name", "", "")
	prompt := fs.String("prompt", "", "")
	schedule := fs.String("schedule", "daily", "")
	agentID := fs.String("agent", "", "")
	locale := fs.String("locale", "", "")
	limit := fs.Int("limit", 20, "")
	force := fs.Bool("force", false, "")
	unreadOnly := fs.Bool("unread", false, "")
	noDaemon := fs.Bool("no-daemon", false, "")
	jsonOut := fs.Bool("json", false, "")
	var urls, keywords strList
	fs.Var(&urls, "url", "")
	fs.Var(&keywords, "keyword", "")
	if err := fs.Parse(reorderFlags(args[1:], map[string]bool{
		"topic": true, "asset": true, "watch": true, "name": true, "prompt": true,
		"schedule": true, "agent": true, "locale": true, "limit": true, "url": true, "keyword": true,
	})); err != nil {
		return flagExit(err)
	}

	targetKind, targetID := "", ""
	if strings.TrimSpace(*topicID) != "" {
		targetKind, targetID = "topic", strings.TrimSpace(*topicID)
	} else if strings.TrimSpace(*assetID) != "" {
		targetKind, targetID = "asset", strings.TrimSpace(*assetID)
	}

	switch sub {
	case "list", "ls":
		var resp apitypes.ListResearchWatchesResponse
		if cli := tryLeader(ctx, *noDaemon); cli != nil {
			defer cli.CloseIdleConnections()
			q := url.Values{}
			if targetKind != "" {
				q.Set("target_kind", targetKind)
				q.Set("target_id", targetID)
			}
			path := "/api/v1/research/watches"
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
			list, err := b.Vault.Store().ListResearchWatches(ctx, store.ResearchWatchFilter{
				TargetKind: domain.ResearchTargetKind(targetKind),
				TargetID:   targetID,
			})
			if err != nil {
				return failErr(stderr, err)
			}
			out := make([]apitypes.ResearchWatchDTO, len(list))
			for i, w := range list {
				out[i] = cliResearchWatchDTO(w)
			}
			resp = apitypes.ListResearchWatchesResponse{Watches: out, Items: out}
		}
		if *jsonOut {
			return writeJSON(stdout, stderr, resp)
		}
		for _, w := range resp.Watches {
			fmt.Fprintf(stdout, "%-26s %-6s %-8s enabled=%-5v unread=%-2d %s\n", w.ID, w.TargetKind, w.Schedule, w.Enabled, w.UnreadCount, w.Name)
		}
		fmt.Fprintf(stdout, "\nTotal: %d\n", len(resp.Watches))
		return 0

	case "add", "create":
		wName := strings.TrimSpace(*name)
		if wName == "" && fs.NArg() > 0 {
			wName = strings.TrimSpace(fs.Arg(0))
		}
		if wName == "" || targetKind == "" || targetID == "" {
			return usageErr(stderr, "weft research add --name <N> (--topic ID | --asset ID) [--url U]... [--schedule manual|6h|daily|weekly]")
		}
		req := apitypes.CreateResearchWatchRequest{
			TargetKind: targetKind,
			TargetID:   targetID,
			Name:       wName,
			URLs:       urls,
			Keywords:   keywords,
			Prompt:     *prompt,
			Schedule:   strings.TrimSpace(*schedule),
			AgentID:    strings.TrimSpace(*agentID),
		}
		var created apitypes.ResearchWatchDTO
		if cli := tryLeader(ctx, *noDaemon); cli != nil {
			defer cli.CloseIdleConnections()
			if err := daemonJSON(ctx, cli, http.MethodPost, "/api/v1/research/watches", req, &created); err != nil {
				return failErr(stderr, err)
			}
		} else {
			b, err := openLocalForAgent(ctx, false)
			if err != nil {
				return failErr(stderr, err)
			}
			defer b.Close()
			w, err := b.Vault.Store().CreateResearchWatch(ctx, domain.ResearchWatch{
				TargetKind: domain.ResearchTargetKind(req.TargetKind),
				TargetID:   req.TargetID,
				Name:       req.Name,
				URLs:       req.URLs,
				Keywords:   req.Keywords,
				Prompt:     req.Prompt,
				Schedule:   domain.ResearchSchedule(req.Schedule),
				AgentID:    req.AgentID,
				Enabled:    true,
			})
			if err != nil {
				return failErr(stderr, err)
			}
			created = cliResearchWatchDTO(w)
		}
		return printAny(stdout, stderr, *jsonOut, created, fmt.Sprintf("created watch %s (%s, schedule=%s)\n", created.ID, created.Name, created.Schedule))

	case "run":
		id := strings.TrimSpace(*watchID)
		if id == "" && fs.NArg() > 0 {
			id = strings.TrimSpace(fs.Arg(0))
		}
		if id == "" {
			return usageErr(stderr, "weft research run <watch_id> [--force] [--no-daemon] [--json]")
		}
		var resp apitypes.RunResearchWatchResponse
		if cli := tryLeader(ctx, *noDaemon); cli != nil {
			defer cli.CloseIdleConnections()
			if err := daemonJSON(ctx, cli, http.MethodPost, "/api/v1/research/watches/"+url.PathEscape(id)+":run", apitypes.RunResearchWatchRequest{
				Force:  *force,
				Locale: strings.TrimSpace(*locale),
			}, &resp); err != nil {
				return failErr(stderr, err)
			}
		} else {
			b, err := openLocalForAgent(ctx, false)
			if err != nil {
				return failErr(stderr, err)
			}
			defer b.Close()
			runner := research.NewRunner(research.RunnerConfig{
				Store: b.Vault.Store(),
				Vault: b.Vault,
				Index: b.Index,
				ACP:   b.ACP,
			})
			res, err := runner.RunWatchWithLocale(ctx, id, *force, strings.TrimSpace(*locale))
			if err != nil {
				return failErr(stderr, err)
			}
			attDTOs := make([]apitypes.AssetDTO, len(res.AttachedAssets))
			for i, a := range res.AttachedAssets {
				attDTOs[i] = apitypes.AssetDTO{ID: a.ID, Title: a.Title, Stage: string(a.Stage), SourceType: string(a.SourceType)}
			}
			resp = apitypes.RunResearchWatchResponse{
				Watch:          cliResearchWatchDTO(res.Watch),
				Digest:         cliResearchDigestDTO(res.Digest),
				AttachedAssets: attDTOs,
			}
		}
		return printAny(stdout, stderr, *jsonOut, resp, fmt.Sprintf("digest %s (%s, mode=%s, attached=%d)\n", resp.Digest.ID, resp.Digest.Title, resp.Digest.ProviderMode, len(resp.AttachedAssets)))

	case "digests":
		var resp apitypes.ListResearchDigestsResponse
		if cli := tryLeader(ctx, *noDaemon); cli != nil {
			defer cli.CloseIdleConnections()
			q := url.Values{}
			if strings.TrimSpace(*watchID) != "" {
				q.Set("watch_id", strings.TrimSpace(*watchID))
			}
			if targetKind != "" {
				q.Set("target_kind", targetKind)
				q.Set("target_id", targetID)
			}
			if *unreadOnly {
				q.Set("unread_only", "true")
			}
			if *limit > 0 {
				q.Set("limit", strconv.Itoa(*limit))
			}
			path := "/api/v1/research/digests"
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
			list, unread, err := b.Vault.Store().ListResearchDigests(ctx, store.ResearchDigestFilter{
				WatchID:    strings.TrimSpace(*watchID),
				TargetKind: targetKind,
				TargetID:   targetID,
				UnreadOnly: *unreadOnly,
				Limit:      *limit,
			})
			if err != nil {
				return failErr(stderr, err)
			}
			out := make([]apitypes.ResearchDigestDTO, len(list))
			for i, d := range list {
				out[i] = cliResearchDigestDTO(d)
			}
			resp = apitypes.ListResearchDigestsResponse{Digests: out, Items: out, UnreadTotal: unread}
		}
		if *jsonOut {
			return writeJSON(stdout, stderr, resp)
		}
		for _, d := range resp.Digests {
			readMark := "unread"
			if d.ReadAt != "" {
				readMark = "read"
			}
			fmt.Fprintf(stdout, "%-26s %-6s %-14s %s\n", d.ID, readMark, d.ProviderMode, d.Title)
		}
		fmt.Fprintf(stdout, "\nTotal: %d (unread=%d)\n", len(resp.Digests), resp.UnreadTotal)
		return 0

	default:
		return usageErr(stderr, "weft research <link|list|add|run|digests> [flags]")
	}
}

// --- 3. weft canvas ---

func runCanvas(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		return usageErr(stderr, "weft canvas <boards|show|export-md> [--board default] [--no-daemon] [--json]")
	}
	sub := args[0]
	fs := flag.NewFlagSet("canvas", flag.ContinueOnError)
	fs.SetOutput(stderr)
	boardFlag := fs.String("board", "default", "")
	noDaemon := fs.Bool("no-daemon", false, "")
	jsonOut := fs.Bool("json", false, "")
	if err := fs.Parse(reorderFlags(args[1:], map[string]bool{"board": true})); err != nil {
		return flagExit(err)
	}
	boardID := strings.TrimSpace(*boardFlag)
	if boardID == "default" && fs.NArg() > 0 && strings.TrimSpace(fs.Arg(0)) != "" {
		boardID = strings.TrimSpace(fs.Arg(0))
	}
	if boardID == "" {
		boardID = "default"
	}

	switch sub {
	case "boards", "ls":
		var resp apitypes.ListCanvasBoardsResponse
		if cli := tryLeader(ctx, *noDaemon); cli != nil {
			defer cli.CloseIdleConnections()
			if err := daemonJSON(ctx, cli, http.MethodGet, "/api/v1/canvas/boards", nil, &resp); err != nil {
				return failErr(stderr, err)
			}
		} else {
			b, err := openLocalForAgent(ctx, true)
			if err != nil {
				return failErr(stderr, err)
			}
			defer b.Close()
			list, err := b.Vault.Store().ListCanvasBoards(ctx)
			if err != nil {
				return failErr(stderr, err)
			}
			out := make([]apitypes.CanvasBoardSummaryDTO, len(list))
			for i, item := range list {
				out[i] = apitypes.CanvasBoardSummaryDTO{
					BoardID:   item.BoardID,
					NodeCount: item.NodeCount,
					EdgeCount: item.EdgeCount,
					UpdatedAt: item.UpdatedAt,
				}
			}
			resp = apitypes.ListCanvasBoardsResponse{Boards: out}
		}
		if *jsonOut {
			return writeJSON(stdout, stderr, resp)
		}
		for _, b := range resp.Boards {
			fmt.Fprintf(stdout, "%-28s nodes=%-4d edges=%d\n", b.BoardID, b.NodeCount, b.EdgeCount)
		}
		return 0

	case "show", "get":
		var resp apitypes.CanvasBoardResponse
		if cli := tryLeader(ctx, *noDaemon); cli != nil {
			defer cli.CloseIdleConnections()
			if err := daemonJSON(ctx, cli, http.MethodGet, "/api/v1/canvas/boards/"+url.PathEscape(boardID), nil, &resp); err != nil {
				return failErr(stderr, err)
			}
		} else {
			b, err := openLocalForAgent(ctx, true)
			if err != nil {
				return failErr(stderr, err)
			}
			defer b.Close()
			nodes, edges, err := b.Vault.Store().GetCanvasBoard(ctx, boardID)
			if err != nil {
				return failErr(stderr, err)
			}
			nodeDTOs := make([]apitypes.CanvasNodeDTO, len(nodes))
			for i, n := range nodes {
				nodeDTOs[i] = apitypes.CanvasNodeDTO{
					ID: n.ID, BoardID: n.BoardID, Kind: string(n.Kind), RefID: n.RefID,
					Title: n.Title, BodyMD: n.BodyMD, X: n.X, Y: n.Y, W: n.W, H: n.H,
					Color: n.Color, Collapsed: n.Collapsed, ZIndex: n.ZIndex, Meta: n.Meta,
					CreatedAt: n.CreatedAt, UpdatedAt: n.UpdatedAt,
				}
			}
			edgeDTOs := make([]apitypes.CanvasEdgeDTO, len(edges))
			for i, e := range edges {
				edgeDTOs[i] = apitypes.CanvasEdgeDTO{
					ID: e.ID, BoardID: e.BoardID, SourceNodeID: e.SourceNodeID, TargetNodeID: e.TargetNodeID,
					Label: e.Label, Style: string(e.Style), Color: e.Color, CreatedAt: e.CreatedAt,
				}
			}
			resp = apitypes.CanvasBoardResponse{BoardID: boardID, Nodes: nodeDTOs, Edges: edgeDTOs}
		}
		if *jsonOut {
			return writeJSON(stdout, stderr, resp)
		}
		fmt.Fprintf(stdout, "Board: %s (nodes=%d, edges=%d)\n", resp.BoardID, len(resp.Nodes), len(resp.Edges))
		for _, n := range resp.Nodes {
			fmt.Fprintf(stdout, "  [%-6s] %-26s (%.0f,%.0f %.0fx%.0f) %s\n", n.Kind, n.ID, n.X, n.Y, n.W, n.H, n.Title)
		}
		return 0

	case "export-md", "export-markdown":
		var resp apitypes.ExportCanvasMarkdownResponse
		if cli := tryLeader(ctx, *noDaemon); cli != nil {
			defer cli.CloseIdleConnections()
			if err := daemonJSON(ctx, cli, http.MethodPost, "/api/v1/canvas/boards/"+url.PathEscape(boardID)+":export-markdown", nil, &resp); err != nil {
				return failErr(stderr, err)
			}
		} else {
			b, err := openLocalForAgent(ctx, true)
			if err != nil {
				return failErr(stderr, err)
			}
			defer b.Close()
			title, md, nodes, _, err := b.Vault.Store().BuildCanvasBoardMarkdown(ctx, boardID)
			if err != nil {
				return failErr(stderr, err)
			}
			resp = apitypes.ExportCanvasMarkdownResponse{
				BoardID:   boardID,
				Title:     title,
				Markdown:  md,
				NodeCount: len(nodes),
			}
		}
		if *jsonOut {
			return writeJSON(stdout, stderr, resp)
		}
		fmt.Fprint(stdout, resp.Markdown)
		return 0

	default:
		return usageErr(stderr, "weft canvas <boards|show|export-md> [--board default] [--no-daemon] [--json]")
	}
}

// --- 4. weft remote ---

func runRemote(ctx context.Context, args []string, stdin io.Reader, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		return usageErr(stderr, "weft remote <engines|nodes|enroll|revoke|risk|scrub> [--name N] [--engine E] [--tool T] [--remote] [--text S] [--no-daemon] [--json]")
	}
	sub := args[0]
	fs := flag.NewFlagSet("remote", flag.ContinueOnError)
	fs.SetOutput(stderr)
	name := fs.String("name", "", "")
	engineID := fs.String("engine", "", "")
	toolName := fs.String("tool", "", "")
	text := fs.String("text", "", "")
	command := fs.String("command", "", "")
	pathVal := fs.String("path", "", "")
	patchVal := fs.String("patch", "", "")
	transport := fs.String("transport", "wss", "")
	riskTier := fs.String("risk", "R1", "")
	sandbox := fs.String("sandbox", "tier1_os_sandbox", "")
	hubURL := fs.String("hub-url", "", "")
	endpoint := fs.String("endpoint", "", "")
	isRemote := fs.Bool("remote", false, "")
	noDaemon := fs.Bool("no-daemon", false, "")
	jsonOut := fs.Bool("json", false, "")
	if err := fs.Parse(reorderFlags(args[1:], map[string]bool{
		"name": true, "engine": true, "tool": true, "text": true, "command": true,
		"path": true, "patch": true, "transport": true, "risk": true, "sandbox": true,
		"hub-url": true, "endpoint": true,
	})); err != nil {
		return flagExit(err)
	}

	switch sub {
	case "engines":
		var resp apitypes.ListRemoteACPEnginesResponse
		if cli := tryLeader(ctx, *noDaemon); cli != nil {
			defer cli.CloseIdleConnections()
			if err := daemonJSON(ctx, cli, http.MethodGet, "/api/v1/acp/remote/engines", nil, &resp); err != nil {
				return failErr(stderr, err)
			}
		} else {
			atts := remote.NewRegistry("").Discover()
			items := make([]apitypes.RemoteACPEngineDTO, len(atts))
			for i, a := range atts {
				defArgs := a.DefaultArgs
				if defArgs == nil {
					defArgs = []string{}
				}
				items[i] = apitypes.RemoteACPEngineDTO{
					EngineID:           string(a.EngineID),
					Family:             a.Family,
					Label:              a.Label,
					Installed:          a.Installed,
					ResolvedPath:       a.ResolvedPath,
					BinarySHA256:       a.BinarySHA256,
					DefaultArgs:        defArgs,
					LocalOnlyNonRoute:  a.LocalOnlyNonRoute,
					DefaultSandboxTier: string(a.DefaultSandboxTier),
					SubprocessRequired: a.SubprocessRequired,
					ComplianceNotes:    a.ComplianceNotes,
				}
			}
			resp = apitypes.ListRemoteACPEnginesResponse{
				Protocol:     remote.ProtocolV2,
				NodeProtocol: remote.NodeProtocolV2,
				Engines:      items,
			}
		}
		if *jsonOut {
			return writeJSON(stdout, stderr, resp)
		}
		for _, e := range resp.Engines {
			fmt.Fprintf(stdout, "%-14s installed=%-5v local_only=%-5v sandbox=%-16s %s\n",
				e.EngineID, e.Installed, e.LocalOnlyNonRoute, e.DefaultSandboxTier, e.Label)
		}
		return 0

	case "nodes", "ls":
		var resp apitypes.ListRemoteACPNodesResponse
		if cli := tryLeader(ctx, *noDaemon); cli != nil {
			defer cli.CloseIdleConnections()
			if err := daemonJSON(ctx, cli, http.MethodGet, "/api/v1/acp/remote/nodes", nil, &resp); err != nil {
				return failErr(stderr, err)
			}
		} else {
			b, err := openLocalForAgent(ctx, true)
			if err != nil {
				return failErr(stderr, err)
			}
			defer b.Close()
			list, err := b.Vault.Store().ListRemoteACPNodes(ctx)
			if err != nil {
				return failErr(stderr, err)
			}
			hub := b.ACP.RemoteHub()
			nodes := make([]apitypes.RemoteACPNodeDTO, len(list))
			for i, n := range list {
				hasTok := hub != nil && hub.HasToken(n.ID)
				nodes[i] = cliRemoteACPNodeDTO(n, hasTok)
			}
			resp = apitypes.ListRemoteACPNodesResponse{
				Protocol: remote.ProtocolV2,
				Nodes:    nodes,
				Items:    nodes,
			}
		}
		if *jsonOut {
			return writeJSON(stdout, stderr, resp)
		}
		for _, n := range resp.Nodes {
			fmt.Fprintf(stdout, "%-26s %-10s %-9s risk=%-2s redactions=%-4d %s\n", n.ID, n.State, n.Transport, n.AllowedRiskTier, n.RedactionCount, n.Name)
		}
		fmt.Fprintf(stdout, "\nTotal: %d\n", len(resp.Nodes))
		return 0

	case "enroll":
		nodeName := strings.TrimSpace(*name)
		if nodeName == "" && fs.NArg() > 0 {
			nodeName = strings.TrimSpace(fs.Arg(0))
		}
		if nodeName == "" {
			return usageErr(stderr, "weft remote enroll --name <N> [--engine E] [--transport wss|https_sse] [--risk R0|R1|R2|R3]")
		}
		engines := splitCSV(*engineID)
		req := apitypes.EnrollRemoteACPNodeRequest{
			Name:            nodeName,
			HubURL:          strings.TrimSpace(*hubURL),
			EndpointURL:     strings.TrimSpace(*endpoint),
			Transport:       strings.TrimSpace(*transport),
			Engines:         engines,
			SandboxTier:     strings.TrimSpace(*sandbox),
			AllowedRiskTier: strings.TrimSpace(*riskTier),
		}
		var resp apitypes.EnrollRemoteACPNodeResponse
		if cli := tryLeader(ctx, *noDaemon); cli != nil {
			defer cli.CloseIdleConnections()
			if err := daemonJSON(ctx, cli, http.MethodPost, "/api/v1/acp/remote/nodes:enroll", req, &resp); err != nil {
				return failErr(stderr, err)
			}
		} else {
			b, err := openLocalForAgent(ctx, false)
			if err != nil {
				return failErr(stderr, err)
			}
			defer b.Close()
			res, err := b.ACP.RemoteHub().EnrollNode(ctx, remote.EnrollRequest{
				Name:            req.Name,
				HubURL:          req.HubURL,
				EndpointURL:     req.EndpointURL,
				Transport:       domain.RemoteACPTransport(req.Transport),
				Engines:         req.Engines,
				SandboxTier:     domain.RemoteACPSandboxTier(req.SandboxTier),
				AllowedRiskTier: domain.RemoteACPRiskTier(req.AllowedRiskTier),
			})
			if err != nil {
				return failErr(stderr, err)
			}
			resp = apitypes.EnrollRemoteACPNodeResponse{
				Node:            cliRemoteACPNodeDTO(res.Node, b.ACP.RemoteHub().HasToken(res.Node.ID)),
				EnrollmentToken: res.EnrollmentToken,
				ExpiresAt:       res.ExpiresAt.UTC().Format(time.RFC3339Nano),
				Protocol:        res.Protocol,
				ConnectCommand:  res.ConnectCommand,
			}
		}
		return printAny(stdout, stderr, *jsonOut, resp, fmt.Sprintf("enrolled %s (%s)\nconnect: %s\n", resp.Node.ID, resp.Node.Name, resp.ConnectCommand))

	case "revoke":
		id := ""
		if fs.NArg() > 0 {
			id = strings.TrimSpace(fs.Arg(0))
		}
		if id == "" {
			id = strings.TrimSpace(*name)
		}
		if id == "" {
			return usageErr(stderr, "weft remote revoke <node_id> [--no-daemon] [--json]")
		}
		var resp apitypes.RemoteACPNodeRevokeResponse
		if cli := tryLeader(ctx, *noDaemon); cli != nil {
			defer cli.CloseIdleConnections()
			if err := daemonJSON(ctx, cli, http.MethodPost, "/api/v1/acp/remote/nodes/"+url.PathEscape(id)+":revoke", nil, &resp); err != nil {
				return failErr(stderr, err)
			}
		} else {
			b, err := openLocalForAgent(ctx, false)
			if err != nil {
				return failErr(stderr, err)
			}
			defer b.Close()
			rev, err := b.ACP.RemoteHub().RevokeNode(ctx, id)
			if err != nil {
				return failErr(stderr, err)
			}
			resp = apitypes.RemoteACPNodeRevokeResponse{
				Node:      cliRemoteACPNodeDTO(rev.Node, b.ACP.RemoteHub().HasToken(rev.Node.ID)),
				Revoked:   rev.Revoked,
				CloseCode: rev.CloseCode,
				ErrorCode: rev.ErrorCode,
			}
		}
		return printAny(stdout, stderr, *jsonOut, resp, fmt.Sprintf("revoked %s state=%s close_code=%d\n", resp.Node.ID, resp.Node.State, resp.CloseCode))

	case "risk":
		tName := strings.TrimSpace(*toolName)
		if tName == "" && fs.NArg() > 0 {
			tName = strings.TrimSpace(fs.Arg(0))
		}
		if tName == "" {
			return usageErr(stderr, "weft remote risk --tool <T> [--engine E] [--remote] [--command C] [--no-daemon] [--json]")
		}
		var targetPaths []string
		if strings.TrimSpace(*pathVal) != "" {
			targetPaths = []string{strings.TrimSpace(*pathVal)}
		}
		req := apitypes.ClassifyRiskRequest{
			EngineID:    strings.TrimSpace(*engineID),
			Remote:      *isRemote,
			ToolName:    tName,
			TargetPaths: targetPaths,
			Command:     strings.TrimSpace(*command),
		}
		var resp apitypes.ClassifyRiskResponse
		if cli := tryLeader(ctx, *noDaemon); cli != nil {
			defer cli.CloseIdleConnections()
			if err := daemonJSON(ctx, cli, http.MethodPost, "/api/v1/acp/remote:classify-risk", req, &resp); err != nil {
				return failErr(stderr, err)
			}
		} else {
			dec := remote.ClassifyToolCall(remote.ToolCallContext{
				EngineID:    remote.EngineID(req.EngineID),
				Remote:      req.Remote,
				ToolName:    req.ToolName,
				TargetPaths: req.TargetPaths,
				Command:     req.Command,
			})
			resp = apitypes.ClassifyRiskResponse{
				RiskTier:           string(dec.RiskTier),
				HardBlocked:        dec.HardBlocked,
				AutoAllow:          dec.AutoAllow,
				RequiresApproval:   dec.RequiresApproval,
				StripAllowAlways:   dec.StripAllowAlways,
				AllowAlwaysAllowed: dec.AllowAlwaysAllowed,
				WaitMode:           string(dec.WaitMode),
				ReasonCode:         dec.ReasonCode,
			}
		}
		return printAny(stdout, stderr, *jsonOut, resp, fmt.Sprintf("tier=%s hard_blocked=%v requires_approval=%v reason=%s\n", resp.RiskTier, resp.HardBlocked, resp.RequiresApproval, resp.ReasonCode))

	case "scrub":
		input := *text
		if input == "" && fs.NArg() > 0 {
			input = strings.Join(fs.Args(), " ")
		}
		if input == "-" {
			raw, err := io.ReadAll(io.LimitReader(stdin, 4<<20))
			if err != nil {
				return failErr(stderr, err)
			}
			input = string(raw)
		}
		req := apitypes.ScrubPreviewRequest{
			Text:  input,
			Path:  *pathVal,
			Patch: *patchVal,
		}
		var resp apitypes.ScrubPreviewResponse
		if cli := tryLeader(ctx, *noDaemon); cli != nil {
			defer cli.CloseIdleConnections()
			if err := daemonJSON(ctx, cli, http.MethodPost, "/api/v1/acp/remote:scrub-preview", req, &resp); err != nil {
				return failErr(stderr, err)
			}
		} else {
			sc := remote.NewScrubber()
			scrubbed, sum := sc.ScrubText(req.Text)
			resp = apitypes.ScrubPreviewResponse{ScrubbedText: scrubbed}
			if strings.TrimSpace(req.Path) != "" || strings.TrimSpace(req.Patch) != "" {
				safeP, safePatch, dSum := sc.ScrubDiffEntry(req.Path, req.Patch)
				resp.SafePath = safeP
				resp.SafePatch = safePatch
				sum = remote.MergeRedactionSummaries(sum, dSum)
			}
			hits := make([]apitypes.RedactionRuleHitDTO, len(sum.RulesHit))
			for i, h := range sum.RulesHit {
				hits[i] = apitypes.RedactionRuleHitDTO{RuleKind: h.RuleKind, Action: h.Action, Count: h.Count}
			}
			resp.Summary = apitypes.RedactionSummaryDTO{TotalRedactions: sum.TotalRedactions, RulesHit: hits}
			resp.TotalHitCount = sum.TotalRedactions
		}
		return printAny(stdout, stderr, *jsonOut, resp, fmt.Sprintf("%s\n(redactions=%d)\n", resp.ScrubbedText, resp.TotalHitCount))

	default:
		return usageErr(stderr, "weft remote <engines|nodes|enroll|revoke|risk|scrub> [flags]")
	}
}

func cliResearchWatchDTO(w domain.ResearchWatch) apitypes.ResearchWatchDTO {
	urls := w.URLs
	if urls == nil {
		urls = []string{}
	}
	kws := w.Keywords
	if kws == nil {
		kws = []string{}
	}
	return apitypes.ResearchWatchDTO{
		ID: w.ID, TargetKind: string(w.TargetKind), TargetID: w.TargetID, Name: w.Name,
		URLs: urls, Keywords: kws, Prompt: w.Prompt, Schedule: string(w.Schedule),
		AgentID: w.AgentID, Enabled: w.Enabled, LastRunAt: w.LastRunAt, NextRunAt: w.NextRunAt,
		LastStatus: string(w.LastStatus), LastError: w.LastError, UnreadCount: w.UnreadCount,
		CreatedAt: w.CreatedAt, UpdatedAt: w.UpdatedAt,
	}
}

func cliResearchDigestDTO(d domain.ResearchDigest) apitypes.ResearchDigestDTO {
	srcs := make([]apitypes.ResearchSourceDTO, len(d.Sources))
	for i, s := range d.Sources {
		srcs[i] = apitypes.ResearchSourceDTO{URL: s.URL, Title: s.Title, Excerpt: s.Excerpt, Status: s.Status, Error: s.Error}
	}
	diffs := d.DiffHighlights
	if diffs == nil {
		diffs = []string{}
	}
	atts := d.AttachedAssetIDs
	if atts == nil {
		atts = []string{}
	}
	return apitypes.ResearchDigestDTO{
		ID: d.ID, WatchID: d.WatchID, TargetKind: d.TargetKind, TargetID: d.TargetID,
		Title: d.Title, SummaryMD: d.SummaryMD, DiffHighlights: diffs, Sources: srcs,
		AttachedAssetIDs: atts, ProviderMode: d.ProviderMode, DurationMS: d.DurationMS,
		ReadAt: d.ReadAt, CreatedAt: d.CreatedAt,
	}
}

func cliRemoteACPNodeDTO(n domain.RemoteACPNode, hasToken bool) apitypes.RemoteACPNodeDTO {
	engs := n.Engines
	if engs == nil {
		engs = []string{}
	}
	return apitypes.RemoteACPNodeDTO{
		ID: n.ID, NodeID: n.NodeID, Name: n.Name, EndpointURL: n.EndpointURL,
		Transport: string(n.Transport), State: string(n.State), Engines: engs,
		SandboxTier: string(n.SandboxTier), AllowedRiskTier: string(n.AllowedRiskTier),
		TLSCAPath: remote.MaskHomePath(n.TLSCAPath, ""), RedactionCount: n.RedactionCount,
		HasToken: hasToken, LastHeartbeatAt: n.LastHeartbeatAt, LastError: n.LastError,
		CreatedAt: n.CreatedAt, UpdatedAt: n.UpdatedAt,
	}
}

// researchReader gives the tests an invented web in place of the real one.
var researchReader func() webpage.Reader

// researchPoll is how often a waiting command looks at its run.
const researchPoll = 200 * time.Millisecond

func runResearchLink(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	fs := flag.NewFlagSet("research link", flag.ContinueOnError)
	fs.SetOutput(stderr)
	question := fs.String("question", "", "")
	locale := fs.String("locale", localeFromEnv(), "")
	wait := fs.Bool("wait", false, "")
	jsonOut := fs.Bool("json", false, "")
	noDaemon := fs.Bool("no-daemon", false, "")
	if err := fs.Parse(reorderFlags(args, map[string]bool{"question": true, "locale": true})); err != nil {
		return flagExit(err)
	}
	if fs.NArg() == 0 {
		return usageErr(stderr, "weft research link <url>... [--question Q] [--wait] [--json] [--locale zh-CN|en] [--no-daemon]")
	}
	req := apitypes.StartResearchRunRequest{URLs: fs.Args(), Question: *question, Origin: string(domain.ResearchFromCLI), Locale: *locale}
	say := func(zh, en string) string {
		if strings.HasPrefix(strings.ToLower(*locale), "zh") {
			return zh
		}
		return en
	}

	var run apitypes.ResearchRunDTO
	var err error
	if cli := tryLeader(ctx, *noDaemon); cli != nil {
		defer cli.CloseIdleConnections()
		var started apitypes.StartResearchRunResponse
		if err = daemonJSON(ctx, cli, http.MethodPost, "/api/v1/research/runs", req, &started); err != nil {
			return failErr(stderr, err)
		}
		run = started.Run
		if *wait {
			run, err = followRun(ctx, run, stderr, func() (next apitypes.ResearchRunDTO, err error) {
				err = daemonJSON(ctx, cli, http.MethodGet, "/api/v1/research/runs/"+url.PathEscape(run.ID), nil, &next)
				return next, err
			})
		}
	} else {
		fmt.Fprintln(stderr, say("Weft 没有在运行，这个命令会等到报告写完。", "Weft is not running, so this command waits for the report."))
		run, err = researchHere(ctx, req, stderr)
	}
	if errors.Is(err, context.Canceled) {
		fmt.Fprintln(stderr, say("已停止，读过的链接已经保存。", "Stopped; the links that were read are saved."))
		return 1
	}
	if err != nil {
		return failErr(stderr, err)
	}

	switch {
	case *jsonOut:
		if code := writeJSON(stdout, stderr, run); code != 0 {
			return code
		}
	case run.Status == "queued" || run.Status == "running":
		fmt.Fprintf(stdout, "%s\n%s\n", run.ID, say("Weft 会继续处理，报告会出现在链接下面。", "Weft keeps working on it; the report will appear under the link."))
	default:
		if run.Report != nil {
			fmt.Fprintf(stdout, "%s\n\n", strings.TrimSpace(run.Report.Markdown))
		}
		fmt.Fprintf(stdout, "%s · %s\n", run.ID, run.Note)
	}
	switch run.Status {
	case "failed", "cancelled", "interrupted":
		return 1
	}
	return 0
}

// researchHere does a run inside this command, for when no daemon can carry it.
func researchHere(ctx context.Context, req apitypes.StartResearchRunRequest, stderr io.Writer) (apitypes.ResearchRunDTO, error) {
	// Ctrl-C has to reach the run: an Agent started for it has a process group of its own and would go on alone.
	ctx, stop := signal.NotifyContext(ctx, syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	b, err := openLocalForAgent(ctx, false)
	if err != nil {
		return apitypes.ResearchRunDTO{}, err
	}
	defer b.Close()
	cards := b.Capture
	if researchReader != nil {
		cards = capture.NewServiceWithReader(b.Vault, researchReader())
	}
	runner := research.NewLinkRunner(research.LinkRunnerConfig{Vault: b.Vault, Capture: cards, Index: b.Index, ACP: b.ACP, MCP: b.MCPClients})
	defer runner.Close()
	started, _, err := runner.Start(ctx, req)
	if err != nil {
		return apitypes.ResearchRunDTO{}, err
	}
	return followRun(ctx, research.RunDTO(started), stderr, func() (apitypes.ResearchRunDTO, error) {
		run, err := b.Vault.Store().GetResearchRun(ctx, started.ID)
		return research.RunDTO(run), err
	})
}

// followRun waits until a run has ended, saying on stderr what it is doing.
func followRun(ctx context.Context, run apitypes.ResearchRunDTO, stderr io.Writer, get func() (apitypes.ResearchRunDTO, error)) (apitypes.ResearchRunDTO, error) {
	said := ""
	for run.Status == "queued" || run.Status == "running" {
		if run.Note != said {
			said = run.Note
			fmt.Fprintln(stderr, said)
		}
		select {
		case <-ctx.Done():
			return run, ctx.Err()
		case <-time.After(researchPoll):
		}
		next, err := get()
		if err != nil {
			return run, err
		}
		run = next
	}
	return run, nil
}

// localeFromEnv is the language the terminal is set to: Chinese or English.
func localeFromEnv() string {
	for _, name := range []string{"LC_ALL", "LC_MESSAGES", "LANG"} {
		if v := os.Getenv(name); v != "" {
			if strings.HasPrefix(strings.ToLower(v), "zh") {
				return "zh-CN"
			}
			break
		}
	}
	return "en"
}
