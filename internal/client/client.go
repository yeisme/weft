// Package client provides a typed HTTP/UDS control-plane client for Weft's
// /api/v1 API. It depends ONLY on Go stdlib and pkg/apitypes so nested modules
// (such as desktop/) can import it without crossing domain/kernel boundaries.
package client

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/yeisme/weft/pkg/apitypes"
)

const (
	// DefaultTimeout is applied when a caller supplies a context without a deadline.
	DefaultTimeout = 15 * time.Second
	// TokenHeaderName matches httpapi's X-Weft-Token authentication header.
	TokenHeaderName = "X-Weft-Token"
)

// Options configures a typed Weft control-plane Client.
type Options struct {
	// Endpoint accepts http://127.0.0.1:port, https://..., or unix:///path/to/weftd.sock
	// (ready for M2 UDS transport swap).
	Endpoint   string
	Token      string
	Timeout    time.Duration
	Transport  http.RoundTripper
	HTTPClient *http.Client
}

// DependencyStatus mirrors GET /api/v1/dependencies sanitized items.
type DependencyStatus struct {
	Name    string `json:"name"`
	Found   bool   `json:"found"`
	Version string `json:"version,omitempty"`
	Source  string `json:"source,omitempty"`
	Detail  string `json:"detail,omitempty"`
}

// ListSolutionsOptions holds optional query filters for ListSolutions.
type ListSolutionsOptions struct {
	Query    string
	Category string
	Tag      string
	Maturity string
	Consumer string
	Modality string
	Cursor   string
	Limit    int
}

// APIError is returned when the Weft server responds with a non-2xx ErrorEnvelope.
type APIError struct {
	StatusCode int
	Code       string
	Message    string
	Details    map[string]any
	Retryable  bool
}

// Error implements error.
func (e *APIError) Error() string {
	if e == nil {
		return ""
	}
	if e.Code == "" {
		return fmt.Sprintf("HTTP %d: %s", e.StatusCode, e.Message)
	}
	return fmt.Sprintf("%s (HTTP %d): %s", e.Code, e.StatusCode, e.Message)
}

// IsCode reports whether err wraps a client *APIError with the specified code.
func IsCode(err error, code string) bool {
	var apiErr *APIError
	return errors.As(err, &apiErr) && apiErr.Code == code
}

// Client is a typed client for Weft's /api/v1 control-plane API.
type Client struct {
	endpoint   string
	baseURL    string
	token      string
	timeout    time.Duration
	transport  http.RoundTripper
	httpClient *http.Client
}

// New constructs a Client configured for loopback HTTP or Unix Domain Socket endpoints.
func New(opts Options) (*Client, error) {
	ep := strings.TrimSpace(opts.Endpoint)
	if ep == "" {
		return nil, fmt.Errorf("client endpoint is required")
	}

	timeout := opts.Timeout
	if timeout <= 0 {
		timeout = DefaultTimeout
	}

	baseURL, transport, err := resolveEndpointTransport(ep, opts.Transport)
	if err != nil {
		return nil, err
	}

	hc := opts.HTTPClient
	if hc == nil {
		hc = &http.Client{
			Transport: transport,
		}
	} else if transport != nil && hc.Transport == nil {
		clone := *hc
		clone.Transport = transport
		hc = &clone
	}

	return &Client{
		endpoint:   ep,
		baseURL:    baseURL,
		token:      strings.TrimSpace(opts.Token),
		timeout:    timeout,
		transport:  hc.Transport,
		httpClient: hc,
	}, nil
}

// Endpoint returns the original configured endpoint string (unix://... or http(s)://...).
func (c *Client) Endpoint() string {
	if c == nil {
		return ""
	}
	return c.endpoint
}

// BaseURL returns the normalized HTTP base URL used by the underlying RoundTripper.
func (c *Client) BaseURL() string {
	if c == nil {
		return ""
	}
	return c.baseURL
}

// Token returns the configured X-Weft-Token value, if any.
func (c *Client) Token() string {
	if c == nil {
		return ""
	}
	return c.token
}

// Transport returns the underlying HTTP RoundTripper (configured for UDS or TCP).
func (c *Client) Transport() http.RoundTripper {
	if c == nil {
		return nil
	}
	if c.transport != nil {
		return c.transport
	}
	return http.DefaultTransport
}

// CloseIdleConnections closes any idle keep-alive connections on the underlying transport.
func (c *Client) CloseIdleConnections() {
	if c == nil || c.httpClient == nil {
		return
	}
	c.httpClient.CloseIdleConnections()
}

