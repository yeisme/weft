package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"
	"unicode"

	"github.com/yeisme/weft/internal/domain"
)

func slugifySafe(raw, fallback string) string {
	s := strings.ToLower(strings.TrimSpace(raw))
	var b strings.Builder
	prevDash := false
	for _, r := range s {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') {
			b.WriteRune(r)
			prevDash = false
		} else if unicode.IsLetter(r) || unicode.IsDigit(r) {
			b.WriteRune(r)
			prevDash = false
		} else if !prevDash && b.Len() > 0 {
			b.WriteByte('-')
			prevDash = true
		}
		if b.Len() >= 48 {
			break
		}
	}
	out := strings.Trim(b.String(), "-")
	if out == "" {
		return fallback
	}
	return out
}

func marshalJSONString(v any, fallback string) string {
	if v == nil {
		return fallback
	}
	b, err := json.Marshal(v)
	if err != nil || len(b) == 0 || string(b) == "null" {
		return fallback
	}
	return string(b)
}

// --- Design Systems ---

func (s *Store) ListDesignSystems(ctx context.Context) ([]domain.DesignSystem, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, slug, name, category, summary, source_kind, source_ref_json,
		       design_md, tokens_css, tokens_json, is_default, revision, created_at, updated_at
		FROM design_systems
		ORDER BY is_default DESC, updated_at DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]domain.DesignSystem, 0)
	for rows.Next() {
		ds, err := scanDesignSystem(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, ds)
	}
	return out, rows.Err()
}

func (s *Store) GetDesignSystem(ctx context.Context, idOrSlug string) (domain.DesignSystem, error) {
	key := strings.TrimSpace(idOrSlug)
	if key == "" {
		return domain.DesignSystem{}, domain.NewError(domain.ErrInvalidArgument, "design system id is required")
	}
	row := s.db.QueryRowContext(ctx, `
		SELECT id, slug, name, category, summary, source_kind, source_ref_json,
		       design_md, tokens_css, tokens_json, is_default, revision, created_at, updated_at
		FROM design_systems WHERE id = ? OR slug = ? LIMIT 1`, key, key)
	ds, err := scanDesignSystem(row)
	if errors.Is(err, sql.ErrNoRows) {
		return domain.DesignSystem{}, domain.NewError(domain.ErrNotFound, "design system not found")
	}
	return ds, err
}

