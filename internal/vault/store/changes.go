package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
)

const maxChangeLogRetention = 100

type BatchMutationSpec struct {
	Actor, Summary, AddCollectionID, RemoveCollectionID string
	AssetIDs                                            []string
	Stage                                               *domain.AssetStage
	Rating                                              *int
	QAStatus                                            *domain.QAStatus
	AddTags, RemoveTags                                 []domain.AssetTag
	Delete                                              bool
}

type BatchMutationResult struct {
	UpdatedIDs, DeletedIDs []string
	ChangeID               string
}

func (s *Store) BatchMutateAssets(ctx context.Context, spec BatchMutationSpec) (BatchMutationResult, error) {
	if len(spec.AssetIDs) == 0 {
		return BatchMutationResult{}, nil
	}
	if (spec.Stage != nil && !spec.Stage.Valid()) || (spec.Rating != nil && (*spec.Rating < 0 || *spec.Rating > 5)) || (spec.QAStatus != nil && !spec.QAStatus.Valid()) {
		return BatchMutationResult{}, domain.NewError(domain.ErrInvalidArgument, "invalid batch mutation parameter")
	}
	addTags, err := validateAndDedupeTags(spec.AddTags)
	if err != nil {
		return BatchMutationResult{}, err
	}
	remTags, err := validateAndDedupeTags(spec.RemoveTags)
	if err != nil {
		return BatchMutationResult{}, err
	}
	actor := strings.TrimSpace(spec.Actor)
	if actor == "" {
		actor = "user"
	}
	var res BatchMutationResult
	err = s.withWriteTx(ctx, func(conn *sql.Conn) error {
		seen, validIDs := make(map[string]struct{}, len(spec.AssetIDs)), make([]string, 0, len(spec.AssetIDs))
		for _, id := range spec.AssetIDs {
			id = strings.TrimSpace(id)
			if id == "" {
				continue
			}
			if _, dup := seen[id]; dup {
				continue
			}
			var exists int
			if conn.QueryRowContext(ctx, `SELECT COUNT(*) FROM assets WHERE id=? AND deleted_at IS NULL`, id).Scan(&exists) == nil && exists == 1 {
				seen[id] = struct{}{}
				validIDs = append(validIDs, id)
			}
		}
		if len(validIDs) == 0 {
			return nil
		}
		if err := requireFilingFolderTx(ctx, conn, spec.AddCollectionID); err != nil {
			return err
		}
		snaps, err := captureAssetSnapshots(ctx, conn, validIDs)
		if err != nil {
			return err
		}
		before, err := folderPlaces(ctx, conn, validIDs, spec.AddCollectionID, spec.RemoveCollectionID)
		if err != nil {
			return err
		}
		now := formatTime(time.Now().UTC())
		for _, id := range validIDs {
			if spec.Delete {
				var rowID int64
				_ = conn.QueryRowContext(ctx, `SELECT rowid FROM assets WHERE id=?`, id).Scan(&rowID)
				if _, err := conn.ExecContext(ctx, `UPDATE assets SET deleted_at=?,trash_root='',updated_at=?,revision=revision+1 WHERE id=?`, now, now, id); err != nil {
					return err
				}
				_, _ = conn.ExecContext(ctx, `DELETE FROM asset_fts WHERE rowid=?`, rowID)
				res.DeletedIDs = append(res.DeletedIDs, id)
				continue
			}
			if spec.Stage != nil {
				_, _ = conn.ExecContext(ctx, `UPDATE assets SET stage=? WHERE id=?`, string(*spec.Stage), id)
			}
			if spec.Rating != nil {
				_, _ = conn.ExecContext(ctx, `UPDATE assets SET rating=? WHERE id=?`, *spec.Rating, id)
			}
			if spec.QAStatus != nil {
				_, _ = conn.ExecContext(ctx, `UPDATE assets SET qa_status=? WHERE id=?`, string(*spec.QAStatus), id)
			}
			for _, t := range addTags {
				_, _ = conn.ExecContext(ctx, `INSERT OR IGNORE INTO asset_tags(asset_id,ns,value) VALUES(?,?,?)`, id, t.NS, t.Value)
			}
			for _, t := range remTags {
				_, _ = conn.ExecContext(ctx, `DELETE FROM asset_tags WHERE asset_id=? AND ns=? AND value=?`, id, t.NS, t.Value)
			}
			if spec.AddCollectionID != "" {
				_, _ = conn.ExecContext(ctx, `INSERT OR IGNORE INTO collection_items(collection_id,asset_id,position) VALUES(?,?,0)`, spec.AddCollectionID, id)
			}
			if spec.RemoveCollectionID != "" {
				_, _ = conn.ExecContext(ctx, `DELETE FROM collection_items WHERE collection_id=? AND asset_id=?`, spec.RemoveCollectionID, id)
			}
			if err := refreshAssetRevisionAndFTS(ctx, conn, id, now); err != nil {
				return err
			}
			res.UpdatedIDs = append(res.UpdatedIDs, id)
		}
		summary := strings.TrimSpace(spec.Summary)
		if summary == "" {
			if spec.Delete {
				summary = fmt.Sprintf("Deleted %d assets", len(res.DeletedIDs))
			} else {
				summary = fmt.Sprintf("Updated %d assets", len(res.UpdatedIDs))
			}
		}
		var redoSnaps []domain.AssetUndoSnapshot
		if spec.Delete {
			redoSnaps = make([]domain.AssetUndoSnapshot, len(snaps))
			copy(redoSnaps, snaps)
			for i := range redoSnaps {
				redoSnaps[i].Deleted = true
			}
		} else {
			redoSnaps, err = captureAssetSnapshots(ctx, conn, validIDs)
			if err != nil {
				return err
			}
		}
		after, err := folderPlaces(ctx, conn, validIDs, spec.AddCollectionID, spec.RemoveCollectionID)
		if err != nil {
			return err
		}
		noteFolderChanges(snaps, before, after)
		noteFolderChanges(redoSnaps, after, before)
		if !spec.Delete && spec.Stage == nil && spec.Rating == nil && spec.QAStatus == nil && len(addTags)+len(remTags) == 0 {
			markFoldersOnly(snaps, redoSnaps)
		}
		payload, _ := json.Marshal(snaps)
		redoPayload, _ := json.Marshal(redoSnaps)
		res.ChangeID, err = insertChangeLogWithRedoTx(ctx, conn, actor, summary, len(validIDs), string(payload), string(redoPayload))
		return err
	})
	return res, err
}

