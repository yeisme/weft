package httpapi

import (
	"context"
	"fmt"
	"net/http"
	"net/url"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

func (s *Server) registerM12Routes() {
	m := s.mux
	// Topics & Modules
	m.HandleFunc("GET /api/v1/topics", s.handleListTopics)
	m.HandleFunc("POST /api/v1/topics", s.handleCreateTopic)
	m.HandleFunc("GET /api/v1/topics/{id}", s.handleGetTopic)
	m.HandleFunc("PATCH /api/v1/topics/{id}", s.handlePatchTopic)
	m.HandleFunc("DELETE /api/v1/topics/{id}", s.handleDeleteTopic)
	m.HandleFunc("POST /api/v1/topics/{id}/modules", s.handleCreateModule)
	m.HandleFunc("PATCH /api/v1/modules/{id}", s.handlePatchModule)
	m.HandleFunc("DELETE /api/v1/modules/{id}", s.handleDeleteModule)

	// Creator Tasks
	m.HandleFunc("GET /api/v1/tasks", s.handleListTasks)
	m.HandleFunc("POST /api/v1/tasks", s.handleCreateTask)
	m.HandleFunc("GET /api/v1/tasks/{id}", s.handleGetTask)
	m.HandleFunc("PATCH /api/v1/tasks/{id}", s.handlePatchTask)
	m.HandleFunc("DELETE /api/v1/tasks/{id}", s.handleDeleteTask)
	m.HandleFunc("POST /api/v1/tasks/{id}", s.handleTaskAction)

	// Cross-Entity Tags
	m.HandleFunc("GET /api/v1/tags/{key}/entities", s.handleGetTagEntities)

	// Cloud Deploy (Vercel / Cloudflare / Offline Bundle)
	s.registerDeployRoutes()
}

func toTopicModuleDTO(m domain.TopicModule) apitypes.TopicModuleDTO {
	return apitypes.TopicModuleDTO{
		ID: m.ID, TopicID: m.TopicID, ProjectID: m.ProjectID,
		Name: SanitizeString(m.Name), Summary: SanitizeString(m.Summary),
		Kind: string(m.Kind), Status: string(m.Status), SortOrder: m.SortOrder,
		AssetIDs: nonNilStrs(m.AssetIDs), Tags: nonNilStrs(m.Tags),
		CreatedAt: m.CreatedAt, UpdatedAt: m.UpdatedAt,
	}
}

func toTopicDTO(t domain.Topic) apitypes.TopicDTO {
	mods := make([]apitypes.TopicModuleDTO, len(t.Modules))
	for i, m := range t.Modules {
		mods[i] = toTopicModuleDTO(m)
	}
	coverURL := ""
	if t.CoverAssetID != "" {
		coverURL = fmt.Sprintf("/api/v1/vault/assets/%s/content?variant=preview1024", url.PathEscape(t.CoverAssetID))
	}
	return apitypes.TopicDTO{
		ID: t.ID, Slug: t.Slug, Name: SanitizeString(t.Name), Description: SanitizeString(t.Description),
		Color: t.Color, Icon: t.Icon, Status: string(t.Status),
		CoverAssetID: t.CoverAssetID, CoverURL: coverURL,
		Tags: nonNilStrs(t.Tags), SortOrder: t.SortOrder,
		Modules: mods, OpenTaskCount: t.OpenTaskCount, TotalTaskCount: t.TotalTaskCount,
		CreatedAt: t.CreatedAt, UpdatedAt: t.UpdatedAt,
	}
}

func toTaskDTO(t domain.CreatorTask) apitypes.TaskDTO {
	return apitypes.TaskDTO{
		ID: t.ID, Title: SanitizeString(t.Title), DescriptionMD: t.DescriptionMD,
		Status: string(t.Status), Priority: string(t.Priority), DueAt: t.DueAt,
		TopicID: t.TopicID, ModuleID: t.ModuleID, ProjectID: t.ProjectID,
		AssetIDs: nonNilStrs(t.AssetIDs), Tags: nonNilStrs(t.Tags),
		AssigneeKind: string(t.AssigneeKind), AssigneeAgentID: t.AssigneeAgentID,
		SourceMDLine: t.SourceMDLine, SortOrder: t.SortOrder,
		CreatedAt: t.CreatedAt, UpdatedAt: t.UpdatedAt,
	}
}

// --- Topics Handlers ---

func (s *Server) handleListTopics(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	list, err := st.ListTopics(r.Context(), domain.TopicStatus(strings.TrimSpace(r.URL.Query().Get("status"))))
	if err != nil {
		WriteError(w, err)
		return
	}
	items := make([]apitypes.TopicDTO, len(list))
	for i, t := range list {
		items[i] = toTopicDTO(t)
	}
	WriteJSON(w, http.StatusOK, apitypes.ListTopicsResponse{Items: items})
}

func (s *Server) handleCreateTopic(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.CreateTopicRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	created, err := st.CreateTopic(r.Context(), domain.Topic{
		Slug: req.Slug, Name: req.Name, Description: req.Description,
		Color: req.Color, Icon: req.Icon, Status: domain.TopicStatus(req.Status),
		CoverAssetID: req.CoverAssetID, Tags: req.Tags, SortOrder: req.SortOrder,
	})
	if err != nil {
		WriteError(w, err)
		return
	}
	s.publishEvent(r.Context(), domain.EventCreatorTopic, map[string]string{"op": "created", "id": created.ID})
	s.invalidateCacheDomains(projectMutationDomains...)
	WriteJSON(w, http.StatusCreated, toTopicDTO(created))
}

func (s *Server) handleGetTopic(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	t, err := st.GetTopic(r.Context(), r.PathValue("id"))
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, toTopicDTO(t))
}

