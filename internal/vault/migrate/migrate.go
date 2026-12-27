// Package migrate embeds and applies versioned SQLite schema migrations for
// the Weft Asset Vault.
package migrate

import (
	"context"
	"database/sql"
	"embed"
	"fmt"
	"io/fs"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
)

//go:embed migrations/*.sql
var migrationsFS embed.FS

type migration struct {
	version int
	upSQL   string
	downSQL string
}

const createMigrationsTableSQL = `
CREATE TABLE IF NOT EXISTS schema_migrations(
  version INTEGER PRIMARY KEY,
  applied_at TEXT NOT NULL
);`

func loadMigrations(files fs.FS) ([]migration, error) {
	entries, err := fs.ReadDir(files, "migrations")
	if err != nil {
		return nil, domain.WrapError(domain.ErrInternal, "failed to read embedded vault migrations", err)
	}

	byVersion := make(map[int]*migration)
	for _, entry := range entries {
		if entry.IsDir() {
			continue
		}
		name := entry.Name()
		var (
			isUp   bool
			isDown bool
		)
		switch {
		case strings.HasSuffix(name, ".up.sql"):
			isUp = true
		case strings.HasSuffix(name, ".down.sql"):
			isDown = true
		default:
			continue
		}

		prefix, _, ok := strings.Cut(name, "_")
		if !ok {
			return nil, domain.NewError(domain.ErrInternal, fmt.Sprintf("invalid migration filename %q", name))
		}
		ver, err := strconv.Atoi(prefix)
		if err != nil || ver <= 0 {
			return nil, domain.WrapError(domain.ErrInternal, fmt.Sprintf("invalid migration version in %q", name), err)
		}
		raw, err := fs.ReadFile(files, "migrations/"+name)
		if err != nil {
			return nil, domain.WrapError(domain.ErrInternal, "failed to read migration script", err)
		}

		m := byVersion[ver]
		if m == nil {
			m = &migration{version: ver}
			byVersion[ver] = m
		}
		// Two branches can each bring a migration of the same number. Taking one of them would leave out the other,
		// here and in every library that has already gone through one of the two.
		if (isUp && m.upSQL != "") || (isDown && m.downSQL != "") {
			return nil, domain.NewError(domain.ErrInternal, fmt.Sprintf("two migrations have the number %d; %q needs a new one", ver, name))
		}
		if isUp {
			m.upSQL = string(raw)
		} else if isDown {
			m.downSQL = string(raw)
		}
	}

	out := make([]migration, 0, len(byVersion))
	for _, m := range byVersion {
		if strings.TrimSpace(m.upSQL) == "" || strings.TrimSpace(m.downSQL) == "" {
			return nil, domain.NewError(domain.ErrInternal, fmt.Sprintf("migration %d is missing up or down script", m.version))
		}
		out = append(out, *m)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].version < out[j].version })
	return out, nil
}

// Up applies all pending embedded Vault migrations in ascending order.
// It is idempotent when invoked on an already-migrated database.
func Up(ctx context.Context, db *sql.DB) error {
	if db == nil {
		return domain.NewError(domain.ErrInvalidArgument, "database handle is required")
	}
	if _, err := db.ExecContext(ctx, createMigrationsTableSQL); err != nil {
		return domain.WrapError(domain.ErrInternal, "failed to ensure schema_migrations table", err)
	}

	applied, err := appliedVersions(ctx, db)
	if err != nil {
		return err
	}
	migrations, err := loadMigrations(migrationsFS)
	if err != nil {
		return err
	}

	for _, m := range migrations {
		if applied[m.version] {
			continue
		}
		tx, err := db.BeginTx(ctx, nil)
		if err != nil {
			return domain.WrapError(domain.ErrInternal, "failed to start migration transaction", err)
		}
		if _, err := tx.ExecContext(ctx, m.upSQL); err != nil {
			_ = tx.Rollback()
			return domain.WrapError(domain.ErrInternal, fmt.Sprintf("vault up migration %d failed", m.version), err)
		}
		if _, err := tx.ExecContext(ctx,
			`INSERT INTO schema_migrations(version, applied_at) VALUES (?, ?)`,
			m.version, time.Now().UTC().Format(time.RFC3339Nano),
		); err != nil {
			_ = tx.Rollback()
			return domain.WrapError(domain.ErrInternal, fmt.Sprintf("failed to record migration %d", m.version), err)
		}
		if err := tx.Commit(); err != nil {
			return domain.WrapError(domain.ErrInternal, fmt.Sprintf("failed to commit migration %d", m.version), err)
		}
	}
	return nil
}

