package daemon

import (
	"context"
	"encoding/json"
	"io"
	"net/http"

	"github.com/yeisme/weft/internal/client"
	"github.com/yeisme/weft/pkg/apitypes"
)

// Two callers ask a daemon to drain. A person who typed stop means it. A newer client that wants to replace
// the daemon does not mean to cut off work that is open, and says so with this query.
const drainIfIdleQuery = "if_idle"

type drainIfIdleKey struct{}

// MarkDrainIfIdle makes what a drain request asked for known to the code that answers it.
func MarkDrainIfIdle(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Query().Get(drainIfIdleQuery) != "" {
			r = r.WithContext(context.WithValue(r.Context(), drainIfIdleKey{}, true))
		}
		next.ServeHTTP(w, r)
	})
}

// DrainOnlyIfIdle says whether the drain request behind ctx wants a busy daemon to keep running.
func DrainOnlyIfIdle(ctx context.Context) bool {
	only, _ := ctx.Value(drainIfIdleKey{}).(bool)
	return only
}

// drainIfIdle asks a daemon to stop unless it has work open. An older daemon does not know the difference and
// drains as it always did.
func drainIfIdle(ctx context.Context, cli *client.Client) (apitypes.DrainResponse, error) {
	var out apitypes.DrainResponse
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, cli.BaseURL()+"/api/v1/admin/drain?"+drainIfIdleQuery+"=1", nil)
	if err != nil {
		return out, err
	}
	if token := cli.Token(); token != "" {
		req.Header.Set(client.TokenHeaderName, token)
	}
	resp, err := (&http.Client{Transport: cli.Transport()}).Do(req)
	if err != nil {
		return out, err
	}
	defer resp.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 64<<10))
	if err != nil {
		return out, err
	}
	if resp.StatusCode/100 != 2 {
		var failure apitypes.ErrorEnvelope
		_ = json.Unmarshal(raw, &failure)
		return out, &client.APIError{StatusCode: resp.StatusCode, Code: failure.Error.Code, Message: failure.Error.Message}
	}
	return out, json.Unmarshal(raw, &out)
}