func (s *Store) CreateDesignSystem(ctx context.Context, ds domain.DesignSystem) (domain.DesignSystem, error) {
	if strings.TrimSpace(ds.Name) == "" {
		return domain.DesignSystem{}, domain.NewError(domain.ErrInvalidArgument, "design system name is required")
	}
	if ds.ID == "" {
		ds.ID = "ds_" + NewULID()
	}
	if ds.Slug == "" {
		ds.Slug = slugifySafe(ds.Name, "design") + "-" + strings.ToLower(ds.ID[len(ds.ID)-6:])
	}
	if ds.Category == "" {
		ds.Category = "general"
	}
	if !ds.SourceKind.Valid() {
		ds.SourceKind = domain.DesignSourceManual
	}
	now := time.Now().UTC()
	ds.Revision = 1
	ds.CreatedAt = now
	ds.UpdatedAt = now
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		if ds.IsDefault {
			if _, err := conn.ExecContext(ctx, `UPDATE design_systems SET is_default = 0`); err != nil {
				return err
			}
		}
		isDef := 0
		if ds.IsDefault {
			isDef = 1
		}
		_, err := conn.ExecContext(ctx, `
			INSERT INTO design_systems(
				id, slug, name, category, summary, source_kind, source_ref_json,
				design_md, tokens_css, tokens_json, is_default, revision, created_at, updated_at
			) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
			ds.ID, ds.Slug, ds.Name, ds.Category, ds.Summary, string(ds.SourceKind),
			marshalJSONString(ds.SourceRef, "{}"), ds.DesignMD, ds.TokensCSS,
			marshalJSONString(ds.Tokens, "{}"), isDef, ds.Revision,
			formatTime(ds.CreatedAt), formatTime(ds.UpdatedAt),
		)
		return err
	})
	if err != nil {
		return domain.DesignSystem{}, err
	}
	return ds, nil
}

type DesignSystemPatch struct {
	Name      *string
	Category  *string
	Summary   *string
	DesignMD  *string
	TokensCSS *string
	Tokens    *domain.DesignTokens
	IsDefault *bool
}

func (s *Store) UpdateDesignSystem(ctx context.Context, id string, patch DesignSystemPatch) (domain.DesignSystem, error) {
	cur, err := s.GetDesignSystem(ctx, id)
	if err != nil {
		return domain.DesignSystem{}, err
	}
	if patch.Name != nil && strings.TrimSpace(*patch.Name) != "" {
		cur.Name = strings.TrimSpace(*patch.Name)
	}
	if patch.Category != nil {
		cur.Category = strings.TrimSpace(*patch.Category)
	}
	if patch.Summary != nil {
		cur.Summary = *patch.Summary
	}
	if patch.DesignMD != nil {
		cur.DesignMD = *patch.DesignMD
	}
	if patch.TokensCSS != nil {
		cur.TokensCSS = *patch.TokensCSS
	}
	if patch.Tokens != nil {
		cur.Tokens = *patch.Tokens
	}
	if patch.IsDefault != nil {
		cur.IsDefault = *patch.IsDefault
	}
	cur.Revision++
	cur.UpdatedAt = time.Now().UTC()
	err = s.withWriteTx(ctx, func(conn *sql.Conn) error {
		if cur.IsDefault {
			if _, err := conn.ExecContext(ctx, `UPDATE design_systems SET is_default = 0 WHERE id != ?`, cur.ID); err != nil {
				return err
			}
		}
		isDef := 0
		if cur.IsDefault {
			isDef = 1
		}
		_, err := conn.ExecContext(ctx, `
			UPDATE design_systems SET
				name=?, category=?, summary=?, design_md=?, tokens_css=?, tokens_json=?,
				is_default=?, revision=?, updated_at=?
			WHERE id=?`,
			cur.Name, cur.Category, cur.Summary, cur.DesignMD, cur.TokensCSS,
			marshalJSONString(cur.Tokens, "{}"), isDef, cur.Revision, formatTime(cur.UpdatedAt), cur.ID,
		)
		return err
	})
	return cur, err
}

func (s *Store) DeleteDesignSystem(ctx context.Context, id string) error {
	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		res, err := conn.ExecContext(ctx, `DELETE FROM design_systems WHERE id = ? OR slug = ?`, id, id)
		if err != nil {
			return err
		}
		if aff, _ := res.RowsAffected(); aff == 0 {
			return domain.NewError(domain.ErrNotFound, "design system not found")
		}
		return nil
	})
}

func scanDesignSystem(row rowScanner) (domain.DesignSystem, error) {
	var ds domain.DesignSystem
	var srcKind, srcRefJSON, tokensJSON, createdAt, updatedAt string
	var isDef int
	if err := row.Scan(
		&ds.ID, &ds.Slug, &ds.Name, &ds.Category, &ds.Summary, &srcKind, &srcRefJSON,
		&ds.DesignMD, &ds.TokensCSS, &tokensJSON, &isDef, &ds.Revision, &createdAt, &updatedAt,
	); err != nil {
		return domain.DesignSystem{}, err
	}
	ds.SourceKind = domain.DesignSystemSource(srcKind)
	ds.IsDefault = isDef != 0
	_ = json.Unmarshal([]byte(srcRefJSON), &ds.SourceRef)
	_ = json.Unmarshal([]byte(tokensJSON), &ds.Tokens)
	if ds.Tokens.Colors == nil {
		ds.Tokens.Colors = map[string]string{}
	}
	if ds.Tokens.Typography == nil {
		ds.Tokens.Typography = map[string]string{}
	}
	if ds.Tokens.Shape == nil {
		ds.Tokens.Shape = map[string]string{}
	}
	if ds.Tokens.Spacing == nil {
		ds.Tokens.Spacing = map[string]string{}
	}
	ds.CreatedAt = parseTime(createdAt)
	ds.UpdatedAt = parseTime(updatedAt)
	return ds, nil
}

// --- Prototypes & Screens ---

type PrototypeFilter struct {
	ArtifactKind string
	ProjectID    string
	TopicID      string
	Tag          string
	Query        string
}

func (s *Store) ListPrototypes(ctx context.Context, filter PrototypeFilter) ([]domain.Prototype, error) {
	var where []string
	var args []any
	where = append(where, "deleted_at IS NULL")
	if k := strings.TrimSpace(filter.ArtifactKind); k != "" {
		where = append(where, "artifact_kind = ?")
		args = append(args, k)
	}
	if pid := strings.TrimSpace(filter.ProjectID); pid != "" {
		where = append(where, "project_id = ?")
		args = append(args, pid)
	}
	if tid := strings.TrimSpace(filter.TopicID); tid != "" {
		where = append(where, "topic_id = ?")
		args = append(args, tid)
	}
	q := `SELECT id, slug, title, summary, artifact_kind, device_type,
	             COALESCE(design_system_id,''), COALESCE(project_id,''), COALESCE(topic_id,''),
	             canvas_board_id, entry_screen_id, linked_asset_ids_json, linked_pattern_ids_json,
	             flow_json, tweaks_state_json, agent_id, tags_json, active_revision, created_at, updated_at
	      FROM prototypes WHERE ` + strings.Join(where, " AND ") + ` ORDER BY updated_at DESC`
	rows, err := s.db.QueryContext(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	needle := strings.ToLower(strings.TrimSpace(filter.Query))
	tagNeedle := strings.ToLower(strings.TrimSpace(filter.Tag))
	out := make([]domain.Prototype, 0)
	for rows.Next() {
		p, err := scanPrototype(rows)
		if err != nil {
			return nil, err
		}
		if needle != "" && !strings.Contains(strings.ToLower(p.Title+" "+p.Summary+" "+strings.Join(p.Tags, " ")), needle) {
			continue
		}
		if tagNeedle != "" && !containsNormalizedTag(p.Tags, tagNeedle) {
			continue
		}
		out = append(out, p)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	// Read only the matches, keeping each query below SQLite's variable limit.
	for batch := range slices.Chunk(out, 400) {
		if err := s.loadPrototypeScreens(ctx, batch); err != nil {
			return nil, fmt.Errorf("list prototype screens: %w", err)
		}
	}
	return out, nil
}

func (s *Store) GetPrototype(ctx context.Context, idOrSlug string) (domain.Prototype, error) {
	key := strings.TrimSpace(idOrSlug)
	if key == "" {
		return domain.Prototype{}, domain.NewError(domain.ErrInvalidArgument, "prototype id is required")
	}
	row := s.db.QueryRowContext(ctx, `
		SELECT id, slug, title, summary, artifact_kind, device_type,
		       COALESCE(design_system_id,''), COALESCE(project_id,''), COALESCE(topic_id,''),
		       canvas_board_id, entry_screen_id, linked_asset_ids_json, linked_pattern_ids_json,
		       flow_json, tweaks_state_json, agent_id, tags_json, active_revision, created_at, updated_at
		FROM prototypes WHERE (id = ? OR slug = ?) AND deleted_at IS NULL LIMIT 1`, key, key)
	p, err := scanPrototype(row)
	if errors.Is(err, sql.ErrNoRows) {
		return domain.Prototype{}, domain.NewError(domain.ErrNotFound, "prototype not found")
	}
	if err != nil {
		return domain.Prototype{}, err
	}
	screens, err := s.ListPrototypeScreens(ctx, p.ID)
	if err != nil {
		return domain.Prototype{}, err
	}
	p.Screens = screens
	return p, nil
}

func (s *Store) CreatePrototype(ctx context.Context, p domain.Prototype) (domain.Prototype, error) {
	if strings.TrimSpace(p.Title) == "" {
		return domain.Prototype{}, domain.NewError(domain.ErrInvalidArgument, "prototype title is required")
	}
	if p.ID == "" {
		p.ID = "prt_" + NewULID()
	}
	if p.Slug == "" {
		p.Slug = slugifySafe(p.Title, "proto") + "-" + strings.ToLower(p.ID[len(p.ID)-6:])
	}
	if !p.ArtifactKind.Valid() {
		p.ArtifactKind = domain.ArtifactPrototype
	}
	if !p.DeviceType.Valid() {
		p.DeviceType = domain.DeviceDesktop
	}
	if p.AgentID == "" {
		p.AgentID = "weft-byok"
	}
	if p.LinkedAssetIDs == nil {
		p.LinkedAssetIDs = []string{}
	}
	if p.LinkedPatternIDs == nil {
		p.LinkedPatternIDs = []string{}
	}
	if p.Flow == nil {
		p.Flow = []domain.PrototypeFlowEdge{}
	}
	if p.TweaksState == nil {
		p.TweaksState = map[string]any{}
	}
	if p.Tags == nil {
		p.Tags = []string{}
	}
	now := time.Now().UTC()
	p.ActiveRevision = 1
	p.CreatedAt = now
	p.UpdatedAt = now
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		_, err := conn.ExecContext(ctx, `
			INSERT INTO prototypes(
				id, slug, title, summary, artifact_kind, device_type,
				design_system_id, project_id, topic_id, canvas_board_id, entry_screen_id,
				linked_asset_ids_json, linked_pattern_ids_json, flow_json, tweaks_state_json,
				agent_id, tags_json, active_revision, created_at, updated_at
			) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
			p.ID, p.Slug, p.Title, p.Summary, string(p.ArtifactKind), string(p.DeviceType),
			nullIfEmpty(p.DesignSystemID), nullIfEmpty(p.ProjectID), nullIfEmpty(p.TopicID),
			p.CanvasBoardID, p.EntryScreenID,
			marshalJSONString(p.LinkedAssetIDs, "[]"), marshalJSONString(p.LinkedPatternIDs, "[]"),
			marshalJSONString(p.Flow, "[]"), marshalJSONString(p.TweaksState, "{}"),
			p.AgentID, marshalJSONString(p.Tags, "[]"), p.ActiveRevision,
			formatTime(p.CreatedAt), formatTime(p.UpdatedAt),
		)
		return err
	})
	if err != nil {
		return domain.Prototype{}, err
	}
	return p, nil
}