func (s *Server) handlePatchTopic(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.PatchTopicRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	patch := store.TopicPatch{
		Name: req.Name, Description: req.Description, Color: req.Color, Icon: req.Icon,
		CoverAssetID: req.CoverAssetID, Tags: req.Tags, SortOrder: req.SortOrder,
	}
	if req.Status != nil {
		v := domain.TopicStatus(*req.Status)
		patch.Status = &v
	}
	updated, err := st.UpdateTopic(r.Context(), r.PathValue("id"), patch)
	if err != nil {
		WriteError(w, err)
		return
	}
	s.publishEvent(r.Context(), domain.EventCreatorTopic, map[string]string{"op": "updated", "id": updated.ID})
	s.invalidateCacheDomains(projectMutationDomains...)
	WriteJSON(w, http.StatusOK, toTopicDTO(updated))
}

func (s *Server) handleDeleteTopic(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	id := r.PathValue("id")
	if err := st.DeleteTopic(r.Context(), id); err != nil {
		WriteError(w, err)
		return
	}
	s.publishEvent(r.Context(), domain.EventCreatorTopic, map[string]string{"op": "deleted", "id": id})
	s.invalidateCacheDomains(projectMutationDomains...)
	WriteJSON(w, http.StatusOK, map[string]string{"deleted": id})
}

// --- Topic Modules Handlers ---

func (s *Server) handleCreateModule(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.CreateModuleRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	created, err := st.CreateModule(r.Context(), domain.TopicModule{
		TopicID: r.PathValue("id"), ProjectID: req.ProjectID, Name: req.Name,
		Summary: req.Summary, Kind: domain.ModuleKind(req.Kind),
		Status: domain.ModuleStatus(req.Status), SortOrder: req.SortOrder,
		AssetIDs: req.AssetIDs, Tags: req.Tags,
	})
	if err != nil {
		WriteError(w, err)
		return
	}
	s.publishEvent(r.Context(), domain.EventCreatorTopic, map[string]string{"op": "module_created", "topic_id": created.TopicID, "module_id": created.ID})
	s.invalidateCacheDomains(projectMutationDomains...)
	WriteJSON(w, http.StatusCreated, toTopicModuleDTO(created))
}

func (s *Server) handlePatchModule(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.PatchModuleRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	patch := store.ModulePatch{
		ProjectID: req.ProjectID, Name: req.Name, Summary: req.Summary,
		SortOrder: req.SortOrder, AssetIDs: req.AssetIDs, Tags: req.Tags,
	}
	if req.Kind != nil {
		v := domain.ModuleKind(*req.Kind)
		patch.Kind = &v
	}
	if req.Status != nil {
		v := domain.ModuleStatus(*req.Status)
		patch.Status = &v
	}
	updated, err := st.UpdateModule(r.Context(), r.PathValue("id"), patch)
	if err != nil {
		WriteError(w, err)
		return
	}
	s.publishEvent(r.Context(), domain.EventCreatorTopic, map[string]string{"op": "module_updated", "topic_id": updated.TopicID, "module_id": updated.ID})
	s.invalidateCacheDomains(projectMutationDomains...)
	WriteJSON(w, http.StatusOK, toTopicModuleDTO(updated))
}