// Down rolls back all applied embedded Vault migrations in descending order.
func Down(ctx context.Context, db *sql.DB) error {
	if db == nil {
		return domain.NewError(domain.ErrInvalidArgument, "database handle is required")
	}
	if _, err := db.ExecContext(ctx, createMigrationsTableSQL); err != nil {
		return domain.WrapError(domain.ErrInternal, "failed to ensure schema_migrations table", err)
	}

	applied, err := appliedVersions(ctx, db)
	if err != nil {
		return err
	}
	migrations, err := loadMigrations(migrationsFS)
	if err != nil {
		return err
	}

	for i := len(migrations) - 1; i >= 0; i-- {
		m := migrations[i]
		if !applied[m.version] {
			continue
		}
		tx, err := db.BeginTx(ctx, nil)
		if err != nil {
			return domain.WrapError(domain.ErrInternal, "failed to start down migration transaction", err)
		}
		if _, err := tx.ExecContext(ctx, m.downSQL); err != nil {
			_ = tx.Rollback()
			return domain.WrapError(domain.ErrInternal, fmt.Sprintf("vault down migration %d failed", m.version), err)
		}
		if _, err := tx.ExecContext(ctx, `DELETE FROM schema_migrations WHERE version = ?`, m.version); err != nil {
			_ = tx.Rollback()
			return domain.WrapError(domain.ErrInternal, fmt.Sprintf("failed to delete migration record %d", m.version), err)
		}
		if err := tx.Commit(); err != nil {
			return domain.WrapError(domain.ErrInternal, fmt.Sprintf("failed to commit down migration %d", m.version), err)
		}
	}
	return nil
}

// Version returns the highest applied migration version (0 if none applied).
func Version(ctx context.Context, db *sql.DB) (int, error) {
	if db == nil {
		return 0, domain.NewError(domain.ErrInvalidArgument, "database handle is required")
	}
	var exists int
	err := db.QueryRowContext(ctx, `SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='schema_migrations'`).Scan(&exists)
	if err != nil {
		return 0, domain.WrapError(domain.ErrInternal, "failed to inspect schema_migrations", err)
	}
	if exists == 0 {
		return 0, nil
	}
	var maxVer sql.NullInt64
	if err := db.QueryRowContext(ctx, `SELECT MAX(version) FROM schema_migrations`).Scan(&maxVer); err != nil {
		return 0, domain.WrapError(domain.ErrInternal, "failed to query schema version", err)
	}
	if !maxVer.Valid {
		return 0, nil
	}
	return int(maxVer.Int64), nil
}

func appliedVersions(ctx context.Context, db *sql.DB) (map[int]bool, error) {
	rows, err := db.QueryContext(ctx, `SELECT version FROM schema_migrations`)
	if err != nil {
		return nil, domain.WrapError(domain.ErrInternal, "failed to list applied migrations", err)
	}
	defer rows.Close()

	res := make(map[int]bool)
	for rows.Next() {
		var v int
		if err := rows.Scan(&v); err != nil {
			return nil, domain.WrapError(domain.ErrInternal, "failed to scan migration version", err)
		}
		res[v] = true
	}
	if err := rows.Err(); err != nil {
		return nil, domain.WrapError(domain.ErrInternal, "failed iterating applied migrations", err)
	}
	return res, nil
}