func (s *Store) ListChanges(ctx context.Context, limit int) ([]domain.ChangeLogEntry, error) {
	if limit <= 0 || limit > maxChangeLogRetention {
		limit = maxChangeLogRetention
	}
	rows, err := s.db.QueryContext(ctx, `SELECT id,actor,summary,affected_count,undo_payload_json,redo_payload_json,entity_kind,undone,undone_at,created_at FROM change_log ORDER BY created_at DESC LIMIT ?`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []domain.ChangeLogEntry{}
	for rows.Next() {
		var e domain.ChangeLogEntry
		var undone int
		var undoneAt, cr string
		if rows.Scan(&e.ID, &e.Actor, &e.Summary, &e.AffectedCount, &e.UndoPayloadJSON, &e.RedoPayloadJSON, &e.EntityKind, &undone, &undoneAt, &cr) == nil {
			e.Undone, e.CreatedAt = undone != 0, parseTime(cr)
			if undoneAt != "" {
				e.UndoneAt = parseTime(undoneAt)
			}
			out = append(out, e)
		}
	}
	return out, rows.Err()
}

// requireFilingFolderTx refuses to file things where they could not be found again: in a folder that is gone, that lies
// in the trash, or that finds its own contents.
func requireFilingFolderTx(ctx context.Context, conn *sql.Conn, id string) error {
	if id == "" {
		return nil
	}
	_, kind, state, err := folderRowTx(ctx, conn, id)
	if errors.Is(err, sql.ErrNoRows) || err == nil && state.DeletedAt != "" {
		return domain.NewError(domain.ErrNotFound, "folder not found")
	}
	if err != nil {
		return err
	}
	if kind == string(domain.CollectionSmart) {
		return domain.NewError(domain.ErrInvalidArgument, "things cannot be put into a smart folder")
	}
	return nil
}

func (s *Store) UndoChange(ctx context.Context, changeID string) (string, []string, error) {
	var undoneID string
	var restoredIDs []string
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		var entityKind, payload string
		var row *sql.Row
		if strings.TrimSpace(changeID) != "" {
			row = conn.QueryRowContext(ctx, `SELECT id,entity_kind,undo_payload_json FROM change_log WHERE id=? AND undone=0`, changeID)
		} else {
			row = conn.QueryRowContext(ctx, `SELECT id,entity_kind,undo_payload_json FROM change_log WHERE undone=0 ORDER BY created_at DESC LIMIT 1`)
		}
		if err := row.Scan(&undoneID, &entityKind, &payload); err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				return domain.NewError(domain.ErrNotFound, "no undoable change found")
			}
			return err
		}
		now := formatTime(time.Now().UTC())
		if entityKind == "region" {
			var snaps []domain.AssetRegionUndoSnapshot
			if err := json.Unmarshal([]byte(payload), &snaps); err != nil {
				return domain.WrapError(domain.ErrInternal, "corrupt region undo payload", err)
			}
			var applyErr error
			restoredIDs, applyErr = applyRegionSnapshotsTx(ctx, conn, snaps, now)
			if applyErr != nil {
				return applyErr
			}
		} else if entityKind == entityKindCollection {
			var applyErr error
			restoredIDs, applyErr = undoCollectionChangeTx(ctx, conn, payload, now)
			if applyErr != nil {
				return applyErr
			}
		} else if entityKind == entityKindFolderPlace {
			var applyErr error
			restoredIDs, applyErr = applyPlacePayloadTx(ctx, conn, payload, true, now)
			if applyErr != nil {
				return applyErr
			}
		} else if entityKind == entityKindTrash {
			var applyErr error
			restoredIDs, applyErr = applyTrashPayloadTx(ctx, conn, payload, true, now, undoneID)
			if applyErr != nil {
				return applyErr
			}
		} else {
			var snaps []domain.AssetUndoSnapshot
			if err := json.Unmarshal([]byte(payload), &snaps); err != nil {
				return domain.WrapError(domain.ErrInternal, "corrupt undo payload", err)
			}
			var applyErr error
			restoredIDs, applyErr = applyAssetSnapshotsTx(ctx, conn, undoneID, redoPayloadColumn, snaps, now)
			if applyErr != nil {
				return applyErr
			}
			if err := replayFoldersTx(ctx, conn, undoneID, redoPayloadColumn, snaps); err != nil {
				return err
			}
		}
		_, err := conn.ExecContext(ctx, `UPDATE change_log SET undone=1, undone_at=? WHERE id=?`, now, undoneID)
		return err
	})
	return undoneID, restoredIDs, err
}

