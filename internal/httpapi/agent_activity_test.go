package httpapi_test

import (
	"context"
	"encoding/json"
	"net/http"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/events"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/pkg/apitypes"
)

func answer(text string) func(int, modelBody) modelAnswer {
	return func(int, modelBody) modelAnswer { return modelAnswer{text: text} }
}

// holdFirst keeps the first request open until release is closed; every later one is answered at once.
func holdFirst(release chan struct{}) func(int, modelBody) modelAnswer {
	return func(n int, _ modelBody) modelAnswer {
		if n == 0 {
			return modelAnswer{hold: release, text: "ok"}
		}
		return modelAnswer{text: "ok"}
	}
}

// holdPrompts keeps the requests for these messages open until release is closed.
func holdPrompts(release chan struct{}, prompts ...string) func(int, modelBody) modelAnswer {
	return func(_ int, b modelBody) modelAnswer {
		line, _, _ := strings.Cut(b.asked(), "\n")
		if slices.Contains(prompts, line) {
			return modelAnswer{hold: release, text: "ok"}
		}
		return modelAnswer{text: "ok"}
	}
}

// announced waits for a status event of a conversation that counts this many waiting messages.
func announced(t *testing.T, sub events.Subscription, sid string, queued int) {
	t.Helper()
	timeout := time.After(5 * time.Second)
	for {
		select {
		case ev := <-sub.Events:
			var p struct {
				SessionID   string `json:"session_id"`
				QueuedCount *int   `json:"queued_count"`
			}
			if ev.Type == domain.EventAgentStatus && json.Unmarshal(ev.Data, &p) == nil && p.SessionID == sid && p.QueuedCount != nil && *p.QueuedCount == queued {
				return
			}
		case <-timeout:
			t.Fatalf("no event counted %d waiting messages", queued)
		}
	}
}

func hasStep(steps []apitypes.AgentRunStepDTO, tool string) bool {
	return slices.ContainsFunc(steps, func(s apitypes.AgentRunStepDTO) bool { return s.Tool == tool })
}

func TestTurnCutOffByACrashShowsWhatItDid(t *testing.T) {
	hang := make(chan struct{})
	rig := newTurnRig(t, func(n int, _ modelBody) modelAnswer {
		if n == 0 {
			return modelAnswer{tools: []toolAsk{{"weft_insights", "{}"}}}
		}
		return modelAnswer{hold: hang}
	})
	sid := rig.newSession("zh-CN")
	rig.send(sid, "看看我的素材")
	rig.model.wait(t, 2) // the second round is under way, after the tool
	eventually(t, "the steps are stored while the turn runs", func() bool {
		return rig.count(`SELECT COUNT(*) FROM agent_runs WHERE session_id=? AND status='running' AND steps_json LIKE '%weft_insights%'`, sid) == 1
	})
	rig.send(sid, "还有这个")

	rig.crash()
	status := rig.status(sid)
	if status.Status != "failed" || status.Active || status.LastPrompt != "看看我的素材" || !hasStep(status.Steps, "weft_insights") {
		t.Fatalf("status after the crash = %+v", status)
	}
	if !strings.Contains(status.Error, "Weft") || status.QueuedCount != 1 {
		t.Fatalf("error %q, queued %d", status.Error, status.QueuedCount)
	}
	for _, step := range status.Steps {
		if step.Status == "running" {
			t.Fatalf("a step still runs: %+v", step)
		}
	}
	s := rig.get(sid)
	last := s.Messages[len(s.Messages)-1]
	if s.Status != "failed" || last.Role != "assistant" || last.Status != "interrupted" || !strings.Contains(last.ContentMarkdown, "重新发送") {
		t.Fatalf("conversation after the crash: %s %q", s.Status, turnRoles(s))
	}
	if q := rig.queue(sid); !q.Paused || len(q.Items) != 1 || q.Items[0].Prompt != "还有这个" || q.Items[0].CreatedAt.IsZero() {
		t.Fatalf("queue after the crash = %+v", q)
	}
	rig.crash() // a second start adds nothing
	if again := rig.get(sid); len(again.Messages) != len(s.Messages) {
		t.Fatalf("second start added a message: %q", turnRoles(again))
	}
	if n := len(rig.model.requests()); n != 2 {
		t.Fatalf("the waiting message ran by itself: %d requests", n)
	}
}

func TestStoppingWeftIsNotCancelling(t *testing.T) {
	hang := make(chan struct{})
	rig := newTurnRig(t, func(int, modelBody) modelAnswer { return modelAnswer{first: "Half an answer, ", hold: hang} })
	sub, err := rig.hub.Subscribe(context.Background(), 0)
	if err != nil {
		t.Fatal(err)
	}
	defer sub.Cancel()
	sid := rig.newSession("en")
	rig.send(sid, "Tell me")
	streamed(t, sub, "Half an answer")

	rig.restart()
	s := rig.get(sid)
	last := s.Messages[len(s.Messages)-1]
	if s.Status != "failed" || last.Status != "interrupted" || !strings.Contains(last.ContentMarkdown, "Half an answer") || !strings.Contains(last.ContentMarkdown, "Weft was closed") {
		t.Fatalf("after a clean stop: %s %q", s.Status, last.ContentMarkdown)
	}
	if items := rig.activity("").Items; len(items) != 1 || items[0].Status != "interrupted" {
		t.Fatalf("activity = %+v", items)
	}
	if len(s.Messages) != 2 {
		t.Fatalf("one note, not two: %q", turnRoles(s))
	}
}

