package client

import (
	"context"
	"net/http"
	"net/url"

	"github.com/yeisme/weft/pkg/apitypes"
)

func (c *Client) ListWatchFolders(ctx context.Context) (apitypes.ListWatchFoldersResponse, error) {
	return doTyped[apitypes.ListWatchFoldersResponse](c, ctx, http.MethodGet, "/api/v1/watch/folders", nil)
}

func (c *Client) AddWatchFolder(ctx context.Context, req apitypes.CreateWatchFolderRequest) (apitypes.WatchFolderConfigDTO, error) {
	return doTyped[apitypes.WatchFolderConfigDTO](c, ctx, http.MethodPost, "/api/v1/watch/folders", req)
}

func (c *Client) UpdateWatchFolder(ctx context.Context, id string, req apitypes.UpdateWatchFolderRequest) (apitypes.WatchFolderConfigDTO, error) {
	return doTyped[apitypes.WatchFolderConfigDTO](c, ctx, http.MethodPatch, "/api/v1/watch/folders/"+url.PathEscape(id), req)
}

func (c *Client) DeleteWatchFolder(ctx context.Context, id string) error {
	_, err := c.doJSON(ctx, http.MethodDelete, "/api/v1/watch/folders/"+url.PathEscape(id), nil, nil, nil)
	return err
}

type WatchScanResult struct {
	apitypes.WatchScanResultDTO
	SkippedTypes map[string]int `json:"skipped_types,omitempty"`
}

func (c *Client) ScanWatchFolder(ctx context.Context, id string) (WatchScanResult, error) {
	return doTyped[WatchScanResult](c, ctx, http.MethodPost, "/api/v1/watch/folders/"+url.PathEscape(id)+":scan", nil)
}

func (c *Client) StartCompanionPairing(ctx context.Context, req apitypes.CreatePairingChallengeRequest) (apitypes.PairingChallengeDTO, error) {
	return doTyped[apitypes.PairingChallengeDTO](c, ctx, http.MethodPost, "/api/v1/companion/pair:start", req)
}

func (c *Client) PollCompanionPairing(ctx context.Context, challengeID string) (apitypes.PairingChallengeDTO, error) {
	return doTyped[apitypes.PairingChallengeDTO](c, ctx, http.MethodGet, "/api/v1/companion/pair/"+url.PathEscape(challengeID), nil)
}

func (c *Client) ListCompanionClients(ctx context.Context, includeRevoked bool) (apitypes.ListCompanionClientsResponse, error) {
	path := "/api/v1/companion/clients"
	if includeRevoked {
		path += "?include_revoked=true"
	}
	return doTyped[apitypes.ListCompanionClientsResponse](c, ctx, http.MethodGet, path, nil)
}

func (c *Client) RevokeCompanionClient(ctx context.Context, id string) error {
	_, err := c.doJSON(ctx, http.MethodDelete, "/api/v1/companion/clients/"+url.PathEscape(id), nil, nil, nil)
	return err
}

func (c *Client) ListCollections(ctx context.Context) (apitypes.ListCollectionsResponse, error) {
	return doTyped[apitypes.ListCollectionsResponse](c, ctx, http.MethodGet, "/api/v1/vault/collections", nil)
}