// NewEndpointTransport constructs a base URL and http.RoundTripper suitable for
// dialing or reverse-proxying to either a Unix Domain Socket (unix://...) or an
// HTTP(S) control-plane endpoint.
func NewEndpointTransport(endpoint string) (string, http.RoundTripper, error) {
	baseURL, tr, err := resolveEndpointTransport(strings.TrimSpace(endpoint), nil)
	if err != nil {
		return "", nil, err
	}
	if tr == nil {
		tr = http.DefaultTransport.(*http.Transport).Clone()
	}
	return baseURL, tr, nil
}

func resolveEndpointTransport(ep string, custom http.RoundTripper) (string, http.RoundTripper, error) {
	if strings.HasPrefix(ep, "unix://") || strings.HasPrefix(ep, "/") {
		sockPath := strings.TrimPrefix(ep, "unix://")
		if strings.TrimSpace(sockPath) == "" {
			return "", nil, fmt.Errorf("unix socket path is empty")
		}
		if custom != nil {
			return "http://localhost", custom, nil
		}
		dialer := &net.Dialer{Timeout: 5 * time.Second}
		tr := &http.Transport{
			DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
				return dialer.DialContext(ctx, "unix", sockPath)
			},
			MaxIdleConns:        32,
			MaxIdleConnsPerHost: 32,
			IdleConnTimeout:     60 * time.Second,
		}
		return "http://localhost", tr, nil
	}

	u, err := url.Parse(ep)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return "", nil, fmt.Errorf("invalid endpoint %q", ep)
	}
	return strings.TrimRight(ep, "/"), custom, nil
}

// Health calls GET /api/v1/health.
func (c *Client) Health(ctx context.Context) (apitypes.HealthResponse, error) {
	var out apitypes.HealthResponse
	_, err := c.doJSON(ctx, http.MethodGet, "/api/v1/health", nil, nil, &out)
	return out, err
}

// Dependencies calls GET /api/v1/dependencies.
func (c *Client) Dependencies(ctx context.Context) ([]DependencyStatus, error) {
	var out struct {
		Items []DependencyStatus `json:"items"`
	}
	_, err := c.doJSON(ctx, http.MethodGet, "/api/v1/dependencies", nil, nil, &out)
	return out.Items, err
}

// ListRepos calls GET /api/v1/repos.
func (c *Client) ListRepos(ctx context.Context) ([]apitypes.RepoDTO, error) {
	var out apitypes.ListReposResponse
	_, err := c.doJSON(ctx, http.MethodGet, "/api/v1/repos", nil, nil, &out)
	return out.Items, err
}

// RegisterRepoByPathRequest registers a local repository directory from a
// trusted native host (such as the MyGo desktop directory picker) over the
// authenticated local control plane.
type RegisterRepoByPathRequest struct {
	Path         string `json:"path"`
	ID           string `json:"id,omitempty"`
	DisplayLabel string `json:"display_label,omitempty"`
	Description  string `json:"description,omitempty"`
	RemoteHost   string `json:"remote_host,omitempty"`
	RemoteRef    string `json:"remote_ref,omitempty"`
	Scaffold     bool   `json:"scaffold,omitempty"`
	InitGit      bool   `json:"init_git,omitempty"`
}

// RegisterRepo calls POST /api/v1/repos.
func (c *Client) RegisterRepo(ctx context.Context, req apitypes.RegisterRepoRequest) (apitypes.RepoDTO, error) {
	var out apitypes.RepoDTO
	_, err := c.doJSON(ctx, http.MethodPost, "/api/v1/repos", req, nil, &out)
	return out, err
}

// RegisterRepoByPath calls POST /api/v1/admin/repos for trusted native hosts
// (e.g., MyGo desktop PickRepository) that selected a directory via an OS
// dialog and verified repository.json locally in Go.
func (c *Client) RegisterRepoByPath(ctx context.Context, req RegisterRepoByPathRequest) (apitypes.RepoDTO, error) {
	if strings.TrimSpace(req.Path) == "" {
		return apitypes.RepoDTO{}, fmt.Errorf("repository path is required")
	}
	var out apitypes.RepoDTO
	_, err := c.doJSON(ctx, http.MethodPost, "/api/v1/admin/repos", req, nil, &out)
	return out, err
}

// DeleteRepo calls DELETE /api/v1/repos/{r}.
func (c *Client) DeleteRepo(ctx context.Context, repoID string) error {
	path := fmt.Sprintf("/api/v1/repos/%s", url.PathEscape(repoID))
	_, err := c.doJSON(ctx, http.MethodDelete, path, nil, nil, nil)
	return err
}

