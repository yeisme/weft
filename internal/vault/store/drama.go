package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
)

const projectColumns = "id,title,genre,icon,accent_color,recipe_id,repo_id,summary,bible_json,revision,created_at,updated_at"
const itemColumns = "id,project_id,stage,position,title,icon,solution_ref,role,locale,variables_json,compiled_output,kit_collection_id,linked_asset_ids_json,status,updated_at"

func studioError(err error) error {
	if err == nil {
		return nil
	}
	if errors.Is(err, sql.ErrNoRows) {
		return domain.NewError(domain.ErrNotFound, "record does not exist")
	}
	if _, ok := domain.AsAPIError(err); ok {
		return err
	}
	return domain.WrapError(domain.ErrInternal, "vault metadata operation failed", err)
}

func defaultString(v *string, fallback string) {
	if *v == "" {
		*v = fallback
	}
}

func jsonObject(raw *json.RawMessage) error {
	if len(*raw) == 0 {
		*raw = json.RawMessage("{}")
	}
	var obj map[string]any
	if err := json.Unmarshal(*raw, &obj); err != nil || obj == nil {
		return domain.NewError(domain.ErrInvalidArgument, "expected a JSON object")
	}
	return nil
}

func ValidateDramaProject(p *domain.DramaProject) error {
	p.Title = strings.TrimSpace(p.Title)
	defaultString(&p.Genre, "cinematic")
	defaultString(&p.Icon, "clapperboard")
	defaultString(&p.AccentColor, "amber")
	if p.Title == "" || !slices.Contains([]string{"cinematic", "vertical_short", "manga_drama", "brand_micro", "audio_drama"}, p.Genre) {
		return domain.NewError(domain.ErrInvalidArgument, "invalid project title or genre")
	}
	if err := jsonObject(&p.BibleJSON); err != nil {
		return err
	}
	return domain.ValidatePublicData(p)
}

func ValidateDramaItem(it *domain.DramaStageItem) error {
	it.Title = strings.TrimSpace(it.Title)
	defaultString(&it.Status, "draft")
	defaultString(&it.Icon, "file-text")
	defaultString(&it.Role, "main")
	defaultString(&it.Locale, "en")
	if it.LinkedAssetIDs == nil {
		it.LinkedAssetIDs = []string{}
	}
	if it.Title == "" || !slices.Contains(domain.DramaStages[:], it.Stage) || !slices.Contains([]string{"draft", "ready", "approved"}, it.Status) {
		return domain.NewError(domain.ErrInvalidArgument, "invalid stage, title or status")
	}
	if it.SolutionRef != "" && !ValidateVersionedSolutionRef(it.SolutionRef) {
		return domain.NewError(domain.ErrInvalidArgument, "invalid solution reference")
	}
	if err := jsonObject(&it.VariablesJSON); err != nil {
		return err
	}
	return domain.ValidatePublicData(it)
}

func scanProject(row rowScanner) (domain.DramaProject, error) {
	var p domain.DramaProject
	var bible, created, updated string
	err := row.Scan(&p.ID, &p.Title, &p.Genre, &p.Icon, &p.AccentColor, &p.RecipeID, &p.RepoID, &p.Summary, &bible, &p.Revision, &created, &updated)
	p.BibleJSON = json.RawMessage(bible)
	p.CreatedAt = parseTime(created)
	p.UpdatedAt = parseTime(updated)
	p.Items = []domain.DramaStageItem{}
	return p, studioError(err)
}

func scanItem(row rowScanner) (domain.DramaStageItem, error) {
	var it domain.DramaStageItem
	var vars, ids, updated string
	err := row.Scan(&it.ID, &it.ProjectID, &it.Stage, &it.Position, &it.Title, &it.Icon, &it.SolutionRef, &it.Role, &it.Locale, &vars, &it.CompiledOutput, &it.KitCollectionID, &ids, &it.Status, &updated)
	if err != nil {
		return it, studioError(err)
	}
	it.VariablesJSON = json.RawMessage(vars)
	it.UpdatedAt = parseTime(updated)
	return it, studioError(json.Unmarshal([]byte(ids), &it.LinkedAssetIDs))
}

