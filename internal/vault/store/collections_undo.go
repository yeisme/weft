package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
)

const entityKindCollection = "collection"

// collectionUndoRecord is the stored form of a CollectionUndoSnapshot. Lists sort on the
// created_at text, and a time.Time round trip drops its trailing zeros, so the text is kept too.
type collectionUndoRecord struct {
	domain.CollectionUndoSnapshot
	CreatedAtText string `json:"created_at_text,omitempty"`
}

// DeleteCollectionWithUndo deletes a folder and records, in the same transaction, the change
// that undo rebuilds it from. Subfolders move up to its parent.
func (s *Store) DeleteCollectionWithUndo(ctx context.Context, id string, expectedRev int64, actor string) (string, error) {
	actor = strings.TrimSpace(actor)
	if actor == "" {
		actor = "user"
	}
	var changeID string
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		if err := checkCollectionRevision(ctx, conn, id, expectedRev); err != nil {
			return err
		}
		rec, err := deleteCollectionTx(ctx, conn, id)
		if err != nil {
			return err
		}
		payload, err := json.Marshal([]collectionUndoRecord{rec})
		if err != nil {
			return err
		}
		noun := "folder"
		if rec.Collection.Kind == domain.CollectionSmart {
			noun = "smart folder"
		}
		summary := fmt.Sprintf("Deleted %s %s", noun, rec.Collection.Name)
		changeID, err = insertChangeLogWithEntityTx(ctx, conn, entityKindCollection, actor, summary, 1+len(rec.Collection.Items), string(payload), string(payload))
		return err
	})
	return changeID, err
}

// deleteCollectionTx snapshots a folder, moves its subfolders up and deletes it.
// Memberships go with the row (ON DELETE CASCADE).
func deleteCollectionTx(ctx context.Context, conn *sql.Conn, id string) (collectionUndoRecord, error) {
	var rec collectionUndoRecord
	col, err := loadCollectionByID(ctx, conn, id)
	if err != nil {
		return rec, err
	}
	// loadCollectionByID normalizes legacy kinds; undo writes back what the row held.
	var kind string
	if err := conn.QueryRowContext(ctx, `SELECT kind,created_at FROM collections WHERE id=?`, id).Scan(&kind, &rec.CreatedAtText); err != nil {
		return rec, err
	}
	col.Kind = domain.CollectionKind(kind)
	rec.Collection = col
	if rec.ChildIDs, err = loadStringCol(ctx, conn, `SELECT id FROM collections WHERE parent_id=? ORDER BY created_at,id`, id); err != nil {
		return rec, err
	}
	if _, err := conn.ExecContext(ctx,
		`UPDATE collections SET parent_id=?, revision=revision+1, updated_at=? WHERE parent_id=?`,
		col.ParentID, formatTime(time.Now().UTC()), id,
	); err != nil {
		return rec, err
	}
	_, err = conn.ExecContext(ctx, `DELETE FROM collections WHERE id=?`, id)
	return rec, err
}

// undoCollectionChangeTx rebuilds deleted folders. It returns each folder ID followed by the
// member asset IDs filed back into it.
func undoCollectionChangeTx(ctx context.Context, conn *sql.Conn, payload, now string) ([]string, error) {
	var records []collectionUndoRecord
	if err := json.Unmarshal([]byte(payload), &records); err != nil {
		return nil, domain.WrapError(domain.ErrInternal, "corrupt collection undo payload", err)
	}
	var restored []string
	for _, rec := range records {
		col := rec.Collection
		var exists int
		if err := conn.QueryRowContext(ctx, `SELECT COUNT(*) FROM collections WHERE id=?`, col.ID).Scan(&exists); err != nil {
			return nil, err
		}
		if exists > 0 {
			return nil, domain.NewError(domain.ErrRevisionConflict, "a folder with this id exists again; nothing was restored")
		}
		// The old parent if it is still there, otherwise the root.
		var parentID string
		if err := conn.QueryRowContext(ctx, `SELECT COALESCE((SELECT id FROM collections WHERE id=?),'')`, col.ParentID).Scan(&parentID); err != nil {
			return nil, err
		}
		createdAt := rec.CreatedAtText
		if createdAt == "" {
			createdAt = formatTime(col.CreatedAt)
		}
		if _, err := conn.ExecContext(ctx,
			`INSERT INTO collections(id,kind,name,parent_id,query_expr,icon,color,revision,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)`,
			col.ID, string(col.Kind), col.Name, parentID, col.QueryExpr, col.Icon, col.Color, col.Revision+1, createdAt, now,
		); err != nil {
			return nil, err
		}
		restored = append(restored, col.ID)
		for _, item := range col.Items {
			// Trashed assets stay members; purged ones are skipped.
			res, err := conn.ExecContext(ctx,
				`INSERT INTO collection_items(collection_id,asset_id,position) SELECT ?,id,? FROM assets WHERE id=?`,
				col.ID, item.Position, item.AssetID,
			)
			if err != nil {
				return nil, err
			}
			if n, _ := res.RowsAffected(); n > 0 {
				restored = append(restored, item.AssetID)
			}
		}
		// Only subfolders still where the deletion put them come back.
		for _, childID := range rec.ChildIDs {
			if _, err := conn.ExecContext(ctx,
				`UPDATE collections SET parent_id=?, revision=revision+1, updated_at=? WHERE id=? AND parent_id=?`,
				col.ID, now, childID, col.ParentID,
			); err != nil {
				return nil, err
			}
		}
	}
	return restored, nil
}

// redoCollectionChangeTx deletes the folders again and rewrites the undo payload from their
// current state, so a second undo restores what this redo removed.
func redoCollectionChangeTx(ctx context.Context, conn *sql.Conn, changeID, payload string) ([]string, error) {
	var records []collectionUndoRecord
	if err := json.Unmarshal([]byte(payload), &records); err != nil {
		return nil, domain.WrapError(domain.ErrInternal, "corrupt collection redo payload", err)
	}
	if len(records) == 0 {
		return nil, domain.NewError(domain.ErrNotFound, "no redoable snapshot payload")
	}
	var removed []string
	for i := range records {
		rec, err := deleteCollectionTx(ctx, conn, records[i].Collection.ID)
		if err != nil {
			return nil, err
		}
		records[i] = rec
		removed = append(removed, rec.Collection.ID)
		for _, item := range rec.Collection.Items {
			removed = append(removed, item.AssetID)
		}
	}
	fresh, err := json.Marshal(records)
	if err != nil {
		return nil, err
	}
	_, err = conn.ExecContext(ctx, `UPDATE change_log SET undo_payload_json=? WHERE id=?`, string(fresh), changeID)
	return removed, err
}