type PrototypePatch struct {
	Title            *string
	Summary          *string
	ArtifactKind     *domain.ArtifactKind
	DeviceType       *domain.DeviceType
	DesignSystemID   *string
	EntryScreenID    *string
	CanvasBoardID    *string
	LinkedAssetIDs   *[]string
	LinkedPatternIDs *[]string
	Flow             *[]domain.PrototypeFlowEdge
	TweaksState      map[string]any
	Tags             *[]string
}

func (s *Store) UpdatePrototype(ctx context.Context, id string, patch PrototypePatch) (domain.Prototype, error) {
	cur, err := s.GetPrototype(ctx, id)
	if err != nil {
		return domain.Prototype{}, err
	}
	if patch.Title != nil && strings.TrimSpace(*patch.Title) != "" {
		cur.Title = strings.TrimSpace(*patch.Title)
	}
	if patch.Summary != nil {
		cur.Summary = *patch.Summary
	}
	if patch.ArtifactKind != nil && patch.ArtifactKind.Valid() {
		cur.ArtifactKind = *patch.ArtifactKind
	}
	if patch.DeviceType != nil && patch.DeviceType.Valid() {
		cur.DeviceType = *patch.DeviceType
	}
	if patch.DesignSystemID != nil {
		cur.DesignSystemID = strings.TrimSpace(*patch.DesignSystemID)
	}
	if patch.EntryScreenID != nil {
		cur.EntryScreenID = strings.TrimSpace(*patch.EntryScreenID)
	}
	if patch.CanvasBoardID != nil {
		cur.CanvasBoardID = strings.TrimSpace(*patch.CanvasBoardID)
	}
	if patch.LinkedAssetIDs != nil {
		cur.LinkedAssetIDs = *patch.LinkedAssetIDs
	}
	if patch.LinkedPatternIDs != nil {
		cur.LinkedPatternIDs = *patch.LinkedPatternIDs
	}
	if patch.Flow != nil {
		cur.Flow = *patch.Flow
	}
	if patch.TweaksState != nil {
		if cur.TweaksState == nil {
			cur.TweaksState = map[string]any{}
		}
		for k, v := range patch.TweaksState {
			cur.TweaksState[k] = v
		}
	}
	if patch.Tags != nil {
		cur.Tags = *patch.Tags
	}
	cur.ActiveRevision++
	cur.UpdatedAt = time.Now().UTC()
	err = s.withWriteTx(ctx, func(conn *sql.Conn) error {
		_, err := conn.ExecContext(ctx, `
			UPDATE prototypes SET
				title=?, summary=?, artifact_kind=?, device_type=?, design_system_id=?,
				entry_screen_id=?, canvas_board_id=?, linked_asset_ids_json=?,
				linked_pattern_ids_json=?, flow_json=?, tweaks_state_json=?, tags_json=?,
				active_revision=?, updated_at=?
			WHERE id=?`,
			cur.Title, cur.Summary, string(cur.ArtifactKind), string(cur.DeviceType),
			nullIfEmpty(cur.DesignSystemID), cur.EntryScreenID, cur.CanvasBoardID,
			marshalJSONString(cur.LinkedAssetIDs, "[]"), marshalJSONString(cur.LinkedPatternIDs, "[]"),
			marshalJSONString(cur.Flow, "[]"), marshalJSONString(cur.TweaksState, "{}"),
			marshalJSONString(cur.Tags, "[]"), cur.ActiveRevision, formatTime(cur.UpdatedAt), cur.ID,
		)
		return err
	})
	return cur, err
}

