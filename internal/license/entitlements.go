package license

import (
	"os"
	"strings"
	"time"
)

type Limits struct {
	MaxSyncPeers       int  `json:"max_sync_peers"`
	MaxResearchWatches int  `json:"max_research_watches"`
	MaxWorkspaces      int  `json:"max_workspaces"`
	RemoteACP          bool `json:"remote_acp"`
	WhiteLabelBranding bool `json:"white_label_branding"`
}

var FreeLimits = Limits{MaxSyncPeers: 2, MaxResearchWatches: 3, MaxWorkspaces: 1}
var ProLimits = Limits{MaxSyncPeers: -1, MaxResearchWatches: -1, MaxWorkspaces: -1, RemoteACP: true, WhiteLabelBranding: true}

type Usage struct {
	SyncPeers       int `json:"sync_peers"`
	ResearchWatches int `json:"research_watches"`
	Workspaces      int `json:"workspaces"`
	RemoteACPNodes  int `json:"remote_acp_nodes"`
}
type Entitlements struct {
	Tier           string   `json:"tier"`
	Source         string   `json:"source"`
	ProActive      bool     `json:"pro_active"`
	TrialActive    bool     `json:"trial_active"`
	TrialUsed      bool     `json:"trial_used"`
	TrialDaysLeft  int      `json:"trial_days_left"`
	TrialStartedAt string   `json:"trial_started_at,omitempty"`
	TrialEndsAt    string   `json:"trial_ends_at,omitempty"`
	Mode           string   `json:"entitlement_mode"`
	License        *Payload `json:"license,omitempty"`
	Limits         Limits   `json:"limits"`
	Usage          Usage    `json:"usage"`
}

func EntitlementMode() string {
	if strings.EqualFold(strings.TrimSpace(getenv("WEFT_ENTITLEMENT_MODE")), "soft") {
		return "soft"
	}
	return "enforced"
}

var getenv = os.Getenv

func activeTrial(start, end time.Time, now time.Time) (bool, int) {
	if start.IsZero() || end.IsZero() || !now.Before(end) {
		return false, 0
	}
	d := int(end.Sub(now).Hours() / 24)
	if end.Sub(now)%time.Hour != 0 || d == 0 {
		d++
	}
	return true, d
}
