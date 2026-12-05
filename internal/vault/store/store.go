// Package store implements the pure-Go (modernc.org/sqlite) WAL metadata store
// for Weft's Asset Vault, including FTS5 trigram search with <3 rune LIKE
// fallback, optimistic locking via revision, collections, template_asset_links,
// read-only fallback mode, and 30-day unreferenced blob GC.
package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	_ "modernc.org/sqlite"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/migrate"
)

var (
	snakeCaseRe   = regexp.MustCompile(`^[a-z0-9][a-z0-9_]*$`)
	winDriveRe    = regexp.MustCompile(`(?i)^[a-z]:[\\/]`)
	absPathHintRe = regexp.MustCompile(`(?i)(?:^|[(\s"'])(?:/(?:Users|home|private|tmp|var|etc|opt|usr|Library|Applications|System|Volumes|run|root|mnt|srv)/|[a-z]:[\\/]|\\\\[a-z0-9._-]+\\)`)
)

type dbExecQuerier interface {
	ExecContext(ctx context.Context, query string, args ...any) (sql.Result, error)
	QueryContext(ctx context.Context, query string, args ...any) (*sql.Rows, error)
	QueryRowContext(ctx context.Context, query string, args ...any) *sql.Row
}

// Store provides transactional SQLite access to the Asset Vault metadata DB.
type Store struct {
	db       *sql.DB
	readOnly bool
}

// Open opens (or creates) the Vault SQLite database at dbPath in single-writer
// WAL mode (PRAGMA journal_mode=WAL; synchronous=NORMAL; foreign_keys=ON;
// busy_timeout=5000) and runs embedded migrations up to date.
func Open(ctx context.Context, dbPath string) (*Store, error) {
	trimmed := strings.TrimSpace(dbPath)
	if trimmed == "" {
		return nil, domain.NewError(domain.ErrInvalidArgument, "vault database path is required")
	}
	absPath, err := filepath.Abs(trimmed)
	if err != nil {
		return nil, domain.WrapError(domain.ErrInternal, "failed to resolve vault database path", err)
	}
	if err := os.MkdirAll(filepath.Dir(absPath), 0o755); err != nil {
		return nil, domain.WrapError(domain.ErrInternal, "failed to create vault database directory", err)
	}

	dsn := sqliteFileURI(absPath, "_pragma=journal_mode(WAL)&_pragma=synchronous(NORMAL)&_pragma=foreign_keys(ON)&_pragma=busy_timeout(5000)")
	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, domain.WrapError(domain.ErrInternal, "failed to open vault database", err)
	}
	// Single-writer connection serializes BEGIN IMMEDIATE cleanly in-process.
	db.SetMaxOpenConns(1)
	db.SetMaxIdleConns(1)

	for _, pragma := range []string{
		"PRAGMA journal_mode=WAL;",
		"PRAGMA synchronous=NORMAL;",
		"PRAGMA foreign_keys=ON;",
		"PRAGMA busy_timeout=5000;",
	} {
		if _, err := db.ExecContext(ctx, pragma); err != nil {
			_ = db.Close()
			return nil, domain.WrapError(domain.ErrInternal, "failed to configure vault SQLite pragmas", err)
		}
	}

	if err := migrate.Up(ctx, db); err != nil {
		_ = db.Close()
		return nil, err
	}

	return &Store{db: db, readOnly: false}, nil
}

// OpenReadOnly opens an existing Vault SQLite database in strict read-only
// mode (mode=ro, query_only=ON) for daemon read-only fallback. Any mutating
// operation on a read-only Store returns domain.ErrDaemonRequired (503).
func OpenReadOnly(ctx context.Context, dbPath string) (*Store, error) {
	trimmed := strings.TrimSpace(dbPath)
	if trimmed == "" {
		return nil, domain.NewError(domain.ErrInvalidArgument, "vault database path is required")
	}
	absPath, err := filepath.Abs(trimmed)
	if err != nil {
		return nil, domain.WrapError(domain.ErrInternal, "failed to resolve vault database path", err)
	}
	if _, err := os.Stat(absPath); err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil, domain.NewError(domain.ErrNotFound, "vault database does not exist")
		}
		return nil, domain.WrapError(domain.ErrInternal, "failed to stat vault database", err)
	}

	dsn := sqliteFileURI(absPath, "mode=ro&_pragma=query_only(ON)&_pragma=foreign_keys(ON)&_pragma=busy_timeout(5000)")
	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, domain.WrapError(domain.ErrInternal, "failed to open read-only vault database", err)
	}
	db.SetMaxOpenConns(4)
	if err := db.PingContext(ctx); err != nil {
		_ = db.Close()
		return nil, domain.WrapError(domain.ErrInternal, "failed to ping read-only vault database", err)
	}
	return &Store{db: db, readOnly: true}, nil
}

// ReadOnly reports whether the Store was opened in read-only fallback mode.
func (s *Store) ReadOnly() bool {
	return s.readOnly
}