func (s *Store) DeletePrototype(ctx context.Context, id string) error {
	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		now := formatTime(time.Now().UTC())
		res, err := conn.ExecContext(ctx, `UPDATE prototypes SET deleted_at=?, updated_at=? WHERE (id=? OR slug=?) AND deleted_at IS NULL`, now, now, id, id)
		if err != nil {
			return err
		}
		if aff, _ := res.RowsAffected(); aff == 0 {
			return domain.NewError(domain.ErrNotFound, "prototype not found")
		}
		return nil
	})
}

func scanPrototype(row rowScanner) (domain.Prototype, error) {
	var p domain.Prototype
	var kind, dev, assetsJSON, patternsJSON, flowJSON, tweaksJSON, tagsJSON, createdAt, updatedAt string
	if err := row.Scan(
		&p.ID, &p.Slug, &p.Title, &p.Summary, &kind, &dev,
		&p.DesignSystemID, &p.ProjectID, &p.TopicID, &p.CanvasBoardID, &p.EntryScreenID,
		&assetsJSON, &patternsJSON, &flowJSON, &tweaksJSON, &p.AgentID, &tagsJSON,
		&p.ActiveRevision, &createdAt, &updatedAt,
	); err != nil {
		return domain.Prototype{}, err
	}
	p.ArtifactKind = domain.ArtifactKind(kind)
	p.DeviceType = domain.DeviceType(dev)
	_ = json.Unmarshal([]byte(assetsJSON), &p.LinkedAssetIDs)
	_ = json.Unmarshal([]byte(patternsJSON), &p.LinkedPatternIDs)
	_ = json.Unmarshal([]byte(flowJSON), &p.Flow)
	_ = json.Unmarshal([]byte(tweaksJSON), &p.TweaksState)
	_ = json.Unmarshal([]byte(tagsJSON), &p.Tags)
	if p.LinkedAssetIDs == nil {
		p.LinkedAssetIDs = []string{}
	}
	if p.LinkedPatternIDs == nil {
		p.LinkedPatternIDs = []string{}
	}
	if p.Flow == nil {
		p.Flow = []domain.PrototypeFlowEdge{}
	}
	if p.TweaksState == nil {
		p.TweaksState = map[string]any{}
	}
	if p.Tags == nil {
		p.Tags = []string{}
	}
	p.CreatedAt = parseTime(createdAt)
	p.UpdatedAt = parseTime(updatedAt)
	return p, nil
}

