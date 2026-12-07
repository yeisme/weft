package client

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/url"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/yeisme/weft/pkg/apitypes"
)

const defaultStreamTimeout = 2 * time.Minute

type IngestAssetOptions struct {
	Title, Note, Summary, Stage, SourceType, SourceURL, SourceLabel, Language, Rights, Sensitivity, CollectionID string
	Tags                                                                                                         []string
}

type ListAssetsOptions struct {
	Query, Stage, MediaKind, SourceType, Tag, CollectionID, Sort, Cursor string
	Limit                                                                int
}

type MediaCapability struct {
	URL       string    `json:"url"`
	Cap       string    `json:"cap,omitempty"`
	ExpiresAt time.Time `json:"expires_at"`
	AssetID   string    `json:"asset_id,omitempty"`
	Variant   string    `json:"variant,omitempty"`
}

type AssetContentStream struct {
	Body                            io.ReadCloser
	ContentType, ETag, CacheControl string
	ContentLength                   int64
	StatusCode                      int
	Header                          http.Header
	cancel                          context.CancelFunc
}

func (s *AssetContentStream) Close() error {
	if s == nil {
		return nil
	}
	var err error
	if s.Body != nil {
		err = s.Body.Close()
	}
	if s.cancel != nil {
		s.cancel()
	}
	return err
}

func (c *Client) IngestAsset(ctx context.Context, reader io.Reader, filename string, opts IngestAssetOptions) (apitypes.IngestAssetResponse, error) {
	if reader == nil {
		return apitypes.IngestAssetResponse{}, fmt.Errorf("ingest reader is required")
	}
	safeName := sanitizeUploadFilename(filename)
	reqCtx, cancel := c.withStreamTimeout(ctx)
	defer cancel()
	pr, pw := io.Pipe()
	mw := multipart.NewWriter(pw)
	go func() {
		var wErr error
		for _, kv := range [][2]string{
			{"title", opts.Title}, {"note", opts.Note}, {"summary", opts.Summary}, {"stage", opts.Stage},
			{"source_type", opts.SourceType}, {"source_url", opts.SourceURL}, {"source_label", opts.SourceLabel},
			{"language", opts.Language}, {"rights", opts.Rights}, {"sensitivity", opts.Sensitivity}, {"collection_id", opts.CollectionID},
		} {
			if v := strings.TrimSpace(kv[1]); v != "" {
				if wErr = mw.WriteField(kv[0], v); wErr != nil {
					break
				}
			}
		}
		if wErr == nil && len(opts.Tags) > 0 {
			wErr = mw.WriteField("tags", strings.Join(opts.Tags, ","))
		}
		if wErr == nil {
			var part io.Writer
			if part, wErr = mw.CreateFormFile("file", safeName); wErr == nil {
				_, wErr = io.Copy(part, reader)
			}
		}
		if cErr := mw.Close(); cErr != nil && wErr == nil {
			wErr = cErr
		}
		if wErr != nil {
			_ = pw.CloseWithError(wErr)
			return
		}
		_ = pw.Close()
	}()
	req, err := http.NewRequestWithContext(reqCtx, http.MethodPost, c.baseURL+"/api/v1/vault/assets:ingest", pr)
	if err != nil {
		_ = pr.Close()
		return apitypes.IngestAssetResponse{}, err
	}
	req.Header.Set("Content-Type", mw.FormDataContentType())
	if c.token != "" {
		req.Header.Set(TokenHeaderName, c.token)
	}
	resp, err := c.httpClient.Do(req)
	if err != nil {
		_ = pr.Close()
		return apitypes.IngestAssetResponse{}, err
	}
	defer resp.Body.Close()
	respBytes, err := io.ReadAll(resp.Body)
	if err != nil {
		return apitypes.IngestAssetResponse{}, err
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return apitypes.IngestAssetResponse{}, parseAPIError(resp.StatusCode, respBytes)
	}
	var out apitypes.IngestAssetResponse
	return out, json.Unmarshal(respBytes, &out)
}

