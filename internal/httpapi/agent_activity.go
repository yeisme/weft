package httpapi

import (
	"context"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/acp"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

// registerAgentActivityRoutes serves the routes listed in pkg/apitypes/agent_activity.go. The ones that are
// actions on a conversation are in handleAgentSessionAction.
func (s *Server) registerAgentActivityRoutes(m *http.ServeMux) {
	m.HandleFunc("GET /api/v1/agent/activity", s.handleAgentActivity)
	m.HandleFunc("POST /api/v1/agent/activity:mark-read", s.handleMarkActivityRead)
	m.HandleFunc("PATCH /api/v1/agent/sessions/{id}", s.handlePatchAgentSession)
	m.HandleFunc("DELETE /api/v1/agent/sessions/{id}", s.handleDeleteAgentSession)
	m.HandleFunc("GET /api/v1/agent/sessions/{id}/queue", s.handleAgentQueue)
	m.HandleFunc("PATCH /api/v1/agent/sessions/{id}/queue/{turn_id}", s.handlePatchAgentQueue)
	m.HandleFunc("DELETE /api/v1/agent/sessions/{id}/queue/{turn_id}", s.handleDeleteAgentQueue)
}

// agentsOrErr is the Agent manager, or an answer that there is none.
func (s *Server) agentsOrErr(w http.ResponseWriter) (*acp.Manager, bool) {
	if s.acpMgr == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "agent manager unavailable", nil)
		return nil, false
	}
	return s.acpMgr, true
}

// refuse says in the caller's language what is wrong with a request.
func refuse(w http.ResponseWriter, r *http.Request, zh, en string) {
	message := en
	if strings.HasPrefix(requestLocale(r), "zh") {
		message = zh
	}
	writeErrorCode(w, domain.ErrInvalidArgument, message, nil)
}

func (s *Server) handleAgentActivity(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	var before time.Time
	if raw := strings.TrimSpace(q.Get("before")); raw != "" {
		t, err := time.Parse(time.RFC3339Nano, raw)
		if err != nil {
			refuse(w, r, "before 需要是一个时间。", "before has to be a time.")
			return
		}
		before = t
	}
	limit, _ := strconv.Atoi(q.Get("limit"))
	s.writeActivity(w, r, limit, before)
}

func (s *Server) handleMarkActivityRead(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.MarkActivityReadRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	if err := st.MarkActivityRead(r.Context(), req.IDs, req.All); err != nil {
		WriteError(w, err)
		return
	}
	s.writeActivity(w, r, 0, time.Time{})
}

func (s *Server) writeActivity(w http.ResponseWriter, r *http.Request, limit int, before time.Time) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	rows, err := st.AgentActivity(r.Context(), limit, before)
	if err != nil {
		WriteError(w, err)
		return
	}
	out := apitypes.AgentActivityResponse{Items: make([]apitypes.AgentActivityItemDTO, len(rows))}
	if out.Active, out.Unread, err = st.ActivityCounts(r.Context()); err != nil {
		WriteError(w, err)
		return
	}
	locale := requestLocale(r)
	for i, row := range rows {
		out.Items[i] = toActivityItem(row, locale)
	}
	WriteJSON(w, http.StatusOK, out)
}

func toActivityItem(row store.ActivityRow, asked string) apitypes.AgentActivityItemDTO {
	locale := row.Locale
	if locale == "" {
		locale = asked
	}
	zh := strings.HasPrefix(strings.ToLower(locale), "zh")
	item := apitypes.AgentActivityItemDTO{
		ID: row.ID, Kind: row.Kind, Title: activityTitle(row, zh), Status: row.Status, Phase: row.Phase, Note: activityNote(row, zh),
		SessionID: row.SessionID, AgentID: row.AgentID, AgentSlug: row.AgentSlug, AgentName: row.AgentName,
		AssetIDs: nonNilStrs(row.AssetIDs), NeedsYou: row.NeedsYou, Read: row.Read, Usage: activityUsage(row.Usage),
		Error: SanitizeString(row.Error), DurationMS: row.DurationMS, CreatedAt: row.CreatedAt,
	}
	if !row.FinishedAt.IsZero() {
		item.FinishedAt = &row.FinishedAt
	}
	return item
}

func activityUsage(u domain.AgentUsage) *apitypes.AgentUsageDTO {
	if !u.Reported {
		return nil
	}
	return &apitypes.AgentUsageDTO{InputTokens: u.InputTokens, OutputTokens: u.OutputTokens, CachedTokens: u.CachedTokens, CostUSD: u.CostUSD}
}

// activityTitle is what was asked, on one line: the task's own title, or the first line of the message.
func activityTitle(row store.ActivityRow, zh bool) string {
	title := plainLine(row.TaskTitle)
	if title == "" {
		title = plainLine(row.Prompt)
	}
	if title != "" {
		return title
	}
	words := map[string][2]string{"research": {"链接调研", "Link research"}, "task": {"任务", "Task"}}
	pair, ok := words[row.Kind]
	if !ok {
		pair = [2]string{"对话", "Conversation"}
	}
	if zh {
		return pair[0]
	}
	return pair[1]
}

