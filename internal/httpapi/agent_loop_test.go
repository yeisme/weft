package httpapi_test

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/pkg/apitypes"
)

func insights() []toolAsk { return []toolAsk{{"weft_insights", "{}"}} }

func (r *turnRig) reply(sid string) apitypes.AgentMessageDTO {
	r.t.Helper()
	s := r.get(sid)
	if len(s.Messages) == 0 {
		r.t.Fatal("no messages")
	}
	return s.Messages[len(s.Messages)-1]
}

func TestLongTaskRunsToTheLimitAndSaysWhereItStands(t *testing.T) {
	rig := newTurnRig(t, func(_ int, b modelBody) modelAnswer {
		if len(b.Tools) == 0 {
			return modelAnswer{text: "查了很多次，还没整理完。"}
		}
		return modelAnswer{tools: insights()}
	})
	sid := rig.newSession("zh-CN")
	rig.send(sid, "整理一下")
	rig.settle()
	asked := rig.model.requests()
	if len(asked) != 41 {
		t.Fatalf("%d model requests, want 40 rounds and one to close", len(asked))
	}
	closing := asked[40]
	if len(closing.Tools) != 0 || !strings.Contains(closing.asked(), "不要再调用任何工具") || !closing.said("tool", "{") {
		t.Fatalf("closing request: %d tools, asked %q", len(closing.Tools), closing.asked())
	}
	if m := rig.reply(sid); m.Status != "done" || m.ContentMarkdown != "查了很多次，还没整理完。" || len(m.ToolCalls) != 40 {
		t.Fatalf("reply = %s %q with %d calls", m.Status, m.ContentMarkdown, len(m.ToolCalls))
	}
}

func TestLimitWithoutASummarySaysSoItself(t *testing.T) {
	for locale, want := range map[string]string{"zh-CN": "还没有做完", "en": "ran out before the work was finished"} {
		rig := newTurnRig(t, func(_ int, b modelBody) modelAnswer {
			if len(b.Tools) == 0 {
				return modelAnswer{status: 500, body: "{}"}
			}
			return modelAnswer{tools: insights()}
		})
		sid := rig.newSession(locale)
		rig.send(sid, "go")
		rig.settle()
		if m := rig.reply(sid); m.Status != "done" || !strings.Contains(m.ContentMarkdown, want) {
			t.Fatalf("%s: reply = %s %q", locale, m.Status, m.ContentMarkdown)
		}
	}
}

// A second provider takes over, tools and all, when the first one does not get through.
func TestNextProviderGetsTheTools(t *testing.T) {
	for name, down := range map[string]modelAnswer{
		"server error": {status: 503, body: "busy"},
		"rate limit":   {status: 429, body: "slow down"},
		"unreachable":  {},
	} {
		t.Run(name, func(t *testing.T) {
			rig := newTurnRig(t, func(int, modelBody) modelAnswer { return down })
			backup := newTurnModel(t, func(n int, _ modelBody) modelAnswer {
				if n == 0 {
					return modelAnswer{tools: insights()}
				}
				return modelAnswer{text: "From the backup."}
			})
			if name == "unreachable" {
				rig.model.Close()
			}
			second := rig.provider("Backup", backup.URL, false)
			sid := rig.newSession("en")
			rig.send(sid, "go")
			rig.settle()
			got := backup.requests()
			if len(got) != 2 || len(got[0].Tools) == 0 {
				t.Fatalf("backup asked %d times, first with %d tools", len(got), len(got[0].Tools))
			}
			m := rig.reply(sid)
			if m.ContentMarkdown != "From the backup." || m.ProviderID != second || len(m.ToolCalls) != 1 || rig.get(sid).ProviderID != second {
				t.Fatalf("reply = %q from %s, %d calls", m.ContentMarkdown, m.ProviderID, len(m.ToolCalls))
			}
		})
	}
}

// What a message asked for stays in force when the provider changed under it: it follows the conversation.
func TestWaitingMessageFollowsAFailover(t *testing.T) {
	release := make(chan struct{})
	var primary atomic.Int32
	rig := newTurnRig(t, func(int, modelBody) modelAnswer {
		primary.Add(1)
		return modelAnswer{hold: release, tools: insights()}
	})
	backup := newTurnModel(t, answer("ok"))
	rig.provider("Backup", backup.URL, false)
	rig.model.mu.Lock()
	rig.model.script = func(int, modelBody) modelAnswer {
		<-release
		return modelAnswer{status: 500, body: "{}"}
	}
	rig.model.mu.Unlock()
	sid := rig.newSession("en")
	rig.send(sid, "first")
	rig.model.wait(t, 1)
	rig.send(sid, "second")
	close(release)
	rig.settle()
	if got := backup.prompts(); !slices.Equal(got, []string{"first", "second"}) {
		t.Fatalf("backup ran %q: %q", got, turnRoles(rig.get(sid)))
	}
}

