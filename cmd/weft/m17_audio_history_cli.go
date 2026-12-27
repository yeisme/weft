package main

import (
	"context"
	"flag"
	"fmt"
	"io"
	"strings"

	"github.com/yeisme/weft/internal/app"
	"github.com/yeisme/weft/internal/vault/ingest"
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
	if err := parseAnywhere(fs, args[1:]); err != nil {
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
		fmt.Fprintln(stderr, "usage: weft trash <ls [--in <folder id>] | restore <id...> [--all] [--into <folder id>] | rm <id...> | empty [--all --before <time>]> [--json] [--no-daemon]")
		return 2
	}
	sub := args[0]
	fs := flag.NewFlagSet("trash "+sub, flag.ContinueOnError)
	fs.SetOutput(stderr)
	jsonOut := fs.Bool("json", false, "")
	noDaemon := fs.Bool("no-daemon", false, "")
	all := fs.Bool("all", false, "")
	into := fs.String("into", "", "")
	in := fs.String("in", "", "")
	before := fs.String("before", "", "")
	if err := parseAnywhere(fs, args[1:]); err != nil {
		return flagExit(err)
	}
	ids := fs.Args()

	switch sub {
	case "ls":
		var resp apitypes.ListTrashResponse
		if cli := tryLeader(ctx, *noDaemon); cli != nil {
			defer cli.CloseIdleConnections()
			path := "/api/v1/vault/trash"
			if *in != "" {
				path += "?in=" + *in
			}
			if err := daemonJSON(ctx, cli, "GET", path, nil, &resp); err != nil {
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
			resp, _, err = st.ListTrash(ctx, *in, 0, "")
			if err != nil {
				fmt.Fprintln(stderr, err)
				return 1
			}
		}
		if *jsonOut {
			return writeJSON(stdout, stderr, resp)
		}
		for _, f := range resp.Folders {
			fmt.Fprintf(stdout, "%s\t%s\t%s\t%s\t%d items\n", f.ID, f.Name, f.Kind, f.DeletedAt, f.ItemCount)
		}
		for _, item := range resp.Items {
			left := "kept until removed"
			if item.RetentionDaysLeft != nil {
				left = fmt.Sprintf("%d days left", *item.RetentionDaysLeft)
			}
			fmt.Fprintf(stdout, "%s\t%s\t%s\t%s\t%s\n", item.ID, item.Title, item.MediaKind, item.DeletedAt, left)
		}
		return 0
	case "restore":
		if len(ids) == 0 && !*all {
			fmt.Fprintln(stderr, "usage: weft trash restore <id...> [--all] [--into <folder id>] [--json] [--no-daemon]")
			return 2
		}
		if *all && len(ids) > 0 {
			fmt.Fprintln(stderr, "restore takes either ids or --all, not both")
			return 2
		}
		// An id can be an asset or a folder. Asking for both sorts it out: what is not in the trash is left alone.
		req := apitypes.RestoreTrashRequest{AssetIDs: ids, FolderIDs: ids, All: *all, Into: *into}
		var resp apitypes.RestoreTrashResponse
		if cli := tryLeader(ctx, *noDaemon); cli != nil {
			defer cli.CloseIdleConnections()
			if err := daemonJSON(ctx, cli, "POST", "/api/v1/vault/trash:restore", req, &resp); err != nil {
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
			res, err := st.RestoreTrash(ctx, store.RestoreSpec{AssetIDs: ids, FolderIDs: ids, All: *all, Into: *into, Actor: "cli"})
			if err != nil {
				fmt.Fprintln(stderr, err)
				return 1
			}
			resp = apitypes.RestoreTrashResponse{RestoredIDs: res.RestoredIDs, RestoredCount: len(res.RestoredIDs), RestoredFolders: res.RestoredFolders, ChangeID: res.ChangeID}
		}
		if *jsonOut {
			return writeJSON(stdout, stderr, resp)
		}
		fmt.Fprintf(stdout, "restored %d asset(s) and %d folder(s)\n", resp.RestoredCount, len(resp.RestoredFolders))
		if len(ids) > 0 && resp.RestoredCount+len(resp.RestoredFolders) == 0 {
			fmt.Fprintln(stderr, "nothing with this id is in the trash")
		}
		return 0
	case "rm":
		if len(ids) == 0 {
			fmt.Fprintln(stderr, "usage: weft trash rm <id...> [--json] [--no-daemon]")
			return 2
		}
		return runTrashPurge(ctx, stdout, stderr, apitypes.EmptyTrashRequest{AssetIDs: ids, FolderIDs: ids}, *jsonOut, *noDaemon)
	case "empty":
		if !*all || *before == "" {
			fmt.Fprintln(stderr, "usage: weft trash empty --all --before <newest deleted_at you have seen> [--json] [--no-daemon]")
			return 2
		}
		return runTrashPurge(ctx, stdout, stderr, apitypes.EmptyTrashRequest{All: true, Before: *before}, *jsonOut, *noDaemon)
	default:
		fmt.Fprintf(stderr, "unknown trash subcommand %q\n", sub)
		return 2
	}
}

// runTrashPurge deletes for good. Without a daemon it opens the vault as a service, so the files go with the rows.
func runTrashPurge(ctx context.Context, stdout, stderr io.Writer, req apitypes.EmptyTrashRequest, jsonOut, noDaemon bool) int {
	var resp apitypes.EmptyTrashResponse
	if cli := tryLeader(ctx, noDaemon); cli != nil {
		defer cli.CloseIdleConnections()
		if err := daemonJSON(ctx, cli, "POST", "/api/v1/vault/trash:empty", req, &resp); err != nil {
			fmt.Fprintln(stderr, err)
			return 1
		}
	} else {
		paths, err := app.ResolvePaths("")
		if err != nil {
			fmt.Fprintln(stderr, err)
			return 1
		}
		svc, err := ingest.NewService(ctx, ingest.Config{VaultDir: paths.VaultDir, Workers: 1})
		if err != nil {
			fmt.Fprintln(stderr, err)
			return 1
		}
		defer svc.Close()
		out, err := svc.PurgeTrash(ctx, store.PurgeSpec{AssetIDs: req.AssetIDs, FolderIDs: req.FolderIDs, All: req.All, Before: req.Before})
		if err != nil {
			fmt.Fprintln(stderr, err)
			return 1
		}
		resp = out.Response
	}
	// Being asked to delete something that is not there is a mistake worth a word. Emptying an empty trash is not.
	missed := !req.All && resp.AssetCount+resp.FolderCount+len(resp.Kept) == 0
	if missed {
		fmt.Fprintln(stderr, "nothing with this id is in the trash")
	}
	if jsonOut {
		if code := writeJSON(stdout, stderr, resp); code != 0 || !missed {
			return code
		}
		return 1
	}
	fmt.Fprintf(stdout, "deleted %d asset(s) and %d folder(s) for good, %d bytes freed, %d kept\n", resp.AssetCount, resp.FolderCount, resp.FreedBytes, len(resp.Kept))
	if missed {
		return 1
	}
	return 0
}
