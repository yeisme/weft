package httpapi

import (
	"context"
	"crypto/sha256"
	"fmt"
	"log/slog"
	"net/http"
	"strings"

	"github.com/yeisme/weft/internal/acp"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

func (s *Server) handleRunTaskAgent(w http.ResponseWriter, r *http.Request, taskID string) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	if s.acpMgr == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "acp manager unavailable", nil)
		return
	}
	task, err := st.GetTask(r.Context(), taskID)
	if err != nil {
		WriteError(w, err)
		return
	}
	var req apitypes.RunTaskAgentRequest
	if !decodeOrErr(w, r, &req) {
		return
	}

	agentRef := strings.TrimSpace(req.AgentID)
	if agentRef == "" && task.AssigneeKind == domain.AssigneeAgent {
		agentRef = strings.TrimSpace(task.AssigneeAgentID)
	}
	if agentRef == "" {
		agentRef = "weft-byok"
	}
	ag, err := st.GetACPAgent(r.Context(), agentRef)
	if err != nil {
		WriteError(w, err)
		return
	}

	loc := strings.TrimSpace(req.Locale)
	if loc == "" {
		loc = requestLocale(r)
	}

	prompt, err := taskAgentPrompt(r.Context(), st, task, req, loc)
	if err != nil {
		WriteError(w, err)
		return
	}
	sess, err := st.CreateAgentSession(r.Context(), domain.AgentSession{
		AgentID:   ag.ID,
		AgentSlug: ag.Slug,
		Title:     "Task: " + task.Title,
		Status:    "idle",
		AssetIDs:  prompt.AssetIDs,
		ProjectID: task.ProjectID,
		Locale:    loc,
	})
	if err != nil {
		WriteError(w, err)
		return
	}

	turn, err := s.submitTaskTurn(r.Context(), st, taskID, task, sess.ID, prompt)
	if err != nil {
		WriteError(w, err)
		return
	}
	status := http.StatusOK
	if turn.Async {
		s.invalidateCacheDomains(projectMutationDomains...)
		status = http.StatusAccepted
	} else if updated, err := st.GetTask(r.Context(), taskID); err == nil {
		task = updated
	} else {
		logTaskDispatchFailure("response", taskID, sess.ID, err)
	}
	WriteJSON(w, status, taskTurnResponse(task, turn))
}

// A queued turn has a session and run ID, but no assistant message yet.
func taskTurnResponse(task domain.CreatorTask, turn acp.TurnReceipt) apitypes.RunTaskAgentResponse {
	response := apitypes.RunTaskAgentResponse{
		Session: toAgentSessionDTO(turn.Session), SessionID: turn.Session.ID,
		RunID: turn.RunID, Async: turn.Async, Task: toTaskDTO(task),
	}
	if msg := turn.Message; msg != nil {
		message := toAgentMessageDTO(*msg)
		response.Message = &message
		response.MessageMarkdown = msg.ContentMarkdown
		response.ProviderMode = msg.ProviderMode
	}
	return response
}

type taskReferences struct {
	assetIDs                             []string
	topicName, moduleName, moduleSummary string
}

func taskBriefReferences(ctx context.Context, st *store.Store, task domain.CreatorTask) taskReferences {
	// Collect linked asset IDs from task and optional module.
	refs := taskReferences{assetIDs: make([]string, 0, len(task.AssetIDs))}
	assetSet := map[string]bool{}
	add := func(ids []string) {
		for _, aid := range ids {
			if aid != "" && !assetSet[aid] {
				assetSet[aid] = true
				refs.assetIDs = append(refs.assetIDs, aid)
			}
		}
	}
	add(task.AssetIDs)
	if task.TopicID != "" {
		if top, tErr := st.GetTopic(ctx, task.TopicID); tErr == nil {
			refs.topicName = top.Name
		}
	}
	if task.ModuleID != "" {
		if mod, mErr := st.GetModule(ctx, task.ModuleID); mErr == nil && mod.TopicID == task.TopicID {
			refs.moduleName = mod.Name
			refs.moduleSummary = mod.Summary
			add(mod.AssetIDs)
		}
	}

	return refs
}

