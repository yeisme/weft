package store

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
)

// DefaultBindingRules returns modular-visual-assets-v2 compliant default
// inherit_json and forbid_json arrays for a reference binding role.
// Anything undeclared is forbidden by contract.
func DefaultBindingRules(bindingRole string) (inheritJSON json.RawMessage, forbidJSON json.RawMessage) {
	switch strings.TrimSpace(strings.ToLower(bindingRole)) {
	case "identity_source":
		return json.RawMessage(`["facial_structure","cranial_shape","skin_tone","eye_color"]`),
			json.RawMessage(`["expression","makeup","jewelry","wardrobe","background"]`)
	case "body_source":
		return json.RawMessage(`["body_proportions","figure_silhouette"]`), json.RawMessage(`["face","wardrobe","background"]`)
	case "wardrobe_source":
		return json.RawMessage(`["garment_silhouette","fabric_material","color_regions","layer_order"]`),
			json.RawMessage(`["face","hairline","expression","body_identity","background"]`)
	case "style_source":
		return json.RawMessage(`["lighting_logic","color_palette","material_finish","camera_language"]`),
			json.RawMessage(`["living_artist_imitation","protected_work_copy","identity","wardrobe"]`)
	case "surface_coat_source", "hair_source":
		return json.RawMessage(`["hair_silhouette","strand_material","scalp_fit_interface"]`),
			json.RawMessage(`["expression","jewelry","wardrobe","background"]`)
	case "environment_source", "scene_source":
		return json.RawMessage(`["architecture","terrain","lighting_direction","depth_occlusion"]`),
			json.RawMessage(`["characters","human_silhouettes","movable_props"]`)
	default:
		return json.RawMessage(`[]`), json.RawMessage(`["undeclared_attributes"]`)
	}
}

// CreateCollection creates a board or subject_kit collection.
func (s *Store) CreateCollection(ctx context.Context, col domain.Collection) (domain.Collection, error) {
	if !col.Kind.Valid() {
		return domain.Collection{}, domain.NewError(domain.ErrInvalidArgument, "collection kind must be 'board' or 'subject_kit'")
	}
	col.Name = strings.TrimSpace(col.Name)
	if col.Name == "" {
		return domain.Collection{}, domain.NewError(domain.ErrInvalidArgument, "collection name is required")
	}
	if len(bytes.TrimSpace(col.DefaultsJSON)) > 0 && !json.Valid(col.DefaultsJSON) {
		return domain.Collection{}, domain.NewError(domain.ErrInvalidArgument, "defaults_json must be valid JSON")
	}
	if col.ID == "" {
		col.ID = NewCollectionID()
	}
	now := time.Now().UTC()
	if col.CreatedAt.IsZero() {
		col.CreatedAt = now
	}
	if col.UpdatedAt.IsZero() {
		col.UpdatedAt = col.CreatedAt
	}
	col.Revision = 1

	var created domain.Collection
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		_, err := conn.ExecContext(ctx, `
			INSERT INTO collections(id, kind, name, defaults_json, revision, created_at, updated_at)
			VALUES (?, ?, ?, ?, 1, ?, ?)`,
			col.ID,
			string(col.Kind),
			col.Name,
			nullIfEmpty(string(bytes.TrimSpace(col.DefaultsJSON))),
			formatTime(col.CreatedAt),
			formatTime(col.UpdatedAt),
		)
		if err != nil {
			return domain.WrapError(domain.ErrInternal, "failed to create collection", err)
		}
		created, err = loadCollectionByID(ctx, conn, col.ID)
		return err
	})
	if err != nil {
		return domain.Collection{}, err
	}
	return created, nil
}

