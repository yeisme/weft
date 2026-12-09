package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"net/url"
	"strings"

	replica "github.com/yeisme/weft/internal/sync"
	api "github.com/yeisme/weft/pkg/apitypes"
)

func runSync(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		return usageErr(stderr, "usage: weft sync <status|pair|now|conflicts>")
	}
	fs := flag.NewFlagSet("sync "+args[0], flag.ContinueOnError)
	fs.SetOutput(stderr)
	local := fs.Bool("no-daemon", false, "open local vault directly")
	asJSON := fs.Bool("json", false, "JSON output")
	endpoint := fs.String("endpoint", "", "remote pairing endpoint")
	code := fs.String("code", "", "six-digit pairing code")
	public := fs.String("public-url", "", "local pairing endpoint")
	peer := fs.String("peer", "", "peer ID")
	all := fs.Bool("all", false, "include resolved conflicts")
	if err := fs.Parse(reorderFlags(args[1:], map[string]bool{"endpoint": true, "code": true, "public-url": true, "peer": true})); err != nil {
		return flagExit(err)
	}
	sub := args[0]
	method, path := "GET", ""
	var input any
	switch sub {
	case "status":
		path = "/api/v1/runtime/info"
	case "conflicts":
		path = "/api/v1/sync/conflicts"
		if *all {
			path += "?status=all"
		}
	case "pair":
		method = "POST"
		path = "/api/v1/sync/pairing:create"
		if *code != "" || *endpoint != "" {
			if *code == "" || *endpoint == "" {
				return usageErr(stderr, "pair requires both --endpoint and --code")
			}
			path = "/api/v1/sync/pairing:claim"
			input = map[string]string{"endpoint_url": *endpoint, "pair_code": *code}
		}
	case "now":
		method = "POST"
		if *peer == "" {
			*peer = fs.Arg(0)
		}
		if *peer != "" {
			path = "/api/v1/sync/peers/" + url.PathEscape(*peer) + ":sync"
		}
	default:
		return usageErr(stderr, "unknown sync command")
	}
	var out any
	var err error
	if cli := tryLeader(ctx, *local); cli != nil {
		defer cli.CloseIdleConnections()
		if sub == "now" && path == "" {
			var ps struct{ Peers []api.SyncDeviceDTO }
			err = daemonJSON(ctx, cli, "GET", "/api/v1/sync/peers", nil, &ps)
			results := []api.SyncResultDTO{}
			for _, p := range ps.Peers {
				if err != nil {
					break
				}
				var result api.SyncResultDTO
				err = daemonJSON(ctx, cli, "POST", "/api/v1/sync/peers/"+url.PathEscape(p.ID)+":sync", nil, &result)
				results = append(results, result)
			}
			out = results
		} else {
			err = daemonJSON(ctx, cli, method, path, input, &out)
		}
	} else {
		b, openErr := openLocalForAgent(ctx, sub == "status" || sub == "conflicts")
		if openErr != nil {
			return failErr(stderr, openErr)
		}
		defer b.Close()
		e := replica.New(b.Vault.Store(), b.Vault.CAS(), b.Creds, nil, nil)
		defer e.Close()
		e.PublicURL = *public
		switch sub {
		case "status":
			out, err = e.Info(ctx)
		case "conflicts":
			status := "open"
			if *all {
				status = "all"
			}
			var cs []api.SyncConflictDTO
			cs, err = e.Store.Conflicts(ctx, status)
			count := 0
			for _, c := range cs {
				if c.Status == "open" {
					count++
				}
			}
			out = map[string]any{"conflicts": cs, "open_count": count}
		case "pair":
			if *code == "" {
				out, err = e.CreatePairing(ctx)
			} else {
				p, claimErr := e.ClaimPairing(ctx, *endpoint, *code)
				out, err = map[string]any{"peer": p}, claimErr
			}
		case "now":
			if *peer != "" {
				out, err = e.Sync(ctx, *peer)
			} else {
				var ps []api.SyncDeviceDTO
				ps, err = e.Peers(ctx)
				results := []api.SyncResultDTO{}
				for _, p := range ps {
					if err != nil {
						break
					}
					var result api.SyncResultDTO
					result, err = e.Sync(ctx, p.ID)
					results = append(results, result)
				}
				out = results
			}
		}
	}
	if err != nil {
		return failErr(stderr, err)
	}
	if *asJSON {
		return writeJSON(stdout, stderr, out)
	}
	// Keep the full sync receipt available in terminal output.
	raw, err := json.MarshalIndent(out, "", "  ")
	if err != nil {
		return failErr(stderr, err)
	}
	fmt.Fprintln(stdout, strings.TrimSpace(string(raw)))
	return 0
}