func TestServerWithoutStreamOptionsIsAskedWithoutThem(t *testing.T) {
	rig := newTurnRig(t, func(n int, b modelBody) modelAnswer {
		switch {
		case b.StreamOptions != nil:
			return modelAnswer{status: 400, body: `{"error":{"message":"Unrecognized request argument supplied: stream_options"}}`}
		case !b.said("tool", "{"):
			return modelAnswer{tools: insights()}
		}
		return modelAnswer{text: "done without it"}
	})
	sid := rig.newSession("en")
	rig.send(sid, "go")
	rig.settle()
	asked := rig.model.requests()
	if len(asked) != 3 || asked[0].StreamOptions == nil || asked[1].StreamOptions != nil || asked[2].StreamOptions != nil || len(asked[1].Tools) == 0 {
		t.Fatalf("%d requests, stream options %s %s", len(asked), asked[0].StreamOptions, asked[len(asked)-1].StreamOptions)
	}
	if m := rig.reply(sid); m.ContentMarkdown != "done without it" || len(m.ToolCalls) != 1 {
		t.Fatalf("reply = %q", m.ContentMarkdown)
	}
}

// Another refusal is not mistaken for that one.
func TestOtherRefusalKeepsTheOldPath(t *testing.T) {
	rig := newTurnRig(t, func(n int, b modelBody) modelAnswer {
		if len(b.Tools) > 0 {
			return modelAnswer{status: 400, body: `{"error":{"message":"this model does not support tools"}}`}
		}
		return modelAnswer{text: "plain answer", in: 3, out: 2}
	})
	sid := rig.newSession("en")
	rig.send(sid, "go")
	rig.settle()
	asked := rig.model.requests()
	if len(asked) != 2 || asked[1].StreamOptions == nil || len(asked[1].Tools) != 0 {
		t.Fatalf("%d requests", len(asked))
	}
	if m := rig.reply(sid); m.ContentMarkdown != "plain answer" {
		t.Fatalf("reply = %q", m.ContentMarkdown)
	}
	if u := rig.status(sid).Usage; u == nil || u.InputTokens != 3 || u.OutputTokens != 2 {
		t.Fatalf("usage without tools = %+v", u)
	}
}

func TestUsageIsSummedOverRounds(t *testing.T) {
	rig := newTurnRig(t, func(_ int, b modelBody) modelAnswer {
		switch {
		case strings.HasPrefix(b.asked(), "quiet"):
			return modelAnswer{text: "no numbers"}
		case !b.said("tool", "{"):
			return modelAnswer{tools: insights(), in: 100, out: 10}
		}
		return modelAnswer{text: "done", in: 200, out: 20}
	})
	sub, err := rig.hub.Subscribe(context.Background(), 0)
	if err != nil {
		t.Fatal(err)
	}
	defer sub.Cancel()
	sid := rig.newSession("en")
	rig.send(sid, "count me")
	rig.settle()

	want := apitypes.AgentUsageDTO{InputTokens: 300, OutputTokens: 30}
	if u := rig.status(sid).Usage; u == nil || *u != want {
		t.Fatalf("status usage = %+v", u)
	}
	if items := rig.activity("").Items; items[0].Usage == nil || *items[0].Usage != want {
		t.Fatalf("activity usage = %+v", items[0].Usage)
	}
	var reported *apitypes.AgentUsageDTO
	for timeout := time.After(5 * time.Second); reported == nil; {
		select {
		case ev := <-sub.Events:
			var p struct {
				Status string
				Usage  *apitypes.AgentUsageDTO
			}
			if ev.Type == domain.EventAgentStatus && json.Unmarshal(ev.Data, &p) == nil && p.Status == "completed" {
				reported = p.Usage
				if reported == nil {
					t.Fatalf("final status without usage: %s", ev.Data)
				}
			}
		case <-timeout:
			t.Fatal("no final status")
		}
	}
	if *reported != want {
		t.Fatalf("event usage = %+v", reported)
	}

	// After a restart the numbers come from the row.
	rig.restart()
	if u := rig.status(sid).Usage; u == nil || *u != want {
		t.Fatalf("usage after a restart = %+v", u)
	}

	// Nothing reported is not zero.
	quiet := rig.newSession("en")
	rig.send(quiet, "quiet please")
	rig.settle()
	raw := rig.do("GET", sessions+quiet+"/status", nil, 200, nil).Body.String()
	if strings.Contains(raw, "usage") {
		t.Fatalf("status of a silent server = %s", raw)
	}
	for _, item := range rig.activity("").Items {
		if item.SessionID == quiet && item.Usage != nil {
			t.Fatalf("usage appeared from nowhere: %+v", item.Usage)
		}
	}
}

