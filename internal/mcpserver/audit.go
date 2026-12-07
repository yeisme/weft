package mcpserver

import (
	"bytes"
	"encoding/json"
	"io"
	"sync"
	"time"
)

type AuditEntry struct {
	Timestamp  time.Time      `json:"timestamp"`
	Tool       string         `json:"tool"`
	Action     string         `json:"action"`
	ErrorCode  string         `json:"error_code,omitempty"`
	ResourceID string         `json:"resource_id,omitempty"`
	Details    map[string]any `json:"details,omitempty"`
}

type AuditLogger interface{ Log(entry AuditEntry) error }

type JSONLAuditLogger struct {
	mu sync.Mutex
	w  io.Writer
}

func NewJSONLAuditLogger(w io.Writer) *JSONLAuditLogger { return &JSONLAuditLogger{w: w} }

func (l *JSONLAuditLogger) Log(entry AuditEntry) error {
	if l == nil || l.w == nil {
		return nil
	}
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	if err := enc.Encode(sanitizeAuditEntry(entry)); err != nil {
		return err
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	_, err := l.w.Write(buf.Bytes())
	return err
}

type MemoryAuditLogger struct {
	mu      sync.Mutex
	entries []AuditEntry
}

func (m *MemoryAuditLogger) Log(entry AuditEntry) error {
	m.mu.Lock()
	m.entries = append(m.entries, sanitizeAuditEntry(entry))
	m.mu.Unlock()
	return nil
}

func (m *MemoryAuditLogger) Entries() []AuditEntry {
	m.mu.Lock()
	defer m.mu.Unlock()
	return append([]AuditEntry(nil), m.entries...)
}

func sanitizeAuditEntry(e AuditEntry) AuditEntry {
	if e.Timestamp.IsZero() {
		e.Timestamp = time.Now().UTC()
	} else {
		e.Timestamp = e.Timestamp.UTC()
	}
	e.Tool, e.Action, e.ErrorCode, e.ResourceID = SanitizeString(e.Tool), SanitizeString(e.Action), SanitizeString(e.ErrorCode), SanitizeString(e.ResourceID)
	e.Details = SanitizeMap(e.Details)
	return e
}