// checkCollectionRevision runs under the caller's BEGIN IMMEDIATE transaction.
func checkCollectionRevision(ctx context.Context, conn *sql.Conn, id string, expectedRev int64) error {
	var current int64
	err := conn.QueryRowContext(ctx, "SELECT revision FROM collections WHERE id = ?", id).Scan(&current)
	if errors.Is(err, sql.ErrNoRows) {
		return domain.NewError(domain.ErrNotFound, "collection not found")
	}
	if err != nil {
		return domain.WrapError(domain.ErrInternal, "failed to read collection revision", err)
	}
	if expectedRev != current {
		return domain.NewError(domain.ErrRevisionConflict, "collection revision conflict").WithDetails(map[string]any{"current_revision": current})
	}
	return nil
}

func (s *Store) UpdateCollection(ctx context.Context, id string, expectedRev int64, patch kernel.UpdateCollectionPatch) (domain.Collection, error) {
	var name *string
	if patch.Name != nil {
		trimmed := strings.TrimSpace(*patch.Name)
		if trimmed == "" {
			return domain.Collection{}, domain.NewError(domain.ErrInvalidArgument, "collection name is required")
		}
		name = &trimmed
	}
	if patch.Kind != nil && !patch.Kind.Valid() {
		return domain.Collection{}, domain.NewError(domain.ErrInvalidArgument, "invalid collection kind")
	}
	if patch.DefaultsJSON != nil && !json.Valid(patch.DefaultsJSON) {
		return domain.Collection{}, domain.NewError(domain.ErrInvalidArgument, "defaults_json must be valid JSON")
	}
	var updated domain.Collection
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		if err := checkCollectionRevision(ctx, conn, id, expectedRev); err != nil {
			return err
		}
		_, err := conn.ExecContext(ctx, `
			UPDATE collections SET name = COALESCE(?, name), kind = COALESCE(?, kind),
			 defaults_json = COALESCE(?, defaults_json), revision = revision + 1, updated_at = ?
			WHERE id = ?`,
			name, patch.Kind, nullIfEmpty(string(patch.DefaultsJSON)), formatTime(time.Now().UTC()), id)
		if err != nil {
			return domain.WrapError(domain.ErrInternal, "failed to update collection", err)
		}
		updated, err = loadCollectionByID(ctx, conn, id)
		return err
	})
	if err != nil {
		return domain.Collection{}, err
	}
	return updated, nil
}

func (s *Store) DeleteCollection(ctx context.Context, id string, expectedRev int64) error {
	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		if err := checkCollectionRevision(ctx, conn, id, expectedRev); err != nil {
			return err
		}
		// The collection_items foreign key cascades in this transaction.
		if _, err := conn.ExecContext(ctx, "DELETE FROM collections WHERE id = ?", id); err != nil {
			return domain.WrapError(domain.ErrInternal, "failed to delete collection", err)
		}
		return nil
	})
}

// ListCollections lists all collections (optionally filtered by kind) with items.
func (s *Store) ListCollections(ctx context.Context, kind domain.CollectionKind) ([]domain.Collection, error) {
	if kind != "" && !kind.Valid() {
		return nil, domain.NewError(domain.ErrInvalidArgument, "invalid collection kind filter")
	}

	query := `SELECT id, kind, name, defaults_json, revision, created_at, updated_at FROM collections`
	var args []any
	if kind != "" {
		query += ` WHERE kind = ?`
		args = append(args, string(kind))
	}
	query += ` ORDER BY updated_at DESC, id DESC`

	tx, err := s.db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	rows, err := tx.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, domain.WrapError(domain.ErrInternal, "failed to list collections", err)
	}
	defer rows.Close()

	cols := make([]domain.Collection, 0)
	for rows.Next() {
		c, err := scanCollection(rows)
		if err != nil {
			return nil, domain.WrapError(domain.ErrInternal, "failed to scan collection", err)
		}
		cols = append(cols, c)
	}
	if err := rows.Err(); err != nil {
		return nil, domain.WrapError(domain.ErrInternal, "failed iterating collections", err)
	}

	if len(cols) == 0 {
		return cols, nil
	}
	index := make(map[string]int, len(cols))
	for i := range cols {
		index[cols[i].ID] = i
	}
	filter := ""
	if kind != "" {
		filter = "WHERE collection_id IN (SELECT id FROM collections WHERE kind = ?)"
	}
	items, err := queryCollectionItems(ctx, tx, filter, args...)
	if err != nil {
		return nil, err
	}
	for _, it := range items {
		i := index[it.CollectionID]
		cols[i].Items = append(cols[i].Items, it)
	}
	return cols, nil
}

