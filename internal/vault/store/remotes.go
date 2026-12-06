package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"slices"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
)

const sourceColumns = "id,name,kind,url,branch_or_tag,tier,auth_mode,local_repo_id,last_sync_at,remote_head,updates_available,cached_catalog_json,created_at,updated_at"

func scanSource(row rowScanner) (domain.RemoteSource, error) {
	var s domain.RemoteSource
	var catalog, created, updated string
	err := row.Scan(&s.ID, &s.Name, &s.Kind, &s.URL, &s.BranchOrTag, &s.Tier, &s.AuthMode, &s.LocalRepoID, &s.LastSyncAt, &s.RemoteHead, &s.UpdatesAvailable, &catalog, &created, &updated)
	s.CachedCatalogJSON = json.RawMessage(catalog)
	s.CreatedAt = parseTime(created)
	s.UpdatedAt = parseTime(updated)
	return s, studioError(err)
}

func (s *Store) ListRemoteSources(ctx context.Context) ([]domain.RemoteSource, error) {
	rows, err := s.db.QueryContext(ctx, "SELECT "+sourceColumns+" FROM remote_sources ORDER BY name,id")
	if err != nil {
		return nil, studioError(err)
	}
	defer rows.Close()
	out := []domain.RemoteSource{}
	for rows.Next() {
		r, e := scanSource(rows)
		if e != nil {
			return nil, e
		}
		out = append(out, r)
	}
	return out, studioError(rows.Err())
}

func (s *Store) GetRemoteSource(ctx context.Context, id string) (domain.RemoteSource, error) {
	return scanSource(s.db.QueryRowContext(ctx, "SELECT "+sourceColumns+" FROM remote_sources WHERE id=?", id))
}

func (s *Store) CreateRemoteSource(ctx context.Context, r domain.RemoteSource) (domain.RemoteSource, error) {
	return s.saveRemote(ctx, r, true)
}

func (s *Store) UpdateRemoteSource(ctx context.Context, r domain.RemoteSource) (domain.RemoteSource, error) {
	return s.saveRemote(ctx, r, false)
}

func (s *Store) saveRemote(ctx context.Context, r domain.RemoteSource, create bool) (domain.RemoteSource, error) {
	defaultString(&r.BranchOrTag, "main")
	defaultString(&r.Tier, "community")
	defaultString(&r.AuthMode, "none")
	r.Name = strings.TrimSpace(r.Name)
	if r.Name == "" || !slices.Contains([]string{"git", "registry_http"}, r.Kind) || !slices.Contains([]string{"free", "pro", "team", "community"}, r.Tier) || !slices.Contains([]string{"none", "bearer", "header"}, r.AuthMode) {
		return r, domain.NewError(domain.ErrInvalidArgument, "invalid remote metadata")
	}
	if len(r.CachedCatalogJSON) == 0 {
		r.CachedCatalogJSON = json.RawMessage("[]")
	}
	if err := r.Validate(); err != nil {
		return r, err
	}
	if err := domain.ValidatePublicData(r); err != nil {
		return r, err
	}
	if create && r.ID == "" {
		r.ID = NewULID()
	}
	if r.ID == "builtin-weft-market" {
		return r, domain.NewError(domain.ErrInvalidArgument, "reserved source identifier")
	}
	now := formatTime(time.Now())
	args := []any{r.Name, r.Kind, r.URL, r.BranchOrTag, r.Tier, r.AuthMode, r.LocalRepoID, r.LastSyncAt, r.RemoteHead, r.UpdatesAvailable, string(r.CachedCatalogJSON), now}
	stmt := "UPDATE remote_sources SET name=?,kind=?,url=?,branch_or_tag=?,tier=?,auth_mode=?,local_repo_id=?,last_sync_at=?,remote_head=?,updates_available=?,cached_catalog_json=?,updated_at=? WHERE id=?"
	if create {
		stmt = "INSERT INTO remote_sources(name,kind,url,branch_or_tag,tier,auth_mode,local_repo_id,last_sync_at,remote_head,updates_available,cached_catalog_json,updated_at,created_at,id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)"
		args = append(args, now)
	}
	err := s.withWriteTx(ctx, func(c *sql.Conn) error {
		res, e := c.ExecContext(ctx, stmt, append(args, r.ID)...)
		if e != nil {
			return studioError(e)
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return studioError(sql.ErrNoRows)
		}
		r, e = scanSource(c.QueryRowContext(ctx, "SELECT "+sourceColumns+" FROM remote_sources WHERE id=?", r.ID))
		return e
	})
	return r, err
}

func (s *Store) DeleteRemoteSource(ctx context.Context, id string) error {
	return s.withWriteTx(ctx, func(c *sql.Conn) error {
		res, e := c.ExecContext(ctx, "DELETE FROM remote_sources WHERE id=?", id)
		if e != nil {
			return studioError(e)
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return studioError(sql.ErrNoRows)
		}
		return nil
	})
}