// Read projects and their children from a single SQLite snapshot.
func (s *Store) dramaProjects(ctx context.Context, id string) ([]domain.DramaProject, error) {
	tx, err := s.db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return nil, studioError(err)
	}
	defer tx.Rollback()
	return loadDramaProjects(ctx, tx, id)
}

func loadDramaProjects(ctx context.Context, tx dbExecQuerier, id string) ([]domain.DramaProject, error) {
	where := ""
	var args []any
	if id != "" {
		where = " WHERE id=?"
		args = []any{id}
	}
	rows, err := tx.QueryContext(ctx, "SELECT "+projectColumns+" FROM drama_projects"+where+" ORDER BY rtrim(updated_at,'Z') DESC,id DESC", args...)
	if err != nil {
		return nil, studioError(err)
	}
	defer rows.Close()
	projects := []domain.DramaProject{}
	index := map[string]int{}
	for rows.Next() {
		p, e := scanProject(rows)
		if e != nil {
			return nil, e
		}
		index[p.ID] = len(projects)
		projects = append(projects, p)
	}
	if err := rows.Err(); err != nil {
		return nil, studioError(err)
	}
	if id != "" {
		where = " WHERE project_id=?"
	}
	items, err := tx.QueryContext(ctx, "SELECT "+itemColumns+" FROM drama_stage_items"+where+" ORDER BY project_id, CASE stage WHEN 'story' THEN 1 WHEN 'character' THEN 2 WHEN 'scene' THEN 3 WHEN 'shot' THEN 4 ELSE 5 END,position,id", args...)
	if err != nil {
		return nil, studioError(err)
	}
	defer items.Close()
	for items.Next() {
		it, e := scanItem(items)
		if e != nil {
			return nil, e
		}
		n := index[it.ProjectID]
		projects[n].Items = append(projects[n].Items, it)
	}
	return projects, studioError(items.Err())
}

func (s *Store) ListDramaProjects(ctx context.Context) ([]domain.DramaProject, error) {
	return s.dramaProjects(ctx, "")
}

func (s *Store) GetDramaProject(ctx context.Context, id string) (domain.DramaProject, error) {
	if id != "" {
		ps, err := s.dramaProjects(ctx, id)
		if err != nil {
			return domain.DramaProject{}, err
		}
		if len(ps) > 0 {
			return ps[0], nil
		}
	}
	return domain.DramaProject{}, studioError(sql.ErrNoRows)
}

func (s *Store) CreateDramaProject(ctx context.Context, p domain.DramaProject) (domain.DramaProject, error) {
	var result domain.DramaProject
	err := s.withWriteTx(ctx, func(c *sql.Conn) error {
		var err error
		result, err = insertDramaProject(ctx, c, p)
		return err
	})
	return result, err
}

func insertDramaProject(ctx context.Context, c *sql.Conn, p domain.DramaProject) (domain.DramaProject, error) {
	if err := ValidateDramaProject(&p); err != nil {
		return p, err
	}
	if p.ID == "" {
		p.ID = NewULID()
	}
	p.Revision = 1
	p.CreatedAt = time.Now().UTC()
	p.UpdatedAt = p.CreatedAt
	now := formatTime(p.CreatedAt)
	_, err := c.ExecContext(ctx, "INSERT INTO drama_projects("+projectColumns+") VALUES(?,?,?,?,?,?,?,?,?,1,?,?)", p.ID, p.Title, p.Genre, p.Icon, p.AccentColor, p.RecipeID, p.RepoID, p.Summary, string(p.BibleJSON), now, now)
	if err != nil {
		return p, studioError(err)
	}
	for _, it := range p.Items {
		if _, err = insertDramaItem(ctx, c, p.ID, it); err != nil {
			return p, err
		}
	}
	ps, err := loadDramaProjects(ctx, c, p.ID)
	if err != nil {
		return p, err
	}
	return ps[0], nil
}