func (s *Server) handleDeleteModule(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	id := r.PathValue("id")
	if err := st.DeleteModule(r.Context(), id); err != nil {
		WriteError(w, err)
		return
	}
	s.publishEvent(r.Context(), domain.EventCreatorTopic, map[string]string{"op": "module_deleted", "module_id": id})
	s.invalidateCacheDomains(projectMutationDomains...)
	WriteJSON(w, http.StatusOK, map[string]string{"deleted": id})
}

// --- Tasks Handlers ---

func (s *Server) handleListTasks(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	q := r.URL.Query()
	list, err := st.ListTasks(r.Context(), store.TaskFilter{
		Status:       domain.TaskStatus(strings.TrimSpace(q.Get("status"))),
		Priority:     domain.TaskPriority(strings.TrimSpace(q.Get("priority"))),
		TopicID:      strings.TrimSpace(q.Get("topic_id")),
		ModuleID:     strings.TrimSpace(q.Get("module_id")),
		ProjectID:    strings.TrimSpace(q.Get("project_id")),
		AssigneeKind: domain.AssigneeKind(strings.TrimSpace(q.Get("assignee_kind"))),
		Tag:          strings.TrimSpace(q.Get("tag")),
	})
	if err != nil {
		WriteError(w, err)
		return
	}
	items := make([]apitypes.TaskDTO, len(list))
	for i, t := range list {
		items[i] = toTaskDTO(t)
	}
	WriteJSON(w, http.StatusOK, apitypes.ListTasksResponse{Items: items})
}

func (s *Server) handleCreateTask(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.CreateTaskRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	created, err := st.CreateTask(r.Context(), domain.CreatorTask{
		Title: req.Title, DescriptionMD: req.DescriptionMD,
		Status: domain.TaskStatus(req.Status), Priority: domain.TaskPriority(req.Priority),
		DueAt: req.DueAt, TopicID: req.TopicID, ModuleID: req.ModuleID, ProjectID: req.ProjectID,
		AssetIDs: req.AssetIDs, Tags: req.Tags,
		AssigneeKind: domain.AssigneeKind(req.AssigneeKind), AssigneeAgentID: req.AssigneeAgentID,
		SourceMDLine: req.SourceMDLine, SortOrder: req.SortOrder,
	})
	if err != nil {
		WriteError(w, err)
		return
	}
	s.publishEvent(r.Context(), domain.EventCreatorTask, map[string]string{"op": "created", "id": created.ID, "status": string(created.Status)})
	s.invalidateCacheDomains(projectMutationDomains...)
	WriteJSON(w, http.StatusCreated, toTaskDTO(created))
}

func (s *Server) handleGetTask(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	t, err := st.GetTask(r.Context(), r.PathValue("id"))
	if err != nil {
		WriteError(w, err)
		return
	}
	runs, err := st.TaskAgentRuns(r.Context(), t.ID)
	if err != nil {
		WriteError(w, err)
		return
	}
	dto := toTaskDTO(t)
	for _, run := range runs {
		// A process exit can leave an admitted run without a completion
		// callback. Never show an inactive, interrupted turn as still running.
		if run.Status == "running" && s.acpMgr != nil {
			live, err := s.acpMgr.GetSessionStatus(r.Context(), run.SessionID)
			if err != nil {
				WriteError(w, err)
				return
			}
			if !live.Active {
				switch live.Status {
				case "completed", "cancelled", "failed":
					run.Status = live.Status
				default:
					run.Status = "failed"
				}
			}
		}
		dto.AgentRuns = append(dto.AgentRuns, apitypes.TaskAgentRunDTO{
			SessionID: run.SessionID, RunID: run.RunID, AgentID: run.AgentID, Status: run.Status, CreatedAt: run.CreatedAt,
			AgentName: SanitizeString(run.AgentName), ProviderID: run.ProviderID, Model: SanitizeString(run.Model),
		})
	}
	WriteJSON(w, http.StatusOK, dto)
}

