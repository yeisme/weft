package apitypes

import (
	"encoding/json"
	"time"
)

// SSEEventDTO is the JSON payload carried in /api/v1/events SSE frames.
type SSEEventDTO struct {
	ID        uint64          `json:"id"`
	Type      string          `json:"type"`
	Timestamp time.Time       `json:"timestamp"`
	Data      json.RawMessage `json:"data"`
}

// VaultAssetEventDTO is emitted for vault.asset SSE events.
type VaultAssetEventDTO struct {
	Op       string `json:"op"`
	AssetID  string `json:"asset_id"`
	Revision int64  `json:"revision"`
}

// DaemonStateEventDTO is emitted for daemon.state SSE events.
type DaemonStateEventDTO struct {
	Role       string `json:"role"`
	Mode       string `json:"mode"`
	ActiveJobs int    `json:"active_jobs"`
	Draining   bool   `json:"draining"`
}

// ResyncEventDTO is emitted when Last-Event-ID is older than the event ring buffer.
type ResyncEventDTO struct {
	Reason        string `json:"reason"`
	OldestEventID uint64 `json:"oldest_event_id"`
	LatestEventID uint64 `json:"latest_event_id"`
}