// ImportDramaProjects commits every prepared project and its children together.
func (s *Store) ImportDramaProjects(ctx context.Context, ps []domain.DramaProject) error {
	return s.ImportStudio(ctx, ps, nil)
}
func (s *Store) ImportStudio(ctx context.Context, ps []domain.DramaProject, ds []domain.TemplateDemo) error {
	if len(ps) == 0 && len(ds) == 0 {
		return nil
	}
	return s.withWriteTx(ctx, func(c *sql.Conn) error {
		for _, d := range ds {
			if e := ValidateDemo(d); e != nil {
				return e
			}
			if d.Role == "" {
				d.Role = "main"
			}
			if d.VariablesJSON == nil {
				d.VariablesJSON = map[string]any{}
			}
			vars, e := json.Marshal(d.VariablesJSON)
			if e != nil {
				return e
			}
			if _, e = insertDemo(ctx, c, d, string(vars)); e != nil {
				return e
			}
		}
		for _, p := range ps {
			if _, err := insertDramaProject(ctx, c, p); err != nil {
				return err
			}
		}
		return nil
	})
}

func (s *Store) UpdateDramaProject(ctx context.Context, id string, expectedRev int64, patch domain.DramaProjectPatch) (domain.DramaProject, error) {
	var result domain.DramaProject
	err := s.withWriteTx(ctx, func(c *sql.Conn) error {
		p, e := scanProject(c.QueryRowContext(ctx, "SELECT "+projectColumns+" FROM drama_projects WHERE id=?", id))
		if e != nil {
			return e
		}
		if p.Revision != expectedRev {
			return domain.NewError(domain.ErrRevisionConflict, "project revision conflict")
		}
		if patch.Title != nil {
			p.Title = *patch.Title
		}
		if patch.Genre != nil {
			p.Genre = *patch.Genre
		}
		if patch.Icon != nil {
			p.Icon = *patch.Icon
		}
		if patch.AccentColor != nil {
			p.AccentColor = *patch.AccentColor
		}
		if patch.Summary != nil {
			p.Summary = *patch.Summary
		}
		if patch.BibleJSON != nil {
			p.BibleJSON = *patch.BibleJSON
		}
		if e = ValidateDramaProject(&p); e != nil {
			return e
		}
		_, e = c.ExecContext(ctx, "UPDATE drama_projects SET title=?,genre=?,icon=?,accent_color=?,summary=?,bible_json=?,updated_at=?,revision=revision+1 WHERE id=?", p.Title, p.Genre, p.Icon, p.AccentColor, p.Summary, string(p.BibleJSON), formatTime(time.Now()), id)
		if e != nil {
			return studioError(e)
		}
		ps, err := loadDramaProjects(ctx, c, id)
		if err != nil {
			return err
		}
		result = ps[0]
		return nil
	})
	return result, err
}

func (s *Store) DeleteDramaProject(ctx context.Context, id string, expectedRev int64) error {
	return s.withWriteTx(ctx, func(c *sql.Conn) error {
		var rev int64
		if err := c.QueryRowContext(ctx, "SELECT revision FROM drama_projects WHERE id=?", id).Scan(&rev); err != nil {
			return studioError(err)
		}
		if expectedRev != rev {
			return domain.NewError(domain.ErrRevisionConflict, "project revision conflict")
		}
		_, err := c.ExecContext(ctx, "DELETE FROM drama_projects WHERE id=?", id)
		return studioError(err)
	})
}

func insertDramaItem(ctx context.Context, c *sql.Conn, pid string, it domain.DramaStageItem) (domain.DramaStageItem, error) {
	it.ProjectID = pid
	if it.ID == "" {
		it.ID = NewULID()
	}
	if err := ValidateDramaItem(&it); err != nil {
		return it, err
	}
	it.UpdatedAt = time.Now().UTC()
	ids, _ := json.Marshal(it.LinkedAssetIDs)
	_, err := c.ExecContext(ctx, "INSERT INTO drama_stage_items("+itemColumns+") VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", it.ID, pid, it.Stage, it.Position, it.Title, it.Icon, it.SolutionRef, it.Role, it.Locale, string(it.VariablesJSON), it.CompiledOutput, it.KitCollectionID, string(ids), it.Status, formatTime(it.UpdatedAt))
	return it, studioError(err)
}

