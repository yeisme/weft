package store

import (
	"context"
	"encoding/json"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
)

func ValidateDemo(d domain.TemplateDemo) error {
	if !domain.ValidRemoteID(d.RepoID) || !domain.ValidRemoteID(d.Package) || !domain.ValidRemoteID(d.SolutionID) || strings.TrimSpace(d.Title) == "" || d.MediaAssetID == "" {
		return domain.NewError(domain.ErrInvalidArgument, "template, title and media asset are required")
	}
	return domain.ValidatePublicData(d)
}

func (s *Store) ListDemos(ctx context.Context, repo, pkg, id string) ([]domain.TemplateDemo, error) {
	rows, e := s.db.QueryContext(ctx, `SELECT d.id,repo_id,package_name,solution_id,role,d.title,summary,media_asset_id,coalesce(compare_asset_id,''),coalesce(poster_asset_id,''),target_model,variables_json,compiled_preview,is_featured,position,d.created_at,d.updated_at FROM template_demos d JOIN assets a ON a.id=d.media_asset_id AND a.deleted_at IS NULL WHERE (?='' OR repo_id=?) AND (?='' OR package_name=?) AND (?='' OR solution_id=?) ORDER BY is_featured DESC,position,d.id`, repo, repo, pkg, pkg, id, id)
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	out := []domain.TemplateDemo{}
	for rows.Next() {
		var d domain.TemplateDemo
		var vars, c, u string
		e = rows.Scan(&d.ID, &d.RepoID, &d.Package, &d.SolutionID, &d.Role, &d.Title, &d.Summary, &d.MediaAssetID, &d.CompareAssetID, &d.PosterAssetID, &d.TargetModel, &vars, &d.CompiledPreview, &d.IsFeatured, &d.Position, &c, &u)
		if e != nil {
			return nil, e
		}
		if e = json.Unmarshal([]byte(vars), &d.VariablesJSON); e != nil {
			return nil, e
		}
		d.CreatedAt = parseTime(c)
		d.UpdatedAt = parseTime(u)
		out = append(out, d)
	}
	return out, rows.Err()
}

func (s *Store) SaveDemo(ctx context.Context, d domain.TemplateDemo, update bool) (domain.TemplateDemo, error) {
	if e := s.requireWritable(); e != nil {
		return d, e
	}
	if e := ValidateDemo(d); e != nil {
		return d, e
	}
	for _, id := range []string{d.MediaAssetID, d.CompareAssetID, d.PosterAssetID} {
		if id != "" {
			if _, e := s.GetAsset(ctx, id); e != nil {
				return d, e
			}
		}
	}
	if d.Role == "" {
		d.Role = "main"
	}
	if d.VariablesJSON == nil {
		d.VariablesJSON = map[string]any{}
	}
	v, _ := json.Marshal(d.VariablesJSON)
	now := time.Now().UTC()
	d.UpdatedAt = now
	if update {
		res, e := s.db.ExecContext(ctx, `UPDATE template_demos SET title=?,summary=?,media_asset_id=?,compare_asset_id=?,poster_asset_id=?,target_model=?,variables_json=?,compiled_preview=?,is_featured=?,position=?,updated_at=? WHERE id=?`, d.Title, d.Summary, d.MediaAssetID, nullIfEmpty(d.CompareAssetID), nullIfEmpty(d.PosterAssetID), d.TargetModel, string(v), d.CompiledPreview, d.IsFeatured, d.Position, formatTime(now), d.ID)
		if e != nil {
			return d, e
		}
		n, e := res.RowsAffected()
		if n == 0 {
			return d, domain.NewError(domain.ErrNotFound, "demo not found")
		}
		return d, e
	}
	if d.ID == "" {
		d.ID = "demo_" + NewULID()
	}
	d.CreatedAt = now
	return insertDemo(ctx, s.db, d, string(v))
}

func insertDemo(ctx context.Context, db dbExecQuerier, d domain.TemplateDemo, vars string) (domain.TemplateDemo, error) {
	_, e := db.ExecContext(ctx, `INSERT INTO template_demos(id,repo_id,package_name,solution_id,role,title,summary,media_asset_id,compare_asset_id,poster_asset_id,target_model,variables_json,compiled_preview,is_featured,position,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, d.ID, d.RepoID, d.Package, d.SolutionID, d.Role, d.Title, d.Summary, d.MediaAssetID, nullIfEmpty(d.CompareAssetID), nullIfEmpty(d.PosterAssetID), d.TargetModel, vars, d.CompiledPreview, d.IsFeatured, d.Position, formatTime(d.CreatedAt), formatTime(d.UpdatedAt))
	return d, e
}

func (s *Store) DeleteDemo(ctx context.Context, id string) error {
	if e := s.requireWritable(); e != nil {
		return e
	}
	res, e := s.db.ExecContext(ctx, "DELETE FROM template_demos WHERE id=?", id)
	if e != nil {
		return e
	}
	n, e := res.RowsAffected()
	if n == 0 {
		return domain.NewError(domain.ErrNotFound, "demo not found")
	}
	return e
}

func (s *Store) DemoExists(ctx context.Context, id string) (bool, error) {
	var exists bool
	e := s.db.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM template_demos WHERE id=?)", id).Scan(&exists)
	return exists, e
}