// --- Prototype Screens, Revisions & Annotations ---

const selectPrototypeScreens = `SELECT id, prototype_id, parent_screen_id, variant_kind, title, slug, device_type,
	position, x, y, w, h, html_blob_sha256, tweaks_schema_json, states_json,
	critique_json, revision, created_at, updated_at
	FROM prototype_screens`

// Attach screens without changing the prototype order or turning an empty list into null.
func (s *Store) loadPrototypeScreens(ctx context.Context, batch []domain.Prototype) error {
	parents := make(map[string]*domain.Prototype, len(batch))
	ids := make([]any, len(batch))
	for i := range batch {
		p := &batch[i]
		p.Screens = []domain.PrototypeScreen{}
		parents[p.ID] = p
		ids[i] = p.ID
	}
	rows, err := s.db.QueryContext(ctx, selectPrototypeScreens+` WHERE prototype_id IN (`+placeholders(len(ids))+`)
		ORDER BY prototype_id, position, created_at`, ids...)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		screen, err := scanPrototypeScreen(rows)
		if err != nil {
			return err
		}
		p := parents[screen.PrototypeID]
		p.Screens = append(p.Screens, screen)
	}
	return rows.Err()
}

func (s *Store) ListPrototypeScreens(ctx context.Context, prototypeID string) ([]domain.PrototypeScreen, error) {
	rows, err := s.db.QueryContext(ctx, selectPrototypeScreens+` WHERE prototype_id = ? ORDER BY position ASC, created_at ASC`, prototypeID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]domain.PrototypeScreen, 0)
	for rows.Next() {
		sc, err := scanPrototypeScreen(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, sc)
	}
	return out, rows.Err()
}

func (s *Store) GetPrototypeScreen(ctx context.Context, screenID string) (domain.PrototypeScreen, error) {
	row := s.db.QueryRowContext(ctx, selectPrototypeScreens+` WHERE id = ? LIMIT 1`, strings.TrimSpace(screenID))
	sc, err := scanPrototypeScreen(row)
	if errors.Is(err, sql.ErrNoRows) {
		return domain.PrototypeScreen{}, domain.NewError(domain.ErrNotFound, "prototype screen not found")
	}
	return sc, err
}

