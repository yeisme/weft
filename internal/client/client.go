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
	"strings"
	"time"

	"github.com/yeisme/weft/pkg/apitypes"
)

const (
	DefaultTimeout  = 15 * time.Second
	TokenHeaderName = "X-Weft-Token"
)

type Options struct {
	Endpoint   string
	Token      string
	Timeout    time.Duration
	Transport  http.RoundTripper
	HTTPClient *http.Client
}

type APIError struct {
	StatusCode int
	Code       string
	Message    string
	Details    map[string]any
	Retryable  bool
}

func (e *APIError) Error() string {
	if e == nil {
		return ""
	}
	if e.Code == "" {
		return fmt.Sprintf("HTTP %d: %s", e.StatusCode, e.Message)
	}
	return fmt.Sprintf("%s (HTTP %d): %s", e.Code, e.StatusCode, e.Message)
}

func IsCode(err error, code string) bool {
	var apiErr *APIError
	return errors.As(err, &apiErr) && apiErr.Code == code
}

type Client struct {
	endpoint, baseURL, token string
	timeout                  time.Duration
	transport                http.RoundTripper
	httpClient               *http.Client
}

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
		hc = &http.Client{Transport: transport}
	} else if transport != nil && hc.Transport == nil {
		clone := *hc
		clone.Transport = transport
		hc = &clone
	}
	return &Client{endpoint: ep, baseURL: baseURL, token: strings.TrimSpace(opts.Token), timeout: timeout, transport: hc.Transport, httpClient: hc}, nil
}

func (c *Client) Endpoint() string {
	if c == nil {
		return ""
	}
	return c.endpoint
}
func (c *Client) BaseURL() string {
	if c == nil {
		return ""
	}
	return c.baseURL
}
func (c *Client) Token() string {
	if c == nil {
		return ""
	}
	return c.token
}
func (c *Client) Transport() http.RoundTripper {
	if c == nil {
		return nil
	}
	if c.transport != nil {
		return c.transport
	}
	return http.DefaultTransport
}
func (c *Client) CloseIdleConnections() {
	if c != nil && c.httpClient != nil {
		c.httpClient.CloseIdleConnections()
	}
}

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
		sockPath := strings.TrimSpace(strings.TrimPrefix(ep, "unix://"))
		if sockPath == "" {
			return "", nil, fmt.Errorf("unix socket path is empty")
		}
		if custom != nil {
			return "http://localhost", custom, nil
		}
		return "http://localhost", &http.Transport{
			DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
				var d net.Dialer
				return d.DialContext(ctx, "unix", sockPath)
			},
			MaxIdleConns: 16, IdleConnTimeout: 30 * time.Second, TLSHandshakeTimeout: 5 * time.Second,
		}, nil
	}
	u, err := url.Parse(ep)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return "", nil, fmt.Errorf("invalid endpoint %q (expected http://, https://, or unix://)", ep)
	}
	return strings.TrimRight(u.String(), "/"), custom, nil
}

func doTyped[T any](c *Client, ctx context.Context, method, path string, body any) (T, error) {
	var out T
	_, err := c.doJSON(ctx, method, path, body, nil, &out)
	return out, err
}

