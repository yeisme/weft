package client

import (
	"context"
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"strings"

	"github.com/yeisme/weft/pkg/apitypes"
)

// ListEvidenceOptions holds query filters for GET /api/v1/vault/evidence.
type ListEvidenceOptions struct {
	AssetID     string
	SolutionRef string
	Role        string
	Locale      string
	QA          string
	Canonical   *bool
	Limit       int
}

// GetCollection calls GET /api/v1/vault/collections/{id}.
func (c *Client) GetCollection(ctx context.Context, collectionID string) (apitypes.CollectionDTO, error) {
	if strings.TrimSpace(collectionID) == "" {
		return apitypes.CollectionDTO{}, fmt.Errorf("collection id is required")
	}
	var out apitypes.CollectionDTO
	path := fmt.Sprintf("/api/v1/vault/collections/%s", url.PathEscape(strings.TrimSpace(collectionID)))
	_, err := c.doJSON(ctx, http.MethodGet, path, nil, nil, &out)
	return out, err
}

// ListRecipes calls GET /api/v1/repos/{r}/recipes.
func (c *Client) ListRecipes(ctx context.Context, repoID string) (apitypes.ListRecipesResponse, error) {
	if strings.TrimSpace(repoID) == "" {
		return apitypes.ListRecipesResponse{}, fmt.Errorf("repository id is required")
	}
	var out apitypes.ListRecipesResponse
	path := fmt.Sprintf("/api/v1/repos/%s/recipes", url.PathEscape(strings.TrimSpace(repoID)))
	_, err := c.doJSON(ctx, http.MethodGet, path, nil, nil, &out)
	return out, err
}

// GetRecipe calls GET /api/v1/repos/{r}/recipes/{id}.
func (c *Client) GetRecipe(ctx context.Context, repoID, recipeID string) (apitypes.RecipeDetailDTO, error) {
	if strings.TrimSpace(repoID) == "" || strings.TrimSpace(recipeID) == "" {
		return apitypes.RecipeDetailDTO{}, fmt.Errorf("repository id and recipe id are required")
	}
	var out apitypes.RecipeDetailDTO
	path := fmt.Sprintf("/api/v1/repos/%s/recipes/%s", url.PathEscape(strings.TrimSpace(repoID)), url.PathEscape(strings.TrimSpace(recipeID)))
	_, err := c.doJSON(ctx, http.MethodGet, path, nil, nil, &out)
	return out, err
}

// CheckRecipe calls POST /api/v1/repos/{r}/recipes/{id}:check.
func (c *Client) CheckRecipe(ctx context.Context, repoID, recipeID string) (apitypes.CheckRecipeResponse, error) {
	if strings.TrimSpace(repoID) == "" || strings.TrimSpace(recipeID) == "" {
		return apitypes.CheckRecipeResponse{}, fmt.Errorf("repository id and recipe id are required")
	}
	var out apitypes.CheckRecipeResponse
	path := fmt.Sprintf("/api/v1/repos/%s/recipes/%s:check", url.PathEscape(strings.TrimSpace(repoID)), url.PathEscape(strings.TrimSpace(recipeID)))
	_, err := c.doJSON(ctx, http.MethodPost, path, nil, nil, &out)
	return out, err
}

// ListEvidence calls GET /api/v1/vault/evidence.
func (c *Client) ListEvidence(ctx context.Context, q ListEvidenceOptions) (apitypes.ListEvidenceResponse, error) {
	params := url.Values{}
	if v := strings.TrimSpace(q.AssetID); v != "" {
		params.Set("asset_id", v)
	}
	if v := strings.TrimSpace(q.SolutionRef); v != "" {
		params.Set("solution_ref", v)
	}
	if v := strings.TrimSpace(q.Role); v != "" {
		params.Set("role", v)
	}
	if v := strings.TrimSpace(q.Locale); v != "" {
		params.Set("locale", v)
	}
	if v := strings.TrimSpace(q.QA); v != "" {
		params.Set("qa", v)
	}
	if q.Canonical != nil {
		params.Set("canonical", strconv.FormatBool(*q.Canonical))
	}
	if q.Limit > 0 {
		params.Set("limit", strconv.Itoa(q.Limit))
	}
	path := "/api/v1/vault/evidence"
	if encoded := params.Encode(); encoded != "" {
		path += "?" + encoded
	}
	var out apitypes.ListEvidenceResponse
	_, err := c.doJSON(ctx, http.MethodGet, path, nil, nil, &out)
	return out, err
}

// EvidenceSummary fetches the preferred cover and recent outputs for each solution.
func (c *Client) EvidenceSummary(ctx context.Context, repoID string) (apitypes.EvidenceSummaryResponse, error) {
	path := "/api/v1/vault/evidence/summary"
	if repoID != "" {
		path += "?repo_id=" + url.QueryEscape(repoID)
	}
	var out apitypes.EvidenceSummaryResponse
	_, err := c.doJSON(ctx, http.MethodGet, path, nil, nil, &out)
	return out, err
}

// GetEvidence calls GET /api/v1/vault/evidence/{id}.
func (c *Client) GetEvidence(ctx context.Context, evidenceID string) (apitypes.RenderEvidenceDTO, error) {
	if strings.TrimSpace(evidenceID) == "" {
		return apitypes.RenderEvidenceDTO{}, fmt.Errorf("evidence id is required")
	}
	var out apitypes.RenderEvidenceDTO
	path := fmt.Sprintf("/api/v1/vault/evidence/%s", url.PathEscape(strings.TrimSpace(evidenceID)))
	_, err := c.doJSON(ctx, http.MethodGet, path, nil, nil, &out)
	return out, err
}

// RecordEvidence calls POST /api/v1/vault/evidence (append-only, immutable).
func (c *Client) RecordEvidence(ctx context.Context, req apitypes.RecordEvidenceRequest) (apitypes.RenderEvidenceDTO, error) {
	var out apitypes.RenderEvidenceDTO
	_, err := c.doJSON(ctx, http.MethodPost, "/api/v1/vault/evidence", req, nil, &out)
	return out, err
}
