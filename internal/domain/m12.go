package domain

import "time"

// TopicStatus tracks the lifecycle state of a creative Topic.
type TopicStatus string

const (
	TopicActive   TopicStatus = "active"
	TopicPaused   TopicStatus = "paused"
	TopicArchived TopicStatus = "archived"
)

func (s TopicStatus) Valid() bool {
	switch s {
	case TopicActive, TopicPaused, TopicArchived:
		return true
	default:
		return false
	}
}

// ModuleKind classifies a structured pillar inside a Topic.
type ModuleKind string

const (
	ModuleDesign   ModuleKind = "design"
	ModuleCode     ModuleKind = "code"
	ModuleContent  ModuleKind = "content"
	ModuleRelease  ModuleKind = "release"
	ModuleResearch ModuleKind = "research"
)

func (k ModuleKind) Valid() bool {
	switch k {
	case ModuleDesign, ModuleCode, ModuleContent, ModuleRelease, ModuleResearch:
		return true
	default:
		return false
	}
}

// ModuleStatus tracks completion progress of a TopicModule.
type ModuleStatus string

const (
	ModuleTodo   ModuleStatus = "todo"
	ModuleActive ModuleStatus = "active"
	ModuleDone   ModuleStatus = "done"
)

func (s ModuleStatus) Valid() bool {
	switch s {
	case ModuleTodo, ModuleActive, ModuleDone:
		return true
	default:
		return false
	}
}

// TaskStatus tracks a CreatorTask across Kanban workflow columns.
type TaskStatus string

const (
	TaskTodo       TaskStatus = "todo"
	TaskInProgress TaskStatus = "in_progress"
	TaskReview     TaskStatus = "review"
	TaskDone       TaskStatus = "done"
)

func (s TaskStatus) Valid() bool {
	switch s {
	case TaskTodo, TaskInProgress, TaskReview, TaskDone:
		return true
	default:
		return false
	}
}

// TaskPriority orders tasks by urgency.
type TaskPriority string

const (
	PriorityP0 TaskPriority = "p0"
	PriorityP1 TaskPriority = "p1"
	PriorityP2 TaskPriority = "p2"
	PriorityP3 TaskPriority = "p3"
)

func (p TaskPriority) Valid() bool {
	switch p {
	case PriorityP0, PriorityP1, PriorityP2, PriorityP3:
		return true
	default:
		return false
	}
}

// AssigneeKind distinguishes human creator tasks from Agent-dispatched tasks.
type AssigneeKind string

const (
	AssigneeUser  AssigneeKind = "user"
	AssigneeAgent AssigneeKind = "agent"
)

func (k AssigneeKind) Valid() bool {
	switch k {
	case AssigneeUser, AssigneeAgent:
		return true
	default:
		return false
	}
}

// DeployProvider identifies a cloud or offline static deployment target.
type DeployProvider string

const (
	DeployProviderVercel     DeployProvider = "vercel"
	DeployProviderCloudflare DeployProvider = "cloudflare"
	DeployProviderBundle     DeployProvider = "bundle"
)

func (p DeployProvider) Valid() bool {
	switch p {
	case DeployProviderVercel, DeployProviderCloudflare, DeployProviderBundle:
		return true
	default:
		return false
	}
}

// DeployTargetKind selects between a single Pack showcase and a unified Creator Hub.
type DeployTargetKind string

const (
	DeployTargetProject DeployTargetKind = "project"
	DeployTargetHub     DeployTargetKind = "hub"
)

func (k DeployTargetKind) Valid() bool {
	switch k {
	case DeployTargetProject, DeployTargetHub:
		return true
	default:
		return false
	}
}

// DeployStatus tracks one deployment run's lifecycle.
type DeployStatus string

const (
	DeployPending  DeployStatus = "pending"
	DeployBuilding DeployStatus = "building"
	DeployReady    DeployStatus = "ready"
	DeployFailed   DeployStatus = "failed"
)

func (s DeployStatus) Valid() bool {
	switch s {
	case DeployPending, DeployBuilding, DeployReady, DeployFailed:
		return true
	default:
		return false
	}
}

// Topic is a top-level creative theme containing structured TopicModules and linked tasks.
type Topic struct {
	ID             string        `json:"id"`
	Slug           string        `json:"slug"`
	Name           string        `json:"name"`
	Description    string        `json:"description"`
	Color          string        `json:"color"`
	Icon           string        `json:"icon"`
	Status         TopicStatus   `json:"status"`
	CoverAssetID   string        `json:"cover_asset_id,omitempty"`
	Tags           []string      `json:"tags"`
	SortOrder      int           `json:"sort_order"`
	Modules        []TopicModule `json:"modules,omitempty"`
	OpenTaskCount  int           `json:"open_task_count"`
	TotalTaskCount int           `json:"total_task_count"`
	CreatedAt      time.Time     `json:"created_at"`
	UpdatedAt      time.Time     `json:"updated_at"`
}

// TopicModule organizes assets, projects, tags, and tasks inside a Topic.
type TopicModule struct {
	ID        string       `json:"id"`
	TopicID   string       `json:"topic_id"`
	ProjectID string       `json:"project_id,omitempty"`
	Name      string       `json:"name"`
	Summary   string       `json:"summary"`
	Kind      ModuleKind   `json:"kind"`
	Status    ModuleStatus `json:"status"`
	SortOrder int          `json:"sort_order"`
	AssetIDs  []string     `json:"asset_ids"`
	Tags      []string     `json:"tags"`
	CreatedAt time.Time    `json:"created_at"`
	UpdatedAt time.Time    `json:"updated_at"`
}

// CreatorTask is a first-class task supporting Kanban flow, Markdown sync, and Agent dispatch.
type CreatorTask struct {
	ID              string       `json:"id"`
	Title           string       `json:"title"`
	DescriptionMD   string       `json:"description_md"`
	Status          TaskStatus   `json:"status"`
	Priority        TaskPriority `json:"priority"`
	DueAt           string       `json:"due_at,omitempty"`
	TopicID         string       `json:"topic_id,omitempty"`
	ModuleID        string       `json:"module_id,omitempty"`
	ProjectID       string       `json:"project_id,omitempty"`
	AssetIDs        []string     `json:"asset_ids"`
	Tags            []string     `json:"tags"`
	AssigneeKind    AssigneeKind `json:"assignee_kind"`
	AssigneeAgentID string       `json:"assignee_agent_id,omitempty"`
	SourceMDLine    int          `json:"source_md_line"`
	SortOrder       int          `json:"sort_order"`
	CreatedAt       time.Time    `json:"created_at"`
	UpdatedAt       time.Time    `json:"updated_at"`
}

// Deployment records a cloud or offline static deployment run.
type Deployment struct {
	ID           string           `json:"id"`
	Provider     DeployProvider   `json:"provider"`
	TargetKind   DeployTargetKind `json:"target_kind"`
	ProjectID    string           `json:"project_id,omitempty"`
	SiteName     string           `json:"site_name"`
	Locale       string           `json:"locale"`
	Status       DeployStatus     `json:"status"`
	URL          string           `json:"url,omitempty"`
	InspectURL   string           `json:"inspect_url,omitempty"`
	AccountName  string           `json:"account_name,omitempty"`
	Summary      string           `json:"summary"`
	ErrorMessage string           `json:"error_message,omitempty"`
	DurationMS   int64            `json:"duration_ms"`
	CreatedAt    time.Time        `json:"created_at"`
	UpdatedAt    time.Time        `json:"updated_at"`
}
