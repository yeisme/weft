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

// IngestAssetOptions supplies optional metadata when streaming media into the Vault.
type IngestAssetOptions struct {
	Kind           string
	Slot           string
	ViewID         string
	Title          string
	Note           string
	Rights         string
	Sensitivity    string
	SourceLabel    string
	Tags           []apitypes.AssetTagDTO
	IdempotencyKey string
}

// ListAssetsOptions holds query filters for GET /api/v1/vault/assets.
type ListAssetsOptions struct {
	Query       string
	Slot        string
	Tag         string
	QA          string
	Kind        string
	ViewID      string
	Rights      string
	Sensitivity string
	Cursor      string
	Limit       int
}

// ListLinksOptions holds query filters for GET /api/v1/vault/links.
type ListLinksOptions struct {
	AssetID     string
	RepoID      string
	SolutionRef string
	Role        string
	Locale      string
	Purpose     string
}

// MediaCapability is returned by POST /api/v1/vault/media-cap for Channel 2
// loopback capability streaming (originals / >8 MiB / video Range).
type MediaCapability struct {
	URL       string    `json:"url"`
	Cap       string    `json:"cap,omitempty"`
	ExpiresAt time.Time `json:"expires_at"`
	AssetID   string    `json:"asset_id,omitempty"`
	Variant   string    `json:"variant,omitempty"`
}

// AssetContentStream holds an open streaming response body for an asset variant.
// Callers MUST call Close when finished reading.
type AssetContentStream struct {
	Body          io.ReadCloser
	ContentType   string
	ContentLength int64
	ETag          string
	CacheControl  string
	StatusCode    int
	Header        http.Header
	cancel        context.CancelFunc
}

// Close closes the underlying HTTP response body and releases any timeout context.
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

// IngestAsset streams bytes from reader directly into POST /api/v1/vault/assets:ingest
// as multipart/form-data without buffering the full payload in memory. Only the
// sanitized basename of filename is transmitted; host directory paths are stripped.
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
		writeField := func(name, val string) error {
			val = strings.TrimSpace(val)
			if val == "" {
				return nil
			}
			return mw.WriteField(name, val)
		}

		var writeErr error
		for _, kv := range [][2]string{
			{"kind", opts.Kind},
			{"slot", opts.Slot},
			{"view_id", opts.ViewID},
			{"title", opts.Title},
			{"note", opts.Note},
			{"rights", opts.Rights},
			{"sensitivity", opts.Sensitivity},
			{"source_label", opts.SourceLabel},
		} {
			if err := writeField(kv[0], kv[1]); err != nil {
				writeErr = err
				break
			}
		}
		if writeErr == nil && len(opts.Tags) > 0 {
			rawTags, err := json.Marshal(opts.Tags)
			if err != nil {
				writeErr = err
			} else {
				writeErr = mw.WriteField("tags", string(rawTags))
			}
		}
		if writeErr == nil {
			part, err := mw.CreateFormFile("file", safeName)
			if err != nil {
				writeErr = err
			} else if _, err := io.Copy(part, reader); err != nil {
				writeErr = err
			}
		}
		if closeErr := mw.Close(); closeErr != nil && writeErr == nil {
			writeErr = closeErr
		}
		if writeErr != nil {
			_ = pw.CloseWithError(writeErr)
			return
		}
		_ = pw.Close()
	}()

	req, err := http.NewRequestWithContext(reqCtx, http.MethodPost, c.baseURL+"/api/v1/vault/assets:ingest", pr)
	if err != nil {
		_ = pr.Close()
		return apitypes.IngestAssetResponse{}, fmt.Errorf("build ingest request: %w", err)
	}
	req.Header.Set("Content-Type", mw.FormDataContentType())
	if c.token != "" {
		req.Header.Set(TokenHeaderName, c.token)
	}
	if idem := strings.TrimSpace(opts.IdempotencyKey); idem != "" {
		req.Header.Set("Idempotency-Key", idem)
	}

	resp, err := c.httpClient.Do(req)
	if err != nil {
		_ = pr.Close()
		return apitypes.IngestAssetResponse{}, err
	}
	defer resp.Body.Close()

	respBytes, err := io.ReadAll(resp.Body)
	if err != nil {
		return apitypes.IngestAssetResponse{}, fmt.Errorf("read ingest response: %w", err)
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return apitypes.IngestAssetResponse{}, parseAPIError(resp.StatusCode, respBytes)
	}

	var out apitypes.IngestAssetResponse
	if err := json.Unmarshal(respBytes, &out); err != nil {
		return apitypes.IngestAssetResponse{}, fmt.Errorf("decode ingest response: %w", err)
	}
	return out, nil
}