// RepoStatus calls GET /api/v1/repos/{r}/status.
func (c *Client) RepoStatus(ctx context.Context, repoID string) (apitypes.RepoStatusDTO, error) {
	var out apitypes.RepoStatusDTO
	path := fmt.Sprintf("/api/v1/repos/%s/status", url.PathEscape(repoID))
	_, err := c.doJSON(ctx, http.MethodGet, path, nil, nil, &out)
	return out, err
}

// RepoFacets calls GET /api/v1/repos/{r}/facets.
func (c *Client) RepoFacets(ctx context.Context, repoID string) (apitypes.RepoFacetsDTO, error) {
	var out apitypes.RepoFacetsDTO
	path := fmt.Sprintf("/api/v1/repos/%s/facets", url.PathEscape(repoID))
	_, err := c.doJSON(ctx, http.MethodGet, path, nil, nil, &out)
	return out, err
}

// ListSolutions calls GET /api/v1/repos/{r}/solutions.
func (c *Client) ListSolutions(ctx context.Context, repoID string, q ListSolutionsOptions) (apitypes.ListSolutionsResponse, error) {
	params := url.Values{}
	if q.Query != "" {
		params.Set("q", q.Query)
	}
	if q.Category != "" {
		params.Set("category", q.Category)
	}
	if q.Tag != "" {
		params.Set("tag", q.Tag)
	}
	if q.Maturity != "" {
		params.Set("maturity", q.Maturity)
	}
	if q.Consumer != "" {
		params.Set("consumer", q.Consumer)
	}
	if q.Modality != "" {
		params.Set("modality", q.Modality)
	}
	if q.Cursor != "" {
		params.Set("cursor", q.Cursor)
	}
	if q.Limit > 0 {
		params.Set("limit", strconv.Itoa(q.Limit))
	}

	path := fmt.Sprintf("/api/v1/repos/%s/solutions", url.PathEscape(repoID))
	if encoded := params.Encode(); encoded != "" {
		path += "?" + encoded
	}
	var out apitypes.ListSolutionsResponse
	_, err := c.doJSON(ctx, http.MethodGet, path, nil, nil, &out)
	return out, err
}

// GetSolution calls GET /api/v1/repos/{r}/solutions/{pkg}/{id} and returns the DTO and ETag.
func (c *Client) GetSolution(ctx context.Context, repoID, pkg, id string) (apitypes.SolutionDetailDTO, string, error) {
	var out apitypes.SolutionDetailDTO
	path := fmt.Sprintf("/api/v1/repos/%s/solutions/%s/%s", url.PathEscape(repoID), url.PathEscape(pkg), url.PathEscape(id))
	hdr, err := c.doJSON(ctx, http.MethodGet, path, nil, nil, &out)
	if err != nil {
		return apitypes.SolutionDetailDTO{}, "", err
	}
	etag := hdr.Get("ETag")
	if etag == "" {
		etag = out.Revision.ETag
	}
	return out, etag, nil
}

// CreateSolution calls POST /api/v1/repos/{r}/solutions with optional Idempotency-Key.
func (c *Client) CreateSolution(ctx context.Context, repoID string, req apitypes.CreateSolutionRequest, idempotencyKey string) (apitypes.CreateSolutionResponse, error) {
	var headers map[string]string
	if strings.TrimSpace(idempotencyKey) != "" {
		headers = map[string]string{"Idempotency-Key": strings.TrimSpace(idempotencyKey)}
	}
	var out apitypes.CreateSolutionResponse
	path := fmt.Sprintf("/api/v1/repos/%s/solutions", url.PathEscape(repoID))
	_, err := c.doJSON(ctx, http.MethodPost, path, req, headers, &out)
	return out, err
}

// DeleteSolution calls DELETE /api/v1/repos/{r}/solutions/{pkg}/{id} with If-Match.
func (c *Client) DeleteSolution(ctx context.Context, repoID, pkg, id, ifMatch string) error {
	headers := map[string]string{}
	if strings.TrimSpace(ifMatch) != "" {
		headers["If-Match"] = strings.TrimSpace(ifMatch)
	}
	path := fmt.Sprintf("/api/v1/repos/%s/solutions/%s/%s", url.PathEscape(repoID), url.PathEscape(pkg), url.PathEscape(id))
	_, err := c.doJSON(ctx, http.MethodDelete, path, nil, headers, nil)
	return err
}