func TestFailedTurnKeepsWhatWasAskedAndWritten(t *testing.T) {
	long := "Read /Users/me/private/plan.txt, then " + strings.Repeat("summarise everything, ", 12)
	rig := newTurnRig(t, func(n int, _ modelBody) modelAnswer {
		if n == 0 {
			return modelAnswer{text: "Reading it. ", tools: []toolAsk{{"weft_insights", "{}"}}}
		}
		return modelAnswer{status: 500, body: `{"error":{"message":"down"}}`}
	})
	sid := rig.newSession("en")
	rig.send(sid, long)
	rig.settle()
	var prompt, response, status, errText string
	if err := rig.vault.Store().DB().QueryRow(`SELECT prompt, response_markdown, status, error FROM agent_runs WHERE session_id=?`, sid).Scan(&prompt, &response, &status, &errText); err != nil {
		t.Fatal(err)
	}
	if status != "failed" || errText == "" || response != "Reading it. " {
		t.Fatalf("run = %q %q %q", status, response, errText)
	}
	if strings.Contains(prompt, "/Users/me") || !strings.HasSuffix(prompt, "summarise everything,") {
		t.Fatalf("stored prompt = %q", prompt)
	}
}

func TestTurnQuotingAPathIsStillStored(t *testing.T) {
	rig := newTurnRig(t, func(n int, _ modelBody) modelAnswer {
		if n == 0 {
			return modelAnswer{tools: []toolAsk{{"weft_find", `{"query":"/Users/me/secret.txt"}`}}}
		}
		return modelAnswer{text: "Nothing at /Users/me/secret.txt."}
	})
	sid := rig.newSession("en")
	rig.send(sid, "Open /Users/me/secret.txt")
	rig.settle()
	var all string
	if err := rig.vault.Store().DB().QueryRow(`SELECT prompt||response_markdown||tool_calls_json||steps_json||proposals_json FROM agent_runs WHERE session_id=? AND status='ok'`, sid).Scan(&all); err != nil {
		t.Fatalf("the turn was not stored: %v", err)
	}
	if strings.Contains(all, "/Users/me") {
		t.Fatalf("stored a host path: %s", all)
	}

	// Without a model Weft answers by itself and quotes what was asked.
	rig.exec(`DELETE FROM agent_providers`)
	own := rig.newSession("en")
	rig.send(own, "search /Users/me/secret.txt")
	rig.settle()
	if reply := rig.get(own).Messages[1].ContentMarkdown; !strings.Contains(reply, "/Users/me") {
		t.Fatalf("this reply was meant to quote the path: %q", reply)
	}
	if err := rig.vault.Store().DB().QueryRow(`SELECT prompt||response_markdown||tool_calls_json||steps_json||proposals_json FROM agent_runs WHERE session_id=? AND status='ok'`, own).Scan(&all); err != nil {
		t.Fatalf("the turn was not stored: %v", err)
	}
	if strings.Contains(all, "/Users/me") {
		t.Fatalf("stored a host path: %s", all)
	}
}

