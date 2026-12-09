package apitypes

type ActiveLicenseDTO struct {
	KeyID     string   `json:"key_id"`
	Plan      string   `json:"plan"`
	Edition   string   `json:"edition"`
	Product   string   `json:"product,omitempty"`
	Holder    string   `json:"holder"`
	Email     string   `json:"email,omitempty"`
	Seats     int      `json:"seats"`
	IssuedAt  string   `json:"issued_at"`
	ExpiresAt string   `json:"expires_at,omitempty"`
	Features  []string `json:"features,omitempty"`
}

type EntitlementLimitsDTO struct {
	MaxSyncPeers       int  `json:"max_sync_peers"`
	MaxResearchWatches int  `json:"max_research_watches"`
	MaxWorkspaces      int  `json:"max_workspaces"`
	RemoteACP          bool `json:"remote_acp"`
	WhiteLabelBranding bool `json:"white_label_branding"`
}

type EntitlementUsageDTO struct {
	SyncPeers       int `json:"sync_peers"`
	ResearchWatches int `json:"research_watches"`
	Workspaces      int `json:"workspaces"`
	RemoteACPNodes  int `json:"remote_acp_nodes"`
}

type EntitlementsDTO struct {
	Tier            string               `json:"tier"`
	Source          string               `json:"source"`
	ProActive       bool                 `json:"pro_active"`
	TrialActive     bool                 `json:"trial_active"`
	TrialDaysLeft   int                  `json:"trial_days_left"`
	TrialUsed       bool                 `json:"trial_used"`
	TrialStartedAt  string               `json:"trial_started_at,omitempty"`
	TrialEndsAt     string               `json:"trial_ends_at,omitempty"`
	EntitlementMode string               `json:"entitlement_mode"`
	License         *ActiveLicenseDTO    `json:"license,omitempty"`
	Limits          EntitlementLimitsDTO `json:"limits"`
	Usage           *EntitlementUsageDTO `json:"usage,omitempty"`
}

type IdentityClaimDTO struct {
	ID                 string `json:"id"`
	FromUserID         string `json:"from_user_id"`
	ToUserID           string `json:"to_user_id"`
	MigratedWorkspaces int    `json:"migrated_workspaces"`
	MigratedDevices    int    `json:"migrated_devices"`
	MigratedOplog      int    `json:"migrated_oplog"`
	ClaimedAt          string `json:"claimed_at"`
}
