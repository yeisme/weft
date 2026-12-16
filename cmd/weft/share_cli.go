package main

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/base64"
	"encoding/csv"
	"encoding/json"
	"fmt"
	"io"
	"net/url"
	"os"
	"path/filepath"
	"strings"

	"github.com/yeisme/weft/internal/app"
	sharecrypto "github.com/yeisme/weft/internal/share"
	"github.com/yeisme/weft/internal/vault/pack"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

func runShare(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	return runShareWithContext(ctx, args, stdout, stderr)
}

func runShareWithContext(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		fmt.Fprintln(stderr, "share: expected ls, show, or codes")
		return 2
	}
	sub := args[0]
	if sub == "open" {
		return runShareOpen(ctx, args[1:], stdout, stderr)
	}
	if sub == "link" {
		return runShareLink(args[1:], stdout, stderr)
	}
	if sub != "ls" && sub != "list" && sub != "show" && sub != "codes" {
		if sub == "export" {
			return runShareExport(ctx, args[1:], stdout, stderr)
		}
		return usageErr(stderr, "weft share <ls|show|codes|link|export|open> [ID] [--label LABEL] [--revoke CODE_ID] [--site-url URL] [--csv] [--no-daemon] [--json]")
	}
	noDaemon, jsonOut, csvOut := false, false, false
	id, label, revokeID, siteURL := "", "", "", ""
	for i := 1; i < len(args); i++ {
		arg := args[i]
		switch {
		case arg == "--no-daemon":
			noDaemon = true
		case arg == "--json":
			jsonOut = true
		case arg == "--csv":
			csvOut = true
		case arg == "--site-url":
			if i+1 >= len(args) {
				return usageErr(stderr, "--site-url requires a URL")
			}
			i++
			siteURL = args[i]
		case strings.HasPrefix(arg, "--id="):
			id = strings.TrimPrefix(arg, "--id=")
		case strings.HasPrefix(arg, "--label="):
			label = strings.TrimPrefix(arg, "--label=")
		case arg == "--label":
			if i+1 >= len(args) {
				return usageErr(stderr, "--label requires a value")
			}
			i++
			label = args[i]
		case strings.HasPrefix(arg, "--site-url="):
			siteURL = strings.TrimPrefix(arg, "--site-url=")
		case strings.HasPrefix(arg, "--revoke="):
			revokeID = strings.TrimPrefix(arg, "--revoke=")
		case arg == "--revoke":
			if i+1 >= len(args) {
				return usageErr(stderr, "--revoke requires a code ID")
			}
			i++
			revokeID = args[i]
		case !strings.HasPrefix(arg, "-") && id == "":
			id = arg
		default:
			return usageErr(stderr, "weft share <ls|show|codes> [ID] [--label LABEL] [--revoke CODE_ID] [--site-url=URL] [--csv] [--no-daemon] [--json]")
		}
	}
	var items []apitypes.ShareSeriesDTO
	var one apitypes.ShareSeriesDTO
	var codes apitypes.ListShareCodesResponse
	var createdCode apitypes.ShareCodeDTO
	if cli := tryLeader(ctx, noDaemon); cli != nil {
		defer cli.CloseIdleConnections()
		if sub == "codes" {
			if id == "" {
				return usageErr(stderr, "weft share codes <SERIES_ID> [--label LABEL|--revoke CODE_ID]")
			}
			var err error
			if revokeID != "" {
				err = cli.RevokeShareCode(ctx, id, revokeID)
			} else if label != "" {
				createdCode, err = cli.CreateShareCode(ctx, id, apitypes.CreateShareCodeRequest{Label: label})
				createdCode.Link = shareCodeLink(siteURL, createdCode.Code)
			} else {
				codes, err = cli.ListShareCodes(ctx, id)
			}
			if err != nil {
				return failErr(stderr, err)
			}
		} else if sub == "show" {
			if id == "" {
				return usageErr(stderr, "weft share show <ID> [--json]")
			}
			var err error
			one, err = cli.GetShareSeries(ctx, id)
			if err != nil {
				return failErr(stderr, err)
			}
		} else {
			resp, err := cli.ListShareSeries(ctx)
			if err != nil {
				return failErr(stderr, err)
			}
			items = resp.Items
		}
	} else {
		b, err := openLocalForAgent(ctx, true)
		if err != nil {
			return failErr(stderr, err)
		}
		defer b.Close()
		if sub == "codes" {
			if id == "" {
				return usageErr(stderr, "weft share codes <SERIES_ID> [--label LABEL|--revoke CODE_ID]")
			}
			if revokeID != "" {
				if err := b.Vault.Store().RevokeShareCode(ctx, id, revokeID); err != nil {
					return failErr(stderr, err)
				}
			} else if label != "" {
				row, err := b.Vault.Store().CreateShareCode(ctx, id, label)
				if err != nil {
					return failErr(stderr, err)
				}
				createdCode = shareCodeCLI(row, true)
				createdCode.Link = shareCodeLink(siteURL, createdCode.Code)
			} else {
				rows, err := b.Vault.Store().ListShareCodes(ctx, id)
				if err != nil {
					return failErr(stderr, err)
				}
				for _, row := range rows {
					codes.Items = append(codes.Items, shareCodeCLI(row, false))
				}
			}
		} else if sub == "show" {
			if id == "" {
				return usageErr(stderr, "weft share show <ID> [--json]")
			}
			r, err := b.Vault.Store().GetShareSeries(ctx, id)
			if err != nil {
				return failErr(stderr, err)
			}
			one = shareSeriesCLI(r)
		} else {
			rows, err := b.Vault.Store().ListShareSeries(ctx)
			if err != nil {
				return failErr(stderr, err)
			}
			for _, row := range rows {
				items = append(items, shareSeriesCLI(row))
			}
		}
	}
	if sub == "codes" {
		if revokeID != "" {
			if jsonOut {
				return writeJSON(stdout, stderr, map[string]any{"revoked": true, "code_id": revokeID})
			}
			fmt.Fprintln(stdout, "revoked", revokeID)
			return 0
		}
		if label != "" {
			return printAny(stdout, stderr, jsonOut, createdCode, createdCode.ID+"\t"+createdCode.Label+"\t"+createdCode.Code+"\t"+createdCode.Link+"\n")
		}
		if jsonOut {
			return writeJSON(stdout, stderr, codes)
		}
		if csvOut {
			writer := csv.NewWriter(stdout)
			if err := writer.Write([]string{"id", "label", "created_at", "revoked_at", "link"}); err != nil {
				return failErr(stderr, err)
			}
			for _, code := range codes.Items {
				if err := writer.Write([]string{code.ID, code.Label, code.CreatedAt, code.RevokedAt, code.Link}); err != nil {
					return failErr(stderr, err)
				}
			}
			writer.Flush()
			if err := writer.Error(); err != nil {
				return failErr(stderr, err)
			}
			return 0
		}
		for _, code := range codes.Items {
			fmt.Fprintf(stdout, "%-26s %-18s revoked=%-5v\n", code.ID, code.Label, code.RevokedAt != "")
		}
		return 0
	}
	if sub == "show" {
		return printAny(stdout, stderr, jsonOut, one, fmt.Sprintf("%s\t%s\t%s\t%s\n", one.ID, one.Visibility, one.Locale, one.Title))
	}
	if jsonOut {
		return writeJSON(stdout, stderr, apitypes.ListShareSeriesResponse{Items: items})
	}
	for _, item := range items {
		fmt.Fprintf(stdout, "%-26s %-8s %-10s v%-3d %s\n", item.ID, item.Visibility, item.Locale, item.LatestVersion, item.Title)
	}
	fmt.Fprintf(stdout, "\nTotal: %d\n", len(items))
	return 0
}

