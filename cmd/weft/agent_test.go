package main

import (
	"bytes"
	"context"
	"encoding/json"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/platform"
	"github.com/yeisme/weft/pkg/apitypes"
)

func TestAgentCLICommands(t *testing.T) {
	t.Setenv(platform.EnvDataDir, t.TempDir())
	ctx := context.Background()

	// 1. weft agent list --json
	var out, errBuf bytes.Buffer
	code := run(ctx, []string{"agent", "list", "--no-daemon", "--json"}, &out, &errBuf)
	if code != 0 {
		t.Fatalf("weft agent list -> %d stderr=%s", code, errBuf.String())
	}
	var listResp apitypes.ListACPAgentsResponse
	if err := json.Unmarshal(out.Bytes(), &listResp); err != nil || len(listResp.Items) != 1 || listResp.Items[0].Slug != "weft-byok" {
		t.Fatalf("unexpected list output: %s err=%v", out.String(), err)
	}

	// 2. weft agent health weft-byok --json
	out.Reset()
	errBuf.Reset()
	code = run(ctx, []string{"agent", "health", "weft-byok", "--no-daemon", "--json"}, &out, &errBuf)
	if code != 0 {
		t.Fatalf("weft agent health -> %d stderr=%s", code, errBuf.String())
	}
	var healthResp apitypes.ACPAgentHealthResponse
	if err := json.Unmarshal(out.Bytes(), &healthResp); err != nil || !healthResp.OK || healthResp.Status != "ready" {
		t.Fatalf("unexpected health output: %s err=%v", out.String(), err)
	}

	// 3. weft agent run weft-byok --prompt "..." --locale zh-CN
	out.Reset()
	errBuf.Reset()
	code = run(ctx, []string{"agent", "run", "weft-byok", "--prompt", "总结素材", "--locale", "zh-CN", "--no-daemon"}, &out, &errBuf)
	if code != 0 || !strings.Contains(out.String(), "weft-byok") || !strings.Contains(out.String(), "本地离线模式") {
		t.Fatalf("weft agent run -> code=%d stdout=%q stderr=%q", code, out.String(), errBuf.String())
	}
}