// GetFile calls GET /api/v1/repos/{r}/solutions/{pkg}/{id}/files/{rel...} as JSON FileContentDTO.
func (c *Client) GetFile(ctx context.Context, repoID, pkg, id, relPath string) (apitypes.FileContentDTO, string, error) {
	var out apitypes.FileContentDTO
	path := fileEndpointPath(repoID, pkg, id, relPath)
	hdr, err := c.doJSON(ctx, http.MethodGet, path, nil, map[string]string{"Accept": "application/json"}, &out)
	if err != nil {
		return apitypes.FileContentDTO{}, "", err
	}
	etag := hdr.Get("ETag")
	if etag == "" {
		etag = out.ETag
	}
	return out, etag, nil
}

// GetFileRaw fetches exact file bytes via Accept: text/plain and returns the bytes and ETag.
func (c *Client) GetFileRaw(ctx context.Context, repoID, pkg, id, relPath string) ([]byte, string, error) {
	path := fileEndpointPath(repoID, pkg, id, relPath)
	body, hdr, err := c.doRaw(ctx, http.MethodGet, path, nil, "", map[string]string{"Accept": "text/plain"})
	if err != nil {
		return nil, "", err
	}
	return body, hdr.Get("ETag"), nil
}

// PutFile atomically writes exact raw bytes to a whitelisted human file with If-Match.
func (c *Client) PutFile(ctx context.Context, repoID, pkg, id, relPath string, content []byte, ifMatch string) (apitypes.PutFileResponse, error) {
	headers := map[string]string{}
	if strings.TrimSpace(ifMatch) != "" {
		headers["If-Match"] = strings.TrimSpace(ifMatch)
	}
	path := fileEndpointPath(repoID, pkg, id, relPath)
	respBody, _, err := c.doRaw(ctx, http.MethodPut, path, content, "text/plain; charset=utf-8", headers)
	if err != nil {
		return apitypes.PutFileResponse{}, err
	}
	var out apitypes.PutFileResponse
	if err := json.Unmarshal(respBody, &out); err != nil {
		return apitypes.PutFileResponse{}, fmt.Errorf("decode put file response: %w", err)
	}
	return out, nil
}

// PutFileJSON writes a whitelisted human file using the JSON PutFileRequest envelope.
func (c *Client) PutFileJSON(ctx context.Context, repoID, pkg, id, relPath string, content string, ifMatch string) (apitypes.PutFileResponse, error) {
	headers := map[string]string{}
	if strings.TrimSpace(ifMatch) != "" {
		headers["If-Match"] = strings.TrimSpace(ifMatch)
	}
	var out apitypes.PutFileResponse
	path := fileEndpointPath(repoID, pkg, id, relPath)
	_, err := c.doJSON(ctx, http.MethodPut, path, apitypes.PutFileRequest{Content: content}, headers, &out)
	return out, err
}

// ApplyCommands calls POST /api/v1/repos/{r}/solutions/{pkg}/{id}:apply.
func (c *Client) ApplyCommands(ctx context.Context, repoID, pkg, id, ifMatch string, req apitypes.ApplyCommandsRequest) (apitypes.ApplyCommandsResponse, error) {
	headers := map[string]string{}
	if strings.TrimSpace(ifMatch) != "" {
		headers["If-Match"] = strings.TrimSpace(ifMatch)
	}
	var out apitypes.ApplyCommandsResponse
	path := fmt.Sprintf("/api/v1/repos/%s/solutions/%s/%s:apply", url.PathEscape(repoID), url.PathEscape(pkg), url.PathEscape(id))
	_, err := c.doJSON(ctx, http.MethodPost, path, req, headers, &out)
	return out, err
}

// Preview calls POST /api/v1/repos/{r}/preview.
func (c *Client) Preview(ctx context.Context, repoID string, req apitypes.PreviewRequest) (apitypes.PreviewResponse, error) {
	var out apitypes.PreviewResponse
	path := fmt.Sprintf("/api/v1/repos/%s/preview", url.PathEscape(repoID))
	_, err := c.doJSON(ctx, http.MethodPost, path, req, nil, &out)
	return out, err
}

// CreateJob calls POST /api/v1/repos/{r}/jobs (returns 202 JobDTO).
func (c *Client) CreateJob(ctx context.Context, repoID string, req apitypes.CreateJobRequest) (apitypes.JobDTO, error) {
	var out apitypes.JobDTO
	path := fmt.Sprintf("/api/v1/repos/%s/jobs", url.PathEscape(repoID))
	_, err := c.doJSON(ctx, http.MethodPost, path, req, nil, &out)
	return out, err
}

// GetJob calls GET /api/v1/jobs/{id}.
func (c *Client) GetJob(ctx context.Context, jobID string) (apitypes.JobDTO, error) {
	var out apitypes.JobDTO
	path := fmt.Sprintf("/api/v1/jobs/%s", url.PathEscape(jobID))
	_, err := c.doJSON(ctx, http.MethodGet, path, nil, nil, &out)
	return out, err
}

