package domain

type TemplateKind string

const (
	TemplateDocument    TemplateKind = "document"
	TemplateBoard       TemplateKind = "board"
	TemplateResearch    TemplateKind = "research"
	TemplateInspiration TemplateKind = "inspiration"
)

type WorkspaceTemplate struct {
	ID      string          `json:"id"`
	Slug    string          `json:"slug"`
	Kind    TemplateKind    `json:"kind"`
	Title   string          `json:"title"`
	Summary string          `json:"summary"`
	Source  string          `json:"source"`
	Locale  string          `json:"locale"`
	Tags    []string        `json:"tags,omitempty"`
	Payload TemplatePayload `json:"payload"`
}
type TemplatePayload struct {
	Markdown string           `json:"markdown_doc,omitempty"`
	Nodes    []CanvasNode     `json:"nodes,omitempty"`
	Edges    []CanvasEdge     `json:"edges,omitempty"`
	URLs     []string         `json:"seed_urls,omitempty"`
	Schedule ResearchSchedule `json:"schedule,omitempty"`
	Prompt   string           `json:"extract_prompt,omitempty"`
	Folders  []string         `json:"folder_tree,omitempty"`
}