func TestRunListShowsWhatItShowedBefore(t *testing.T) {
	rig := newTurnRig(t, func(n int, b modelBody) modelAnswer {
		switch {
		case strings.HasPrefix(b.asked(), "plain"):
			return modelAnswer{text: "plain answer"}
		case strings.HasPrefix(b.asked(), "look") && !b.said("tool", "{"):
			return modelAnswer{tools: []toolAsk{{"weft_insights", "{}"}}}
		case strings.HasPrefix(b.asked(), "make") && !b.said("tool", "{"):
			return modelAnswer{tools: []toolAsk{{"weft_task_manage", `{"action":"create","title":"Ship it"}`}}}
		}
		return modelAnswer{text: "done"}
	})
	rig.do("PATCH", "/api/v1/acp/agents/weft-byok", map[string]any{"sandbox_mode": "confirm_all"}, 200, nil)
	run := func(prompt string) string {
		sid := rig.newSession("en")
		res := rig.send(sid, prompt)
		rig.settle()
		return res.RunID
	}
	plain, looked, made := run("plain question"), run("look around"), run("make a task")
	var skill apitypes.SkillRunDTO
	rig.do("POST", "/api/v1/skills/distill-sparks:run", map[string]any{"locale": "en"}, 200, &skill)
	// What a skill found was shown to whoever ran it; only the three turns wait to be looked at.
	if a := rig.activity(""); len(a.Items) != 4 || a.Unread != 3 {
		t.Fatalf("activity: %d items, %d unread", len(a.Items), a.Unread)
	}

	list := func(query string) []string {
		var out struct{ Items []apitypes.SkillRunDTO }
		rig.do("GET", "/api/v1/agent/runs"+query, nil, 200, &out)
		var ids []string
		for _, r := range out.Items {
			ids = append(ids, r.ID)
		}
		slices.Sort(ids)
		return ids
	}
	want := []string{looked, made, skill.ID}
	slices.Sort(want)
	if got := list(""); !slices.Equal(got, want) {
		t.Fatalf("runs = %v, want %v (not %s)", got, want, plain)
	}
	if got := list("?skill_id=distill-sparks"); !slices.Equal(got, []string{skill.ID}) {
		t.Fatalf("skill runs = %v", got)
	}
	chats := []string{looked, made}
	slices.Sort(chats)
	if got := list("?skill_id=weft-byok"); !slices.Equal(got, chats) {
		t.Fatalf("agent runs = %v, want %v", got, chats)
	}

	// The proposal of a chat turn applies as it did, and stays applied.
	needs := func() bool {
		for _, item := range rig.activity("").Items {
			if item.ID == made {
				return item.NeedsYou
			}
		}
		t.Fatal("run missing from activity")
		return false
	}
	if !needs() {
		t.Fatal("an open proposal does not ask for the person")
	}
	var proposals string
	if err := rig.vault.Store().DB().QueryRow(`SELECT proposals_json FROM agent_runs WHERE id=?`, made).Scan(&proposals); err != nil {
		t.Fatal(err)
	}
	var props []domain.AgentProposal
	if err := json.Unmarshal([]byte(proposals), &props); err != nil || len(props) != 1 {
		t.Fatalf("proposals = %s", proposals)
	}
	rig.do("POST", "/api/v1/agent/runs/"+made+":apply-proposal", map[string]any{"proposal_id": props[0].ID}, 200, nil)
	if needs() {
		t.Fatal("still asks after the proposal was applied")
	}
	var again apitypes.ApplyProposalResponse
	rig.do("POST", "/api/v1/agent/runs/"+made+":apply-proposal", map[string]any{"proposal_id": props[0].ID}, 200, &again)
	if !strings.Contains(again.Message, "already applied") {
		t.Fatalf("applied twice: %q", again.Message)
	}
}

func TestTaskKeepsItsRuns(t *testing.T) {
	rig := newTurnRig(t, answer("Wrote it."))
	var task apitypes.TaskDTO
	rig.do("POST", "/api/v1/tasks", map[string]any{"title": "Write the intro", "description_md": "Two paragraphs", "priority": "p2"}, 201, &task)
	var run apitypes.RunTaskAgentResponse
	rig.do("POST", "/api/v1/tasks/"+task.ID+":run-agent", map[string]any{"locale": "en"}, 200, &run)
	var got apitypes.TaskDTO
	rig.do("GET", "/api/v1/tasks/"+task.ID, nil, 200, &got)
	if len(got.AgentRuns) != 1 || got.AgentRuns[0].Status != "completed" || got.AgentRuns[0].ProviderID == "" || got.AgentRuns[0].Model != "test-model" {
		t.Fatalf("task runs = %+v", got.AgentRuns)
	}
	items := rig.activity("").Items
	if len(items) != 1 || items[0].Kind != "task" || items[0].Title != "Write the intro" || items[0].SessionID != run.SessionID {
		t.Fatalf("activity = %+v", items)
	}
}

func TestQueuedMessagesCanBeChangedAndRemoved(t *testing.T) {
	release := make(chan struct{})
	rig := newTurnRig(t, holdFirst(release))
	sid, other := rig.newSession("en"), rig.newSession("en")
	first := rig.send(sid, "first")
	rig.model.wait(t, 1)
	a, b, c := rig.send(sid, "second"), rig.send(sid, "third"), rig.send(sid, "fourth")

	q := rig.queue(sid)
	if q.Paused || len(q.Items) != 3 || q.Items[0].TurnID != a.TurnID || q.Items[2].TurnID != c.TurnID || q.Items[0].CreatedAt.IsZero() || q.Items[0].AssetIDs == nil {
		t.Fatalf("queue = %+v", q)
	}
	path := sessions + sid + "/queue/"
	sub, err := rig.hub.Subscribe(context.Background(), 0)
	if err != nil {
		t.Fatal(err)
	}
	defer sub.Cancel()
	var after apitypes.AgentQueueResponse
	rig.do("PATCH", path+a.TurnID, map[string]any{"prompt": "  second, edited "}, 200, &after)
	if len(after.Items) != 3 || after.Items[0].Prompt != "second, edited" {
		t.Fatalf("edited queue = %+v", after)
	}
	rig.do("PATCH", path+a.TurnID, map[string]any{"prompt": "   "}, 400, nil)
	rig.do("PATCH", path+"turn_nope", map[string]any{"prompt": "x"}, 404, nil)
	rig.do("PATCH", sessions+other+"/queue/"+a.TurnID, map[string]any{"prompt": "x"}, 404, nil)
	rig.do("DELETE", sessions+other+"/queue/"+a.TurnID, nil, 404, nil)
	rig.do("GET", sessions+"ses_nope/queue", nil, 404, nil)
	rig.do("PATCH", path+first.TurnID, map[string]any{"prompt": "x"}, 409, nil)
	rig.do("DELETE", path+first.TurnID, nil, 409, nil)
	rig.do("DELETE", path+b.TurnID, nil, 200, &after)
	if len(after.Items) != 2 || after.Items[0].TurnID != a.TurnID || after.Items[1].TurnID != c.TurnID {
		t.Fatalf("after removal = %+v", after)
	}
	announced(t, sub, sid, 2) // other windows show the same count

	close(release)
	announced(t, sub, sid, 1) // each message that starts says how many still wait
	announced(t, sub, sid, 0)
	rig.settle()
	if got := rig.model.prompts(); !slices.Equal(got, []string{"first", "second, edited", "fourth"}) {
		t.Fatalf("ran %q", got)
	}
	rig.do("PATCH", path+a.TurnID, map[string]any{"prompt": "too late"}, 409, nil)
	rig.do("DELETE", path+c.TurnID, nil, 409, nil)
}

