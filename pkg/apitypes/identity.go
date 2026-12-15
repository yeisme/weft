package apitypes

type IdentityClaimDTO struct {
	ID                 string `json:"id"`
	FromUserID         string `json:"from_user_id"`
	ToUserID           string `json:"to_user_id"`
	MigratedWorkspaces int    `json:"migrated_workspaces"`
	MigratedDevices    int    `json:"migrated_devices"`
	MigratedOplog      int    `json:"migrated_oplog"`
	ClaimedAt          string `json:"claimed_at"`
}