func (s *Store) CreatePrototypeScreen(ctx context.Context, sc domain.PrototypeScreen) (domain.PrototypeScreen, error) {
	if strings.TrimSpace(sc.PrototypeID) == "" || strings.TrimSpace(sc.Title) == "" {
		return domain.PrototypeScreen{}, domain.NewError(domain.ErrInvalidArgument, "prototype_id and screen title are required")
	}
	if sc.ID == "" {
		sc.ID = "scr_" + NewULID()
	}
	if sc.Slug == "" {
		sc.Slug = slugifySafe(sc.Title, "screen") + "-" + strings.ToLower(sc.ID[len(sc.ID)-4:])
	}
	if !sc.DeviceType.Valid() {
		sc.DeviceType = domain.DeviceDesktop
	}
	if !sc.VariantKind.Valid() {
		sc.VariantKind = domain.VariantNone
	}
	if sc.W <= 0 {
		sc.W = 390
	}
	if sc.H <= 0 {
		sc.H = 844
	}
	if sc.TweaksSchema == nil {
		sc.TweaksSchema = []domain.TweakField{}
	}
	if len(sc.States) == 0 {
		sc.States = []string{"default"}
	}
	now := time.Now().UTC()
	sc.Revision = 1
	sc.CreatedAt = now
	sc.UpdatedAt = now
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		_, err := conn.ExecContext(ctx, `
			INSERT INTO prototype_screens(
				id, prototype_id, parent_screen_id, variant_kind, title, slug, device_type,
				position, x, y, w, h, html_blob_sha256, tweaks_schema_json, states_json,
				critique_json, revision, created_at, updated_at
			) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
			sc.ID, sc.PrototypeID, sc.ParentScreenID, string(sc.VariantKind), sc.Title, sc.Slug,
			string(sc.DeviceType), sc.Position, sc.X, sc.Y, sc.W, sc.H, sc.HTMLBlobSHA256,
			marshalJSONString(sc.TweaksSchema, "[]"), marshalJSONString(sc.States, `["default"]`),
			marshalJSONString(sc.Critique, "{}"), sc.Revision, formatTime(sc.CreatedAt), formatTime(sc.UpdatedAt),
		)
		if err != nil {
			return err
		}
		_, _ = conn.ExecContext(ctx, `UPDATE prototypes SET entry_screen_id = CASE WHEN entry_screen_id = '' THEN ? ELSE entry_screen_id END, updated_at = ? WHERE id = ?`, sc.ID, formatTime(now), sc.PrototypeID)
		return nil
	})
	return sc, err
}

type PrototypeScreenPatch struct {
	Title          *string
	DeviceType     *domain.DeviceType
	Position       *float64
	X, Y, W, H     *float64
	HTMLBlobSHA256 *string
	TweaksSchema   *[]domain.TweakField
	States         *[]string
	Critique       *domain.CritiqueReport
	ParentScreenID *string
	VariantKind    *domain.VariantKind
}

func (s *Store) UpdatePrototypeScreen(ctx context.Context, screenID string, patch PrototypeScreenPatch) (domain.PrototypeScreen, error) {
	cur, err := s.GetPrototypeScreen(ctx, screenID)
	if err != nil {
		return domain.PrototypeScreen{}, err
	}
	if patch.Title != nil && strings.TrimSpace(*patch.Title) != "" {
		cur.Title = strings.TrimSpace(*patch.Title)
	}
	if patch.DeviceType != nil && patch.DeviceType.Valid() {
		cur.DeviceType = *patch.DeviceType
	}
	if patch.Position != nil {
		cur.Position = *patch.Position
	}
	if patch.X != nil {
		cur.X = *patch.X
	}
	if patch.Y != nil {
		cur.Y = *patch.Y
	}
	if patch.W != nil {
		cur.W = *patch.W
	}
	if patch.H != nil {
		cur.H = *patch.H
	}
	if patch.HTMLBlobSHA256 != nil {
		cur.HTMLBlobSHA256 = *patch.HTMLBlobSHA256
	}
	if patch.TweaksSchema != nil {
		cur.TweaksSchema = *patch.TweaksSchema
	}
	if patch.States != nil {
		cur.States = *patch.States
	}
	if patch.Critique != nil {
		cur.Critique = patch.Critique
	}
	if patch.ParentScreenID != nil {
		cur.ParentScreenID = *patch.ParentScreenID
	}
	if patch.VariantKind != nil && patch.VariantKind.Valid() {
		cur.VariantKind = *patch.VariantKind
	}
	critiqueOnly := patch.Critique != nil &&
		patch.Title == nil && patch.DeviceType == nil && patch.Position == nil &&
		patch.X == nil && patch.Y == nil && patch.W == nil && patch.H == nil &&
		patch.HTMLBlobSHA256 == nil && patch.TweaksSchema == nil && patch.States == nil &&
		patch.ParentScreenID == nil && patch.VariantKind == nil
	if !critiqueOnly {
		cur.Revision++
	}
	cur.UpdatedAt = time.Now().UTC()
	err = s.withWriteTx(ctx, func(conn *sql.Conn) error {
		_, err := conn.ExecContext(ctx, `
			UPDATE prototype_screens SET
				parent_screen_id=?, variant_kind=?, title=?, device_type=?, position=?,
				x=?, y=?, w=?, h=?, html_blob_sha256=?, tweaks_schema_json=?,
				states_json=?, critique_json=?, revision=?, updated_at=?
			WHERE id=?`,
			cur.ParentScreenID, string(cur.VariantKind), cur.Title, string(cur.DeviceType),
			cur.Position, cur.X, cur.Y, cur.W, cur.H, cur.HTMLBlobSHA256,
			marshalJSONString(cur.TweaksSchema, "[]"), marshalJSONString(cur.States, `["default"]`),
			marshalJSONString(cur.Critique, "{}"), cur.Revision, formatTime(cur.UpdatedAt), cur.ID,
		)
		if err != nil {
			return err
		}
		_, _ = conn.ExecContext(ctx, `UPDATE prototypes SET updated_at=? WHERE id=?`, formatTime(cur.UpdatedAt), cur.PrototypeID)
		return nil
	})
	return cur, err
}

func (s *Store) DeletePrototypeScreen(ctx context.Context, screenID string) error {
	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		res, err := conn.ExecContext(ctx, `DELETE FROM prototype_screens WHERE id = ?`, screenID)
		if err != nil {
			return err
		}
		if aff, _ := res.RowsAffected(); aff == 0 {
			return domain.NewError(domain.ErrNotFound, "prototype screen not found")
		}
		return nil
	})
}

func scanPrototypeScreen(row rowScanner) (domain.PrototypeScreen, error) {
	var sc domain.PrototypeScreen
	var vKind, dev, tweaksJSON, statesJSON, critiqueJSON, createdAt, updatedAt string
	if err := row.Scan(
		&sc.ID, &sc.PrototypeID, &sc.ParentScreenID, &vKind, &sc.Title, &sc.Slug, &dev,
		&sc.Position, &sc.X, &sc.Y, &sc.W, &sc.H, &sc.HTMLBlobSHA256, &tweaksJSON,
		&statesJSON, &critiqueJSON, &sc.Revision, &createdAt, &updatedAt,
	); err != nil {
		return domain.PrototypeScreen{}, err
	}
	sc.VariantKind = domain.VariantKind(vKind)
	sc.DeviceType = domain.DeviceType(dev)
	_ = json.Unmarshal([]byte(tweaksJSON), &sc.TweaksSchema)
	_ = json.Unmarshal([]byte(statesJSON), &sc.States)
	if sc.TweaksSchema == nil {
		sc.TweaksSchema = []domain.TweakField{}
	}
	if len(sc.States) == 0 {
		sc.States = []string{"default"}
	}
	if strings.TrimSpace(critiqueJSON) != "" && strings.TrimSpace(critiqueJSON) != "{}" {
		var rep domain.CritiqueReport
		if json.Unmarshal([]byte(critiqueJSON), &rep) == nil && rep.Mode != "" {
			sc.Critique = &rep
		}
	}
	sc.CreatedAt = parseTime(createdAt)
	sc.UpdatedAt = parseTime(updatedAt)
	return sc, nil
}

func (s *Store) CreatePrototypeRevision(ctx context.Context, rev domain.PrototypeRevision) (domain.PrototypeRevision, error) {
	if rev.ID == "" {
		rev.ID = "prv_" + NewULID()
	}
	if rev.CreatedAt.IsZero() {
		rev.CreatedAt = time.Now().UTC()
	}
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		if rev.RevisionNo <= 0 {
			var maxNo int64
			_ = conn.QueryRowContext(ctx, `SELECT COALESCE(MAX(revision_no), 0) FROM prototype_revisions WHERE screen_id=?`, rev.ScreenID).Scan(&maxNo)
			rev.RevisionNo = maxNo + 1
		}
		_, err := conn.ExecContext(ctx, `
			INSERT INTO prototype_revisions(
				id, prototype_id, screen_id, revision_no, html_blob_sha256, prompt, agent_slug, diff_summary, created_at
			) VALUES(?,?,?,?,?,?,?,?,?)`,
			rev.ID, rev.PrototypeID, rev.ScreenID, rev.RevisionNo, rev.HTMLBlobSHA256,
			rev.Prompt, rev.AgentSlug, rev.DiffSummary, formatTime(rev.CreatedAt),
		)
		return err
	})
	return rev, err
}

func (s *Store) ListPrototypeRevisions(ctx context.Context, screenID string, limit int) ([]domain.PrototypeRevision, error) {
	if limit <= 0 || limit > 100 {
		limit = 30
	}
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, prototype_id, screen_id, revision_no, html_blob_sha256, prompt, agent_slug, diff_summary, created_at
		FROM prototype_revisions WHERE screen_id = ? ORDER BY revision_no DESC LIMIT ?`, screenID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]domain.PrototypeRevision, 0)
	for rows.Next() {
		var r domain.PrototypeRevision
		var createdAt string
		if err := rows.Scan(&r.ID, &r.PrototypeID, &r.ScreenID, &r.RevisionNo, &r.HTMLBlobSHA256, &r.Prompt, &r.AgentSlug, &r.DiffSummary, &createdAt); err != nil {
			return nil, err
		}
		r.CreatedAt = parseTime(createdAt)
		out = append(out, r)
	}
	return out, rows.Err()
}