func TestActivityTitlesCarryNoIdsOrPaths(t *testing.T) {
	rig := newTurnRig(t, answer("ok"))
	const ulid = "01J8ZQ4M7N8P9R0S1T2V3W4X5Y"
	cases := map[string]string{
		"weft://asset/ast_" + ulid + " ses_" + ulid:                    "对话",
		"/Users/me/private/plan.txt":                                   "对话",
		"看看 C:\\Users\\me\\plan.txt 里写了什么":                             "看看 … 里写了什么",
		"@[Grid study](weft://asset/ast_" + ulid + ") 配色":              "Grid study 配色",
		"# **Read** https://example.com/users/guide?token=abc123":      "Read https://example.com/users/guide",
		"\n\n> look at run_" + ulid:                                    "look at …",
		"`__init__.py` 怎么写":                                            "__init__.py 怎么写",
		"my sk-proj-0123456789abcdef leaked into https://x.test/a?b=1": "my … leaked into https://x.test/a",
	}
	titles := map[string]string{}
	for prompt := range cases {
		sid := rig.newSession("zh-CN")
		rig.send(sid, prompt)
		rig.settle()
		titles[sid] = prompt
	}
	items := rig.activity("?limit=50").Items
	if len(items) != len(cases) {
		t.Fatalf("%d items", len(items))
	}
	for _, item := range items {
		prompt := titles[item.SessionID]
		if item.Title != cases[prompt] {
			t.Errorf("title of %q = %q, want %q", prompt, item.Title, cases[prompt])
		}
	}
}

// The row of a running turn is written as it goes, but not for every word.
func TestProgressIsWrittenAtMostEveryHalfSecond(t *testing.T) {
	parts := make([]string, 60) // 1.2 seconds of words
	for i := range parts {
		parts[i] = "word "
	}
	hang := make(chan struct{})
	rig := newTurnRig(t, func(int, modelBody) modelAnswer { return modelAnswer{paced: parts, hold: hang, text: "end"} })
	rig.exec(`CREATE TABLE writes (at REAL)`)
	rig.exec(`CREATE TRIGGER counted AFTER UPDATE OF response_markdown ON agent_runs WHEN NEW.status='running' BEGIN INSERT INTO writes VALUES (julianday('now')); END`)
	sub, err := rig.hub.Subscribe(context.Background(), 0)
	if err != nil {
		t.Fatal(err)
	}
	defer sub.Cancel()
	sid := rig.newSession("en")
	began := time.Now()
	rig.send(sid, "talk")
	streamed(t, sub, strings.Repeat("word ", 60))
	eventually(t, "all words are stored while the turn runs", func() bool {
		return rig.count(`SELECT COUNT(*) FROM agent_runs WHERE session_id=? AND response_markdown=?`, sid, strings.Repeat("word ", 60)) == 1
	})
	if n, most := rig.count(`SELECT COUNT(*) FROM writes`), int(time.Since(began)/(500*time.Millisecond))+2; n < 2 || n > most {
		t.Fatalf("%d writes in %s, want between 2 and %d", n, time.Since(began), most)
	}
	close(hang)
	rig.settle()
	if m := rig.reply(sid); !strings.HasSuffix(m.ContentMarkdown, "word end") {
		t.Fatalf("reply = %q", m.ContentMarkdown)
	}
}