func (s *Store) RedoChange(ctx context.Context, changeID string) (string, []string, error) {
	var redoneID string
	var restoredIDs []string
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		var entityKind, payload string
		var row *sql.Row
		if strings.TrimSpace(changeID) != "" {
			row = conn.QueryRowContext(ctx, `SELECT id,entity_kind,redo_payload_json FROM change_log WHERE id=? AND undone=1`, changeID)
		} else {
			row = conn.QueryRowContext(ctx, `SELECT id,entity_kind,redo_payload_json FROM change_log WHERE undone=1 ORDER BY undone_at DESC, created_at DESC LIMIT 1`)
		}
		if err := row.Scan(&redoneID, &entityKind, &payload); err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				return domain.NewError(domain.ErrNotFound, "no redoable change found")
			}
			return err
		}
		now := formatTime(time.Now().UTC())
		if entityKind == "region" {
			var snaps []domain.AssetRegionUndoSnapshot
			if err := json.Unmarshal([]byte(payload), &snaps); err != nil {
				return domain.WrapError(domain.ErrInternal, "corrupt region redo payload", err)
			}
			if len(snaps) == 0 {
				return domain.NewError(domain.ErrNotFound, "no redoable snapshot payload")
			}
			var applyErr error
			restoredIDs, applyErr = applyRegionSnapshotsTx(ctx, conn, snaps, now)
			if applyErr != nil {
				return applyErr
			}
		} else if entityKind == entityKindCollection {
			var applyErr error
			restoredIDs, applyErr = redoCollectionChangeTx(ctx, conn, redoneID, payload)
			if applyErr != nil {
				return applyErr
			}
		} else if entityKind == entityKindFolderPlace {
			var applyErr error
			restoredIDs, applyErr = applyPlacePayloadTx(ctx, conn, payload, false, now)
			if applyErr != nil {
				return applyErr
			}
		} else if entityKind == entityKindTrash {
			var applyErr error
			restoredIDs, applyErr = applyTrashPayloadTx(ctx, conn, payload, false, now, redoneID)
			if applyErr != nil {
				return applyErr
			}
		} else {
			var snaps []domain.AssetUndoSnapshot
			if err := json.Unmarshal([]byte(payload), &snaps); err != nil {
				return domain.WrapError(domain.ErrInternal, "corrupt redo payload", err)
			}
			if len(snaps) == 0 {
				return domain.NewError(domain.ErrNotFound, "no redoable snapshot payload")
			}
			var applyErr error
			restoredIDs, applyErr = applyAssetSnapshotsTx(ctx, conn, redoneID, undoPayloadColumn, snaps, now)
			if applyErr != nil {
				return applyErr
			}
			if err := replayFoldersTx(ctx, conn, redoneID, undoPayloadColumn, snaps); err != nil {
				return err
			}
		}
		_, err := conn.ExecContext(ctx, `UPDATE change_log SET undone=0, undone_at='' WHERE id=?`, redoneID)
		return err
	})
	return redoneID, restoredIDs, err
}

