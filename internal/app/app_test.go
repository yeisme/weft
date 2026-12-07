package app_test

import (
	"context"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/app"
	"github.com/yeisme/weft/internal/client"
	"github.com/yeisme/weft/pkg/apitypes"
)

func TestRuntimeStartSearchDoctorAndShutdown(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()

	rt, err := app.StartServer(ctx, app.ServerConfig{
		DataDir: dir,
		Addr:    "127.0.0.1:0",
	})
	if err != nil {
		t.Fatalf("StartServer: %v", err)
	}
	defer func() { _ = rt.Shutdown(context.Background()) }()

	// Second leader on same WEFT_DATA must fail with AlreadyRunningError.
	if _, err := app.StartServer(ctx, app.ServerConfig{DataDir: dir, Addr: "127.0.0.1:0"}); err == nil {
		t.Fatal("expected AlreadyRunningError on second leader")
	}

	cli, err := client.New(client.Options{Endpoint: rt.Endpoint(), Token: rt.APIToken()})
	if err != nil {
		t.Fatal(err)
	}
	h, err := cli.Health(ctx)
	if err != nil || !h.OK || h.API != 1 {
		t.Fatalf("Health = (%+v, %v)", h, err)
	}
	if _, err := cli.CaptureThought(ctx, apitypes.CaptureThoughtRequest{
		Title: "App E2E Spark", Content: "Testing full runtime stack #e2e", SourceType: "cli", AutoTag: true,
	}); err != nil {
		t.Fatalf("CaptureThought: %v", err)
	}
	res, err := cli.ListAssets(ctx, client.ListAssetsOptions{Query: "#e2e"})
	if err != nil || res.Total != 1 {
		t.Fatalf("ListAssets(#e2e) = (%+v, %v)", res, err)
	}

	doc := app.Doctor(ctx, dir)
	if !doc.OK || !doc.Daemon.Running || doc.IndexedAssets != 1 || strings.Contains(doc.Daemon.Endpoint, dir) {
		t.Fatalf("unexpected Doctor report: %+v", doc)
	}
}
