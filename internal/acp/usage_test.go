package acp

import (
	"testing"

	"github.com/yeisme/weft/internal/domain"
)

func TestCLIUsageReadsTheClosingLines(t *testing.T) {
	for name, tc := range map[string]struct {
		line string
		want domain.AgentUsage
		ok   bool
	}{
		"claude": {
			`{"type":"result","subtype":"success","result":"Hi","total_cost_usd":0.0125,"usage":{"input_tokens":12,"cache_creation_input_tokens":300,"cache_read_input_tokens":4000,"output_tokens":50}}`,
			domain.AgentUsage{InputTokens: 4312, OutputTokens: 50, CachedTokens: 4000, CostUSD: 0.0125, Reported: true}, true,
		},
		"codex": {
			`{"type":"turn.completed","usage":{"input_tokens":2100,"cached_input_tokens":1800,"output_tokens":75}}`,
			domain.AgentUsage{InputTokens: 2100, OutputTokens: 75, CachedTokens: 1800, Reported: true}, true,
		},
		"a message carries usage too, but not of the whole run": {
			`{"type":"assistant","usage":{"input_tokens":1,"output_tokens":1}}`, domain.AgentUsage{}, false,
		},
		"no usage":   {`{"type":"result","result":"Hi"}`, domain.AgentUsage{}, false},
		"not a line": {`Reading prompt from stdin`, domain.AgentUsage{}, false},
	} {
		t.Run(name, func(t *testing.T) {
			got, ok := cliUsage([]byte(tc.line))
			if ok != tc.ok || got != tc.want {
				t.Fatalf("cliUsage = (%+v, %v), want (%+v, %v)", got, ok, tc.want, tc.ok)
			}
		})
	}
}