// applyAssetSnapshotsTx writes the state a change noted for each asset. What the other direction of the change puts in
// the trash, this one takes out again. Anything else stays where it lies: undoing an old tag must not bring back what was
// thrown away since.
func applyAssetSnapshotsTx(ctx context.Context, conn *sql.Conn, changeID, otherColumn string, snaps []domain.AssetUndoSnapshot, now string) ([]string, error) {
	var raw string
	if err := conn.QueryRowContext(ctx, `SELECT `+otherColumn+` FROM change_log WHERE id=?`, changeID).Scan(&raw); err != nil {
		return nil, err
	}
	var other []domain.AssetUndoSnapshot
	if err := json.Unmarshal([]byte(raw), &other); err != nil {
		return nil, domain.WrapError(domain.ErrInternal, "corrupt change payload", err)
	}
	takesOut := make(map[string]bool, len(other))
	for _, snap := range other {
		takesOut[snap.AssetID] = snap.Deleted
	}
	restoredIDs := make([]string, 0, len(snaps))
	for _, snap := range snaps {
		if snap.Deleted {
			var rowID int64
			_ = conn.QueryRowContext(ctx, `SELECT rowid FROM assets WHERE id=?`, snap.AssetID).Scan(&rowID)
			// One that lies in the trash already stays there as it went in.
			if _, err := conn.ExecContext(ctx, `UPDATE assets SET deleted_at=?,trash_root='',updated_at=?,revision=revision+1 WHERE id=? AND deleted_at IS NULL`, now, now, snap.AssetID); err != nil {
				return nil, err
			}
			_, _ = conn.ExecContext(ctx, `DELETE FROM asset_fts WHERE rowid=?`, rowID)
			restoredIDs = append(restoredIDs, snap.AssetID)
			continue
		}
		if takesOut[snap.AssetID] {
			if _, err := conn.ExecContext(ctx, `UPDATE assets SET deleted_at=NULL,trash_root='' WHERE id=?`, snap.AssetID); err != nil {
				return nil, err
			}
		}
		if !snap.FoldersOnly {
			if _, err := conn.ExecContext(ctx, `UPDATE assets SET stage=?,rating=?,qa_status=?,revision=revision+1,updated_at=? WHERE id=?`, string(snap.Stage), snap.Rating, string(snap.QA), now, snap.AssetID); err != nil {
				return nil, err
			}
			_, _ = conn.ExecContext(ctx, `DELETE FROM asset_tags WHERE asset_id=?`, snap.AssetID)
			for _, t := range snap.Tags {
				_, _ = conn.ExecContext(ctx, `INSERT OR IGNORE INTO asset_tags(asset_id,ns,value) VALUES(?,?,?)`, snap.AssetID, t.NS, t.Value)
			}
		}
		_ = refreshAssetRevisionAndFTS(ctx, conn, snap.AssetID, now)
		restoredIDs = append(restoredIDs, snap.AssetID)
	}
	return restoredIDs, nil
}

