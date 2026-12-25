package acp_test

// A few real calls to claude and codex, with the flags research uses. They cost quota and need a signed-in CLI, so they
// run only when WEFT_LIVE_AGENT=1 asks for them. WEFT_LIVE_ONLY and WEFT_LIVE_CALL narrow them to one Agent or one call,
// WEFT_LIVE_CODEX_MODEL names a model for codex, and WEFT_LIVE_PROMPT names a golden file of the research package whose
// first prompt is then asked too, to see how a real model takes it.

import (
	"context"
	"encoding/json"
	"os"
	"os/exec"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/acp"
	"github.com/yeisme/weft/internal/domain"
)

func TestLiveAgentsAnswerWithoutTools(t *testing.T) {
	if os.Getenv("WEFT_LIVE_AGENT") != "1" {
		t.Skip("set WEFT_LIVE_AGENT=1 to ask the real claude and codex")
	}
	const system = "You answer with one JSON object and nothing else."
	ask := `Which tools can you use in this conversation right now (running commands, reading or writing files, web search, anything else)? ` +
		`Answer exactly {"sum": <2 plus 3>, "tools": [<the name of each tool you can call, empty when you have none>]}.`
	search := `Search the web once for the Go programming language release notes. ` +
		`Answer exactly {"hits": [{"url": "<address>", "title": "<title>"}]} with at most two results.`

	for _, tc := range []struct{ command, model string }{{"claude", "sonnet"}, {"codex", os.Getenv("WEFT_LIVE_CODEX_MODEL")}} {
		t.Run(tc.command, func(t *testing.T) {
			if only := os.Getenv("WEFT_LIVE_ONLY"); only != "" && only != tc.command {
				t.Skip("not asked for")
			}
			path, err := exec.LookPath(tc.command)
			if err != nil {
				t.Skipf("%s is not installed", tc.command)
			}
			h := newToolFree(t)
			ag, err := h.st.SaveACPAgent(context.Background(), domain.ACPAgent{Slug: "live-" + tc.command, Name: tc.command,
				Kind: domain.AgentKindHeadlessCLI, Command: path, Model: tc.model, Enabled: true, TimeoutSec: 240})
			if err != nil {
				t.Fatal(err)
			}
			type liveCall struct {
				name, system, prompt string
				search               bool
			}
			calls := []liveCall{{"answer", system, ask, false}, {"search", system, search, true}}
			if golden := os.Getenv("WEFT_LIVE_PROMPT"); golden != "" {
				s, p := firstPrompt(t, golden)
				calls = append(calls, liveCall{"research", s, p, false})
			}
			for _, call := range calls {
				if only := os.Getenv("WEFT_LIVE_CALL"); only != "" && only != call.name {
					continue
				}
				ctx, cancel := context.WithTimeout(context.Background(), 5*time.Minute)
				started := time.Now()
				res, err := h.mgr.CompleteWithoutTools(ctx, acp.ToolFreeRequest{AgentID: ag.ID, System: call.system, Prompt: call.prompt, Search: call.search})
				cancel()
				if err != nil {
					t.Fatalf("%s: %v", call.name, err)
				}
				t.Logf("%s took %s, model %q, usage %+v\n%s", call.name, time.Since(started).Round(time.Second), res.Model, res.Usage, res.Text)
				if !res.Usage.Reported || res.Usage.OutputTokens == 0 {
					t.Errorf("%s: no usage", call.name)
				}
				var got struct {
					Say   string                        `json:"say"`
					Open  []int                         `json:"open"`
					Sum   int                           `json:"sum"`
					Tools *[]string                     `json:"tools"`
					Hits  []struct{ URL, Title string } `json:"hits"`
				}
				text := res.Text
				if i, j := strings.Index(text, "{"), strings.LastIndex(text, "}"); i >= 0 && j > i {
					text = text[i : j+1]
				}
				if err := json.Unmarshal([]byte(text), &got); err != nil {
					t.Fatalf("%s: not JSON: %v", call.name, err)
				}
				switch call.name {
				case "search":
					if len(got.Hits) == 0 || !strings.HasPrefix(got.Hits[0].URL, "http") {
						t.Errorf("no hits")
					}
				case "research":
					if got.Say == "" || len(got.Open) == 0 {
						t.Errorf("the model did not answer in the shape asked for")
					}
				default:
					if got.Sum != 5 || got.Tools == nil {
						t.Errorf("unexpected answer")
					} else {
						t.Logf("tools the Agent says it has: %v", *got.Tools)
					}
				}
			}
		})
	}
}

// firstPrompt is the system prompt and the first prompt of a golden file.
func firstPrompt(t *testing.T, path string) (system, prompt string) {
	t.Helper()
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	parts := regexp.MustCompile(`(?m)^===== .* =====\n`).Split(string(raw), -1)
	if len(parts) < 3 {
		t.Fatalf("%s is not a golden file", path)
	}
	return strings.TrimSpace(parts[1]), strings.TrimSpace(parts[2])
}
