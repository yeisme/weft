package store

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
)

const (
	// collectionPositionStep is the gap between two siblings. Moving puts the new place in the middle of it.
	collectionPositionStep = 1024.0
	// collectionMinPositionGap is the smallest gap that can still be halved; below it the level is numbered afresh.
	collectionMinPositionGap = 1e-6
	// maxCollectionNoteRunes bounds the note a person can leave on a folder.
	maxCollectionNoteRunes = 500
	// collectionSelectCols names every column of collections, in the order scanCollection reads them.
	collectionSelectCols = `id,kind,name,parent_id,query_expr,icon,color,position,pin_position,note,revision,created_at,updated_at,deleted_at`
	// collectionInUse keeps a trashed folder out of everything that lists, counts or checks folders.
	collectionInUse = `deleted_at=''`
)

func normalizeCollectionKind(k domain.CollectionKind) domain.CollectionKind {
	if k == "" || k == domain.CollectionBoard || k == "subject_kit" {
		return domain.CollectionFolder
	}
	return k
}

func validateCollectionParentTx(ctx context.Context, conn *sql.Conn, selfID, parentID string) error {
	parentID = strings.TrimSpace(parentID)
	if parentID == "" {
		return nil
	}
	if selfID != "" && parentID == selfID {
		return domain.NewError(domain.ErrInvalidArgument, "folder cannot be its own parent")
	}
	var kind, nextParent string
	err := conn.QueryRowContext(ctx, `SELECT kind, parent_id FROM collections WHERE id=? AND `+collectionInUse, parentID).Scan(&kind, &nextParent)
	if errors.Is(err, sql.ErrNoRows) {
		return domain.NewError(domain.ErrNotFound, "parent folder not found")
	}
	if err != nil {
		return err
	}
	if kind == string(domain.CollectionSmart) {
		return domain.NewError(domain.ErrInvalidArgument, "smart folder cannot be a parent folder")
	}
	visited := map[string]bool{parentID: true}
	cur := strings.TrimSpace(nextParent)
	for cur != "" {
		if selfID != "" && cur == selfID {
			return domain.NewError(domain.ErrInvalidArgument, "cannot move folder into its own descendant")
		}
		if visited[cur] {
			return domain.NewError(domain.ErrInvalidArgument, "folder hierarchy cycle detected")
		}
		visited[cur] = true
		var next string
		if err := conn.QueryRowContext(ctx, `SELECT parent_id FROM collections WHERE id=?`, cur).Scan(&next); err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				break
			}
			return err
		}
		cur = strings.TrimSpace(next)
	}
	return nil
}

// nextCollectionPositionTx is the place at the end of a level: after the last sibling of the same kind.
func nextCollectionPositionTx(ctx context.Context, conn *sql.Conn, parentID string, kind domain.CollectionKind) (float64, error) {
	var last sql.NullFloat64
	err := conn.QueryRowContext(ctx, `SELECT MAX(position) FROM collections WHERE parent_id=? AND (kind='smart')=(?)`,
		parentID, kind == domain.CollectionSmart).Scan(&last)
	if err != nil {
		return 0, err
	}
	if !last.Valid {
		return collectionPositionStep, nil
	}
	return last.Float64 + collectionPositionStep, nil
}

func (s *Store) CreateCollection(ctx context.Context, col domain.Collection) (domain.Collection, error) {
	if col.Kind == "" {
		col.Kind = domain.CollectionFolder
	}
	if !col.Kind.Valid() {
		return domain.Collection{}, domain.NewError(domain.ErrInvalidArgument, "collection kind must be 'folder', 'smart', or 'board'")
	}
	col.Name = strings.TrimSpace(col.Name)
	if col.Name == "" {
		return domain.Collection{}, domain.NewError(domain.ErrInvalidArgument, "collection name is required")
	}
	col.ParentID = strings.TrimSpace(col.ParentID)
	if col.Kind == domain.CollectionSmart && col.ParentID != "" {
		return domain.Collection{}, domain.NewError(domain.ErrInvalidArgument, "smart folder cannot have a parent folder")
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
	col.Note = strings.TrimSpace(col.Note)
	var created domain.Collection
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		if col.ID != "" {
			// A folder in the trash keeps its row, so the ID is taken until it is deleted for good.
			var exists int
			if err := conn.QueryRowContext(ctx, `SELECT COUNT(*) FROM collections WHERE id=?`, col.ID).Scan(&exists); err != nil {
				return err
			}
			if exists > 0 {
				return domain.NewError(domain.ErrRevisionConflict, "a folder with this id already exists; nothing was created")
			}
		}
		if err := validateCollectionParentTx(ctx, conn, col.ID, col.ParentID); err != nil {
			return err
		}
		pos, err := nextCollectionPositionTx(ctx, conn, col.ParentID, col.Kind)
		if err != nil {
			return err
		}
		if _, err := conn.ExecContext(ctx,
			`INSERT INTO collections(id,kind,name,parent_id,query_expr,icon,color,position,note,revision,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,1,?,?)`,
			col.ID, string(col.Kind), col.Name, col.ParentID, strings.TrimSpace(col.QueryExpr), strings.TrimSpace(col.Icon), strings.TrimSpace(col.Color), pos, col.Note, formatTime(col.CreatedAt), formatTime(col.UpdatedAt),
		); err != nil {
			return err
		}
		created, err = loadCollectionByID(ctx, conn, col.ID)
		return err
	})
	return created, err
}

