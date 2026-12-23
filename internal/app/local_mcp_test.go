package app_test

import (
	"bytes"
	"context"
	"encoding/json"
	"image"
	"image/png"
	"testing"

	"github.com/yeisme/weft/internal/app"
	"github.com/yeisme/weft/internal/kernel"
)

// `weft mcp serve` has to look for pictures in the vault, as the daemon does. The data directory
// one level up has none, and the tool then answers with text only and no error.
func TestLocalMCPServerReturnsVaultPicture(t *testing.T) {
	ctx := context.Background()
	b, err := app.OpenLocal(ctx, t.TempDir(), false)
	if err != nil {
		t.Fatal(err)
	}
	defer b.Vault.Close()
	var picture bytes.Buffer
	if err := png.Encode(&picture, image.NewRGBA(image.Rect(0, 0, 2, 2))); err != nil {
		t.Fatal(err)
	}
	asset, _, err := b.Vault.IngestAsset(ctx, kernel.IngestAssetInput{FilenameHint: "poster.png", Reader: &picture})
	if err != nil {
		t.Fatal(err)
	}
	srv, err := app.NewLocalMCPServer(b, false, nil)
	if err != nil {
		t.Fatal(err)
	}
	args, _ := json.Marshal(map[string]any{"asset_id": asset.ID, "include_image": true})
	res := srv.CallTool(ctx, "weft_asset_get", args)
	for _, part := range res.Content {
		if part.Type == "image" && part.MimeType == "image/png" && part.Data != "" {
			return
		}
	}
	t.Fatalf("no picture in the answer: %+v", res)
}