// activityNote says what a run is doing, or how its result begins.
func activityNote(row store.ActivityRow, zh bool) string {
	switch {
	case !row.Open() && row.Result != "":
		return plainLine(row.Result)
	case row.Kind == "research": // already written for the person
		return plainLine(row.Note)
	case !row.Open():
		return ""
	}
	words := map[string][2]string{
		acp.PhaseContext:      {"正在整理上下文", "Gathering context"},
		acp.PhaseThinking:     {"正在思考", "Thinking"},
		acp.PhaseTools:        {"正在使用工具", "Using tools"},
		acp.PhaseSynthesizing: {"正在撰写回复", "Writing the reply"},
	}
	pair, ok := words[row.Phase]
	if !ok {
		pair = [2]string{"正在进行", "Working"}
	}
	if zh {
		return pair[0]
	}
	return pair[1]
}

var (
	// @[title](weft://kind/id) and [title](https://…) read as their title.
	linkedTitle = regexp.MustCompile(`@?\[([^\]\n]*)\]\((?:weft|https?):[^)\s]*\)`)
	// What a person would not recognise: Weft's own links and ids, a short prefix before a ULID.
	internalName = regexp.MustCompile(`weft://[^\s)]*|\b(?:[a-z]{2,5}_[0-9A-HJKMNP-TV-Z]{26}|agt_weft_byok)\b`)
	addressQuery = regexp.MustCompile(`(https?://[^\s<>"'()\[\]?#]+)[?#][^\s<>"'()\[\]]*`)
	lineMarkup   = regexp.MustCompile("^\\s*(?:#{1,6}\\s+|>\\s*|[-*+]\\s+|\\d+\\.\\s+)+|\\*\\*|`+")
)

// plainLine is the first line of a text that says something, as plain words without ids or host paths.
func plainLine(text string) string {
	// A title is no place for the query of an address, where tokens travel.
	text = addressQuery.ReplaceAllString(acp.PublicText(linkedTitle.ReplaceAllString(text, "$1")), "$1")
	text = strings.NewReplacer("[REDACTED_PATH]", "…", "[REDACTED_SECRET]", "…").Replace(text)
	for _, line := range strings.Split(text, "\n") {
		line = internalName.ReplaceAllString(lineMarkup.ReplaceAllString(line, ""), "…")
		line = strings.Join(strings.Fields(line), " ")
		if strings.Trim(line, " …-—·:：|") == "" {
			continue
		}
		if runes := []rune(line); len(runes) > 120 {
			line = string(runes[:120]) + "…"
		}
		return line
	}
	return ""
}

func (s *Server) handlePatchAgentSession(w http.ResponseWriter, r *http.Request) {
	agents, ok := s.agentsOrErr(w)
	if !ok {
		return
	}
	var req apitypes.PatchAgentSessionRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	sess, err := agents.RenameSession(r.Context(), r.PathValue("id"), req.Title)
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, toAgentSessionDTO(sess))
}

func (s *Server) handleDeleteAgentSession(w http.ResponseWriter, r *http.Request) {
	agents, ok := s.agentsOrErr(w)
	if !ok {
		return
	}
	id := r.PathValue("id")
	if _, err := s.cancelOpenResearch(r.Context(), id); err != nil {
		WriteError(w, err)
		return
	}
	if err := agents.DeleteSession(r.Context(), id); err != nil {
		WriteError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// cancelOpenResearch stops the research run of a conversation. Such a conversation has no turn of its own.
func (s *Server) cancelOpenResearch(ctx context.Context, sessionID string) (handled bool, err error) {
	if s.linkRunner == nil {
		return false, nil
	}
	return s.linkRunner.CancelSession(ctx, sessionID)
}

func (s *Server) writeQueue(w http.ResponseWriter, queue apitypes.AgentQueueResponse, err error) {
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, queue)
}

func (s *Server) handleAgentQueue(w http.ResponseWriter, r *http.Request) {
	if agents, ok := s.agentsOrErr(w); ok {
		queue, err := agents.Queue(r.Context(), r.PathValue("id"))
		s.writeQueue(w, queue, err)
	}
}

func (s *Server) handlePatchAgentQueue(w http.ResponseWriter, r *http.Request) {
	agents, ok := s.agentsOrErr(w)
	if !ok {
		return
	}
	var req apitypes.PatchQueuedTurnRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	queue, err := agents.UpdateQueued(r.Context(), r.PathValue("id"), r.PathValue("turn_id"), req.Prompt)
	s.writeQueue(w, queue, err)
}

func (s *Server) handleDeleteAgentQueue(w http.ResponseWriter, r *http.Request) {
	if agents, ok := s.agentsOrErr(w); ok {
		queue, err := agents.RemoveQueued(r.Context(), r.PathValue("id"), r.PathValue("turn_id"))
		s.writeQueue(w, queue, err)
	}
}

// activeWork counts what would be lost if the daemon stopped now.
func (s *Server) activeWork() int { return s.acpMgr.ActiveTurns() + s.linkRunner.Active() }
