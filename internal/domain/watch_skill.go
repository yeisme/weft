package domain

type WatchSkillBinding struct {
	ID       string `json:"id"`
	Trigger  string `json:"trigger_kind"`
	Ref      string `json:"trigger_ref"`
	Skill    string `json:"skill_slug"`
	Delivery string `json:"delivery_mode"`
	Enabled  bool   `json:"enabled"`
	Debounce int64  `json:"debounce_sec"`
	Limit    int64  `json:"max_runs_per_hour"`
	LastRun  int64  `json:"last_run"`
}