// Edit, remove and redirect arrive just as the turn before them ends. Whoever wins, a message is run exactly
// once or not at all, as the answer to the request said.
func TestQueueChangesWhileTheTurnBeforeEnds(t *testing.T) {
	var release atomic.Pointer[chan struct{}]
	rig := newTurnRig(t, func(_ int, b modelBody) modelAnswer {
		if strings.HasPrefix(b.asked(), "block") {
			return modelAnswer{hold: *release.Load(), text: "ok"}
		}
		return modelAnswer{text: "ok"}
	})
	ran := func(sid string) []string {
		var out []string
		for _, m := range rig.get(sid).Messages {
			if m.Role == "user" {
				out = append(out, m.ContentMarkdown)
			}
		}
		return out
	}
	// race sends block, then waiting, lets block's answer go and makes the change. The moment of the change
	// moves from one round to the next: together with the release, then ever later after the last words of the
	// turn, so that it lands before, during and after the hand-over to the waiting message.
	moments := []time.Duration{-1, 0, time.Millisecond, 3 * time.Millisecond, 8 * time.Millisecond, 16 * time.Millisecond, 32 * time.Millisecond, 50 * time.Millisecond}
	race := func(t *testing.T, moment time.Duration, change func(sid, turnID string) int) (string, int) {
		t.Helper()
		ch := make(chan struct{})
		release.Store(&ch)
		sid := rig.newSession("en")
		asked := len(rig.model.requests())
		rig.send(sid, "block")
		rig.model.wait(t, asked+1)
		turn := rig.send(sid, "waiting")
		sub, err := rig.hub.Subscribe(context.Background(), 0)
		if err != nil {
			t.Fatal(err)
		}
		defer sub.Cancel()
		if moment < 0 {
			go close(ch)
		} else {
			close(ch)
			streamed(t, sub, "ok")
			time.Sleep(moment)
		}
		got := change(sid, turn.TurnID)
		rig.settle()
		if q := rig.queue(sid); len(q.Items) != 0 {
			t.Fatalf("left in the queue: %+v", q)
		}
		t.Logf("outcome: answer %d, ran %q", got, ran(sid))
		return sid, got
	}
	call := func(method, path string, body any) int {
		return doJSONReq(t, rig.srv, method, path, rigToken, body).Code
	}
	for i, moment := range moments {
		t.Run(fmt.Sprintf("edit %d", i), func(t *testing.T) {
			sid, code := race(t, moment, func(sid, turn string) int {
				return call("PATCH", sessions+sid+"/queue/"+turn, map[string]any{"prompt": "edited"})
			})
			want := map[int]string{200: "edited", 409: "waiting"}[code]
			if got := ran(sid); want == "" || !slices.Equal(got, []string{"block", want}) {
				t.Fatalf("answer %d, ran %q", code, got)
			}
		})
		t.Run(fmt.Sprintf("remove %d", i), func(t *testing.T) {
			sid, code := race(t, moment, func(sid, turn string) int {
				return call("DELETE", sessions+sid+"/queue/"+turn, nil)
			})
			want := map[int][]string{200: {"block"}, 409: {"block", "waiting"}}[code]
			if got := ran(sid); want == nil || !slices.Equal(got, want) {
				t.Fatalf("answer %d, ran %q", code, got)
			}
		})
		t.Run(fmt.Sprintf("redirect %d", i), func(t *testing.T) {
			sid, code := race(t, moment, func(sid, _ string) int {
				return call("POST", sessions+sid+":redirect", map[string]any{"prompt": "instead", "locale": "en"})
			})
			got := ran(sid)
			// Either the block ended first and the waiting message was already running, or it was cut off
			// and the new one went in front.
			first := []string{"block", "instead", "waiting"}
			late := []string{"block", "waiting", "instead"}
			if code != http.StatusAccepted || !slices.Equal(got, first) && !slices.Equal(got, late) {
				t.Fatalf("answer %d, ran %q", code, got)
			}
		})
	}
}

// A client that sent a waiting message over the streaming route is told when it is dropped.
func TestStreamOfARemovedMessageEnds(t *testing.T) {
	for name, drop := range map[string]func(rig *turnRig, sid, turnID string){
		"removed": func(rig *turnRig, sid, turnID string) { rig.do("DELETE", sessions+sid+"/queue/"+turnID, nil, 200, nil) },
		"deleted": func(rig *turnRig, sid, _ string) {
			rig.do("DELETE", "/api/v1/agent/sessions/"+sid, nil, http.StatusNoContent, nil)
		},
	} {
		t.Run(name, func(t *testing.T) {
			rig := newTurnRig(t, holdFirst(make(chan struct{})))
			sid := rig.newSession("en")
			rig.send(sid, "first")
			rig.model.wait(t, 1)
			stream := make(chan string, 1)
			go func() {
				rec := doJSONReq(t, rig.srv, http.MethodPost, sessions+sid+"/messages", rigToken, map[string]any{"prompt": "second", "queue": true, "stream": true, "locale": "en"})
				stream <- rec.Body.String()
			}()
			var turnID string
			eventually(t, "the message waits", func() bool {
				if q := rig.queue(sid); len(q.Items) == 1 {
					turnID = q.Items[0].TurnID
				}
				return turnID != ""
			})
			drop(rig, sid, turnID)
			select {
			case body := <-stream:
				if !strings.Contains(body, "event: cancelled") || !strings.Contains(body, turnID) {
					t.Fatalf("stream = %q", body)
				}
			case <-time.After(5 * time.Second):
				t.Fatal("the stream never ended")
			}
		})
	}
}

// Research writes into a conversation without a turn. After a restart the status is what happened last, not
// the last turn before it.
func TestStatusIsNotTheOldTurnOnceSomethingElseWasWritten(t *testing.T) {
	rig := newTurnRig(t, answer("from a turn"))
	sid := rig.newSession("en")
	rig.send(sid, "first")
	rig.settle()
	rig.exec(`INSERT INTO agent_messages(id,session_id,role,content_markdown,status,run_id,created_at) VALUES('msg_report',?,'assistant','A report.','done','rr_1',?)`, sid, time.Now().UTC().Format(time.RFC3339Nano))
	rig.restart()
	if s := rig.status(sid); s.RunID != "rr_1" || s.Status != "completed" {
		t.Fatalf("status = %+v", s)
	}
}
