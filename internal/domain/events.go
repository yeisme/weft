package domain

import (
	"encoding/json"
	"time"
)

// EventType identifies domain SSE events emitted by the daemon EventHub.
type EventType string

const (
	EventSyncStatus          EventType = "sync.status"
	EventSyncConflict        EventType = "sync.conflict"
	EventVaultAsset          EventType = "vault.asset"
	EventVaultCollection     EventType = "vault.collection"
	EventCreatorProject      EventType = "creator.project"
	EventCreatorTags         EventType = "creator.tags"
	EventCreatorChange       EventType = "creator.change"
	EventCreatorTask         EventType = "creator.task"
	EventCreatorTopic        EventType = "creator.topic"
	EventDeployProgress      EventType = "deploy.progress"
	EventAgentChunk          EventType = "agent.chunk"
	EventAgentStatus         EventType = "agent.status"
	EventEngineRun           EventType = "engine.run"
	EventTranslation         EventType = "translation.updated"
	EventCanvasUpdated       EventType = "canvas.updated"
	EventResearchDigest      EventType = "research.digest"
	EventResearchRun         EventType = "research.run"
	EventRemoteACPNode       EventType = "acp.remote.node"
	EventDaemonState         EventType = "daemon.state"
	EventResync              EventType = "resync"
	EventStreamOpen          EventType = "stream.open" // the first thing on a stream: the id it goes on from
	EventAudioUpdated        EventType = "audio.updated"
	EventPrototypeUpdated    EventType = "prototype.updated"
	EventDesignSystemUpdated EventType = "design_system.updated"
	EventPlaybookUpdated     EventType = "playbook.updated"
	EventShareProgress       EventType = "share.progress"
)

// Event is a sequenced domain event broadcast over SSE with Last-Event-ID support.
type Event struct {
	ID        uint64          `json:"id"`
	Type      EventType       `json:"type"`
	Timestamp time.Time       `json:"timestamp"`
	Data      json.RawMessage `json:"data"`
}

// VaultAssetPayload is emitted for EventVaultAsset.
type VaultAssetPayload struct {
	Op       string `json:"op"` // "created" | "updated" | "analyzed" | "deleted"
	AssetID  string `json:"asset_id"`
	Revision int64  `json:"revision"`
}

// DaemonStatePayload is emitted for EventDaemonState.
type DaemonStatePayload struct {
	Role       string `json:"role"` // "leader" | "client" | "readonly"
	Mode       string `json:"mode"` // "rw" | "ro"
	ActiveJobs int    `json:"active_jobs"`
	Draining   bool   `json:"draining"`
}

// ResyncPayload is emitted when a client's Last-Event-ID falls behind the ring buffer.
type ResyncPayload struct {
	Reason        string `json:"reason"`
	OldestEventID uint64 `json:"oldest_event_id"`
	LatestEventID uint64 `json:"latest_event_id"`
}