func (c *Client) Health(ctx context.Context) (apitypes.HealthResponse, error) {
	return doTyped[apitypes.HealthResponse](c, ctx, http.MethodGet, "/api/v1/health", nil)
}
func (c *Client) Drain(ctx context.Context) (apitypes.DrainResponse, error) {
	return doTyped[apitypes.DrainResponse](c, ctx, http.MethodPost, "/api/v1/admin/drain", nil)
}
func (c *Client) AdminDrain(ctx context.Context) (apitypes.DrainResponse, error) { return c.Drain(ctx) }
func (c *Client) Insights(ctx context.Context) (apitypes.CreatorInsightsResponse, error) {
	return doTyped[apitypes.CreatorInsightsResponse](c, ctx, http.MethodGet, "/api/v1/insights", nil)
}
func (c *Client) Facets(ctx context.Context) (apitypes.VaultFacetsResponse, error) {
	return doTyped[apitypes.VaultFacetsResponse](c, ctx, http.MethodGet, "/api/v1/vault/facets", nil)
}
func (c *Client) CaptureSnippet(ctx context.Context, req apitypes.CaptureSnippetRequest) (apitypes.CaptureSnippetResponse, error) {
	return doTyped[apitypes.CaptureSnippetResponse](c, ctx, http.MethodPost, "/api/v1/capture/snippet", req)
}
func (c *Client) CaptureURL(ctx context.Context, req apitypes.CaptureURLRequest) (apitypes.CaptureURLResponse, error) {
	return doTyped[apitypes.CaptureURLResponse](c, ctx, http.MethodPost, "/api/v1/capture/url", req)
}
func (c *Client) CaptureThought(ctx context.Context, req apitypes.CaptureThoughtRequest) (apitypes.CaptureThoughtResponse, error) {
	return doTyped[apitypes.CaptureThoughtResponse](c, ctx, http.MethodPost, "/api/v1/capture/thought", req)
}
func (c *Client) ListShareSeries(ctx context.Context) (apitypes.ListShareSeriesResponse, error) {
	return doTyped[apitypes.ListShareSeriesResponse](c, ctx, http.MethodGet, "/api/v1/shares", nil)
}
func (c *Client) GetShareSeries(ctx context.Context, id string) (apitypes.ShareSeriesDTO, error) {
	return doTyped[apitypes.ShareSeriesDTO](c, ctx, http.MethodGet, "/api/v1/shares/"+url.PathEscape(id), nil)
}
func (c *Client) ListShareCodes(ctx context.Context, seriesID string) (apitypes.ListShareCodesResponse, error) {
	return doTyped[apitypes.ListShareCodesResponse](c, ctx, http.MethodGet, "/api/v1/shares/"+url.PathEscape(seriesID)+"/codes", nil)
}
func (c *Client) CreateShareCode(ctx context.Context, seriesID string, req apitypes.CreateShareCodeRequest) (apitypes.ShareCodeDTO, error) {
	return doTyped[apitypes.ShareCodeDTO](c, ctx, http.MethodPost, "/api/v1/shares/"+url.PathEscape(seriesID)+"/codes", req)
}
func (c *Client) RevokeShareCode(ctx context.Context, seriesID, codeID string) error {
	_, err := c.doJSON(ctx, http.MethodPost, "/api/v1/shares/"+url.PathEscape(seriesID)+"/codes/"+url.PathEscape(codeID)+"/revoke", nil, nil, nil)
	return err
}
func (c *Client) AuditShare(ctx context.Context, req apitypes.ShareAuditRequest) (apitypes.ShareAuditResponse, error) {
	return doTyped[apitypes.ShareAuditResponse](c, ctx, http.MethodPost, "/api/v1/shares:audit", req)
}
func (c *Client) ListShareVersions(ctx context.Context, seriesID string) (apitypes.ListShareVersionsResponse, error) {
	return doTyped[apitypes.ListShareVersionsResponse](c, ctx, http.MethodGet, "/api/v1/shares/"+url.PathEscape(seriesID)+"/versions", nil)
}
func (c *Client) ExportShare(ctx context.Context, req apitypes.ShareExportRequest) ([]byte, http.Header, error) {
	reqCtx, cancel := c.withTimeout(ctx)
	defer cancel()
	raw, err := json.Marshal(req)
	if err != nil {
		return nil, nil, err
	}
	httpReq, err := http.NewRequestWithContext(reqCtx, http.MethodPost, c.baseURL+"/api/v1/shares:export", bytes.NewReader(raw))
	if err != nil {
		return nil, nil, err
	}
	httpReq.Header.Set("Content-Type", "application/json")
	httpReq.Header.Set("Accept", "application/zip")
	if c.token != "" {
		httpReq.Header.Set(TokenHeaderName, c.token)
	}
	resp, err := c.httpClient.Do(httpReq)
	if err != nil {
		return nil, nil, err
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, resp.Header, err
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, resp.Header, parseAPIError(resp.StatusCode, body)
	}
	return body, resp.Header, nil
}
func (c *Client) ListTags(ctx context.Context) (apitypes.ListTagsResponse, error) {
	return doTyped[apitypes.ListTagsResponse](c, ctx, http.MethodGet, "/api/v1/tags", nil)
}
func (c *Client) RenameTag(ctx context.Context, from, to string) (apitypes.TagMutateResponse, error) {
	return doTyped[apitypes.TagMutateResponse](c, ctx, http.MethodPost, "/api/v1/tags:rename", apitypes.RenameTagRequest{From: from, To: to})
}
func (c *Client) MergeTags(ctx context.Context, sources []string, target string) (apitypes.TagMutateResponse, error) {
	return doTyped[apitypes.TagMutateResponse](c, ctx, http.MethodPost, "/api/v1/tags:merge", apitypes.MergeTagsRequest{Sources: sources, Target: target})
}
func (c *Client) ListSkills(ctx context.Context) ([]apitypes.CreatorSkillDTO, error) {
	r, err := doTyped[struct {
		Items []apitypes.CreatorSkillDTO `json:"items"`
	}](c, ctx, http.MethodGet, "/api/v1/skills", nil)
	return r.Items, err
}
func (c *Client) RunSkill(ctx context.Context, slug string, req apitypes.RunSkillRequest) (apitypes.SkillRunDTO, error) {
	return doTyped[apitypes.SkillRunDTO](c, ctx, http.MethodPost, "/api/v1/skills/"+url.PathEscape(slug)+":run", req)
}
func (c *Client) ApplyProposal(ctx context.Context, runID, proposalID string) (apitypes.ApplyProposalResponse, error) {
	return doTyped[apitypes.ApplyProposalResponse](c, ctx, http.MethodPost, "/api/v1/agent/runs/"+url.PathEscape(runID)+":apply-proposal", apitypes.ApplyProposalRequest{ProposalID: proposalID})
}
func (c *Client) BatchAssets(ctx context.Context, req apitypes.BatchAssetsRequest) (apitypes.BatchAssetsResponse, error) {
	return doTyped[apitypes.BatchAssetsResponse](c, ctx, http.MethodPost, "/api/v1/vault/assets:batch", req)
}

