package acp

import (
	"context"
	"fmt"
	"os"
	"slices"
	"strings"
	"testing"
	"time"
)

// TestHeadlessLinesProcess is a fake headless CLI: it prints WEFT_ACP_HEADLESS_OUT and exits.
func TestHeadlessLinesProcess(t *testing.T) {
	out := os.Getenv("WEFT_ACP_HEADLESS_OUT")
	if out == "" {
		return
	}
	fmt.Println(out)
	os.Exit(0)
}

// A reply holds each message once, separate messages in separate paragraphs, and the stream shows
// the same text that is saved.
func TestHeadlessReplyAssembly(t *testing.T) {
	assistant := func(text string) string {
		return `{"type":"assistant","message":{"content":[{"type":"text","text":"` + text + `"},{"type":"tool_use","id":"toolu_1","name":"Read","input":{}}]}}`
	}
	item := func(event, kind, text string) string {
		return `{"type":"` + event + `","item":{"id":"item_1","type":"` + kind + `","text":"` + text + `"}}`
	}
	delta := func(text string) string {
		return `{"type":"content_block_delta","delta":{"text":"` + text + `"}}`
	}
	result := func(text string) string {
		return `{"type":"result","subtype":"success","result":"` + text + `"}`
	}
	for _, tc := range []struct {
		name  string
		lines []string
		want  string
	}{
		{"claude: two messages and a result that repeats the last", []string{
			`{"type":"system","subtype":"init","cwd":"/x"}`,
			`{"type":"system","subtype":"hook_response","output":"hook noise","exit_code":0}`,
			assistant("Let me look."),
			`{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"toolu_1","content":"file text"}]}}`,
			assistant("It is a list."),
			result("It is a list."),
		}, "Let me look.\n\nIt is a list."},
		{"claude: a result alone is the reply", []string{result("Only this.")}, "Only this."},
		{"claude: newlines around a message make one blank line", []string{assistant("One.\\n"), assistant("\\n\\nTwo.")}, "One.\n\nTwo."},
		{"codex: only agent messages", []string{
			`{"type":"thread.started","thread_id":"t"}`,
			`{"type":"turn.started"}`,
			item("item.completed", "reasoning", "thinking it over"),
			`{"type":"item.completed","item":{"id":"item_2","type":"command_execution","command":"ls","aggregated_output":"a b"}}`,
			item("item.completed", "agent_message", "First."),
			`{"type":"item.completed","item":{"id":"item_3","type":"error","message":"retrying"}}`,
			item("item.updated", "agent_message", "Sec"),
			item("item.completed", "agent_message", "Second."),
			`{"type":"turn.completed","usage":{}}`,
		}, "First.\n\nSecond."},
		{"deltas stay tight and the result is not repeated", []string{delta("Hel"), delta("lo"), result("Hello")}, "Hello"},
		{"an item without a type is still text", []string{`{"type":"item.completed","item":{"text":"generic"}}`}, "generic"},
		{"plain lines", []string{"one", "two"}, "one\ntwo"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var streamed strings.Builder
			lines := 0
			out, err := RunHeadlessCLI(context.Background(), HeadlessConfig{
				Command: os.Args[0], Args: []string{"-test.run=^TestHeadlessLinesProcess$"},
				Env:     append(BuildSanitizedEnv(nil), "WEFT_ACP_HEADLESS_OUT="+strings.Join(tc.lines, "\n")),
				Timeout: 10 * time.Second,
			}, "go", func(ch StreamChunk) {
				if ch.Kind == "text" {
					lines++
					streamed.WriteString(ch.Content)
				}
			})
			if err != nil || out != tc.want {
				t.Fatalf("reply = (%q, %v), want %q", out, err, tc.want)
			}
			// Plain line streams carry their breaks in the chunk's metadata, not its text.
			if tc.name != "plain lines" && streamed.String() != tc.want {
				t.Fatalf("streamed %q, saved %q", streamed.String(), out)
			}
		})
	}
}

// The discovered Claude Code agent starts as it is registered.
func TestDiscoveredClaudeArgsIncludeVerbose(t *testing.T) {
	for _, c := range (&Manager{}).DiscoverLocalCLIs(t.Context()) {
		if c.Command == "claude" && !slices.Equal(c.Args, []string{"-p", "--output-format", "stream-json", "--verbose"}) {
			t.Fatalf("discovered claude args = %q", c.Args)
		}
	}
}