func (s *Store) ListPrototypeAnnotations(ctx context.Context, prototypeID, screenID string) ([]domain.PrototypeAnnotation, error) {
	q := `SELECT id, prototype_id, screen_id, selector, element_label, x_pct, y_pct, author, body, status, resolved_revision_id, created_at, updated_at
	      FROM prototype_annotations WHERE prototype_id = ?`
	args := []any{prototypeID}
	if strings.TrimSpace(screenID) != "" {
		q += ` AND screen_id = ?`
		args = append(args, screenID)
	}
	q += ` ORDER BY created_at ASC`
	rows, err := s.db.QueryContext(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]domain.PrototypeAnnotation, 0)
	for rows.Next() {
		var a domain.PrototypeAnnotation
		var st, createdAt, updatedAt string
		if err := rows.Scan(&a.ID, &a.PrototypeID, &a.ScreenID, &a.Selector, &a.ElementLabel, &a.XPct, &a.YPct, &a.Author, &a.Body, &st, &a.ResolvedRevisionID, &createdAt, &updatedAt); err != nil {
			return nil, err
		}
		a.Status = domain.AnnotationStatus(st)
		a.CreatedAt = parseTime(createdAt)
		a.UpdatedAt = parseTime(updatedAt)
		out = append(out, a)
	}
	return out, rows.Err()
}