// GetCollection returns a single collection hydrated with its ordered items.
func (s *Store) GetCollection(ctx context.Context, id string) (domain.Collection, error) {
	if strings.TrimSpace(id) == "" {
		return domain.Collection{}, domain.NewError(domain.ErrInvalidArgument, "collection id is required")
	}
	return loadCollectionByID(ctx, s.db, id)
}

// UpsertCollectionItem inserts or updates an item inside a collection with
// fractional ordering and modular-visual-assets-v2 default inherit/forbid rules.
func (s *Store) UpsertCollectionItem(ctx context.Context, item domain.CollectionItem) error {
	if strings.TrimSpace(item.CollectionID) == "" || strings.TrimSpace(item.AssetID) == "" {
		return domain.NewError(domain.ErrInvalidArgument, "collection_id and asset_id are required")
	}

	defInherit, defForbid := DefaultBindingRules(item.BindingRole)
	inherit := bytes.TrimSpace(item.InheritJSON)
	if len(inherit) == 0 {
		inherit = defInherit
	} else if !json.Valid(inherit) {
		return domain.NewError(domain.ErrInvalidArgument, "inherit_json must be valid JSON")
	}
	forbid := bytes.TrimSpace(item.ForbidJSON)
	if len(forbid) == 0 {
		forbid = defForbid
	} else if !json.Valid(forbid) {
		return domain.NewError(domain.ErrInvalidArgument, "forbid_json must be valid JSON")
	}

	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		var colExists int
		if err := conn.QueryRowContext(ctx, `SELECT COUNT(*) FROM collections WHERE id = ?`, item.CollectionID).Scan(&colExists); err != nil {
			return domain.WrapError(domain.ErrInternal, "failed to verify collection", err)
		}
		if colExists == 0 {
			return domain.NewError(domain.ErrNotFound, "collection not found")
		}

		var assetExists int
		if err := conn.QueryRowContext(ctx, `SELECT COUNT(*) FROM assets WHERE id = ? AND deleted_at IS NULL`, item.AssetID).Scan(&assetExists); err != nil {
			return domain.WrapError(domain.ErrInternal, "failed to verify asset", err)
		}
		if assetExists == 0 {
			return domain.NewError(domain.ErrNotFound, "asset not found")
		}

		if _, err := conn.ExecContext(ctx, `
			INSERT INTO collection_items(collection_id, asset_id, position, binding_role, inherit_json, forbid_json)
			VALUES (?, ?, ?, ?, ?, ?)
			ON CONFLICT(collection_id, asset_id) DO UPDATE SET
				position = excluded.position,
				binding_role = excluded.binding_role,
				inherit_json = excluded.inherit_json,
				forbid_json = excluded.forbid_json`,
			item.CollectionID,
			item.AssetID,
			item.Position,
			nullIfEmpty(item.BindingRole),
			string(inherit),
			string(forbid),
		); err != nil {
			return domain.WrapError(domain.ErrInternal, "failed to upsert collection item", err)
		}

		if _, err := conn.ExecContext(ctx,
			`UPDATE collections SET revision = revision + 1, updated_at = ? WHERE id = ?`,
			formatTime(time.Now().UTC()), item.CollectionID,
		); err != nil {
			return domain.WrapError(domain.ErrInternal, "failed to bump collection revision", err)
		}
		return nil
	})
}