func taskAgentPrompt(ctx context.Context, st *store.Store, task domain.CreatorTask, req apitypes.RunTaskAgentRequest, loc string) (apitypes.AgentPromptRequest, error) {
	refs := taskBriefReferences(ctx, st, task)
	assetIDs := refs.assetIDs
	// A present but empty list is an explicit request to detach every reference.
	if req.AssetIDs != nil {
		assetIDs = req.AssetIDs
	}
	var pb strings.Builder
	if strings.HasPrefix(strings.ToLower(loc), "zh") {
		fmt.Fprintf(&pb, "## 任务简报\n\n**任务标题**：%s\n**优先级**：%s\n", task.Title, strings.ToUpper(string(task.Priority)))
		if refs.topicName != "" {
			fmt.Fprintf(&pb, "**所属话题**：%s\n", refs.topicName)
		}
		if refs.moduleName != "" {
			fmt.Fprintf(&pb, "**所属模块**：%s（%s）\n", refs.moduleName, refs.moduleSummary)
		}
		if strings.TrimSpace(task.DescriptionMD) != "" {
			fmt.Fprintf(&pb, "\n### 任务说明\n%s\n", task.DescriptionMD)
		}
		if strings.TrimSpace(req.Prompt) != "" {
			fmt.Fprintf(&pb, "\n**补充要求**：\n%s\n", strings.TrimSpace(req.Prompt))
		}
	} else {
		fmt.Fprintf(&pb, "## Task brief\n\n**Task Title**: %s\n**Priority**: %s\n", task.Title, strings.ToUpper(string(task.Priority)))
		if refs.topicName != "" {
			fmt.Fprintf(&pb, "**Topic**: %s\n", refs.topicName)
		}
		if refs.moduleName != "" {
			fmt.Fprintf(&pb, "**Module**: %s (%s)\n", refs.moduleName, refs.moduleSummary)
		}
		if strings.TrimSpace(task.DescriptionMD) != "" {
			fmt.Fprintf(&pb, "\n### Description\n%s\n", task.DescriptionMD)
		}
		if strings.TrimSpace(req.Prompt) != "" {
			fmt.Fprintf(&pb, "\n**Additional Instructions**:\n%s\n", strings.TrimSpace(req.Prompt))
		}
	}

	if len(assetIDs) > 0 {
		if strings.HasPrefix(strings.ToLower(loc), "zh") {
			pb.WriteString("\n### 参考素材\n")
		} else {
			pb.WriteString("\n### Reference assets\n")
		}
		for _, id := range assetIDs {
			a, err := st.GetAsset(ctx, id)
			if err != nil {
				return apitypes.AgentPromptRequest{}, err
			}
			title := strings.NewReplacer("[", "\\[", "]", "\\]", "\n", " ").Replace(a.Title)
			fmt.Fprintf(&pb, "- @[%s](weft://asset/%s)\n", title, id)
		}
	}
	if strings.TrimSpace(req.PromptOverride) != "" {
		pb.Reset()
		pb.WriteString(req.PromptOverride)
	}
	return apitypes.AgentPromptRequest{
		WorkspaceContext: req.WorkspaceContext,
		Prompt:           pb.String(), AssetIDs: assetIDs, ProjectID: task.ProjectID, Locale: loc, Async: req.Async,
		ProviderID: strings.TrimSpace(req.ProviderID), Model: strings.TrimSpace(req.Model),
	}, nil
}

// The completion callback may run after the HTTP request ends. Use the
// original task snapshot for admission, asynchronous completion and rollback.
func (s *Server) submitTaskTurn(ctx context.Context, st *store.Store, taskID string, snapshot domain.CreatorTask, sessionID string, prompt apitypes.AgentPromptRequest) (acp.TurnReceipt, error) {
	admitted := false
	admit := func(_, runID string) error {
		err := st.LinkTaskSession(ctx, snapshot, sessionID, runID)
		admitted = err == nil
		return err
	}
	complete := func(msg domain.AgentMessage) {
		ctx := context.Background()
		status := "failed"
		switch msg.Status {
		case "done":
			status = "completed"
		case "cancelled":
			status = "cancelled"
		}
		// Admission already linked the session. Refresh the read models even
		// when completion fails or the task disappears before the reread.
		err := st.FinishDispatchedTask(ctx, snapshot, sessionID, status)
		s.invalidateCacheDomains(projectMutationDomains...)
		if err != nil {
			logTaskDispatchFailure("finish", taskID, sessionID, err)
			return
		}
		current, err := st.GetTask(ctx, taskID)
		if err != nil {
			logTaskDispatchFailure("refresh", taskID, sessionID, err)
			return
		}
		s.publishEvent(ctx, domain.EventCreatorTask, map[string]any{"op": "agent_ran", "id": taskID, "status": string(current.Status), "session_id": sessionID})
	}
	turn, runErr := s.acpMgr.SubmitWithAdmission(ctx, sessionID, prompt, admit, complete)
	if runErr != nil && turn.Message == nil {
		// Admission may have succeeded before preparation failed.
		if admitted {
			if err := st.FinishDispatchedTask(context.Background(), snapshot, sessionID, "failed"); err != nil {
				logTaskDispatchFailure("rollback", taskID, sessionID, err)
			}
		} else if err := st.DiscardUnstartedTaskSession(context.Background(), sessionID); err != nil {
			logTaskDispatchFailure("discard", taskID, sessionID, err)
		}
		s.invalidateCacheDomains(projectMutationDomains...)
		return turn, runErr
	}
	return turn, nil
}

// Only report the stage, stable references and error class. SQLite errors can
// contain task content, and imported IDs are not necessarily generated here.
func logTaskDispatchFailure(phase, taskID, sessionID string, err error) {
	code := domain.ErrInternal
	if apiErr, ok := domain.AsAPIError(err); ok {
		code = apiErr.Code
	}
	ref := func(id string) string {
		sum := sha256.Sum256([]byte(id))
		return fmt.Sprintf("%x", sum[:8])
	}
	slog.Warn("task dispatch failed", "phase", phase, "task_ref", ref(taskID), "session_ref", ref(sessionID), "code", code)
}
