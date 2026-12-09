package apitypes

type UserDTO struct {
	ID          string `json:"id"`
	Handle      string `json:"handle"`
	DisplayName string `json:"display_name"`
	Email       string `json:"email"`
	AvatarURL   string `json:"avatar_url"`
	Role        string `json:"role"`
	AuthKind    string `json:"auth_kind"`
	ExternalSub string `json:"external_sub"`
	IsActive    bool   `json:"is_active"`
	CreatedAt   string `json:"created_at"`
	UpdatedAt   string `json:"updated_at"`
}

type WorkspaceDTO struct {
	ID          string `json:"id"`
	OwnerUserID string `json:"owner_user_id"`
	Name        string `json:"name"`
	Slug        string `json:"slug"`
	IsDefault   bool   `json:"is_default"`
	CreatedAt   string `json:"created_at"`
	UpdatedAt   string `json:"updated_at"`
}

type OAuthProviderDTO struct {
	ID          string `json:"id"`
	Provider    string `json:"provider"`
	DisplayName string `json:"display_name"`
	ClientID    string `json:"client_id"`
	IssuerURL   string `json:"issuer_url"`
	AuthURL     string `json:"auth_url"`
	TokenURL    string `json:"token_url"`
	UserinfoURL string `json:"userinfo_url"`
	Scopes      string `json:"scopes"`
	RedirectURI string `json:"redirect_uri"`
	Enabled     bool   `json:"enabled"`
	HasSecret   bool   `json:"has_secret"`
	UpdatedAt   string `json:"updated_at"`
}

type RuntimeInfoDTO struct {
	Mode           string `json:"mode"`
	DeviceID       string `json:"device_id"`
	DeviceName     string `json:"device_name"`
	Platform       string `json:"platform"`
	Version        string `json:"version"`
	ListenAddr     string `json:"listen_addr"`
	PublicURL      string `json:"public_url"`
	LANSyncEnabled bool   `json:"lan_sync_enabled"`
	LANPort        int    `json:"lan_port"`
	SyncHubURL     string `json:"sync_hub_url"`
	PeerCount      int    `json:"peer_count"`
	OnlinePeers    int    `json:"online_peers"`
	OpenConflicts  int    `json:"open_conflicts"`
	LastHLC        string `json:"last_hlc"`
	LastSyncAt     string `json:"last_sync_at"`
}

type SyncDeviceDTO struct {
	ID          string `json:"id"`
	DeviceID    string `json:"device_id"`
	UserID      string `json:"user_id"`
	Name        string `json:"name"`
	Platform    string `json:"platform"`
	Mode        string `json:"mode"`
	EndpointURL string `json:"endpoint_url"`
	LANHost     string `json:"lan_host"`
	LANPort     int    `json:"lan_port"`
	LastHLC     string `json:"last_hlc"`
	LastSyncAt  string `json:"last_sync_at"`
	State       string `json:"state"`
	HasKey      bool   `json:"has_key"`
	CreatedAt   string `json:"created_at"`
	UpdatedAt   string `json:"updated_at"`
}

type SyncOpDTO struct {
	Seq        int64          `json:"seq"`
	OpID       string         `json:"op_id"`
	EntityKind string         `json:"entity_kind"`
	EntityID   string         `json:"entity_id"`
	OpType     string         `json:"op_type"`
	DeviceID   string         `json:"device_id"`
	UserID     string         `json:"user_id"`
	HLC        string         `json:"hlc"`
	BaseHLC    string         `json:"base_hlc"`
	Fields     map[string]any `json:"fields"`
	BaseFields map[string]any `json:"base_fields"`
	BlobHashes []string       `json:"blob_hashes"`
	CreatedAt  string         `json:"created_at"`
}

type SyncConflictDTO struct {
	ID               string         `json:"id"`
	EntityKind       string         `json:"entity_kind"`
	EntityID         string         `json:"entity_id"`
	EntityTitle      string         `json:"entity_title"`
	FieldNames       []string       `json:"field_names"`
	LocalHLC         string         `json:"local_hlc"`
	RemoteHLC        string         `json:"remote_hlc"`
	RemoteDeviceID   string         `json:"remote_device_id"`
	RemoteDeviceName string         `json:"remote_device_name"`
	LocalSnapshot    map[string]any `json:"local_snapshot"`
	RemoteSnapshot   map[string]any `json:"remote_snapshot"`
	BaseSnapshot     map[string]any `json:"base_snapshot"`
	Status           string         `json:"status"`
	ResolvedAt       string         `json:"resolved_at"`
	CreatedAt        string         `json:"created_at"`
}

type LanBeaconDTO struct {
	DeviceID    string `json:"device_id"`
	DeviceName  string `json:"device_name"`
	EndpointURL string `json:"endpoint_url"`
	Platform    string `json:"platform"`
}

type PairingDTO struct {
	PairCode    string `json:"pair_code"`
	DeviceID    string `json:"device_id"`
	DeviceName  string `json:"device_name"`
	EndpointURL string `json:"endpoint_url"`
	ExpiresAt   string `json:"expires_at"`
}

type SyncExchangeRequest struct {
	DeviceID string      `json:"device_id"`
	SinceSeq int64       `json:"since_seq"`
	Ops      []SyncOpDTO `json:"ops"`
}

type SyncExchangeResponse struct {
	DeviceID         string      `json:"device_id"`
	ServerHLC        string      `json:"server_hlc"`
	Ops              []SyncOpDTO `json:"ops"`
	Applied          int         `json:"applied"`
	AutoMerged       int         `json:"auto_merged"`
	ConflictsCreated int         `json:"conflicts_created"`
	More             bool        `json:"more"`
}

type SyncResultDTO struct {
	Peer             SyncDeviceDTO `json:"peer"`
	Pushed           int           `json:"pushed"`
	Pulled           int           `json:"pulled"`
	AutoMerged       int           `json:"auto_merged"`
	ConflictsCreated int           `json:"conflicts_created"`
	BlobsTransferred int           `json:"blobs_transferred"`
	LastHLC          string        `json:"last_hlc"`
}