// ListAssets calls GET /api/v1/vault/assets.
func (c *Client) ListAssets(ctx context.Context, q ListAssetsOptions) (apitypes.ListAssetsResponse, error) {
	params := url.Values{}
	if q.Query != "" {
		params.Set("q", q.Query)
	}
	if q.Slot != "" {
		params.Set("slot", q.Slot)
	}
	if q.Tag != "" {
		params.Set("tag", q.Tag)
	}
	if q.QA != "" {
		params.Set("qa", q.QA)
	}
	if q.Kind != "" {
		params.Set("kind", q.Kind)
	}
	if q.ViewID != "" {
		params.Set("view_id", q.ViewID)
	}
	if q.Rights != "" {
		params.Set("rights", q.Rights)
	}
	if q.Sensitivity != "" {
		params.Set("sensitivity", q.Sensitivity)
	}
	if q.Cursor != "" {
		params.Set("cursor", q.Cursor)
	}
	if q.Limit > 0 {
		params.Set("limit", strconv.Itoa(q.Limit))
	}

	path := "/api/v1/vault/assets"
	if encoded := params.Encode(); encoded != "" {
		path += "?" + encoded
	}
	var out apitypes.ListAssetsResponse
	_, err := c.doJSON(ctx, http.MethodGet, path, nil, nil, &out)
	return out, err
}

// GetAsset calls GET /api/v1/vault/assets/{id} and returns the asset DTO and ETag.
func (c *Client) GetAsset(ctx context.Context, assetID string) (apitypes.AssetDTO, string, error) {
	var out apitypes.AssetDTO
	path := fmt.Sprintf("/api/v1/vault/assets/%s", url.PathEscape(assetID))
	hdr, err := c.doJSON(ctx, http.MethodGet, path, nil, nil, &out)
	if err != nil {
		return apitypes.AssetDTO{}, "", err
	}
	etag := hdr.Get("ETag")
	if etag == "" {
		etag = out.ETag
	}
	return out, etag, nil
}

// PatchAsset calls PATCH /api/v1/vault/assets/{id} with If-Match optimistic locking.
func (c *Client) PatchAsset(ctx context.Context, assetID, ifMatch string, req apitypes.UpdateAssetRequest) (apitypes.AssetDTO, string, error) {
	headers := map[string]string{}
	if strings.TrimSpace(ifMatch) != "" {
		headers["If-Match"] = strings.TrimSpace(ifMatch)
	}
	var out apitypes.AssetDTO
	path := fmt.Sprintf("/api/v1/vault/assets/%s", url.PathEscape(assetID))
	hdr, err := c.doJSON(ctx, http.MethodPatch, path, req, headers, &out)
	if err != nil {
		return apitypes.AssetDTO{}, "", err
	}
	etag := hdr.Get("ETag")
	if etag == "" {
		etag = out.ETag
	}
	return out, etag, nil
}

// DeleteAsset calls DELETE /api/v1/vault/assets/{id} with If-Match optimistic locking.
func (c *Client) DeleteAsset(ctx context.Context, assetID, ifMatch string) error {
	headers := map[string]string{}
	if strings.TrimSpace(ifMatch) != "" {
		headers["If-Match"] = strings.TrimSpace(ifMatch)
	}
	path := fmt.Sprintf("/api/v1/vault/assets/%s", url.PathEscape(assetID))
	_, err := c.doJSON(ctx, http.MethodDelete, path, nil, headers, nil)
	return err
}

// OpenAssetContent opens a streaming response for GET /api/v1/vault/assets/{id}/content?variant=...
// (used by desktop/handler.go for same-origin /media/{asset_id}/{variant} and CopyAsset).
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
		return nil, fmt.Errorf("build asset content request: %w", err)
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
		Body:          resp.Body,
		ContentType:   resp.Header.Get("Content-Type"),
		ContentLength: resp.ContentLength,
		ETag:          resp.Header.Get("ETag"),
		CacheControl:  resp.Header.Get("Cache-Control"),
		StatusCode:    resp.StatusCode,
		Header:        resp.Header.Clone(),
		cancel:        cancel,
	}, nil
}

// RequestMediaCap calls POST /api/v1/vault/media-cap to obtain a short-lived
// scoped HMAC capability URL on the daemon's loopback media server.
func (c *Client) RequestMediaCap(ctx context.Context, assetID, variant string) (MediaCapability, error) {
	if strings.TrimSpace(assetID) == "" {
		return MediaCapability{}, fmt.Errorf("asset id is required")
	}
	req := struct {
		AssetID string `json:"asset_id"`
		Variant string `json:"variant,omitempty"`
	}{
		AssetID: strings.TrimSpace(assetID),
		Variant: strings.TrimSpace(variant),
	}
	var out MediaCapability
	_, err := c.doJSON(ctx, http.MethodPost, "/api/v1/vault/media-cap", req, nil, &out)
	return out, err
}

// ListLinks calls GET /api/v1/vault/links.
func (c *Client) ListLinks(ctx context.Context, q ListLinksOptions) (apitypes.ListTemplateAssetLinksResponse, error) {
	params := url.Values{}
	if q.AssetID != "" {
		params.Set("asset_id", q.AssetID)
	}
	if q.RepoID != "" {
		params.Set("repo_id", q.RepoID)
	}
	if q.SolutionRef != "" {
		params.Set("solution_ref", q.SolutionRef)
	}
	if q.Role != "" {
		params.Set("role", q.Role)
	}
	if q.Locale != "" {
		params.Set("locale", q.Locale)
	}
	if q.Purpose != "" {
		params.Set("purpose", q.Purpose)
	}

	path := "/api/v1/vault/links"
	if encoded := params.Encode(); encoded != "" {
		path += "?" + encoded
	}
	var out apitypes.ListTemplateAssetLinksResponse
	_, err := c.doJSON(ctx, http.MethodGet, path, nil, nil, &out)
	return out, err
}

