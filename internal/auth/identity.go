package auth

const LocalOwner = "usr_local_owner"
const DefaultWorkspace = "ws_default"

type Identity struct{ UserID, WorkspaceID string }

func Local() Identity { return Identity{LocalOwner, DefaultWorkspace} }