// RemoveCollectionItem removes an asset from a collection and increments revision.
func (s *Store) RemoveCollectionItem(ctx context.Context, collectionID, assetID string) error {
	if strings.TrimSpace(collectionID) == "" || strings.TrimSpace(assetID) == "" {
		return domain.NewError(domain.ErrInvalidArgument, "collection_id and asset_id are required")
	}
	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		res, err := conn.ExecContext(ctx,
			`DELETE FROM collection_items WHERE collection_id = ? AND asset_id = ?`,
			collectionID, assetID,
		)
		if err != nil {
			return domain.WrapError(domain.ErrInternal, "failed to remove collection item", err)
		}
		if affected, _ := res.RowsAffected(); affected == 0 {
			return domain.NewError(domain.ErrNotFound, "collection item not found")
		}
		if _, err := conn.ExecContext(ctx,
			`UPDATE collections SET revision = revision + 1, updated_at = ? WHERE id = ?`,
			formatTime(time.Now().UTC()), collectionID,
		); err != nil {
			return domain.WrapError(domain.ErrInternal, "failed to bump collection revision", err)
		}
		return nil
	})
}

func loadCollectionByID(ctx context.Context, q dbExecQuerier, id string) (domain.Collection, error) {
	row := q.QueryRowContext(ctx,
		`SELECT id, kind, name, defaults_json, revision, created_at, updated_at FROM collections WHERE id = ?`,
		id,
	)
	c, err := scanCollection(row)
	if errors.Is(err, sql.ErrNoRows) {
		return domain.Collection{}, domain.NewError(domain.ErrNotFound, "collection not found")
	}
	if err != nil {
		return domain.Collection{}, domain.WrapError(domain.ErrInternal, "failed to load collection", err)
	}
	items, err := loadCollectionItems(ctx, q, c.ID)
	if err != nil {
		return domain.Collection{}, err
	}
	c.Items = items
	return c, nil
}

func scanCollection(sc rowScanner) (domain.Collection, error) {
	var (
		c         domain.Collection
		kind      string
		defJSON   sql.NullString
		createdAt string
		updatedAt string
	)
	if err := sc.Scan(&c.ID, &kind, &c.Name, &defJSON, &c.Revision, &createdAt, &updatedAt); err != nil {
		return domain.Collection{}, err
	}
	c.Kind = domain.CollectionKind(kind)
	if defJSON.Valid && defJSON.String != "" {
		c.DefaultsJSON = json.RawMessage(defJSON.String)
	}
	c.CreatedAt = parseTime(createdAt)
	c.UpdatedAt = parseTime(updatedAt)
	return c, nil
}

func loadCollectionItems(ctx context.Context, q dbExecQuerier, collectionID string) ([]domain.CollectionItem, error) {
	return queryCollectionItems(ctx, q, "WHERE collection_id = ?", collectionID)
}

func queryCollectionItems(ctx context.Context, q dbExecQuerier, filter string, args ...any) ([]domain.CollectionItem, error) {
	rows, err := q.QueryContext(ctx, `
  SELECT collection_id, asset_id, position, binding_role, inherit_json, forbid_json
		FROM collection_items
		`+filter+` ORDER BY collection_id, position, asset_id`, args...,
	)
	if err != nil {
		return nil, domain.WrapError(domain.ErrInternal, "failed to load collection items", err)
	}
	defer rows.Close()

	var items []domain.CollectionItem
	for rows.Next() {
		var (
			it          domain.CollectionItem
			bindingRole sql.NullString
			inheritJSON sql.NullString
			forbidJSON  sql.NullString
		)
		if err := rows.Scan(&it.CollectionID, &it.AssetID, &it.Position, &bindingRole, &inheritJSON, &forbidJSON); err != nil {
			return nil, domain.WrapError(domain.ErrInternal, "failed to scan collection item", err)
		}
		if bindingRole.Valid {
			it.BindingRole = bindingRole.String
		}
		if inheritJSON.Valid && inheritJSON.String != "" {
			it.InheritJSON = json.RawMessage(inheritJSON.String)
		}
		if forbidJSON.Valid && forbidJSON.String != "" {
			it.ForbidJSON = json.RawMessage(forbidJSON.String)
		}
		items = append(items, it)
	}
	if err := rows.Err(); err != nil {
		return nil, domain.WrapError(domain.ErrInternal, "failed iterating collection items", err)
	}
	return items, nil
}