// CancelJob calls DELETE /api/v1/jobs/{id}.
func (c *Client) CancelJob(ctx context.Context, jobID string) error {
	path := fmt.Sprintf("/api/v1/jobs/%s", url.PathEscape(jobID))
	_, err := c.doJSON(ctx, http.MethodDelete, path, nil, nil, nil)
	return err
}

// Check triggers a catalog/consumer validation job for repoID via POST /api/v1/repos/{r}/jobs.
func (c *Client) Check(ctx context.Context, repoID string) (apitypes.JobDTO, error) {
	return c.CreateJob(ctx, repoID, apitypes.CreateJobRequest{
		Kind: "validate",
	})
}

// AdminDrain calls POST /api/v1/admin/drain for graceful version-skew upgrades.
func (c *Client) AdminDrain(ctx context.Context) (apitypes.DrainResponse, error) {
	var out apitypes.DrainResponse
	_, err := c.doJSON(ctx, http.MethodPost, "/api/v1/admin/drain", nil, nil, &out)
	return out, err
}

// Drain is a compatibility alias for AdminDrain.
func (c *Client) Drain(ctx context.Context) (apitypes.DrainResponse, error) {
	return c.AdminDrain(ctx)
}

func (c *Client) doJSON(ctx context.Context, method, path string, reqPayload any, headers map[string]string, dst any) (http.Header, error) {
	var bodyBytes []byte
	contentType := ""
	if reqPayload != nil {
		var buf bytes.Buffer
		enc := json.NewEncoder(&buf)
		enc.SetEscapeHTML(false)
		if err := enc.Encode(reqPayload); err != nil {
			return nil, fmt.Errorf("encode request body: %w", err)
		}
		bodyBytes = buf.Bytes()
		contentType = "application/json; charset=utf-8"
	}

	respBytes, hdr, err := c.doRaw(ctx, method, path, bodyBytes, contentType, headers)
	if err != nil {
		return hdr, err
	}
	if dst != nil && len(bytes.TrimSpace(respBytes)) > 0 {
		if err := json.Unmarshal(respBytes, dst); err != nil {
			return hdr, fmt.Errorf("decode response body: %w", err)
		}
	}
	return hdr, nil
}

func (c *Client) doRaw(ctx context.Context, method, path string, body []byte, contentType string, headers map[string]string) ([]byte, http.Header, error) {
	reqCtx, cancel := c.withDefaultTimeout(ctx)
	defer cancel()

	var bodyReader io.Reader
	if body != nil {
		bodyReader = bytes.NewReader(body)
	}
	req, err := http.NewRequestWithContext(reqCtx, method, c.baseURL+path, bodyReader)
	if err != nil {
		return nil, nil, fmt.Errorf("build request: %w", err)
	}
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}
	if c.token != "" {
		req.Header.Set(TokenHeaderName, c.token)
	}
	for k, v := range headers {
		req.Header.Set(k, v)
	}

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, nil, err
	}
	defer resp.Body.Close()

	respBytes, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, resp.Header, fmt.Errorf("read response body: %w", err)
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, resp.Header, parseAPIError(resp.StatusCode, respBytes)
	}
	return respBytes, resp.Header, nil
}

func (c *Client) withDefaultTimeout(ctx context.Context) (context.Context, context.CancelFunc) {
	if ctx == nil {
		ctx = context.Background()
	}
	if _, hasDeadline := ctx.Deadline(); hasDeadline {
		return ctx, func() {}
	}
	return context.WithTimeout(ctx, c.timeout)
}

func parseAPIError(status int, body []byte) error {
	var env apitypes.ErrorEnvelope
	if err := json.Unmarshal(body, &env); err == nil && env.Error.Code != "" {
		return &APIError{
			StatusCode: status,
			Code:       env.Error.Code,
			Message:    env.Error.Message,
			Details:    env.Error.Details,
			Retryable:  env.Error.Retryable,
		}
	}
	return &APIError{
		StatusCode: status,
		Message:    strings.TrimSpace(string(body)),
	}
}

func fileEndpointPath(repoID, pkg, id, relPath string) string {
	return fmt.Sprintf(
		"/api/v1/repos/%s/solutions/%s/%s/files/%s",
		url.PathEscape(repoID),
		url.PathEscape(pkg),
		url.PathEscape(id),
		encodeRelPath(relPath),
	)
}

func encodeRelPath(rel string) string {
	parts := strings.Split(strings.TrimPrefix(rel, "/"), "/")
	for i, p := range parts {
		parts[i] = url.PathEscape(p)
	}
	return strings.Join(parts, "/")
}