func runShareLink(args []string, stdout, stderr io.Writer) int {
	code, siteURL := "", ""
	jsonOut := false
	for i := 0; i < len(args); i++ {
		switch {
		case args[i] == "--json":
			jsonOut = true
		case args[i] == "--code" && i+1 < len(args):
			i++
			code = args[i]
		case strings.HasPrefix(args[i], "--code="):
			code = strings.TrimPrefix(args[i], "--code=")
		case args[i] == "--site-url" && i+1 < len(args):
			i++
			siteURL = args[i]
		case strings.HasPrefix(args[i], "--site-url="):
			siteURL = strings.TrimPrefix(args[i], "--site-url=")
		default:
			return usageErr(stderr, "weft share link --site-url URL --code CODE [--json]")
		}
	}
	if siteURL == "" || code == "" {
		return usageErr(stderr, "weft share link --site-url URL --code CODE [--json]")
	}
	parsed, err := sharecrypto.ParseCode(code)
	if err != nil {
		return failErr(stderr, err)
	}
	link := shareCodeLink(siteURL, sharecrypto.FormatCode(parsed))
	return printAny(stdout, stderr, jsonOut, map[string]string{"link": link}, link+"\n")
}

func runShareOpen(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	path, code := "", ""
	jsonOut, dryRun := false, false
	for i := 0; i < len(args); i++ {
		arg := args[i]
		next := func() string {
			if i+1 >= len(args) {
				return ""
			}
			i++
			return args[i]
		}
		switch {
		case arg == "--json":
			jsonOut = true
		case arg == "--dry-run":
			dryRun = true
		case arg == "--code":
			code = next()
		case strings.HasPrefix(arg, "--code="):
			code = strings.TrimPrefix(arg, "--code=")
		case !strings.HasPrefix(arg, "-") && path == "":
			path = arg
		default:
			return usageErr(stderr, "weft share open FILE [--code CODE] [--dry-run] [--json]")
		}
	}
	if path == "" {
		return usageErr(stderr, "weft share open FILE [--code CODE] [--dry-run] [--json]")
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		return failErr(stderr, err)
	}
	zr, err := zip.NewReader(bytes.NewReader(raw), int64(len(raw)))
	if err != nil {
		return failErr(stderr, err)
	}
	files := map[string][]byte{}
	for _, f := range zr.File {
		if f.Name == "weft/site.json" || f.Name == "weft/sealed/content.enc" || f.Name == "weft/sealed/keys.json" || f.Name == "weft/content.weftpack" {
			rc, e := f.Open()
			if e != nil {
				return failErr(stderr, e)
			}
			files[f.Name], e = io.ReadAll(rc)
			rc.Close()
			if e != nil {
				return failErr(stderr, e)
			}
		}
	}
	var site struct {
		PackID  string `json:"pack_id"`
		Version uint32 `json:"version"`
	}
	var keys struct {
		Entries []struct {
			CodeID  string `json:"code_id"`
			Wrapped string `json:"wrapped"`
		} `json:"entries"`
	}
	var plain []byte
	if content, ok := files["weft/content.weftpack"]; ok && len(content) > 0 && code == "" {
		plain = content
	} else {
		if code == "" || len(files["weft/sealed/content.enc"]) == 0 || json.Unmarshal(files["weft/site.json"], &site) != nil || json.Unmarshal(files["weft/sealed/keys.json"], &keys) != nil {
			return failErr(stderr, fmt.Errorf("sealed share requires a valid code"))
		}
		codeBytes, err := sharecrypto.ParseCode(code)
		if err != nil {
			return failErr(stderr, err)
		}
		codeID := sharecrypto.CodeID(codeBytes)
		var wrapped []byte
		for _, entry := range keys.Entries {
			if entry.CodeID == codeID {
				wrapped, err = base64.RawURLEncoding.DecodeString(entry.Wrapped)
				break
			}
		}
		if len(wrapped) == 0 {
			return failErr(stderr, fmt.Errorf("invalid or revoked share code"))
		}
		cek, err := sharecrypto.UnwrapContentKey(codeBytes, site.PackID, site.Version, wrapped)
		if err != nil {
			return failErr(stderr, err)
		}
		plain, err = sharecrypto.DecryptContent(cek, site.PackID, site.Version, files["weft/sealed/content.enc"])
		if err != nil {
			return failErr(stderr, err)
		}
	}
	b, err := app.OpenLocal(ctx, "", !dryRun)
	if err != nil {
		return failErr(stderr, err)
	}
	defer b.Close()
	packer, err := pack.NewPackerFromService(b.Vault)
	if err != nil {
		return failErr(stderr, err)
	}
	result, err := packer.ImportFromReaderAt(ctx, bytes.NewReader(plain), int64(len(plain)), dryRun)
	if err != nil {
		return failErr(stderr, err)
	}
	return printAny(stdout, stderr, jsonOut, result, fmt.Sprintf("imported=%d blobs=%d dry_run=%v\n", result.Imported, result.BlobsImported, dryRun))
}

