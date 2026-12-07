package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"time"

	"github.com/yeisme/weft/internal/domain"
)

func NewTelemetry(kind, name, status string, elapsed time.Duration, repo string) domain.TelemetryEvent {
	meta := map[string]any{}
	if repo != "" {
		meta["repo_id"] = repo
	}
	return domain.TelemetryEvent{ID: "evt_" + NewULID(), Kind: kind, Name: name, Status: status, DurationMS: elapsed.Milliseconds(), MetaJSON: meta, CreatedAt: time.Now().UTC()}
}

func insertTelemetry(ctx context.Context, db *sql.DB, event domain.TelemetryEvent) error {
	if e := domain.ValidatePublicData(event); e != nil {
		return e
	}
	b, e := json.Marshal(event.MetaJSON)
	if e != nil {
		return e
	}
	_, e = db.ExecContext(ctx, `INSERT INTO telemetry_events(id,kind,name,status,duration_ms,meta_json,created_at) VALUES(?,?,?,?,?,?,?)`, event.ID, event.Kind, event.Name, event.Status, event.DurationMS, string(b), formatTime(event.CreatedAt))
	return e
}
func (s *Store) RecordTelemetry(ctx context.Context, event domain.TelemetryEvent) error {
	if e := s.requireWritable(); e != nil {
		return e
	}
	return insertTelemetry(ctx, s.db, event)
}

// AppendTelemetry only opens an existing vault. Its single INSERT cannot
// change assets or other application data during a read-only stdio session.
func AppendTelemetry(ctx context.Context, path string, event domain.TelemetryEvent) error {
	db, e := sql.Open("sqlite", sqliteFileURI(path, "mode=rw&_pragma=busy_timeout(150)"))
	if e != nil {
		return e
	}
	defer db.Close()
	return insertTelemetry(ctx, db, event)
}
