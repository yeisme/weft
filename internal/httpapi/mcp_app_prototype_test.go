package httpapi_test

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/pkg/apitypes"
)

func TestAPrototypeRunsInsideAnotherProgram(t *testing.T) {
	srv, svc := newTestServer(t)
	own, _, err := svc.IngestAsset(t.Context(), kernel.IngestAssetInput{Reader: strings.NewReader("mine"), FilenameHint: "own.png", Title: "Own", Rights: domain.RightsUserPrivate})
	if err != nil {
		t.Fatal(err)
	}
	proto := decodeOK[apitypes.PrototypeDTO](t, doJSONReq(t, srv, http.MethodPost, "/api/v1/prototypes", builtinToken, map[string]any{
		"title": "Shop", "device_type": "mobile", "html": `<main><img src="weft://asset/` + own.ID + `"><button data-weft-nav="pay">Pay</button></main>`,
	}))
	rec := doJSONReq(t, srv, http.MethodGet, "/api/v1/mcp-apps/preview?uri=ui://weft/prototype-stage/"+proto.ID, builtinToken, nil)
	page := rec.Body.String()
	if rec.Code != http.StatusOK {
		t.Fatalf("preview = %d: %s", rec.Code, page)
	}
	_, data, _ := strings.Cut(page, "const DATA=")
	var shown struct {
		Title   string
		Screens []struct{ Device, HTML, Nonce string }
	}
	if err := json.NewDecoder(strings.NewReader(data)).Decode(&shown); err != nil {
		t.Fatal(err)
	}
	if shown.Title != "Shop" || len(shown.Screens) == 0 || shown.Screens[0].Device != "mobile" || shown.Screens[0].Nonce == "" {
		t.Fatalf("shown: %+v", shown)
	}
	for _, screen := range shown.Screens {
		if strings.Contains(screen.HTML, "weft://asset/") || strings.Contains(screen.HTML, own.ID) || !strings.Contains(screen.HTML, "weft:host:set-state") {
			t.Fatalf("the screen is not ready to run: %.300s", screen.HTML)
		}
	}
	if csp := rec.Header().Get("Content-Security-Policy"); !strings.HasPrefix(csp, "sandbox allow-scripts;") || strings.Contains(csp, "allow-same-origin") {
		t.Fatalf("csp: %s", csp)
	}
}
