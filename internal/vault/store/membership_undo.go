package store

// Folders in a batch change. The change notes what it really did to each asset, so undo takes back exactly that and redo
// does it again. What an undo or a redo really did is written down for the other direction, as collections_undo.go does.

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"slices"
	"strings"

	"github.com/yeisme/weft/internal/domain"
)

const (
	undoPayloadColumn = "undo_payload_json"
	redoPayloadColumn = "redo_payload_json"
)

// places is where assets sit in some folders: asset id, folder id, position.
type places map[string]map[string]float64

func folderPlaces(ctx context.Context, conn *sql.Conn, assetIDs []string, folderIDs ...string) (places, error) {
	out := places{}
	for _, folder := range folderIDs {
		if folder == "" {
			continue
		}
		for _, asset := range assetIDs {
			position, found, err := folderPosition(ctx, conn, folder, asset)
			if err != nil {
				return nil, err
			}
			if !found {
				continue
			}
			if out[asset] == nil {
				out[asset] = map[string]float64{}
			}
			out[asset][folder] = position
		}
	}
	return out, nil
}

func folderPosition(ctx context.Context, conn *sql.Conn, folderID, assetID string) (float64, bool, error) {
	var position float64
	err := conn.QueryRowContext(ctx, `SELECT position FROM collection_items WHERE collection_id=? AND asset_id=?`, folderID, assetID).Scan(&position)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, false, nil
	}
	return position, err == nil, err
}

// noteFolderChanges writes into each snapshot how to get from the places now back to the places wanted.
func noteFolderChanges(snaps []domain.AssetUndoSnapshot, wanted, now places) {
	for i := range snaps {
		id := snaps[i].AssetID
		for folder, position := range wanted[id] {
			if _, there := now[id][folder]; !there {
				snaps[i].Join = append(snaps[i].Join, domain.FolderPlace{CollectionID: folder, Position: position})
			}
		}
		for folder := range now[id] {
			if _, keep := wanted[id][folder]; !keep {
				snaps[i].Leave = append(snaps[i].Leave, folder)
			}
		}
		slices.SortFunc(snaps[i].Join, func(a, b domain.FolderPlace) int { return strings.Compare(a.CollectionID, b.CollectionID) })
		slices.Sort(snaps[i].Leave)
	}
}

func markFoldersOnly(payloads ...[]domain.AssetUndoSnapshot) {
	for _, snaps := range payloads {
		for i := range snaps {
			snaps[i].FoldersOnly = true
		}
	}
}

// replayFoldersTx does the folder part of an undo or a redo and writes how to reverse it into the other payload.
func replayFoldersTx(ctx context.Context, conn *sql.Conn, changeID, otherColumn string, snaps []domain.AssetUndoSnapshot) error {
	var raw string
	if err := conn.QueryRowContext(ctx, `SELECT `+otherColumn+` FROM change_log WHERE id=?`, changeID).Scan(&raw); err != nil {
		return err
	}
	var other []domain.AssetUndoSnapshot
	if err := json.Unmarshal([]byte(raw), &other); err != nil {
		return domain.WrapError(domain.ErrInternal, "corrupt change payload", err)
	}
	stands, err := standingFolders(ctx, conn, snaps, other)
	if err != nil {
		return err
	}
	done := map[string]domain.AssetUndoSnapshot{} // by asset: the Join and Leave that reverse what was done
	for _, snap := range snaps {
		join, leave, err := changeFoldersTx(ctx, conn, snap, stands)
		if err != nil {
			return err
		}
		done[snap.AssetID] = domain.AssetUndoSnapshot{Join: join, Leave: leave}
	}
	changed := false
	for i := range other {
		back := done[other[i].AssetID]
		changed = changed || len(other[i].Join)+len(other[i].Leave)+len(back.Join)+len(back.Leave) > 0
		// What is noted about a folder that is not there stays as it is: the folder may come back.
		join := slices.DeleteFunc(other[i].Join, func(p domain.FolderPlace) bool { return stands[p.CollectionID] })
		leave := slices.DeleteFunc(other[i].Leave, func(id string) bool { return stands[id] })
		other[i].Join, other[i].Leave = append(join, back.Join...), append(leave, back.Leave...)
	}
	if !changed {
		return nil
	}
	fresh, err := json.Marshal(other)
	if err != nil {
		return err
	}
	_, err = conn.ExecContext(ctx, `UPDATE change_log SET `+otherColumn+`=? WHERE id=?`, string(fresh), changeID)
	return err
}

// standingFolders says which of the folders the payloads name are in use now. One in the trash may come back later.
func standingFolders(ctx context.Context, conn *sql.Conn, payloads ...[]domain.AssetUndoSnapshot) (map[string]bool, error) {
	var named []string
	for _, snaps := range payloads {
		for _, snap := range snaps {
			named = append(named, snap.Leave...)
			for _, place := range snap.Join {
				named = append(named, place.CollectionID)
			}
		}
	}
	slices.Sort(named)
	stands := map[string]bool{}
	for _, id := range slices.Compact(named) {
		var n int
		if err := conn.QueryRowContext(ctx, `SELECT COUNT(*) FROM collections WHERE id=? AND deleted_at=''`, id).Scan(&n); err != nil {
			return nil, err
		}
		stands[id] = n > 0
	}
	return stands, nil
}

// changeFoldersTx takes one asset out of folders and files it into others, and returns how to reverse what it really did.
// A folder or an asset that is gone is skipped, and so is one that is no longer, or already, where the change would put it.
func changeFoldersTx(ctx context.Context, conn *sql.Conn, snap domain.AssetUndoSnapshot, stands map[string]bool) (join []domain.FolderPlace, leave []string, err error) {
	for _, folder := range snap.Leave {
		if !stands[folder] {
			continue
		}
		position, found, err := folderPosition(ctx, conn, folder, snap.AssetID)
		if err != nil {
			return nil, nil, err
		}
		if !found {
			continue
		}
		if _, err := conn.ExecContext(ctx, `DELETE FROM collection_items WHERE collection_id=? AND asset_id=?`, folder, snap.AssetID); err != nil {
			return nil, nil, err
		}
		join = append(join, domain.FolderPlace{CollectionID: folder, Position: position})
	}
	for _, place := range snap.Join {
		if !stands[place.CollectionID] {
			continue
		}
		res, err := conn.ExecContext(ctx, `INSERT OR IGNORE INTO collection_items(collection_id,asset_id,position) SELECT ?,id,? FROM assets WHERE id=?`,
			place.CollectionID, place.Position, snap.AssetID)
		if err != nil {
			return nil, nil, err
		}
		if n, err := res.RowsAffected(); err != nil {
			return nil, nil, err
		} else if n > 0 {
			leave = append(leave, place.CollectionID)
		}
	}
	return join, leave, nil
}