func (s *Store) editItems(ctx context.Context, pid string, edit func(*sql.Conn) error) error {
	return s.withWriteTx(ctx, func(c *sql.Conn) error {
		result, e := c.ExecContext(ctx, "UPDATE drama_projects SET revision=revision+1,updated_at=? WHERE id=?", formatTime(time.Now()), pid)
		if e != nil {
			return studioError(e)
		}
		if n, _ := result.RowsAffected(); n == 0 {
			return studioError(sql.ErrNoRows)
		}
		return edit(c)
	})
}

func (s *Store) CreateDramaStageItem(ctx context.Context, pid string, it domain.DramaStageItem) (domain.DramaStageItem, error) {
	err := s.editItems(ctx, pid, func(c *sql.Conn) error {
		var e error
		it, e = insertDramaItem(ctx, c, pid, it)
		return e
	})
	return it, err
}

func (s *Store) UpdateDramaStageItem(ctx context.Context, pid, id string, patch domain.DramaStageItemPatch) (domain.DramaStageItem, error) {
	var it domain.DramaStageItem
	err := s.editItems(ctx, pid, func(c *sql.Conn) error {
		var e error
		it, e = scanItem(c.QueryRowContext(ctx, "SELECT "+itemColumns+" FROM drama_stage_items WHERE project_id=? AND id=?", pid, id))
		if e != nil {
			return e
		}
		if patch.Stage != nil {
			it.Stage = *patch.Stage
		}
		if patch.Position != nil {
			it.Position = *patch.Position
		}
		if patch.Title != nil {
			it.Title = *patch.Title
		}
		if patch.Icon != nil {
			it.Icon = *patch.Icon
		}
		if patch.SolutionRef != nil {
			it.SolutionRef = *patch.SolutionRef
		}
		if patch.Role != nil {
			it.Role = *patch.Role
		}
		if patch.Locale != nil {
			it.Locale = *patch.Locale
		}
		if patch.VariablesJSON != nil {
			it.VariablesJSON = *patch.VariablesJSON
		}
		if patch.CompiledOutput != nil {
			it.CompiledOutput = *patch.CompiledOutput
		}
		if patch.KitCollectionID != nil {
			it.KitCollectionID = *patch.KitCollectionID
		}
		if patch.LinkedAssetIDs != nil {
			it.LinkedAssetIDs = *patch.LinkedAssetIDs
		}
		if patch.Status != nil {
			it.Status = *patch.Status
		}
		if e = ValidateDramaItem(&it); e != nil {
			return e
		}
		it.UpdatedAt = time.Now().UTC()
		ids, _ := json.Marshal(it.LinkedAssetIDs)
		_, e = c.ExecContext(ctx, "UPDATE drama_stage_items SET stage=?,position=?,title=?,icon=?,solution_ref=?,role=?,locale=?,variables_json=?,compiled_output=?,kit_collection_id=?,linked_asset_ids_json=?,status=?,updated_at=? WHERE id=? AND project_id=?", it.Stage, it.Position, it.Title, it.Icon, it.SolutionRef, it.Role, it.Locale, string(it.VariablesJSON), it.CompiledOutput, it.KitCollectionID, string(ids), it.Status, formatTime(it.UpdatedAt), id, pid)
		return studioError(e)
	})
	return it, err
}

func (s *Store) DeleteDramaStageItem(ctx context.Context, pid, id string) error {
	return s.editItems(ctx, pid, func(c *sql.Conn) error {
		res, e := c.ExecContext(ctx, "DELETE FROM drama_stage_items WHERE project_id=? AND id=?", pid, id)
		if e != nil {
			return studioError(e)
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return studioError(sql.ErrNoRows)
		}
		return nil
	})
}
