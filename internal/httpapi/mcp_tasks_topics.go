package httpapi

import (
	"context"
	"encoding/json"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/mcpserver"
	"github.com/yeisme/weft/internal/vault/store"
)

type mcpTaskArgs struct {
	Action          string   `json:"action"`
	TaskID          string   `json:"task_id"`
	Title           *string  `json:"title"`
	DescriptionMD   *string  `json:"description_md"`
	Status          *string  `json:"status"`
	Priority        *string  `json:"priority"`
	ProjectID       *string  `json:"project_id"`
	TopicID         *string  `json:"topic_id"`
	AssigneeKind    *string  `json:"assignee_kind"`
	AssigneeAgentID *string  `json:"assignee_agent_id"`
	Tags            []string `json:"tags"`
	AssetIDs        []string `json:"asset_ids"`
}

func makeTaskManageHandler(st *store.Store, hub kernel.EventHub) mcpserver.ActionHandler {
	return func(ctx context.Context, rawArgs json.RawMessage) (any, error) {
		var a mcpTaskArgs
		if err := json.Unmarshal(rawArgs, &a); err != nil {
			return nil, domain.NewError(domain.ErrInvalidArgument, "invalid task_manage arguments")
		}
		switch strings.ToLower(strings.TrimSpace(a.Action)) {
		case "list":
			f := store.TaskFilter{}
			if a.Status != nil {
				f.Status = domain.TaskStatus(*a.Status)
			}
			if a.Priority != nil {
				f.Priority = domain.TaskPriority(*a.Priority)
			}
			if a.ProjectID != nil {
				f.ProjectID = *a.ProjectID
			}
			if a.TopicID != nil {
				f.TopicID = *a.TopicID
			}
			items, err := st.ListTasks(ctx, f)
			if err != nil {
				return nil, err
			}
			return map[string]any{"items": items, "total": len(items)}, nil
		case "get":
			return st.GetTask(ctx, a.TaskID)
		case "create":
			return a.create(ctx, st, hub)
		case "update":
			return a.update(ctx, st, hub)
		case "delete":
			if err := st.DeleteTask(ctx, a.TaskID); err != nil {
				return nil, err
			}
			emitMCPEvent(ctx, hub, domain.EventCreatorTask, map[string]string{"op": "deleted", "id": a.TaskID})
			return map[string]string{"deleted": a.TaskID}, nil
		default:
			return nil, domain.NewError(domain.ErrInvalidArgument, "unsupported task_manage action")
		}
	}
}

func (a *mcpTaskArgs) create(ctx context.Context, st *store.Store, hub kernel.EventHub) (any, error) {
	tk := domain.CreatorTask{Tags: a.Tags, AssetIDs: a.AssetIDs}
	if a.Title != nil {
		tk.Title = *a.Title
	}
	if a.DescriptionMD != nil {
		tk.DescriptionMD = *a.DescriptionMD
	}
	if a.Status != nil {
		tk.Status = normalizeTaskStatus(*a.Status)
	}
	if a.Priority != nil {
		tk.Priority = normalizeTaskPriority(*a.Priority)
	}
	if a.ProjectID != nil {
		tk.ProjectID = *a.ProjectID
	}
	if a.TopicID != nil {
		tk.TopicID = *a.TopicID
	}
	if a.AssigneeKind != nil {
		tk.AssigneeKind = normalizeAssigneeKind(*a.AssigneeKind)
	}
	if a.AssigneeAgentID != nil {
		tk.AssigneeAgentID = *a.AssigneeAgentID
	}
	created, err := st.CreateTask(ctx, tk)
	if err != nil {
		return nil, err
	}
	emitMCPEvent(ctx, hub, domain.EventCreatorTask, map[string]string{"op": "created", "id": created.ID})
	return created, nil
}

func (a *mcpTaskArgs) update(ctx context.Context, st *store.Store, hub kernel.EventHub) (any, error) {
	patch := store.TaskPatch{
		Title: a.Title, DescriptionMD: a.DescriptionMD, ProjectID: a.ProjectID,
		TopicID: a.TopicID, AssigneeAgentID: a.AssigneeAgentID,
	}
	if a.Tags != nil {
		patch.Tags = &a.Tags
	}
	if a.AssetIDs != nil {
		patch.AssetIDs = &a.AssetIDs
	}
	if a.Status != nil {
		v := normalizeTaskStatus(*a.Status)
		patch.Status = &v
	}
	if a.Priority != nil {
		v := normalizeTaskPriority(*a.Priority)
		patch.Priority = &v
	}
	if a.AssigneeKind != nil {
		v := normalizeAssigneeKind(*a.AssigneeKind)
		patch.AssigneeKind = &v
	}
	upd, err := st.UpdateTask(ctx, a.TaskID, patch)
	if err != nil {
		return nil, err
	}
	emitMCPEvent(ctx, hub, domain.EventCreatorTask, map[string]string{"op": "updated", "id": upd.ID})
	return upd, nil
}

func normalizeTaskPriority(raw string) domain.TaskPriority {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "p0", "urgent", "critical":
		return domain.PriorityP0
	case "p1", "high":
		return domain.PriorityP1
	case "p2", "medium", "normal":
		return domain.PriorityP2
	case "p3", "low":
		return domain.PriorityP3
	default:
		return domain.TaskPriority(strings.TrimSpace(raw))
	}
}