func TestMessageThatCannotWaitIsRefused(t *testing.T) {
	release := make(chan struct{})
	rig := newTurnRig(t, holdFirst(release))
	sid := rig.newSession("en")
	rig.send(sid, "first")
	rig.model.wait(t, 1)
	rig.exec(`CREATE TRIGGER queue_full BEFORE INSERT ON agent_queue BEGIN SELECT RAISE(ABORT, 'disk full'); END`)
	var failure apitypes.ErrorEnvelope
	rig.do("POST", sessions+sid+":prompt", map[string]any{"prompt": "second", "queue": true}, 500, &failure)
	if q := rig.queue(sid); len(q.Items) != 0 {
		t.Fatalf("pretended to keep it: %+v", q)
	}
	close(release)
	rig.settle()
	if n := len(rig.model.requests()); n != 1 {
		t.Fatalf("a refused message ran: %d requests", n)
	}
}

func TestCancelDropsTheQueueOnlyWhenAsked(t *testing.T) {
	for _, path := range []string{"/cancel", ":cancel"} {
		rig := newTurnRig(t, holdPrompts(make(chan struct{}), "first", "third"))
		sid := rig.newSession("en")
		rig.send(sid, "first")
		rig.model.wait(t, 1)
		rig.send(sid, "second")
		rig.do("POST", sessions+sid+path, map[string]any{"queue": true}, 200, nil)
		rig.settle()
		if q := rig.queue(sid); len(q.Items) != 0 || len(rig.model.requests()) != 1 {
			t.Fatalf("%s kept the queue: %+v, %d requests", path, q, len(rig.model.requests()))
		}

		sid = rig.newSession("en")
		rig.send(sid, "third")
		rig.model.wait(t, 2)
		rig.send(sid, "fourth")
		rig.do("POST", sessions+sid+path, nil, 200, nil)
		rig.settle()
		if got := rig.model.prompts(); got[len(got)-1] != "fourth" {
			t.Fatalf("%s without a body dropped the waiting message: %q", path, got)
		}
	}
}

func TestWaitingMessagesWaitOutARestart(t *testing.T) {
	release := make(chan struct{})
	rig := newTurnRig(t, holdFirst(release))
	sid := rig.newSession("en")
	rig.send(sid, "first")
	rig.model.wait(t, 1)
	rig.send(sid, "second")
	rig.send(sid, "third")

	rig.restart()
	if q := rig.queue(sid); !q.Paused || len(q.Items) != 2 {
		t.Fatalf("queue after the restart = %+v", q)
	}
	if n := len(rig.model.requests()); n != 1 || rig.mgr.ActiveTurns() != 0 {
		t.Fatalf("waiting messages ran by themselves: %d", n)
	}
	var q apitypes.AgentQueueResponse
	rig.do("POST", sessions+sid+":resume", nil, 200, &q)
	if q.Paused {
		t.Fatalf("resume answered %+v", q)
	}
	rig.settle()
	if got := rig.model.prompts(); !slices.Equal(got, []string{"first", "second", "third"}) {
		t.Fatalf("ran %q", got)
	}
	if q := rig.queue(sid); len(q.Items) != 0 || q.Paused {
		t.Fatalf("queue = %+v", q)
	}
	rig.do("POST", sessions+sid+":resume", nil, 200, &q) // nothing waits
	rig.do("POST", sessions+"ses_nope:resume", nil, 404, nil)
}

func TestLeftOverMessagesWaitForResume(t *testing.T) {
	release := make(chan struct{})
	rig := newTurnRig(t, holdFirst(release))
	sid := rig.newSession("en")
	rig.send(sid, "first")
	rig.model.wait(t, 1)
	rig.send(sid, "second")
	rig.restart()
	rig.send(sid, "again")
	rig.settle()
	// What was left over waits for :resume, also when something new has been sent and answered.
	if got := rig.model.prompts(); !slices.Equal(got, []string{"first", "again"}) {
		t.Fatalf("ran %q", got)
	}
	if q := rig.queue(sid); !q.Paused || len(q.Items) != 1 || q.Items[0].Prompt != "second" {
		t.Fatalf("queue = %+v", q)
	}
	rig.do("POST", sessions+sid+":resume", nil, 200, nil)
	rig.settle()
	if got := rig.model.prompts(); !slices.Equal(got, []string{"first", "again", "second"}) {
		t.Fatalf("after resume ran %q", got)
	}
}