func (s *Store) CreatePrototypeAnnotation(ctx context.Context, a domain.PrototypeAnnotation) (domain.PrototypeAnnotation, error) {
	if strings.TrimSpace(a.Body) == "" || strings.TrimSpace(a.ScreenID) == "" || strings.TrimSpace(a.PrototypeID) == "" {
		return domain.PrototypeAnnotation{}, domain.NewError(domain.ErrInvalidArgument, "prototype_id, screen_id and annotation body are required")
	}
	if a.ID == "" {
		a.ID = "ann_" + NewULID()
	}
	if a.Author == "" {
		a.Author = "creator"
	}
	if !a.Status.Valid() {
		a.Status = domain.AnnotationQueued
	}
	now := time.Now().UTC()
	a.CreatedAt = now
	a.UpdatedAt = now
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		_, err := conn.ExecContext(ctx, `
			INSERT INTO prototype_annotations(
				id, prototype_id, screen_id, selector, element_label, x_pct, y_pct,
				author, body, status, resolved_revision_id, created_at, updated_at
			) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
			a.ID, a.PrototypeID, a.ScreenID, a.Selector, a.ElementLabel, a.XPct, a.YPct,
			a.Author, a.Body, string(a.Status), a.ResolvedRevisionID,
			formatTime(a.CreatedAt), formatTime(a.UpdatedAt),
		)
		return err
	})
	return a, err
}

func (s *Store) UpdatePrototypeAnnotation(ctx context.Context, id string, body *string, status *domain.AnnotationStatus, resolvedRevID string) (domain.PrototypeAnnotation, error) {
	var cur domain.PrototypeAnnotation
	var st, createdAt, updatedAt string
	err := s.db.QueryRowContext(ctx, `
		SELECT id, prototype_id, screen_id, selector, element_label, x_pct, y_pct, author, body, status, resolved_revision_id, created_at, updated_at
		FROM prototype_annotations WHERE id = ?`, id).Scan(
		&cur.ID, &cur.PrototypeID, &cur.ScreenID, &cur.Selector, &cur.ElementLabel, &cur.XPct, &cur.YPct,
		&cur.Author, &cur.Body, &st, &cur.ResolvedRevisionID, &createdAt, &updatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return domain.PrototypeAnnotation{}, domain.NewError(domain.ErrNotFound, "annotation not found")
	}
	if err != nil {
		return domain.PrototypeAnnotation{}, err
	}
	cur.Status = domain.AnnotationStatus(st)
	cur.CreatedAt = parseTime(createdAt)
	if body != nil && strings.TrimSpace(*body) != "" {
		cur.Body = strings.TrimSpace(*body)
	}
	if status != nil && status.Valid() {
		cur.Status = *status
	}
	if resolvedRevID != "" {
		cur.ResolvedRevisionID = resolvedRevID
	}
	cur.UpdatedAt = time.Now().UTC()
	err = s.withWriteTx(ctx, func(conn *sql.Conn) error {
		_, err := conn.ExecContext(ctx, `
			UPDATE prototype_annotations SET body=?, status=?, resolved_revision_id=?, updated_at=? WHERE id=?`,
			cur.Body, string(cur.Status), cur.ResolvedRevisionID, formatTime(cur.UpdatedAt), cur.ID)
		return err
	})
	return cur, err
}

func (s *Store) ResolveQueuedAnnotations(ctx context.Context, screenID, revisionID string) (int64, error) {
	var aff int64
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		res, err := conn.ExecContext(ctx, `
			UPDATE prototype_annotations SET status='resolved', resolved_revision_id=?, updated_at=?
			WHERE screen_id=? AND status='queued'`, revisionID, formatTime(time.Now().UTC()), screenID)
		if err != nil {
			return err
		}
		aff, _ = res.RowsAffected()
		return nil
	})
	return aff, err
}

func (s *Store) DeletePrototypeAnnotation(ctx context.Context, id string) error {
	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		res, err := conn.ExecContext(ctx, `DELETE FROM prototype_annotations WHERE id=?`, id)
		if err != nil {
			return err
		}
		if aff, _ := res.RowsAffected(); aff == 0 {
			return domain.NewError(domain.ErrNotFound, fmt.Sprintf("annotation %q not found", id))
		}
		return nil
	})
}

func containsNormalizedTag(tags []string, needle string) bool {
	n := strings.ToLower(strings.TrimPrefix(strings.TrimSpace(needle), "#"))
	for _, t := range tags {
		cand := strings.ToLower(strings.TrimPrefix(strings.TrimSpace(t), "#"))
		if cand == n || strings.HasPrefix(cand, n+":") {
			return true
		}
	}
	return false
}