func normalizeTaskStatus(raw string) domain.TaskStatus {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "todo", "open", "backlog":
		return domain.TaskTodo
	case "in_progress", "doing", "active":
		return domain.TaskInProgress
	case "review", "in_review":
		return domain.TaskReview
	case "done", "completed", "closed":
		return domain.TaskDone
	default:
		return domain.TaskStatus(strings.TrimSpace(raw))
	}
}

func normalizeAssigneeKind(raw string) domain.AssigneeKind {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "human", "user", "creator":
		return domain.AssigneeUser
	case "agent", "ai":
		return domain.AssigneeAgent
	default:
		return domain.AssigneeKind(strings.TrimSpace(raw))
	}
}

type mcpTopicArgs struct {
	Action      string   `json:"action"`
	TopicID     string   `json:"topic_id"`
	Name        *string  `json:"name"`
	Title       *string  `json:"title"`
	Description *string  `json:"description"`
	Summary     string   `json:"summary"`
	ContentMD   string   `json:"content_md"`
	Kind        string   `json:"kind"`
	Status      *string  `json:"status"`
	ProjectID   string   `json:"project_id"`
	Tags        []string `json:"tags"`
	Limit       int      `json:"limit"`
}

func makeTopicManageHandler(st *store.Store, hub kernel.EventHub) mcpserver.ActionHandler {
	return func(ctx context.Context, rawArgs json.RawMessage) (any, error) {
		var a mcpTopicArgs
		if err := json.Unmarshal(rawArgs, &a); err != nil {
			return nil, domain.NewError(domain.ErrInvalidArgument, "invalid topic_manage arguments")
		}
		if a.Name == nil && a.Title != nil {
			a.Name = a.Title
		}
		switch strings.ToLower(strings.TrimSpace(a.Action)) {
		case "list":
			var stFilter domain.TopicStatus
			if a.Status != nil {
				stFilter = domain.TopicStatus(*a.Status)
			}
			items, err := st.ListTopics(ctx, stFilter)
			if err != nil {
				return nil, err
			}
			return map[string]any{"items": items, "total": len(items)}, nil
		case "get":
			return st.GetTopic(ctx, a.TopicID)
		case "create":
			return a.create(ctx, st, hub)
		case "update":
			patch := store.TopicPatch{Name: a.Name, Description: a.Description}
			if a.Status != nil {
				v := domain.TopicStatus(*a.Status)
				patch.Status = &v
			}
			if a.Tags != nil {
				patch.Tags = &a.Tags
			}
			upd, err := st.UpdateTopic(ctx, a.TopicID, patch)
			if err != nil {
				return nil, err
			}
			emitMCPEvent(ctx, hub, domain.EventCreatorTopic, map[string]string{"op": "updated", "id": upd.ID})
			return upd, nil
		case "add_module":
			return a.addModule(ctx, st, hub)
		case "list_digests":
			lim := a.Limit
			if lim <= 0 || lim > 50 {
				lim = 20
			}
			digests, unread, err := st.ListResearchDigests(ctx, store.ResearchDigestFilter{
				TargetID: strings.TrimSpace(a.TopicID), Limit: lim,
			})
			if err != nil {
				return nil, err
			}
			return map[string]any{"items": digests, "total": len(digests), "unread_count": unread}, nil
		default:
			return nil, domain.NewError(domain.ErrInvalidArgument, "unsupported topic_manage action")
		}
	}
}

func (a *mcpTopicArgs) create(ctx context.Context, st *store.Store, hub kernel.EventHub) (any, error) {
	name := ""
	if a.Name != nil {
		name = *a.Name
	}
	desc := ""
	if a.Description != nil {
		desc = *a.Description
	}
	if strings.TrimSpace(desc) == "" {
		desc = strings.TrimSpace(a.Summary)
	}
	stVal := domain.TopicActive
	if a.Status != nil && *a.Status != "" {
		stVal = domain.TopicStatus(*a.Status)
	}
	created, err := st.CreateTopic(ctx, domain.Topic{
		Name: name, Description: desc, Status: stVal, Tags: a.Tags,
	})
	if err != nil {
		return nil, err
	}
	emitMCPEvent(ctx, hub, domain.EventCreatorTopic, map[string]string{"op": "created", "id": created.ID})
	return created, nil
}

func (a *mcpTopicArgs) addModule(ctx context.Context, st *store.Store, hub kernel.EventHub) (any, error) {
	name := ""
	if a.Name != nil {
		name = *a.Name
	}
	summary := strings.TrimSpace(a.Summary)
	if summary == "" {
		summary = strings.TrimSpace(a.ContentMD)
	}
	if summary == "" && a.Description != nil {
		summary = strings.TrimSpace(*a.Description)
	}
	mod, err := st.CreateModule(ctx, domain.TopicModule{
		TopicID: a.TopicID, ProjectID: a.ProjectID, Name: name,
		Summary: summary, Kind: domain.ModuleKind(a.Kind), Tags: a.Tags,
	})
	if err != nil {
		return nil, err
	}
	emitMCPEvent(ctx, hub, domain.EventCreatorTopic, map[string]string{"op": "module_created", "topic_id": mod.TopicID, "module_id": mod.ID})
	return mod, nil
}