func checkCollectionRevision(ctx context.Context, conn *sql.Conn, id string, expectedRev int64) error {
	var cur int64
	err := conn.QueryRowContext(ctx, "SELECT revision FROM collections WHERE id=? AND "+collectionInUse, id).Scan(&cur)
	if errors.Is(err, sql.ErrNoRows) {
		return domain.NewError(domain.ErrNotFound, "collection not found")
	}
	if err != nil {
		return err
	}
	if expectedRev > 0 && expectedRev != cur {
		return domain.NewError(domain.ErrRevisionConflict, "collection revision conflict").WithDetails(map[string]any{"current_revision": cur})
	}
	return nil
}

func (s *Store) UpdateCollection(ctx context.Context, id string, expectedRev int64, patch kernel.UpdateCollectionPatch) (domain.Collection, error) {
	var name *string
	if patch.Name != nil {
		t := strings.TrimSpace(*patch.Name)
		if t == "" {
			return domain.Collection{}, domain.NewError(domain.ErrInvalidArgument, "collection name is required")
		}
		name = &t
	}
	if patch.Kind != nil && !patch.Kind.Valid() {
		return domain.Collection{}, domain.NewError(domain.ErrInvalidArgument, "invalid collection kind")
	}
	var note *string
	if patch.Note != nil {
		n := strings.TrimSpace(*patch.Note)
		if len([]rune(n)) > maxCollectionNoteRunes {
			return domain.Collection{}, domain.NewError(domain.ErrInvalidArgument, "folder note is too long")
		}
		note = &n
	}
	var parentID *string
	if patch.ParentID != nil {
		p := strings.TrimSpace(*patch.ParentID)
		parentID = &p
	}
	var updated domain.Collection
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		if err := checkCollectionRevision(ctx, conn, id, expectedRev); err != nil {
			return err
		}
		var existingKind, existingParent string
		if err := conn.QueryRowContext(ctx, `SELECT kind,parent_id FROM collections WHERE id=?`, id).Scan(&existingKind, &existingParent); err != nil {
			return err
		}
		effectiveKind, effectiveParent := domain.CollectionKind(existingKind), strings.TrimSpace(existingParent)
		if patch.Kind != nil {
			effectiveKind = *patch.Kind
		}
		if parentID != nil {
			if effectiveKind == domain.CollectionSmart && *parentID != "" {
				return domain.NewError(domain.ErrInvalidArgument, "smart folder cannot have a parent folder")
			}
			if err := validateCollectionParentTx(ctx, conn, id, *parentID); err != nil {
				return err
			}
			if *parentID != effectiveParent {
				// Another level: the folder goes to the end of it.
				pos, err := nextCollectionPositionTx(ctx, conn, *parentID, effectiveKind)
				if err != nil {
					return err
				}
				if _, err := conn.ExecContext(ctx, `UPDATE collections SET position=? WHERE id=?`, pos, id); err != nil {
					return err
				}
			}
		} else if effectiveKind == domain.CollectionSmart {
			empty := ""
			parentID = &empty
		}
		if _, err := conn.ExecContext(ctx,
			`UPDATE collections SET name=COALESCE(?,name),kind=COALESCE(?,kind),parent_id=COALESCE(?,parent_id),query_expr=COALESCE(?,query_expr),icon=COALESCE(?,icon),color=COALESCE(?,color),note=COALESCE(?,note),revision=revision+1,updated_at=? WHERE id=?`,
			name, patch.Kind, parentID, patch.QueryExpr, patch.Icon, patch.Color, note, formatTime(time.Now().UTC()), id,
		); err != nil {
			return err
		}
		var err error
		updated, err = loadCollectionByID(ctx, conn, id)
		return err
	})
	return updated, err
}

// DeleteCollection puts a folder in the trash. Subfolders move up to its parent, as they always did.
func (s *Store) DeleteCollection(ctx context.Context, id string, expectedRev int64) error {
	_, err := s.DeleteCollectionWithUndo(ctx, id, expectedRev, "")
	return err
}