func TestRedirectReplacesTheRunningTurn(t *testing.T) {
	hang := make(chan struct{})
	rig := newTurnRig(t, func(n int, _ modelBody) modelAnswer {
		if n == 0 {
			return modelAnswer{first: "I am halfway,", hold: hang}
		}
		return modelAnswer{text: "ok"}
	})
	sub, err := rig.hub.Subscribe(context.Background(), 0)
	if err != nil {
		t.Fatal(err)
	}
	defer sub.Cancel()
	sid := rig.newSession("en")
	rig.send(sid, "first")
	streamed(t, sub, "I am halfway")
	rig.send(sid, "later")
	var res apitypes.AgentPromptResponse
	rig.do("POST", sessions+sid+":redirect", map[string]any{"prompt": "instead"}, 202, &res)
	if res.TurnID == "" || res.RunID == "" || !res.Queued {
		t.Fatalf("redirect = %+v", res)
	}
	rig.settle()
	got := turnRoles(rig.get(sid))
	want := []string{"user:done:first", "assistant:cancelled:I am halfway,", "user:done:instead", "assistant:done:ok", "user:done:later", "assistant:done:ok"}
	if !slices.Equal(got, want) {
		t.Fatalf("conversation = %q, want %q", got, want)
	}
	second := rig.model.requests()[1]
	if !second.said("assistant", "I am halfway") || !second.said("assistant", "stopped before it was finished") {
		t.Fatalf("the model is not told the answer was cut off: %+v", second.Messages)
	}

	rig.do("POST", sessions+sid+":redirect", map[string]any{"prompt": "when idle"}, 202, nil)
	rig.settle()
	if got := rig.model.prompts(); got[len(got)-1] != "when idle" {
		t.Fatalf("ran %q", got)
	}
	rig.do("POST", sessions+"ses_nope:redirect", map[string]any{"prompt": "x"}, 404, nil)
}

func TestRewindRemovesFromAMessageOn(t *testing.T) {
	release := make(chan struct{})
	rig := newTurnRig(t, func(n int, _ modelBody) modelAnswer {
		if n == 2 {
			return modelAnswer{hold: release, text: "third answer"}
		}
		return modelAnswer{text: "answer"}
	})
	sid := rig.newSession("en")
	for _, p := range []string{"first", "second"} {
		rig.send(sid, p)
		rig.settle()
	}
	rig.send(sid, "third")
	rig.model.wait(t, 3)
	s := rig.get(sid)
	second := s.Messages[2]
	rig.do("POST", sessions+sid+":rewind", map[string]any{"message_id": second.ID}, 409, nil)
	close(release)
	rig.settle()
	now := time.Now().UTC().Format(time.RFC3339Nano)
	rig.exec(`INSERT INTO research_runs(id,session_id,origin,status,created_at,updated_at) VALUES('rr_1',?,'composer','running',?,?)`, sid, now, now)
	rig.do("POST", sessions+sid+":rewind", map[string]any{"message_id": second.ID}, 409, nil)
	rig.exec(`UPDATE research_runs SET status='done' WHERE id='rr_1'`)
	var missing apitypes.ErrorEnvelope
	rig.do("POST", sessions+sid+":rewind", map[string]any{"message_id": "msg_nope"}, 404, &missing)
	if missing.Error.Message != "This message is not in the conversation." {
		t.Fatalf("rewind to nothing = %q", missing.Error.Message)
	}
	rig.do("POST", sessions+"ses_nope:rewind", map[string]any{"message_id": second.ID}, 404, nil)

	var res apitypes.RewindSessionResponse
	rig.do("POST", sessions+sid+":rewind", map[string]any{"message_id": second.ID}, 200, &res)
	if res.Removed != 4 || res.Prompt != "second" || len(res.Session.Messages) != 2 || res.Session.Messages[0].ContentMarkdown != "first" {
		t.Fatalf("rewind = %+v %q", res, turnRoles(res.Session))
	}
	if n := rig.count(`SELECT COUNT(*) FROM agent_runs WHERE session_id=?`, sid); n != 1 {
		t.Fatalf("%d runs left", n)
	}
	if status := rig.status(sid); status.LastPrompt != "first" || status.Status != "completed" {
		t.Fatalf("status after rewind = %+v", status)
	}

	// Rewinding to a reply gives back the next message of the person, if there is one.
	rig.send(sid, "fourth")
	rig.settle()
	reply := rig.get(sid).Messages[1]
	rig.do("POST", sessions+sid+":rewind", map[string]any{"message_id": reply.ID}, 200, &res)
	if res.Removed != 3 || res.Prompt != "fourth" || len(res.Session.Messages) != 1 {
		t.Fatalf("rewind to a reply = %+v", res)
	}
	if n := rig.count(`SELECT COUNT(*) FROM agent_runs WHERE session_id=?`, sid); n != 0 {
		t.Fatalf("the runs of the removed replies are still there: %d", n)
	}
}