// CreateLink calls POST /api/v1/vault/links.
func (c *Client) CreateLink(ctx context.Context, req apitypes.CreateTemplateAssetLinkRequest) (apitypes.TemplateAssetLinkDTO, error) {
	var out apitypes.TemplateAssetLinkDTO
	_, err := c.doJSON(ctx, http.MethodPost, "/api/v1/vault/links", req, nil, &out)
	return out, err
}

// DeleteLink calls DELETE /api/v1/vault/links/{id}.
func (c *Client) DeleteLink(ctx context.Context, linkID string) error {
	path := fmt.Sprintf("/api/v1/vault/links/%s", url.PathEscape(linkID))
	_, err := c.doJSON(ctx, http.MethodDelete, path, nil, nil, nil)
	return err
}

// ListCollections calls GET /api/v1/vault/collections with an optional kind filter.
func (c *Client) ListCollections(ctx context.Context, kind string) (apitypes.ListCollectionsResponse, error) {
	path := "/api/v1/vault/collections"
	if k := strings.TrimSpace(kind); k != "" {
		path += "?kind=" + url.QueryEscape(k)
	}
	var out apitypes.ListCollectionsResponse
	_, err := c.doJSON(ctx, http.MethodGet, path, nil, nil, &out)
	return out, err
}

// CreateCollection calls POST /api/v1/vault/collections.
func (c *Client) CreateCollection(ctx context.Context, req apitypes.CreateCollectionRequest) (apitypes.CollectionDTO, error) {
	var out apitypes.CollectionDTO
	_, err := c.doJSON(ctx, http.MethodPost, "/api/v1/vault/collections", req, nil, &out)
	return out, err
}

// UpsertCollectionItem calls PUT /api/v1/vault/collections/{id}/items and
// returns the updated CollectionDTO (matching httpapi/vault.go).
func (c *Client) UpsertCollectionItem(ctx context.Context, collectionID string, req apitypes.UpsertCollectionItemRequest) (apitypes.CollectionDTO, error) {
	var out apitypes.CollectionDTO
	path := fmt.Sprintf("/api/v1/vault/collections/%s/items", url.PathEscape(collectionID))
	_, err := c.doJSON(ctx, http.MethodPut, path, req, nil, &out)
	return out, err
}

// DeleteCollectionItem calls DELETE /api/v1/vault/collections/{id}/items/{asset_id}.
func (c *Client) DeleteCollectionItem(ctx context.Context, collectionID, assetID string) error {
	path := fmt.Sprintf("/api/v1/vault/collections/%s/items/%s", url.PathEscape(collectionID), url.PathEscape(assetID))
	_, err := c.doJSON(ctx, http.MethodDelete, path, nil, nil, nil)
	return err
}

// VaultGCResponse is returned by POST /api/v1/admin/vault/gc.
type VaultGCResponse struct {
	Retention  string   `json:"retention"`
	SweptCount int      `json:"swept_count"`
	SweptBlobs []string `json:"swept_blobs"`
}

// VaultGC calls POST /api/v1/admin/vault/gc to sweep expired unreferenced blobs
// through the single-writer daemon.
func (c *Client) VaultGC(ctx context.Context, retention time.Duration) (VaultGCResponse, error) {
	req := struct {
		RetentionSeconds int64 `json:"retention_seconds,omitempty"`
	}{}
	if retention > 0 {
		req.RetentionSeconds = int64(retention / time.Second)
		if req.RetentionSeconds <= 0 {
			req.RetentionSeconds = 1
		}
	}
	var out VaultGCResponse
	_, err := c.doJSON(ctx, http.MethodPost, "/api/v1/admin/vault/gc", req, nil, &out)
	return out, err
}

func (c *Client) withStreamTimeout(ctx context.Context) (context.Context, context.CancelFunc) {
	if ctx == nil {
		ctx = context.Background()
	}
	if _, hasDeadline := ctx.Deadline(); hasDeadline {
		return ctx, func() {}
	}
	timeout := c.timeout
	if timeout < defaultStreamTimeout {
		timeout = defaultStreamTimeout
	}
	return context.WithTimeout(ctx, timeout)
}

func sanitizeUploadFilename(name string) string {
	// Normalize both POSIX and Windows separators before taking basename so
	// absolute paths never cross the wire.
	cleaned := strings.ReplaceAll(strings.TrimSpace(name), "\\", "/")
	base := filepath.Base(cleaned)
	base = strings.Map(func(r rune) rune {
		if r < 0x20 || r == 0x7f || r == '"' || r == '/' || r == '\\' {
			return -1
		}
		return r
	}, base)
	if base == "" || base == "." || base == ".." {
		return "upload.bin"
	}
	return base
}