func (s *Store) ListCollections(ctx context.Context, kind domain.CollectionKind) ([]domain.Collection, error) {
	if kind != "" && !kind.Valid() {
		return nil, domain.NewError(domain.ErrInvalidArgument, "invalid collection kind filter")
	}
	tx, err := s.db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	return listCollectionsTx(ctx, tx, kind)
}

// collectionOrder is the order people see: smart folders by position, then folders by position; ties by creation time and ID.
const collectionOrder = ` ORDER BY CASE WHEN kind='smart' THEN 0 ELSE 1 END,position ASC,created_at ASC,id ASC`

func listCollectionsTx(ctx context.Context, q dbExecQuerier, kind domain.CollectionKind) ([]domain.Collection, error) {
	query := `SELECT ` + collectionSelectCols + ` FROM collections WHERE ` + collectionInUse
	if kind == domain.CollectionSmart {
		query += ` AND kind='smart'`
	} else if kind == domain.CollectionFolder || kind == domain.CollectionBoard {
		query += ` AND kind!='smart'`
	}
	rows, err := q.QueryContext(ctx, query+collectionOrder)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	cols, idx := make([]domain.Collection, 0), make(map[string]int)
	for rows.Next() {
		c, err := scanCollection(rows)
		if err != nil {
			return nil, err
		}
		idx[c.ID] = len(cols)
		cols = append(cols, c)
	}
	if len(cols) == 0 {
		return cols, rows.Err()
	}
	// Memberships of a trashed folder are kept for when it comes back, so only those of folders in use count, and
	// only members in use. A join on both keys, so the indexes are used: with 10,000 assets this is the difference
	// between 20 and 260 milliseconds.
	itemRows, err := q.QueryContext(ctx, `SELECT ci.collection_id,ci.asset_id,ci.position FROM collection_items ci
		JOIN collections c ON c.id=ci.collection_id AND c.deleted_at=''
		JOIN assets a ON a.id=ci.asset_id AND a.deleted_at IS NULL
		ORDER BY ci.collection_id,ci.position,ci.asset_id`)
	if err != nil {
		return nil, err
	}
	items, err := scanCollectionItems(itemRows)
	if err != nil {
		return nil, err
	}
	for _, it := range items {
		if i, ok := idx[it.CollectionID]; ok {
			cols[i].Items = append(cols[i].Items, it)
		}
	}
	for i := range cols {
		if cols[i].Kind != domain.CollectionSmart {
			cols[i].ItemCount = len(cols[i].Items)
		}
	}
	return cols, nil
}

func (s *Store) GetCollection(ctx context.Context, id string) (domain.Collection, error) {
	if strings.TrimSpace(id) == "" {
		return domain.Collection{}, domain.NewError(domain.ErrInvalidArgument, "collection id is required")
	}
	c, err := loadCollectionByID(ctx, s.db, id)
	if errors.Is(err, sql.ErrNoRows) {
		return domain.Collection{}, domain.NewError(domain.ErrNotFound, "collection not found")
	}
	return c, err
}

// GetCollectionInTrash reads a folder whether it is in use or in the trash.
func (s *Store) GetCollectionInTrash(ctx context.Context, id string) (domain.Collection, error) {
	if strings.TrimSpace(id) == "" {
		return domain.Collection{}, domain.NewError(domain.ErrInvalidArgument, "collection id is required")
	}
	return loadCollectionByIDAny(ctx, s.db, id)
}

func (s *Store) UpsertCollectionItem(ctx context.Context, item domain.CollectionItem) error {
	if strings.TrimSpace(item.CollectionID) == "" || strings.TrimSpace(item.AssetID) == "" {
		return domain.NewError(domain.ErrInvalidArgument, "collection_id and asset_id are required")
	}
	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		var kind string
		err := conn.QueryRowContext(ctx, `SELECT kind FROM collections WHERE id=? AND `+collectionInUse, item.CollectionID).Scan(&kind)
		if errors.Is(err, sql.ErrNoRows) {
			return domain.NewError(domain.ErrNotFound, "collection not found")
		}
		if err != nil {
			return err
		}
		if kind == string(domain.CollectionSmart) {
			return domain.NewError(domain.ErrInvalidArgument, "cannot manually add items to a smart folder")
		}
		var exists int
		if conn.QueryRowContext(ctx, `SELECT COUNT(*) FROM assets WHERE id=? AND deleted_at IS NULL`, item.AssetID).Scan(&exists) != nil || exists == 0 {
			return domain.NewError(domain.ErrNotFound, "asset not found")
		}
		if _, err := conn.ExecContext(ctx, `INSERT INTO collection_items(collection_id,asset_id,position) VALUES(?,?,?) ON CONFLICT(collection_id,asset_id) DO UPDATE SET position=excluded.position`, item.CollectionID, item.AssetID, item.Position); err != nil {
			return err
		}
		_, err = conn.ExecContext(ctx, `UPDATE collections SET revision=revision+1,updated_at=? WHERE id=?`, formatTime(time.Now().UTC()), item.CollectionID)
		return err
	})
}