func (c *Client) CallMCPJSONRPC(ctx context.Context, payload []byte) ([]byte, error) {
	reqCtx, cancel := c.withTimeout(ctx)
	defer cancel()
	req, err := http.NewRequestWithContext(reqCtx, http.MethodPost, c.baseURL+"/api/v1/mcp", bytes.NewReader(payload))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	if c.token != "" {
		req.Header.Set(TokenHeaderName, c.token)
	}
	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, err
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, parseAPIError(resp.StatusCode, body)
	}
	return body, nil
}

func (c *Client) withTimeout(ctx context.Context) (context.Context, context.CancelFunc) {
	if ctx == nil {
		ctx = context.Background()
	}
	if _, ok := ctx.Deadline(); ok {
		return ctx, func() {}
	}
	return context.WithTimeout(ctx, c.timeout)
}

func (c *Client) doJSON(ctx context.Context, method, path string, body any, extraHeaders map[string]string, out any) (http.Header, error) {
	reqCtx, cancel := c.withTimeout(ctx)
	defer cancel()
	var reader io.Reader
	if body != nil {
		raw, err := json.Marshal(body)
		if err != nil {
			return nil, fmt.Errorf("encode request: %w", err)
		}
		reader = bytes.NewReader(raw)
	}
	req, err := http.NewRequestWithContext(reqCtx, method, c.baseURL+path, reader)
	if err != nil {
		return nil, err
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if c.token != "" {
		req.Header.Set(TokenHeaderName, c.token)
	}
	for k, v := range extraHeaders {
		if v != "" {
			req.Header.Set(k, v)
		}
	}
	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	respBytes, err := io.ReadAll(resp.Body)
	if err != nil {
		return resp.Header, err
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return resp.Header, parseAPIError(resp.StatusCode, respBytes)
	}
	if out != nil && len(bytes.TrimSpace(respBytes)) > 0 {
		if err := json.Unmarshal(respBytes, out); err != nil {
			return resp.Header, fmt.Errorf("decode response: %w", err)
		}
	}
	return resp.Header, nil
}

func parseAPIError(status int, body []byte) error {
	var env apitypes.ErrorEnvelope
	if json.Unmarshal(body, &env) == nil && env.Error.Code != "" {
		return &APIError{StatusCode: status, Code: env.Error.Code, Message: env.Error.Message, Details: env.Error.Details, Retryable: env.Error.Retryable}
	}
	return &APIError{StatusCode: status, Code: "HTTP_ERROR", Message: strings.TrimSpace(string(body))}
}
