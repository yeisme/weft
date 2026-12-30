package store

import (
	"context"
	"database/sql"
	"errors"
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
	winDriveRe    = regexp.MustCompile(`(?i)^[a-z]:[\\/]`)
	absPathHintRe = regexp.MustCompile(`(?i)(?:^|[(\s"'])(?:/(?:Users|home|private|tmp|var|etc|opt|usr|Library|Applications|System|Volumes|run|root|mnt|srv)/|[a-z]:[\\/]|\\\\[a-z0-9._-]+\\)`)
)

type dbExecQuerier interface {
	ExecContext(ctx context.Context, query string, args ...any) (sql.Result, error)
	QueryContext(ctx context.Context, query string, args ...any) (*sql.Rows, error)
	QueryRowContext(ctx context.Context, query string, args ...any) *sql.Row
}

type Store struct {
	OnCreate     func(domain.Asset)
	db           *sql.DB
	readOnly     bool
	approvalConn *sql.Conn
}

func Open(ctx context.Context, dbPath string) (*Store, error) {
	if strings.TrimSpace(dbPath) == "" {
		return nil, domain.NewError(domain.ErrInvalidArgument, "vault database path is required")
	}
	absPath, err := filepath.Abs(strings.TrimSpace(dbPath))
	if err != nil {
		return nil, err
	}
	if err := os.MkdirAll(filepath.Dir(absPath), 0o755); err != nil {
		return nil, err
	}
	db, err := sql.Open("sqlite", sqliteFileURI(absPath, "_pragma=journal_mode(WAL)&_pragma=synchronous(NORMAL)&_pragma=foreign_keys(ON)&_pragma=busy_timeout(5000)"))
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	db.SetMaxIdleConns(1)
	for _, p := range []string{"PRAGMA journal_mode=WAL;", "PRAGMA synchronous=NORMAL;", "PRAGMA foreign_keys=ON;", "PRAGMA busy_timeout=5000;"} {
		if _, err := db.ExecContext(ctx, p); err != nil {
			_ = db.Close()
			return nil, err
		}
	}
	if err := migrate.Up(ctx, db); err != nil {
		_ = db.Close()
		return nil, err
	}
	if err := ensureM14AutomationSchema(ctx, db); err != nil {
		_ = db.Close()
		return nil, err
	}
	if err := installSyncJournal(ctx, db); err != nil {
		_ = db.Close()
		return nil, err
	}
	return &Store{db: db}, nil
}

func OpenReadOnly(ctx context.Context, dbPath string) (*Store, error) {
	if strings.TrimSpace(dbPath) == "" {
		return nil, domain.NewError(domain.ErrInvalidArgument, "vault database path is required")
	}
	absPath, err := filepath.Abs(strings.TrimSpace(dbPath))
	if err != nil {
		return nil, err
	}
	if _, err := os.Stat(absPath); err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil, domain.NewError(domain.ErrNotFound, "vault database does not exist")
		}
		return nil, err
	}
	db, err := sql.Open("sqlite", sqliteFileURI(absPath, "mode=ro&_pragma=query_only(ON)&_pragma=foreign_keys(ON)&_pragma=busy_timeout(5000)"))
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(4)
	if err := db.PingContext(ctx); err != nil {
		_ = db.Close()
		return nil, err
	}
	return &Store{db: db, readOnly: true}, nil
}

func (s *Store) ReadOnly() bool { return s.readOnly }
func (s *Store) DB() *sql.DB    { return s.db }
func (s *Store) Close() error {
	if s == nil || s.db == nil {
		return nil
	}
	return s.db.Close()
}

func (s *Store) requireWritable() error {
	if s == nil || s.db == nil || s.readOnly {
		return domain.NewError(domain.ErrDaemonRequired, "vault is read-only or uninitialized; leader daemon required")
	}
	return nil
}

// WithApprovalTx scopes related writes to a single approval. The scoped
// Store is only for synchronous use inside fn. Publish after commit.
func (s *Store) WithApprovalTx(ctx context.Context, fn func(*Store) error) error {
	return s.withWriteTx(ctx, func(c *sql.Conn) error {
		scoped := *s
		scoped.approvalConn = c
		return fn(&scoped)
	})
}
func (s *Store) approvalReader() dbExecQuerier {
	if s.approvalConn != nil {
		return s.approvalConn
	}
	return s.db
}

func (s *Store) withWriteTx(ctx context.Context, fn func(conn *sql.Conn) error) error {
	if err := s.requireWritable(); err != nil {
		return err
	}
	if s.approvalConn != nil {
		return fn(s.approvalConn)
	}
	conn, err := s.db.Conn(ctx)
	if err != nil {
		return err
	}
	defer conn.Close()
	if _, err := conn.ExecContext(ctx, "BEGIN IMMEDIATE"); err != nil {
		return domain.WrapError(domain.ErrRepoBusy, "start write transaction", err)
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
		return err
	}
	committed = true
	return nil
}

func sqliteFileURI(absPath, rawQuery string) string {
	slashed := filepath.ToSlash(absPath)
	if !strings.HasPrefix(slashed, "/") {
		slashed = "/" + slashed
	}
	return (&url.URL{Scheme: "file", Path: slashed, RawQuery: rawQuery}).String()
}

func SanitizeSourceLabel(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	if strings.ContainsAny(s, `/\`) || strings.HasPrefix(s, "~") || winDriveRe.MatchString(s) || absPathHintRe.MatchString(s) {
		return "local_import"
	}
	if len(s) > 64 {
		return s[:64]
	}
	return s
}

func ValidateTag(tag domain.AssetTag) (domain.AssetTag, error) {
	ns, val := strings.TrimSpace(tag.NS), strings.TrimSpace(tag.Value)
	if ns == "" || ns == "tag" {
		return domain.ParseTag(val)
	}
	return domain.ParseTag(ns + ":" + val)
}

func formatTime(t time.Time) string {
	if t.IsZero() {
		t = time.Now().UTC()
	}
	return t.UTC().Format(time.RFC3339Nano)
}

func parseTime(raw string) time.Time {
	if t, err := time.Parse(time.RFC3339Nano, raw); err == nil {
		return t.UTC()
	}
	if t, err := time.Parse(time.RFC3339, raw); err == nil {
		return t.UTC()
	}
	return time.Time{}
}

func nullIfEmpty(s string) sql.NullString {
	return sql.NullString{String: s, Valid: strings.TrimSpace(s) != ""}
}
func nullInt(v int) sql.NullInt64 { return sql.NullInt64{Int64: int64(v), Valid: v > 0} }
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
