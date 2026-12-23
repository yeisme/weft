package httpapi_test

import (
	"net/http"
	"testing"

	"github.com/yeisme/weft/pkg/apitypes"
)

func TestACPAgentPermissionSupport(t *testing.T) {
	srv, _ := newTestServer(t)
	tok := "test-token"
	want := map[string]string{"weft-byok": "enforced"}

	for _, req := range []apitypes.CreateACPAgentRequest{
		{Slug: "cli-known", Kind: "headless_cli", Command: "claude"},
		{Slug: "cli-custom", Kind: "headless_cli", Command: "my-agent"},
		{Slug: "stdio", Kind: "acp_stdio", Command: "codex-acp"},
		{Slug: "remote", Kind: "acp_remote", EngineID: "codex-acp"},
	} {
		req.Name = req.Slug
		created := decodeOK[apitypes.ACPAgentDTO](t, doJSONReq(t, srv, http.MethodPost, "/api/v1/acp/agents", tok, req))
		want[req.Slug] = map[string]string{"cli-known": "enforced", "cli-custom": "unsupported", "stdio": "on_request", "remote": "remote_policy"}[req.Slug]
		if created.PermissionSupport != want[req.Slug] {
			t.Errorf("create %s: permission_support = %q, want %q", req.Slug, created.PermissionSupport, want[req.Slug])
		}
	}

	list := decodeOK[apitypes.ListACPAgentsResponse](t, doJSONReq(t, srv, http.MethodGet, "/api/v1/acp/agents", tok, nil))
	got := map[string]string{}
	for _, a := range list.Items {
		got[a.Slug] = a.PermissionSupport
	}
	for slug, support := range want {
		if got[slug] != support {
			t.Errorf("list %s: permission_support = %q, want %q", slug, got[slug], support)
		}
	}

	// The level follows the command, so an edit changes it.
	command := "opencode"
	patched := decodeOK[apitypes.ACPAgentDTO](t, doJSONReq(t, srv, http.MethodPatch, "/api/v1/acp/agents/cli-known", tok,
		apitypes.PatchACPAgentRequest{Command: &command}))
	if patched.PermissionSupport != "unsupported" {
		t.Errorf("patched permission_support = %q", patched.PermissionSupport)
	}
}