func runShareExport(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	projectID, seriesID, visibility, locale, outPath := "", "", "public", "bilingual", ""
	jsonOut, noDaemon := false, false
	for i := 0; i < len(args); i++ {
		arg := args[i]
		next := func() string {
			if i+1 >= len(args) {
				return ""
			}
			i++
			return args[i]
		}
		switch {
		case arg == "--json":
			jsonOut = true
		case arg == "--no-daemon":
			noDaemon = true
		case arg == "--project":
			projectID = next()
		case strings.HasPrefix(arg, "--project="):
			projectID = strings.TrimPrefix(arg, "--project=")
		case arg == "--series":
			seriesID = next()
		case strings.HasPrefix(arg, "--series="):
			seriesID = strings.TrimPrefix(arg, "--series=")
		case arg == "--visibility":
			visibility = next()
		case strings.HasPrefix(arg, "--visibility="):
			visibility = strings.TrimPrefix(arg, "--visibility=")
		case arg == "--locale":
			locale = next()
		case strings.HasPrefix(arg, "--locale="):
			locale = strings.TrimPrefix(arg, "--locale=")
		case arg == "--out":
			outPath = next()
		case strings.HasPrefix(arg, "--out="):
			outPath = strings.TrimPrefix(arg, "--out=")
		default:
			return usageErr(stderr, "weft share export --project ID [--visibility public|unlisted|sealed] [--out FILE] [--json]")
		}
	}
	if projectID == "" {
		return usageErr(stderr, "weft share export --project ID [--visibility public|unlisted|sealed] [--out FILE] [--json]")
	}
	if outPath == "" {
		outPath = "weft-share-" + projectID + ".weftpack"
	}
	if cli := tryLeader(ctx, noDaemon); cli != nil {
		defer cli.CloseIdleConnections()
		body, headers, err := cli.ExportShare(ctx, apitypes.ShareExportRequest{SourceKind: "project", SourceID: projectID, SeriesID: seriesID, Visibility: apitypes.ShareVisibility(visibility), Locale: locale})
		if err != nil {
			return failErr(stderr, err)
		}
		if err := os.MkdirAll(filepath.Dir(outPath), 0o755); err != nil && filepath.Dir(outPath) != "." {
			return failErr(stderr, err)
		}
		if err := os.WriteFile(outPath, body, 0o644); err != nil {
			return failErr(stderr, err)
		}
		result := map[string]any{"out": outPath, "bytes": len(body), "series_id": headers.Get("X-Weft-Share-Series"), "version": headers.Get("X-Weft-Share-Version"), "sha256": headers.Get("X-Weft-Share-SHA256"), "visibility": visibility}
		return printAny(stdout, stderr, jsonOut, result, fmt.Sprintf("wrote %s (%d bytes)\n", outPath, len(body)))
	}
	return failErr(stderr, fmt.Errorf("share export requires a running daemon"))
}