func (s *Server) handlePatchTask(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.PatchTaskRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	patch := store.TaskPatch{
		Title: req.Title, DescriptionMD: req.DescriptionMD, DueAt: req.DueAt,
		TopicID: req.TopicID, ModuleID: req.ModuleID, ProjectID: req.ProjectID,
		AssetIDs: req.AssetIDs, Tags: req.Tags, AssigneeAgentID: req.AssigneeAgentID,
		SourceMDLine: req.SourceMDLine, SortOrder: req.SortOrder,
	}
	if req.Status != nil {
		v := domain.TaskStatus(*req.Status)
		patch.Status = &v
	}
	if req.Priority != nil {
		v := domain.TaskPriority(*req.Priority)
		patch.Priority = &v
	}
	if req.AssigneeKind != nil {
		v := domain.AssigneeKind(*req.AssigneeKind)
		patch.AssigneeKind = &v
	}
	updated, err := st.UpdateTask(r.Context(), r.PathValue("id"), patch)
	if err != nil {
		WriteError(w, err)
		return
	}
	s.publishEvent(r.Context(), domain.EventCreatorTask, map[string]string{"op": "updated", "id": updated.ID, "status": string(updated.Status)})
	s.invalidateCacheDomains(projectMutationDomains...)
	WriteJSON(w, http.StatusOK, toTaskDTO(updated))
}

func (s *Server) handleDeleteTask(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	id := r.PathValue("id")
	if err := st.DeleteTask(r.Context(), id); err != nil {
		WriteError(w, err)
		return
	}
	s.publishEvent(r.Context(), domain.EventCreatorTask, map[string]string{"op": "deleted", "id": id})
	s.invalidateCacheDomains(projectMutationDomains...)
	WriteJSON(w, http.StatusOK, map[string]string{"deleted": id})
}

func (s *Server) handleTaskAction(w http.ResponseWriter, r *http.Request) {
	id, action, hasColon := strings.Cut(r.PathValue("id"), ":")
	if !hasColon || strings.TrimSpace(id) == "" {
		writeErrorCode(w, domain.ErrNotFound, "unknown task action", nil)
		return
	}
	switch action {
	case "move":
		s.handleMoveTask(w, r, id)
	case "run-agent":
		s.handleRunTaskAgent(w, r, id)
	default:
		writeErrorCode(w, domain.ErrNotFound, "unknown task action", nil)
	}
}