func (c *Client) ListAssets(ctx context.Context, q ListAssetsOptions) (apitypes.ListAssetsResponse, error) {
	params := url.Values{}
	for _, kv := range [][2]string{
		{"q", q.Query}, {"stage", q.Stage}, {"type", q.MediaKind}, {"source", q.SourceType},
		{"tag", q.Tag}, {"collection_id", q.CollectionID}, {"sort", q.Sort}, {"cursor", q.Cursor},
	} {
		if kv[1] != "" {
			params.Set(kv[0], kv[1])
		}
	}
	if q.Limit > 0 {
		params.Set("limit", strconv.Itoa(q.Limit))
	}
	path := "/api/v1/vault/assets"
	if enc := params.Encode(); enc != "" {
		path += "?" + enc
	}
	return doTyped[apitypes.ListAssetsResponse](c, ctx, http.MethodGet, path, nil)
}

func (c *Client) GetAsset(ctx context.Context, assetID string) (apitypes.AssetDTO, string, error) {
	var out apitypes.AssetDTO
	hdr, err := c.doJSON(ctx, http.MethodGet, "/api/v1/vault/assets/"+url.PathEscape(assetID), nil, nil, &out)
	if err != nil {
		return apitypes.AssetDTO{}, "", err
	}
	etag := hdr.Get("ETag")
	if etag == "" {
		etag = out.ETag
	}
	return out, etag, nil
}

func (c *Client) OpenAssetContent(ctx context.Context, assetID, variant string) (*AssetContentStream, error) {
	if strings.TrimSpace(assetID) == "" {
		return nil, fmt.Errorf("asset id is required")
	}
	reqCtx, cancel := c.withStreamTimeout(ctx)
	path := fmt.Sprintf("/api/v1/vault/assets/%s/content", url.PathEscape(assetID))
	if v := strings.TrimSpace(variant); v != "" {
		path += "?variant=" + url.QueryEscape(v)
	}
	req, err := http.NewRequestWithContext(reqCtx, http.MethodGet, c.baseURL+path, nil)
	if err != nil {
		cancel()
		return nil, err
	}
	if c.token != "" {
		req.Header.Set(TokenHeaderName, c.token)
	}
	resp, err := c.httpClient.Do(req)
	if err != nil {
		cancel()
		return nil, err
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 64<<10))
		_ = resp.Body.Close()
		cancel()
		return nil, parseAPIError(resp.StatusCode, body)
	}
	return &AssetContentStream{
		Body: resp.Body, ContentType: resp.Header.Get("Content-Type"), ContentLength: resp.ContentLength,
		ETag: resp.Header.Get("ETag"), CacheControl: resp.Header.Get("Cache-Control"),
		StatusCode: resp.StatusCode, Header: resp.Header.Clone(), cancel: cancel,
	}, nil
}

type VaultGCResponse struct {
	Retention  string   `json:"retention"`
	SweptCount int      `json:"swept_count"`
	SweptBlobs []string `json:"swept_blobs"`
}

func (c *Client) RequestMediaCap(ctx context.Context, assetID, variant string) (MediaCapability, error) {
	if strings.TrimSpace(variant) == "" {
		variant = "original"
	}
	return doTyped[MediaCapability](c, ctx, http.MethodPost, "/api/v1/vault/media-cap", map[string]string{
		"asset_id": strings.TrimSpace(assetID), "variant": variant,
	})
}

func (c *Client) VaultGC(ctx context.Context, retention time.Duration) (VaultGCResponse, error) {
	var req struct {
		RetentionSeconds int64 `json:"retention_seconds,omitempty"`
	}
	if retention > 0 {
		req.RetentionSeconds = max(1, int64(retention/time.Second))
	}
	return doTyped[VaultGCResponse](c, ctx, http.MethodPost, "/api/v1/admin/vault/gc", req)
}

func (c *Client) withStreamTimeout(ctx context.Context) (context.Context, context.CancelFunc) {
	if ctx == nil {
		ctx = context.Background()
	}
	if _, ok := ctx.Deadline(); ok {
		return ctx, func() {}
	}
	return context.WithTimeout(ctx, max(c.timeout, defaultStreamTimeout))
}

func sanitizeUploadFilename(name string) string {
	base := strings.Map(func(r rune) rune {
		if r < 0x20 || r == 0x7f || r == '"' || r == '/' || r == '\\' {
			return -1
		}
		return r
	}, filepath.Base(strings.ReplaceAll(strings.TrimSpace(name), "\\", "/")))
	if base == "" || base == "." || base == ".." {
		return "upload.bin"
	}
	return base
}
