package mcpserver

import (
	"bytes"
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"sync"
	"time"
)

// AuditEntry records a sanitized, path-free, secret-free MCP write invocation.
type AuditEntry struct {
	Timestamp  time.Time      `json:"timestamp"`
	Tool       string         `json:"tool"`
	Action     string         `json:"action"` // "allowed" | "denied" | "error"
	ErrorCode  string         `json:"error_code,omitempty"`
	ResourceID string         `json:"resource_id,omitempty"`
	Details    map[string]any `json:"details,omitempty"`
}

// AuditLogger persists sanitized audit entries for MCP write tools.
type AuditLogger interface {
	Log(entry AuditEntry) error
}

// JSONLAuditLogger appends newline-delimited sanitized JSON audit records to w.
type JSONLAuditLogger struct {
	mu sync.Mutex
	w  io.Writer
}

// NewJSONLAuditLogger creates a thread-safe JSONL audit logger writing to w.
func NewJSONLAuditLogger(w io.Writer) *JSONLAuditLogger {
	return &JSONLAuditLogger{w: w}
}

// FileAuditLogger appends sanitized JSONL audit entries to a 0600 file.
type FileAuditLogger struct {
	mu   sync.Mutex
	file *os.File
}

// NewFileAuditLogger opens or creates a private (0600) JSONL audit log file.
func NewFileAuditLogger(path string) (*FileAuditLogger, error) {
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return nil, err
	}
	f, err := os.OpenFile(path, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600)
	if err != nil {
		return nil, err
	}
	return &FileAuditLogger{file: f}, nil
}

// Log writes a sanitized AuditEntry as a single JSONL line.
func (l *FileAuditLogger) Log(entry AuditEntry) error {
	if l == nil || l.file == nil {
		return nil
	}
	line, err := encodeSanitizedAuditEntry(entry)
	if err != nil {
		return err
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	_, err = l.file.Write(line)
	return err
}

// Close closes the underlying audit log file.
func (l *FileAuditLogger) Close() error {
	if l == nil || l.file == nil {
		return nil
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.file.Close()
}

// Log writes a sanitized AuditEntry as a single JSONL line to w.
func (l *JSONLAuditLogger) Log(entry AuditEntry) error {
	if l == nil || l.w == nil {
		return nil
	}
	line, err := encodeSanitizedAuditEntry(entry)
	if err != nil {
		return err
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	_, err = l.w.Write(line)
	return err
}

// MemoryAuditLogger records sanitized audit entries in memory (ideal for tests).
type MemoryAuditLogger struct {
	mu      sync.Mutex
	entries []AuditEntry
}

// Log appends a sanitized copy of entry.
func (m *MemoryAuditLogger) Log(entry AuditEntry) error {
	clean := sanitizeAuditEntry(entry)
	m.mu.Lock()
	m.entries = append(m.entries, clean)
	m.mu.Unlock()
	return nil
}

// Entries returns a copy of all recorded audit entries.
func (m *MemoryAuditLogger) Entries() []AuditEntry {
	m.mu.Lock()
	defer m.mu.Unlock()
	cp := make([]AuditEntry, len(m.entries))
	copy(cp, m.entries)
	return cp
}

func sanitizeAuditEntry(entry AuditEntry) AuditEntry {
	if entry.Timestamp.IsZero() {
		entry.Timestamp = time.Now().UTC()
	} else {
		entry.Timestamp = entry.Timestamp.UTC()
	}
	entry.Tool = SanitizeString(entry.Tool)
	entry.Action = SanitizeString(entry.Action)
	entry.ErrorCode = SanitizeString(entry.ErrorCode)
	entry.ResourceID = SanitizeString(entry.ResourceID)
	entry.Details = SanitizeMap(entry.Details)
	return entry
}

func encodeSanitizedAuditEntry(entry AuditEntry) ([]byte, error) {
	clean := sanitizeAuditEntry(entry)
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	if err := enc.Encode(clean); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}