func (s *Server) handleMoveTask(w http.ResponseWriter, r *http.Request, id string) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.MoveTaskRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	status := domain.TaskStatus(req.Status)
	patch := store.TaskPatch{
		SourceMDLine: req.SourceMDLine, Status: &status, MoveBeforeID: &req.BeforeID, ExpectedUpdatedAt: req.ExpectedUpdatedAt,
		TopicID: req.TopicID, ModuleID: req.ModuleID, ProjectID: req.ProjectID,
		Priority: (*domain.TaskPriority)(req.Priority), AssigneeKind: (*domain.AssigneeKind)(req.AssigneeKind),
		AssigneeAgentID: req.AssigneeAgentID,
	}
	updated, err := st.UpdateTask(r.Context(), id, patch)
	if err != nil {
		WriteError(w, err)
		return
	}
	s.publishEvent(r.Context(), domain.EventCreatorTask, map[string]string{"op": "updated", "id": id, "status": string(updated.Status)})
	s.invalidateCacheDomains(projectMutationDomains...)
	WriteJSON(w, http.StatusOK, toTaskDTO(updated))
}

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

	// Collect linked asset IDs from task and optional module.
	assetSet := map[string]bool{}
	assetIDs := make([]string, 0, len(task.AssetIDs))
	for _, aid := range task.AssetIDs {
		if aid != "" && !assetSet[aid] {
			assetSet[aid] = true
			assetIDs = append(assetIDs, aid)
		}
	}
	var topicName, moduleName, moduleSummary string
	if task.TopicID != "" {
		if top, tErr := st.GetTopic(r.Context(), task.TopicID); tErr == nil {
			topicName = top.Name
		}
	}
	if task.ModuleID != "" {
		if mod, mErr := st.GetModule(r.Context(), task.ModuleID); mErr == nil && mod.TopicID == task.TopicID {
			moduleName = mod.Name
			moduleSummary = mod.Summary
			for _, aid := range mod.AssetIDs {
				if aid != "" && !assetSet[aid] {
					assetSet[aid] = true
					assetIDs = append(assetIDs, aid)
				}
			}
		}
	}

	if req.AssetIDs != nil {
		assetIDs = req.AssetIDs
	}
	var pb strings.Builder
	if strings.HasPrefix(strings.ToLower(loc), "zh") {
		pb.WriteString(fmt.Sprintf("## 任务简报\n\n**任务标题**：%s\n**优先级**：%s\n", task.Title, strings.ToUpper(string(task.Priority))))
		if topicName != "" {
			pb.WriteString(fmt.Sprintf("**所属话题**：%s\n", topicName))
		}
		if moduleName != "" {
			pb.WriteString(fmt.Sprintf("**所属模块**：%s（%s）\n", moduleName, moduleSummary))
		}
		if strings.TrimSpace(task.DescriptionMD) != "" {
			pb.WriteString(fmt.Sprintf("\n### 任务说明\n%s\n", task.DescriptionMD))
		}
		if strings.TrimSpace(req.Prompt) != "" {
			pb.WriteString(fmt.Sprintf("\n**补充要求**：\n%s\n", strings.TrimSpace(req.Prompt)))
		}
	} else {
		pb.WriteString(fmt.Sprintf("## Task brief\n\n**Task Title**: %s\n**Priority**: %s\n", task.Title, strings.ToUpper(string(task.Priority))))
		if topicName != "" {
			pb.WriteString(fmt.Sprintf("**Topic**: %s\n", topicName))
		}
		if moduleName != "" {
			pb.WriteString(fmt.Sprintf("**Module**: %s (%s)\n", moduleName, moduleSummary))
		}
		if strings.TrimSpace(task.DescriptionMD) != "" {
			pb.WriteString(fmt.Sprintf("\n### Description\n%s\n", task.DescriptionMD))
		}
		if strings.TrimSpace(req.Prompt) != "" {
			pb.WriteString(fmt.Sprintf("\n**Additional Instructions**:\n%s\n", strings.TrimSpace(req.Prompt)))
		}
	}

	if len(assetIDs) > 0 {
		if strings.HasPrefix(strings.ToLower(loc), "zh") {
			pb.WriteString("\n### 参考素材\n")
		} else {
			pb.WriteString("\n### Reference assets\n")
		}
		for _, id := range assetIDs {
			a, err := st.GetAsset(r.Context(), id)
			if err != nil {
				WriteError(w, err)
				return
			}
			title := strings.NewReplacer("[", "\\[", "]", "\\]", "\n", " ").Replace(a.Title)
			fmt.Fprintf(&pb, "- @[%s](weft://asset/%s)\n", title, id)
		}
	}
	if strings.TrimSpace(req.PromptOverride) != "" {
		pb.Reset()
		pb.WriteString(req.PromptOverride)
	}
	sess, err := st.CreateAgentSession(r.Context(), domain.AgentSession{
		AgentID:   ag.ID,
		AgentSlug: ag.Slug,
		Title:     "Task: " + task.Title,
		Status:    "idle",
		AssetIDs:  assetIDs,
		ProjectID: task.ProjectID,
		Locale:    loc,
	})
	if err != nil {
		WriteError(w, err)
		return
	}

	snapshot := task
	admitted := false
	admit := func(_, runID string) error {
		err := st.LinkTaskSession(r.Context(), snapshot, sess.ID, runID)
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
		if err := st.FinishDispatchedTask(ctx, snapshot, sess.ID, status); err != nil {
			return
		}
		current, err := st.GetTask(ctx, taskID)
		if err != nil {
			return
		}
		s.invalidateCacheDomains(projectMutationDomains...)
		s.publishEvent(ctx, domain.EventCreatorTask, map[string]any{"op": "agent_ran", "id": taskID, "status": string(current.Status), "session_id": sess.ID})
	}
	turn, runErr := s.acpMgr.SubmitWithAdmission(r.Context(), sess.ID, apitypes.AgentPromptRequest{
		WorkspaceContext: req.WorkspaceContext,
		Prompt:           pb.String(), AssetIDs: assetIDs, ProjectID: task.ProjectID, Locale: loc, Async: req.Async,
		ProviderID: strings.TrimSpace(req.ProviderID), Model: strings.TrimSpace(req.Model),
	}, admit, complete)
	if runErr != nil && turn.Message == nil {
		// Admission may have succeeded before preparation failed.
		if admitted {
			_ = st.FinishDispatchedTask(context.Background(), snapshot, sess.ID, "failed")
		} else {
			_ = st.DiscardUnstartedTaskSession(context.Background(), sess.ID)
		}
		s.invalidateCacheDomains(projectMutationDomains...)
		WriteError(w, runErr)
		return
	}
	updatedSess, msg := turn.Session, turn.Message
	if !turn.Async {
		if updated, err := st.GetTask(r.Context(), taskID); err == nil {
			task = updated
		}
	}
	msgMD, provMode := "", ""
	if msg != nil {
		msgMD = msg.ContentMarkdown
		provMode = msg.ProviderMode
	}
	var message *apitypes.AgentMessageDTO
	if msg != nil {
		v := toAgentMessageDTO(*msg)
		message = &v
	}
	status := 200
	if turn.Async {
		s.invalidateCacheDomains(projectMutationDomains...)
		status = 202
	}
	WriteJSON(w, status, apitypes.RunTaskAgentResponse{
		Session: toAgentSessionDTO(updatedSess), Message: message, Async: turn.Async,
		Task:            toTaskDTO(task),
		SessionID:       updatedSess.ID,
		RunID:           turn.RunID,
		MessageMarkdown: msgMD,
		ProviderMode:    provMode,
	})
}

