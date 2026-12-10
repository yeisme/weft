package main

import (
	"context"
	"flag"
	"fmt"
	"io"
	"strings"

	"github.com/yeisme/weft/internal/app"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

func runMusic(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		fmt.Fprintln(stderr, "usage: weft music <ls|playlists|lyrics <asset_id>> [--json] [--no-daemon]")
		return 2
	}
	sub := args[0]
	fs := flag.NewFlagSet("music "+sub, flag.ContinueOnError)
	fs.SetOutput(stderr)
	jsonOut := fs.Bool("json", false, "")
	noDaemon := fs.Bool("no-daemon", false, "")
	if err := fs.Parse(args[1:]); err != nil {
		return flagExit(err)
	}

	var lib apitypes.AudioLibraryResponse
	if cli := tryLeader(ctx, *noDaemon); cli != nil {
		defer cli.CloseIdleConnections()
		if err := daemonJSON(ctx, cli, "GET", "/api/v1/audio/library", nil, &lib); err != nil {
			fmt.Fprintln(stderr, err)
			return 1
		}
	} else {
		paths, err := app.ResolvePaths("")
		if err != nil {
			fmt.Fprintln(stderr, err)
			return 1
		}
		st, err := store.OpenReadOnly(ctx, paths.DBPath)
		if err != nil {
			fmt.Fprintln(stderr, err)
			return 1
		}
		defer st.Close()
		lib, err = st.ListAudioLibrary(ctx)
		if err != nil {
			fmt.Fprintln(stderr, err)
			return 1
		}
	}

	switch sub {
	case "ls":
		if *jsonOut {
			return writeJSON(stdout, stderr, lib)
		}
		for _, tr := range lib.Tracks {
			hires := ""
			if tr.IsHiRes {
				hires = " [Hi-Res]"
			}
			fmt.Fprintf(stdout, "%s\t%s — %s (%s)%s\n", tr.AssetID, tr.Title, tr.Artist, tr.Album, hires)
		}
		return 0
	case "playlists":
		if *jsonOut {
			return writeJSON(stdout, stderr, map[string]any{"items": lib.Playlists})
		}
		for _, pl := range lib.Playlists {
			fmt.Fprintf(stdout, "%s\t%s (%d tracks)\n", pl.ID, pl.Name, pl.TrackCount)
		}
		return 0
	case "lyrics":
		if fs.NArg() == 0 {
			fmt.Fprintln(stderr, "usage: weft music lyrics <asset_id> [--json] [--no-daemon]")
			return 2
		}
		target := strings.TrimSpace(fs.Arg(0))
		for _, tr := range lib.Tracks {
			if tr.AssetID == target {
				if *jsonOut {
					return writeJSON(stdout, stderr, map[string]any{"asset_id": tr.AssetID, "title": tr.Title, "lyrics_lrc": tr.LyricsLRC})
				}
				fmt.Fprintln(stdout, tr.LyricsLRC)
				return 0
			}
		}
		fmt.Fprintf(stderr, "audio track %q not found\n", target)
		return 1
	default:
		fmt.Fprintf(stderr, "unknown music subcommand %q\n", sub)
		return 2
	}
}

func runTrash(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		fmt.Fprintln(stderr, "usage: weft trash <ls|restore <id...>> [--json] [--no-daemon]")
		return 2
	}
	sub := args[0]
	fs := flag.NewFlagSet("trash "+sub, flag.ContinueOnError)
	fs.SetOutput(stderr)
	jsonOut := fs.Bool("json", false, "")
	noDaemon := fs.Bool("no-daemon", false, "")
	if err := fs.Parse(args[1:]); err != nil {
		return flagExit(err)
	}

	switch sub {
	case "ls":
		var resp apitypes.ListTrashResponse
		if cli := tryLeader(ctx, *noDaemon); cli != nil {
			defer cli.CloseIdleConnections()
			if err := daemonJSON(ctx, cli, "GET", "/api/v1/vault/trash", nil, &resp); err != nil {
				fmt.Fprintln(stderr, err)
				return 1
			}
		} else {
			paths, err := app.ResolvePaths("")
			if err != nil {
				fmt.Fprintln(stderr, err)
				return 1
			}
			st, err := store.OpenReadOnly(ctx, paths.DBPath)
			if err != nil {
				fmt.Fprintln(stderr, err)
				return 1
			}
			defer st.Close()
			resp, err = st.ListTrash(ctx)
			if err != nil {
				fmt.Fprintln(stderr, err)
				return 1
			}
		}
		if *jsonOut {
			return writeJSON(stdout, stderr, resp)
		}
		for _, item := range resp.Items {
			fmt.Fprintf(stdout, "%s\t%s\t%s\t%dd left\n", item.ID, item.Title, item.MediaKind, item.RetentionDaysLeft)
		}
		return 0
	case "restore":
		ids := fs.Args()
		if len(ids) == 0 {
			fmt.Fprintln(stderr, "usage: weft trash restore <id...> [--json] [--no-daemon]")
			return 2
		}
		var resp apitypes.RestoreTrashResponse
		if cli := tryLeader(ctx, *noDaemon); cli != nil {
			defer cli.CloseIdleConnections()
			if err := daemonJSON(ctx, cli, "POST", "/api/v1/vault/trash:restore", apitypes.RestoreTrashRequest{AssetIDs: ids}, &resp); err != nil {
				fmt.Fprintln(stderr, err)
				return 1
			}
		} else {
			paths, err := app.ResolvePaths("")
			if err != nil {
				fmt.Fprintln(stderr, err)
				return 1
			}
			st, err := store.Open(ctx, paths.DBPath)
			if err != nil {
				fmt.Fprintln(stderr, err)
				return 1
			}
			defer st.Close()
			restored, err := st.RestoreTrash(ctx, ids)
			if err != nil {
				fmt.Fprintln(stderr, err)
				return 1
			}
			resp = apitypes.RestoreTrashResponse{RestoredIDs: restored, RestoredCount: len(restored)}
		}
		if *jsonOut {
			return writeJSON(stdout, stderr, resp)
		}
		fmt.Fprintf(stdout, "restored %d item(s)\n", resp.RestoredCount)
		return 0
	default:
		fmt.Fprintf(stderr, "unknown trash subcommand %q\n", sub)
		return 2
	}
}
