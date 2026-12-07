package client_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/client"
	"github.com/yeisme/weft/pkg/apitypes"
)

func TestClientHealthCaptureAndSearch(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/health":
			_ = json.NewEncoder(w).Encode(apitypes.HealthResponse{OK: true, Version: "0.8.0", API: 1, Role: "leader", Mode: "rw"})
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/vault/assets":
			_ = json.NewEncoder(w).Encode(apitypes.ListAssetsResponse{Total: 1, Items: []apitypes.AssetDTO{{ID: "ast_1", Title: "Spark"}}})
		case r.Method == http.MethodPost && r.URL.Path == "/api/v1/vault/assets:ingest":
			w.WriteHeader(http.StatusCreated)
			_ = json.NewEncoder(w).Encode(apitypes.IngestAssetResponse{Asset: apitypes.AssetDTO{ID: "ast_2"}, Deduplicated: false})
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	cli, err := client.New(client.Options{Endpoint: srv.URL, Token: "tok"})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	h, err := cli.Health(ctx)
	if err != nil || !h.OK || h.Version != "0.8.0" {
		t.Fatalf("Health = (%+v, %v)", h, err)
	}
	list, err := cli.ListAssets(ctx, client.ListAssetsOptions{Query: "tag:ai", Limit: 20})
	if err != nil || list.Total != 1 {
		t.Fatalf("ListAssets = (%+v, %v)", list, err)
	}
	ing, err := cli.IngestAsset(ctx, strings.NewReader("hello"), "/Users/alice/secret.txt", client.IngestAssetOptions{Stage: "spark"})
	if err != nil || ing.Asset.ID != "ast_2" {
		t.Fatalf("IngestAsset = (%+v, %v)", ing, err)
	}
}