// A turn can be left without a reply, when the reply could not be saved.
func TestRewindRemovesTheRunOfATurnWithoutReply(t *testing.T) {
	rig := newTurnRig(t, answer("answer"))
	sid := rig.newSession("en")
	rig.send(sid, "first")
	rig.settle()
	rig.exec(`CREATE TRIGGER reply_full BEFORE INSERT ON agent_messages WHEN NEW.role='assistant' BEGIN SELECT RAISE(ABORT, 'disk full'); END`)
	rig.send(sid, "second")
	rig.settle()
	s := rig.get(sid)
	if got := turnRoles(s); len(got) != 3 {
		t.Fatalf("conversation = %q", got)
	}
	var res apitypes.RewindSessionResponse
	rig.do("POST", sessions+sid+":rewind", map[string]any{"message_id": s.Messages[2].ID}, 200, &res)
	if res.Removed != 1 || rig.count(`SELECT COUNT(*) FROM agent_runs WHERE session_id=?`, sid) != 1 {
		t.Fatalf("rewind = %+v, %d runs", res, rig.count(`SELECT COUNT(*) FROM agent_runs WHERE session_id=?`, sid))
	}
}

func TestWaitingMessageThatCanNoLongerRunStaysInTheConversation(t *testing.T) {
	release := make(chan struct{})
	rig := newTurnRig(t, holdFirst(release))
	elsewhere := newTurnModel(t, answer("from elsewhere"))
	sid := rig.newSession("zh-CN")
	rig.send(sid, "first")
	rig.model.wait(t, 1)
	rig.send(sid, "second")
	// Meanwhile the provider of the conversation is pointed somewhere else.
	var providers struct{ Items []apitypes.AgentProviderDTO }
	rig.do("GET", "/api/v1/agent/providers", nil, 200, &providers)
	rig.do("PATCH", "/api/v1/agent/providers/"+providers.Items[0].ID, map[string]any{"base_url": elsewhere.URL + "/v1"}, 200, nil)
	close(release)
	rig.settle()

	const why = "这条消息等待期间，对话要发往的地方变了。请重新发送。"
	want := []string{"user:done:first", "assistant:done:ok", "user:done:second", "assistant:failed:Agent execution failed: " + why}
	if got := turnRoles(rig.get(sid)); !slices.Equal(got, want) {
		t.Fatalf("conversation = %q", got)
	}
	status := rig.status(sid)
	if status.Status != "failed" || status.LastPrompt != "second" || status.Error != why {
		t.Fatalf("status = %+v", status)
	}
	if q := rig.queue(sid); len(q.Items) != 0 {
		t.Fatalf("still waiting: %+v", q)
	}
	if items := rig.activity("").Items; len(items) != 2 || items[0].Title != "second" || items[0].Status != "failed" {
		t.Fatalf("activity = %+v", items)
	}
	if n := len(elsewhere.requests()); n != 0 {
		t.Fatalf("the conversation went to the new place without being asked: %d requests", n)
	}
}

func TestRenamingAConversationSticks(t *testing.T) {
	release := make(chan struct{})
	rig := newTurnRig(t, holdFirst(release))
	sid := rig.newSession("en")
	rig.send(sid, "first")
	rig.model.wait(t, 1)
	before := rig.get(sid).UpdatedAt
	var s apitypes.AgentSessionDTO
	rig.do("PATCH", "/api/v1/agent/sessions/"+sid, map[string]any{"title": "  Launch \n  notes "}, 200, &s)
	if s.Title != "Launch notes" || !s.UpdatedAt.Equal(before) || !rig.get(sid).UpdatedAt.Equal(before) {
		t.Fatalf("title = %q, updated %s, was %s", s.Title, rig.get(sid).UpdatedAt, before)
	}
	close(release)
	rig.settle()
	if got := rig.get(sid).Title; got != "Launch notes" {
		t.Fatalf("the finished turn put the old title back: %q", got)
	}
	rig.do("PATCH", "/api/v1/agent/sessions/"+sid, map[string]any{}, 200, &s)
	rig.do("PATCH", "/api/v1/agent/sessions/"+sid, map[string]any{"title": "   "}, 400, nil)
	rig.do("PATCH", "/api/v1/agent/sessions/ses_nope", map[string]any{"title": "x"}, 404, nil)
}