// DB exposes the underlying *sql.DB handle for migrations and diagnostics.
func (s *Store) DB() *sql.DB {
	return s.db
}

// Close closes the underlying SQLite connection pool.
func (s *Store) Close() error {
	if s == nil || s.db == nil {
		return nil
	}
	return s.db.Close()
}

func (s *Store) requireWritable() error {
	if s == nil || s.db == nil {
		return domain.NewError(domain.ErrDaemonRequired, "vault store is not initialized")
	}
	if s.readOnly {
		return domain.NewError(domain.ErrDaemonRequired, "vault is running in read-only mode; leader daemon required for writes")
	}
	return nil
}

// withWriteTx executes fn inside an explicit BEGIN IMMEDIATE SQLite write
// transaction so concurrent writers serialize deterministically without
// SQLITE_BUSY upgrade deadlocks.
func (s *Store) withWriteTx(ctx context.Context, fn func(conn *sql.Conn) error) error {
	if err := s.requireWritable(); err != nil {
		return err
	}
	conn, err := s.db.Conn(ctx)
	if err != nil {
		return domain.WrapError(domain.ErrInternal, "failed to acquire vault DB connection", err)
	}
	defer conn.Close()

	if _, err := conn.ExecContext(ctx, "BEGIN IMMEDIATE"); err != nil {
		return domain.WrapError(domain.ErrRepoBusy, "failed to start vault write transaction", err)
	}

	committed := false
	defer func() {
		if !committed {
			_, _ = conn.ExecContext(context.Background(), "ROLLBACK")
		}
	}()

	if err := fn(conn); err != nil {
		return err
	}
	if _, err := conn.ExecContext(ctx, "COMMIT"); err != nil {
		return domain.WrapError(domain.ErrInternal, "failed to commit vault write transaction", err)
	}
	committed = true
	return nil
}

func sqliteFileURI(absPath, rawQuery string) string {
	slashed := filepath.ToSlash(absPath)
	if !strings.HasPrefix(slashed, "/") {
		slashed = "/" + slashed
	}
	u := url.URL{
		Scheme:   "file",
		Path:     slashed,
		RawQuery: rawQuery,
	}
	return u.String()
}

// SanitizeSourceLabel ensures source_label never stores host filesystem paths.
// Allowed provenance labels are short descriptive strings like "upload",
// "clipboard", "Finder", or "Finder 导入". Any input containing path separators
// or host absolute path patterns is collapsed to a safe non-path label.
func SanitizeSourceLabel(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	if strings.ContainsAny(s, `/\`) ||
		strings.HasPrefix(s, "~") ||
		winDriveRe.MatchString(s) ||
		absPathHintRe.MatchString(s) {
		return "local_import"
	}
	if len(s) > 64 {
		s = s[:64]
	}
	return s
}

// ValidateTag enforces snake_case taxonomy rules on AssetTag ns and value.
func ValidateTag(tag domain.AssetTag) (domain.AssetTag, error) {
	ns := strings.TrimSpace(tag.NS)
	val := strings.TrimSpace(tag.Value)
	if !snakeCaseRe.MatchString(ns) || !snakeCaseRe.MatchString(val) {
		return domain.AssetTag{}, domain.NewError(
			domain.ErrInvalidArgument,
			fmt.Sprintf("tag ns and value must be snake_case (got %q:%q)", ns, val),
		)
	}
	return domain.AssetTag{NS: ns, Value: val}, nil
}

func formatTime(t time.Time) string {
	if t.IsZero() {
		t = time.Now().UTC()
	}
	return t.UTC().Format(time.RFC3339Nano)
}

func parseTime(raw string) time.Time {
	if raw == "" {
		return time.Time{}
	}
	if t, err := time.Parse(time.RFC3339Nano, raw); err == nil {
		return t.UTC()
	}
	if t, err := time.Parse(time.RFC3339, raw); err == nil {
		return t.UTC()
	}
	return time.Time{}
}

func nullIfEmpty(s string) sql.NullString {
	if strings.TrimSpace(s) == "" {
		return sql.NullString{}
	}
	return sql.NullString{String: s, Valid: true}
}

func nullInt(v int) sql.NullInt64 {
	if v <= 0 {
		return sql.NullInt64{}
	}
	return sql.NullInt64{Int64: int64(v), Valid: true}
}

func nullBoolPtr(b *bool) sql.NullInt64 {
	if b == nil {
		return sql.NullInt64{}
	}
	if *b {
		return sql.NullInt64{Int64: 1, Valid: true}
	}
	return sql.NullInt64{Int64: 0, Valid: true}
}

func nullFloatPtr(f *float64) sql.NullFloat64 {
	if f == nil {
		return sql.NullFloat64{}
	}
	return sql.NullFloat64{Float64: *f, Valid: true}
}

func nullUint64Ptr(v *uint64) sql.NullInt64 {
	if v == nil {
		return sql.NullInt64{}
	}
	return sql.NullInt64{Int64: int64(*v), Valid: true}
}