func insertChangeLogTx(ctx context.Context, conn *sql.Conn, actor, summary string, affected int, undoJSON string) (string, error) {
	return insertChangeLogWithRedoTx(ctx, conn, actor, summary, affected, undoJSON, "[]")
}

func insertChangeLogWithRedoTx(ctx context.Context, conn *sql.Conn, actor, summary string, affected int, undoJSON, redoJSON string) (string, error) {
	return insertChangeLogWithEntityTx(ctx, conn, "asset", actor, summary, affected, undoJSON, redoJSON)
}

func insertChangeLogWithEntityTx(ctx context.Context, conn *sql.Conn, entityKind, actor, summary string, affected int, undoJSON, redoJSON string) (string, error) {
	id := NewChangeID()
	if strings.TrimSpace(entityKind) == "" {
		entityKind = "asset"
	}
	if _, err := conn.ExecContext(ctx, `INSERT INTO change_log(id,actor,summary,affected_count,undo_payload_json,redo_payload_json,entity_kind,undone,undone_at,created_at) VALUES(?,?,?,?,?,?,?,0,'',?)`, id, actor, summary, affected, undoJSON, redoJSON, entityKind, formatTime(time.Now().UTC())); err != nil {
		return "", err
	}
	_, _ = conn.ExecContext(ctx, `DELETE FROM change_log WHERE id NOT IN (SELECT id FROM change_log ORDER BY created_at DESC LIMIT ?)`, maxChangeLogRetention)
	return id, nil
}

func captureAssetSnapshots(ctx context.Context, conn *sql.Conn, ids []string) ([]domain.AssetUndoSnapshot, error) {
	tagMap, err := loadAssetsTagsBatch(ctx, conn, ids)
	if err != nil {
		return nil, err
	}
	snaps := make([]domain.AssetUndoSnapshot, 0, len(ids))
	for _, id := range ids {
		var stage, qa string
		var rating int
		if conn.QueryRowContext(ctx, `SELECT stage,rating,qa_status FROM assets WHERE id=?`, id).Scan(&stage, &rating, &qa) == nil {
			snaps = append(snaps, domain.AssetUndoSnapshot{AssetID: id, Stage: domain.AssetStage(stage), Rating: rating, QA: domain.QAStatus(qa), Tags: tagMap[id]})
		}
	}
	return snaps, nil
}

func refreshAssetRevisionAndFTS(ctx context.Context, conn *sql.Conn, assetID, now string) error {
	var rowID int64
	var title, note, summary, excerpt string
	if conn.QueryRowContext(ctx, `SELECT rowid,title,note,summary,excerpt FROM assets WHERE id=? AND deleted_at IS NULL`, assetID).Scan(&rowID, &title, &note, &summary, &excerpt) != nil {
		return nil
	}
	_, _ = conn.ExecContext(ctx, `UPDATE assets SET revision=revision+1,updated_at=? WHERE id=?`, now, assetID)
	tags, _ := loadAssetTags(ctx, conn, assetID)
	_, _ = conn.ExecContext(ctx, `DELETE FROM asset_fts WHERE rowid=?`, rowID)
	_, err := conn.ExecContext(ctx, `INSERT INTO asset_fts(rowid,title,note,tags) VALUES(?,?,?,?)`, rowID, title, strings.TrimSpace(note+" "+summary+" "+excerpt), formatTagsForFTS(tags))
	return err
}