func shareSeriesCLI(r store.ShareSeriesRecord) apitypes.ShareSeriesDTO {
	return apitypes.ShareSeriesDTO{
		ID: r.ID, SourceKind: r.SourceKind, SourceID: r.SourceID, Title: r.Title,
		Visibility: apitypes.ShareVisibility(r.Visibility), Locale: r.Locale,
		SiteURL: r.SiteURL, LatestVersion: r.LatestVersion, CreatedAt: r.CreatedAt, UpdatedAt: r.UpdatedAt,
	}
}

func shareCodeCLI(r store.ShareCodeRecord, includeSecret bool) apitypes.ShareCodeDTO {
	out := apitypes.ShareCodeDTO{ID: r.ID, SeriesID: r.SeriesID, Label: r.Label, CreatedAt: r.CreatedAt, RevokedAt: r.RevokedAt}
	if includeSecret {
		out.Code = sharecrypto.FormatCode(r.Code)
	}
	return out
}

func shareCodeLink(siteURL, code string) string {
	if strings.TrimSpace(siteURL) == "" || strings.TrimSpace(code) == "" {
		return ""
	}
	parsed, err := url.Parse(strings.TrimSpace(siteURL))
	if err != nil || parsed.User != nil || (parsed.Scheme != "https" && !(parsed.Scheme == "http" && (parsed.Hostname() == "localhost" || parsed.Hostname() == "127.0.0.1" || parsed.Hostname() == "::1"))) {
		return ""
	}
	parsed.Fragment = "c=" + url.QueryEscape(code)
	return parsed.String()
}