func TestDeletingAConversationTakesEverythingWithIt(t *testing.T) {
	hang := make(chan struct{})
	rig := newTurnRig(t, func(int, modelBody) modelAnswer { return modelAnswer{hold: hang, text: "never"} })
	var task apitypes.TaskDTO
	rig.do("POST", "/api/v1/tasks", map[string]any{"title": "Draft", "priority": "p2"}, 201, &task)
	var run apitypes.RunTaskAgentResponse
	rig.do("POST", "/api/v1/tasks/"+task.ID+":run-agent", map[string]any{"locale": "en", "async": true}, 202, &run)
	sid := run.SessionID
	rig.model.wait(t, 1)
	rig.send(sid, "and then")
	now := time.Now().UTC().Format(time.RFC3339Nano)
	rig.exec(`INSERT INTO research_runs(id,session_id,origin,status,created_at,updated_at) VALUES('rr_1',?,'library','done',?,?)`, sid, now, now)

	rig.do("DELETE", "/api/v1/agent/sessions/"+sid, nil, http.StatusNoContent, nil)
	if rig.mgr.ActiveTurns() != 0 {
		t.Fatal("answered before the turn had ended")
	}
	rig.do("GET", sessions+sid, nil, 404, nil)
	for table, query := range map[string]string{
		"messages": `SELECT COUNT(*) FROM agent_messages WHERE session_id=?`,
		"runs":     `SELECT COUNT(*) FROM agent_runs WHERE session_id=?`,
		"queue":    `SELECT COUNT(*) FROM agent_queue WHERE session_id=?`,
		"tasks":    `SELECT COUNT(*) FROM creator_task_sessions WHERE session_id=?`,
		"research": `SELECT COUNT(*) FROM research_runs WHERE session_id=?`,
	} {
		if n := rig.count(query, sid); n != 0 {
			t.Fatalf("%s left behind: %d", table, n)
		}
	}
	if rig.count(`SELECT COUNT(*) FROM research_runs WHERE id='rr_1'`) != 1 {
		t.Fatal("the research run went with the conversation")
	}
	var got apitypes.TaskDTO
	rig.do("GET", "/api/v1/tasks/"+task.ID, nil, 200, &got)
	if len(got.AgentRuns) != 0 {
		t.Fatalf("task still points to the conversation: %+v", got.AgentRuns)
	}
	if n := len(rig.model.requests()); n != 1 {
		t.Fatalf("the waiting message ran: %d", n)
	}
	rig.do("DELETE", "/api/v1/agent/sessions/"+sid, nil, 404, nil)
}

func TestTaskTurnThatWaitsAcrossARestartSaysSo(t *testing.T) {
	ctx := context.Background()
	release := make(chan struct{})
	rig := newTurnRig(t, holdFirst(release))
	sid := rig.newSession("en")
	rig.send(sid, "first")
	rig.model.wait(t, 1)
	var task apitypes.TaskDTO
	rig.do("POST", "/api/v1/tasks", map[string]any{"title": "Follow up", "priority": "p2"}, 201, &task)
	st := rig.vault.Store()
	stored, err := st.GetTask(ctx, task.ID)
	if err != nil {
		t.Fatal(err)
	}
	called := make(chan domain.AgentMessage, 1)
	turn, err := rig.mgr.SubmitWithAdmission(ctx, sid, apitypes.AgentPromptRequest{Prompt: "do the task", Queue: true, Async: true},
		func(_, runID string) error { return st.LinkTaskSession(ctx, stored, sid, runID) },
		func(m domain.AgentMessage) { called <- m })
	if err != nil || !turn.Queued {
		t.Fatalf("submit = %+v, %v", turn, err)
	}
	status := func() string {
		var got apitypes.TaskDTO
		rig.do("GET", "/api/v1/tasks/"+task.ID, nil, 200, &got)
		if len(got.AgentRuns) != 1 {
			t.Fatalf("task runs = %+v", got.AgentRuns)
		}
		return got.AgentRuns[0].Status
	}
	if got := status(); got != "queued" {
		t.Fatalf("waiting task run = %q", got)
	}
	rig.restart()
	select {
	case m := <-called:
		t.Fatalf("reported as %q although nothing ended", m.Status)
	default:
	}
	if got := status(); got != "queued" {
		t.Fatalf("after the restart = %q", got)
	}
	rig.do("POST", sessions+sid+":resume", nil, 200, nil)
	rig.settle()
	if got := status(); got != "completed" {
		t.Fatalf("after it ran = %q", got)
	}
	var got apitypes.TaskDTO
	rig.do("GET", "/api/v1/tasks/"+task.ID, nil, 200, &got)
	if got.Status != "review" {
		t.Fatalf("task = %q", got.Status)
	}
}

