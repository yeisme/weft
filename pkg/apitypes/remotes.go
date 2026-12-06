package apitypes

import "time"

type RemoteCatalogItemDTO struct {
	ID            string   `json:"id"`
	Package       string   `json:"package"`
	Name          string   `json:"name"`
	Title         string   `json:"title"`
	Summary       string   `json:"summary"`
	Category      string   `json:"category"`
	Icon          string   `json:"icon"`
	Tier          string   `json:"tier"`
	Version       string   `json:"version"`
	RolesCount    int      `json:"roles_count"`
	Tags          []string `json:"tags"`
	TargetModels  []string `json:"target_models"`
	SolutionRef   string   `json:"solution_ref"`
	Installed     bool     `json:"installed"`
	PreviewPrompt string   `json:"preview_prompt"`
}

type RemoteSourceDTO struct {
	ID               string    `json:"id"`
	Name             string    `json:"name"`
	Kind             string    `json:"kind"`
	URL              string    `json:"url"`
	BranchOrTag      string    `json:"branch_or_tag"`
	Tier             string    `json:"tier"`
	AuthMode         string    `json:"auth_mode"`
	LocalRepoID      string    `json:"local_repo_id"`
	LastSyncAt       string    `json:"last_sync_at"`
	RemoteHead       string    `json:"remote_head"`
	UpdatesAvailable int       `json:"updates_available"`
	CreatedAt        time.Time `json:"created_at"`
	UpdatedAt        time.Time `json:"updated_at"`
	HasToken         bool      `json:"has_token"`
	Builtin          bool      `json:"builtin"`
	ItemCount        int       `json:"item_count"`
}

type CreateRemoteSourceRequest struct {
	Name        string `json:"name"`
	Kind        string `json:"kind"`
	URL         string `json:"url"`
	BranchOrTag string `json:"branch_or_tag"`
	Tier        string `json:"tier"`
	AuthMode    string `json:"auth_mode"`
	Token       string `json:"token"`
}

type InstallRemoteItemRequest struct {
	ItemID             string `json:"item_id"`
	TargetRepoID       string `json:"target_repo_id"`
	NewID              string `json:"new_id"`
	CreateDramaProject bool   `json:"create_drama_project"`
}

type ForkSolutionRequest struct {
	TargetRepoID string `json:"target_repo_id"`
	NewPackage   string `json:"new_package"`
	NewID        string `json:"new_id"`
	Title        string `json:"title"`
}

type ForkSolutionResponse struct {
	RepoID      string `json:"repo_id"`
	Package     string `json:"package"`
	ID          string `json:"id"`
	SolutionRef string `json:"solution_ref"`
	Message     string `json:"message"`
}

type ListRemoteSourcesResponse struct {
	Items []RemoteSourceDTO `json:"items"`
}

type RemoteCatalogResponse struct {
	Source RemoteSourceDTO        `json:"source"`
	Items  []RemoteCatalogItemDTO `json:"items"`
}

type SyncRemoteSourceResponse struct {
	Source           RemoteSourceDTO `json:"source"`
	Synced           bool            `json:"synced"`
	UpdatesAvailable int             `json:"updates_available"`
	Message          string          `json:"message"`
}

type InstallRemoteItemResponse struct {
	Installed      bool   `json:"installed"`
	Kind           string `json:"kind"`
	RepoID         string `json:"repo_id,omitempty"`
	SolutionRef    string `json:"solution_ref,omitempty"`
	DramaProjectID string `json:"drama_project_id,omitempty"`
	Message        string `json:"message"`
}