func (s *Server) handleSyncProjectTasks(w http.ResponseWriter, r *http.Request, projectID string) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.SyncProjectTasksRequest
	_ = decodeJSONBody(r, &req)
	syncBack := true
	if req.SyncBack != nil {
		syncBack = *req.SyncBack
	}
	res, err := st.SyncProjectChecklistTasks(r.Context(), projectID, syncBack)
	if err != nil {
		WriteError(w, err)
		return
	}
	if res.MarkdownUpdated {
		if s.index != nil {
			s.index.SyncProjects(r.Context(), st)
		}
		s.publishEvent(r.Context(), domain.EventCreatorProject, map[string]string{"op": "updated", "id": projectID})
	}
	s.publishEvent(r.Context(), domain.EventCreatorTask, map[string]any{
		"op": "synced", "project_id": projectID, "created": res.Created, "updated": res.Updated,
	})
	s.invalidateCacheDomains(projectMutationDomains...)
	items := make([]apitypes.TaskDTO, len(res.Items))
	for i, t := range res.Items {
		items[i] = toTaskDTO(t)
	}
	WriteJSON(w, http.StatusOK, apitypes.SyncProjectTasksResponse{
		Synced:          res.Synced,
		Created:         res.Created,
		Updated:         res.Updated,
		MarkdownUpdated: res.MarkdownUpdated,
		Items:           items,
	})
}

// --- Cross-Entity Tags Handler ---

func (s *Server) handleGetTagEntities(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	key := r.PathValue("key")
	res, err := st.ListTagEntities(r.Context(), key)
	if err != nil {
		WriteError(w, err)
		return
	}
	assets := make([]apitypes.AssetDTO, len(res.Assets))
	for i, a := range res.Assets {
		assets[i] = toAssetDTO(a)
	}
	tasks := make([]apitypes.TaskDTO, len(res.Tasks))
	for i, t := range res.Tasks {
		tasks[i] = toTaskDTO(t)
	}
	topics := make([]apitypes.TopicDTO, len(res.Topics))
	for i, t := range res.Topics {
		topics[i] = toTopicDTO(t)
	}
	modules := make([]apitypes.TopicModuleDTO, len(res.Modules))
	for i, m := range res.Modules {
		modules[i] = toTopicModuleDTO(m)
	}
	WriteJSON(w, http.StatusOK, apitypes.TagEntitiesResponse{
		Tag:     res.Tag,
		Assets:  assets,
		Tasks:   tasks,
		Topics:  topics,
		Modules: modules,
	})
}
