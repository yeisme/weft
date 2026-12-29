package httpapi

import (
	"net/http"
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
		coverURL = store.DerivedURL(t.CoverAssetID, "preview1024")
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
		assets[i] = s.assetDTO(a)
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