func (s *Store) RemoveCollectionItem(ctx context.Context, collectionID, assetID string) error {
	if strings.TrimSpace(collectionID) == "" || strings.TrimSpace(assetID) == "" {
		return domain.NewError(domain.ErrInvalidArgument, "collection_id and asset_id are required")
	}
	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		res, err := conn.ExecContext(ctx, `DELETE FROM collection_items WHERE collection_id=? AND asset_id=?`, collectionID, assetID)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return domain.NewError(domain.ErrNotFound, "collection item not found")
		}
		_, err = conn.ExecContext(ctx, `UPDATE collections SET revision=revision+1,updated_at=? WHERE id=?`, formatTime(time.Now().UTC()), collectionID)
		return err
	})
}

// loadCollectionByID reads a folder in use. A trashed one counts as not found.
func loadCollectionByID(ctx context.Context, q dbExecQuerier, id string) (domain.Collection, error) {
	c, err := scanCollection(q.QueryRowContext(ctx, `SELECT `+collectionSelectCols+` FROM collections WHERE id=? AND `+collectionInUse, id))
	if errors.Is(err, sql.ErrNoRows) {
		return domain.Collection{}, domain.NewError(domain.ErrNotFound, "collection not found")
	}
	if err != nil {
		return domain.Collection{}, err
	}
	return withCollectionItems(ctx, q, c, true)
}

// loadCollectionByIDAny reads a folder in use or in the trash, with the members it still has.
func loadCollectionByIDAny(ctx context.Context, q dbExecQuerier, id string) (domain.Collection, error) {
	c, err := scanCollection(q.QueryRowContext(ctx, `SELECT `+collectionSelectCols+` FROM collections WHERE id=?`, id))
	if errors.Is(err, sql.ErrNoRows) {
		return domain.Collection{}, domain.NewError(domain.ErrNotFound, "collection not found")
	}
	if err != nil {
		return domain.Collection{}, err
	}
	return withCollectionItems(ctx, q, c, false)
}

// withCollectionItems loads the members. A folder in use counts only assets in use; one in the trash keeps its rows as they are.
func withCollectionItems(ctx context.Context, q dbExecQuerier, c domain.Collection, assetsInUse bool) (domain.Collection, error) {
	filter := `WHERE collection_id=?`
	if assetsInUse {
		filter += ` AND asset_id IN (SELECT id FROM assets WHERE deleted_at IS NULL)`
	}
	var err error
	if c.Items, err = queryCollectionItems(ctx, q, filter, c.ID); err != nil {
		return domain.Collection{}, err
	}
	if c.Kind != domain.CollectionSmart {
		c.ItemCount = len(c.Items)
	}
	return c, nil
}

func scanCollection(sc rowScanner) (domain.Collection, error) {
	var c domain.Collection
	var kind, cr, up, deletedAt string
	if err := sc.Scan(&c.ID, &kind, &c.Name, &c.ParentID, &c.QueryExpr, &c.Icon, &c.Color, &c.Position, &c.PinPosition, &c.Note, &c.Revision, &cr, &up, &deletedAt); err != nil {
		return domain.Collection{}, err
	}
	c.ParentID = strings.TrimSpace(c.ParentID)
	c.Kind, c.CreatedAt, c.UpdatedAt = normalizeCollectionKind(domain.CollectionKind(kind)), parseTime(cr), parseTime(up)
	if deletedAt != "" {
		t := parseTime(deletedAt)
		c.DeletedAt = &t
	}
	return c, nil
}

func queryCollectionItems(ctx context.Context, q dbExecQuerier, filter string, args ...any) ([]domain.CollectionItem, error) {
	rows, err := q.QueryContext(ctx, `SELECT collection_id,asset_id,position FROM collection_items `+filter+` ORDER BY collection_id,position,asset_id`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return scanCollectionItems(rows)
}

func scanCollectionItems(rows *sql.Rows) ([]domain.CollectionItem, error) {
	var items []domain.CollectionItem
	for rows.Next() {
		var it domain.CollectionItem
		if rows.Scan(&it.CollectionID, &it.AssetID, &it.Position) == nil {
			items = append(items, it)
		}
	}
	return items, rows.Err()
}