func TestActivityListsWhatAllAgentsDid(t *testing.T) {
	release := make(chan struct{})
	rig := newTurnRig(t, func(_ int, b modelBody) modelAnswer {
		if strings.HasPrefix(b.asked(), "slow") {
			return modelAnswer{hold: release, text: "Slow answer."}
		}
		return modelAnswer{text: "Quick answer.\nMore of it."}
	})
	done := rig.newSession("en")
	rig.send(done, "## Summarise @[Grid study](weft://asset/ast_1)\nand the rest")
	rig.settle()
	slow := rig.newSession("zh-CN")
	rig.send(slow, "slow one")
	rig.model.wait(t, 2)

	at := func(d time.Duration) string { return time.Now().Add(d).UTC().Format(time.RFC3339Nano) }
	card := func(title string) string {
		a, _, err := rig.vault.IngestAsset(t.Context(), kernel.IngestAssetInput{Title: title, FilenameHint: title + ".md", Reader: strings.NewReader(title)})
		if err != nil {
			t.Fatal(err)
		}
		return a.ID
	}
	oldCard, newCard, goneCard := card("Old card"), card("New card"), card("Gone card")
	rig.exec(`INSERT INTO research_runs(id,origin,status,phase,title,note,suggestions_json,read_at,created_at,started_at,finished_at,updated_at) VALUES('rr_old','library','done','finished','Old links','','[{"id":"s1","state":"open"}]','',?,?,?,?)`, at(-time.Hour), at(-time.Hour), at(-time.Hour+time.Minute), at(-time.Hour))
	rig.exec(`INSERT INTO research_runs(id,origin,status,phase,title,note,usage_json,created_at,updated_at) VALUES('rr_now','composer','running','reading','New links','reading a page','{"input_tokens":5,"output_tokens":1,"reported":true}',?,?)`, at(-30*time.Minute), at(0))
	rig.exec(`INSERT INTO research_runs(id,origin,status,phase,title,note,created_at,finished_at,updated_at) VALUES('rr_gone','library','done','finished','Gone links','',?,?,?)`, at(-50*time.Minute), at(-49*time.Minute), at(-49*time.Minute))
	rig.exec(`INSERT INTO research_run_links(run_id,position,url,asset_id) VALUES('rr_now',0,'https://example.com/a',?),('rr_old',0,'https://example.com/b',?),('rr_gone',0,'https://example.com/c',?)`, newCard, oldCard, goneCard)
	// Its card lies in the trash and it has no conversation: there is nothing to open, so it is not listed or counted.
	rig.do("POST", "/api/v1/vault/trash", map[string]any{"asset_ids": []string{goneCard}}, 200, nil)

	list := rig.activity("")
	var order []string
	byID := map[string]apitypes.AgentActivityItemDTO{}
	for _, item := range list.Items {
		order = append(order, item.Title)
		byID[item.Title] = item
	}
	want := []string{"slow one", "New links", "Summarise Grid study", "Old links"}
	if !slices.Equal(order, want) || list.Active != 2 || list.Unread != 2 {
		t.Fatalf("activity = %q active %d unread %d", order, list.Active, list.Unread)
	}
	chat := byID["Summarise Grid study"]
	if chat.Kind != "chat" || chat.Status != "ok" || chat.SessionID != done || chat.Note != "Quick answer." || chat.AgentSlug != "weft-byok" || chat.AgentName == "" || chat.AgentID != "agt_weft_byok" || chat.FinishedAt == nil || chat.Read || chat.Usage != nil {
		t.Fatalf("chat item = %+v", chat)
	}
	running := byID["slow one"]
	if running.Status != "running" || running.Note == "" || running.FinishedAt != nil || running.Phase == "" {
		t.Fatalf("running item = %+v", running)
	}
	research := byID["New links"]
	if research.Kind != "research" || research.Note != "reading a page" || research.Phase != "reading" || !slices.Equal(research.AssetIDs, []string{newCard}) || research.Usage == nil || research.Usage.InputTokens != 5 {
		t.Fatalf("research item = %+v", research)
	}
	if old := byID["Old links"]; old.Status != "ok" || !old.NeedsYou || old.Read || old.DurationMS != int64(time.Minute/time.Millisecond) {
		t.Fatalf("old research item = %+v", old)
	}

	// Paging keeps the order, and the running ones stay on the first page.
	page := rig.activity("?limit=3").Items
	if len(page) != 3 || page[2].Title != "Summarise Grid study" {
		t.Fatalf("first page = %+v", page)
	}
	next := rig.activity("?limit=3&before=" + page[2].CreatedAt.Format(time.RFC3339Nano)).Items
	if len(next) != 1 || next[0].Title != "Old links" {
		t.Fatalf("second page = %+v", next)
	}
	rig.do("GET", "/api/v1/agent/activity?before=yesterday", nil, 400, nil)

	var marked apitypes.AgentActivityResponse
	for range 2 {
		rig.do("POST", "/api/v1/agent/activity:mark-read", map[string]any{"ids": []string{chat.ID, running.ID}}, 200, &marked)
		if marked.Unread != 1 || len(marked.Items) != 4 {
			t.Fatalf("marked = %d unread, %d items", marked.Unread, len(marked.Items))
		}
	}
	rig.do("POST", "/api/v1/agent/activity:mark-read", map[string]any{"all": true}, 200, &marked)
	if marked.Unread != 0 || slices.ContainsFunc(marked.Items, func(i apitypes.AgentActivityItemDTO) bool { return i.FinishedAt != nil && !i.Read }) {
		t.Fatalf("after all = %+v", marked)
	}
	close(release)
	rig.settle()
	// Marking it while it ran did not hide what it came to.
	if after := rig.activity(""); after.Unread != 1 || after.Active != 1 {
		t.Fatalf("after the slow one ended: unread %d active %d", after.Unread, after.Active)
	}

	// Put back, the card can be opened again, and what was found out about it is listed again.
	rig.do("POST", "/api/v1/vault/trash:restore", map[string]any{"asset_ids": []string{goneCard}}, 200, nil)
	if after := rig.activity(""); !slices.ContainsFunc(after.Items, func(i apitypes.AgentActivityItemDTO) bool {
		return i.Title == "Gone links" && slices.Equal(i.AssetIDs, []string{goneCard})
	}) {
		t.Fatalf("after putting the card back: %+v", after.Items)
	}
}
