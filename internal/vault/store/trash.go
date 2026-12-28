package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/pkg/apitypes"
)

const (
	entityKindTrash = "trash"
	// maxTrashIDs bounds the IDs in one request.
	maxTrashIDs = 5000
	// trashPage is how many asset entries a page of the trash list holds when nobody says, trashPageMax the most
	// somebody can ask for. Folders all come on the first page.
	trashPage    = 60
	trashPageMax = 200
	// trashFolderPreviews is how many small pictures a folder in the trash shows.
	trashFolderPreviews = 4
	// trashEvidenceReason says why an asset stayed when the trash was emptied.
	trashEvidenceReason = "evidence"
)

// trashRowState is one row of assets or collections as a trash step found and left it. The times are the stored text.
type trashRowState struct {
	DeletedAt string  `json:"deleted_at"`
	TrashRoot string  `json:"trash_root"`
	ParentID  string  `json:"parent_id,omitempty"` // folders only
	Position  float64 `json:"position,omitempty"`  // folders only
}

// trashRow is one row a trash step touched, with its state before and after.
type trashRow struct {
	Kind   string        `json:"kind"` // "asset" | "folder"
	ID     string        `json:"id"`
	Name   string        `json:"name,omitempty"`
	Smart  bool          `json:"smart,omitempty"`
	Before trashRowState `json:"before"`
	After  trashRowState `json:"after"`
}

// trashMembership is a folder an asset was filed into by a restore with "into". Added is false when the asset was
// already in that folder, so undo does not take a membership away that the step did not give.
type trashMembership struct {
	CollectionID string  `json:"collection_id"`
	AssetID      string  `json:"asset_id"`
	Position     float64 `json:"position"`
	Added        bool    `json:"added,omitempty"`
}

// trashPayload is what the change log keeps for one trash step.
type trashPayload struct {
	Rows        []trashRow        `json:"rows"`
	Memberships []trashMembership `json:"memberships,omitempty"`
	// KeepSubfolders says the step moved the subfolders up, as DELETE /vault/collections/{id} does.
	KeepSubfolders bool `json:"keep_subfolders,omitempty"`
}

// TrashSpec says what goes into the trash in one step.
type TrashSpec struct {
	AssetIDs       []string
	FolderIDs      []string
	WithAssets     bool
	KeepSubfolders bool
	Actor          string
}

// TrashResult says what went in.
type TrashResult struct {
	ChangeID   string
	AssetIDs   []string // the assets that went, those taken along with a folder included
	FolderIDs  []string // the folders that went, subfolders included
	KeptAssets int      // lie in the folders and in another one as well, so they stayed
}

// RestoreSpec says what comes back. A folder brings back everything that carries its ID as trash_root.
type RestoreSpec struct {
	AssetIDs  []string
	FolderIDs []string
	All       bool
	Into      string
	Actor     string
}

// RestoreResult says what came back.
type RestoreResult struct {
	ChangeID        string
	RestoredIDs     []string // assets
	RestoredFolders []string
}

// PurgeSpec says what is deleted for good. It cannot be undone.
type PurgeSpec struct {
	AssetIDs  []string
	FolderIDs []string
	All       bool
	// Before is required with All: the newest deleted_at the person has seen. What came in later stays.
	Before string
}

// PurgeTarget is one entry of the trash to delete for good.
type PurgeTarget struct {
	Kind string // "asset" | "folder"
	ID   string
}

// PurgeResult says what really went. The rows are gone; the caller removes the files.
type PurgeResult struct {
	AssetCount  int
	FolderCount int
	// FreedBytes is what the files weighed, by what the database recorded.
	FreedBytes int64
	// Unreferenced are content hashes that nothing holds any more: no asset, trashed or not, no prototype, no card.
	Unreferenced     []string
	TouchedFolderIDs []string // folders in use whose memberships changed
	Kept             []apitypes.TrashKeptDTO
}

func dedupeIDs(ids []string) ([]string, error) {
	out := make([]string, 0, len(ids))
	seen := make(map[string]struct{}, len(ids))
	for _, id := range ids {
		id = strings.TrimSpace(id)
		if id == "" {
			continue
		}
		if _, dup := seen[id]; dup {
			continue
		}
		seen[id] = struct{}{}
		out = append(out, id)
	}
	if len(out) > maxTrashIDs {
		return nil, domain.NewError(domain.ErrInvalidArgument, fmt.Sprintf("at most %d things can be moved in one request", maxTrashIDs))
	}
	return out, nil
}

func placeholders(n int) string {
	if n == 0 {
		return "NULL"
	}
	return strings.TrimSuffix(strings.Repeat("?,", n), ",")
}

func toAny(ss []string) []any {
	out := make([]any, len(ss))
	for i, s := range ss {
		out[i] = s
	}
	return out
}

func actorOrDefault(actor string) string {
	if a := strings.TrimSpace(actor); a != "" {
		return a
	}
	return "user"
}

// folderRowTx reads the state of one folder. sql.ErrNoRows when there is none.
func folderRowTx(ctx context.Context, conn *sql.Conn, id string) (name string, kind string, state trashRowState, err error) {
	var deleted, root, parent string
	var pos float64
	err = conn.QueryRowContext(ctx, `SELECT name,kind,deleted_at,trash_root,parent_id,position FROM collections WHERE id=?`, id).Scan(&name, &kind, &deleted, &root, &parent, &pos)
	state = trashRowState{DeletedAt: deleted, TrashRoot: root, ParentID: strings.TrimSpace(parent), Position: pos}
	return name, kind, state, err
}

// assetRowTx reads the state of one asset. sql.ErrNoRows when there is none. deleted_at is NULL in use, a text in the trash.
func assetRowTx(ctx context.Context, conn *sql.Conn, id string) (title string, state trashRowState, err error) {
	var deleted sql.NullString
	var root string
	err = conn.QueryRowContext(ctx, `SELECT title,deleted_at,trash_root FROM assets WHERE id=?`, id).Scan(&title, &deleted, &root)
	state = trashRowState{DeletedAt: deleted.String, TrashRoot: root}
	return title, state, err
}

// descendantsTx lists every folder below the given ones, each once, without recursion: a loop with a visited set.
func descendantsTx(ctx context.Context, conn *sql.Conn, roots []string) ([]string, error) {
	visited := make(map[string]bool, len(roots))
	frontier := make([]string, 0, len(roots))
	for _, r := range roots {
		if !visited[r] {
			visited[r] = true
			frontier = append(frontier, r)
		}
	}
	var out []string
	for len(frontier) > 0 {
		rows, err := conn.QueryContext(ctx, `SELECT id FROM collections WHERE parent_id IN (`+placeholders(len(frontier))+`)`, toAny(frontier)...)
		if err != nil {
			return nil, err
		}
		var next []string
		for rows.Next() {
			var id string
			if err := rows.Scan(&id); err != nil {
				rows.Close()
				return nil, err
			}
			if !visited[id] {
				visited[id] = true
				next = append(next, id)
				out = append(out, id)
			}
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return nil, err
		}
		frontier = next
	}
	return out, nil
}

// rootOfDescendant walks up from a folder until it reaches one of the roots. A loop with a visited set, so a cycle in
// old data cannot hang it.
func rootOfDescendant(ctx context.Context, conn *sql.Conn, id string, roots map[string]bool) (string, error) {
	cur, seen := id, map[string]bool{}
	for cur != "" && !seen[cur] {
		if roots[cur] {
			return cur, nil
		}
		seen[cur] = true
		var parent string
		err := conn.QueryRowContext(ctx, `SELECT parent_id FROM collections WHERE id=?`, cur).Scan(&parent)
		if errors.Is(err, sql.ErrNoRows) {
			return "", nil
		}
		if err != nil {
			return "", err
		}
		cur = strings.TrimSpace(parent)
	}
	return "", nil
}

// Trash puts assets and folders in the trash. A folder goes whole: its subfolders and, with WithAssets, the assets that
// lie in no other folder in use go along and carry its ID as trash_root. With KeepSubfolders the subfolders move up
// first and stay. Everything in the call is one step to undo.
func (s *Store) Trash(ctx context.Context, spec TrashSpec) (TrashResult, error) {
	assetIDs, err := dedupeIDs(spec.AssetIDs)
	if err != nil {
		return TrashResult{}, err
	}
	folderIDs, err := dedupeIDs(spec.FolderIDs)
	if err != nil {
		return TrashResult{}, err
	}
	if len(assetIDs)+len(folderIDs) > maxTrashIDs {
		return TrashResult{}, domain.NewError(domain.ErrInvalidArgument, fmt.Sprintf("at most %d things can be moved in one request", maxTrashIDs))
	}
	if len(assetIDs)+len(folderIDs) == 0 {
		return TrashResult{}, nil
	}
	actor := actorOrDefault(spec.Actor)
	return s.trashTx(ctx, spec, assetIDs, folderIDs, actor, nil)
}

// trashTx is the body of Trash, in one transaction. before runs first in that transaction when given, so a caller can
// still refuse the whole step.
func (s *Store) trashTx(ctx context.Context, spec TrashSpec, assetIDs, folderIDs []string, actor string, before func(conn *sql.Conn) error) (TrashResult, error) {
	var res TrashResult
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		if before != nil {
			if err := before(conn); err != nil {
				return err
			}
		}
		now := formatTime(time.Now().UTC())
		p := trashPayload{}

		// The folders asked for. One already in the trash is left alone.
		var roots []string
		for _, id := range folderIDs {
			name, kind, st, err := folderRowTx(ctx, conn, id)
			if errors.Is(err, sql.ErrNoRows) {
				continue
			}
			if err != nil {
				return err
			}
			if st.DeletedAt != "" {
				continue
			}
			roots = append(roots, id)
			p.Rows = append(p.Rows, trashRow{Kind: "folder", ID: id, Name: name, Smart: kind == string(domain.CollectionSmart), Before: st})
		}
		rootSet := make(map[string]bool, len(roots))
		for _, id := range roots {
			rootSet[id] = true
		}
		group := append([]string{}, roots...) // the folders that go
		if len(roots) > 0 {
			below, err := descendantsTx(ctx, conn, roots)
			if err != nil {
				return err
			}
			for _, id := range below {
				name, kind, st, err := folderRowTx(ctx, conn, id)
				if err != nil {
					return err
				}
				if st.DeletedAt != "" {
					continue // already in the trash on its own: it stays an entry of its own
				}
				if spec.KeepSubfolders {
					continue // moves up below, and stays
				}
				group = append(group, id)
				p.Rows = append(p.Rows, trashRow{Kind: "folder", ID: id, Name: name, Smart: kind == string(domain.CollectionSmart), Before: st})
			}
		}
		// The assets that go along: in the group's folders and in no other folder in use.
		var taken []string
		if spec.WithAssets && len(group) > 0 {
			var err error
			taken, res.KeptAssets, err = assetsToTakeAlongTx(ctx, conn, group)
			if err != nil {
				return err
			}
			for _, id := range taken {
				title, st, err := assetRowTx(ctx, conn, id)
				if err != nil {
					return err
				}
				p.Rows = append(p.Rows, trashRow{Kind: "asset", ID: id, Name: title, Before: st})
			}
		}
		// The assets asked for.
		for _, id := range assetIDs {
			title, st, err := assetRowTx(ctx, conn, id)
			if errors.Is(err, sql.ErrNoRows) {
				continue
			}
			if err != nil {
				return err
			}
			if st.DeletedAt != "" {
				continue
			}
			taken = append(taken, id)
			p.Rows = append(p.Rows, trashRow{Kind: "asset", ID: id, Name: title, Before: st})
		}
		if len(p.Rows) == 0 {
			return nil
		}
		// Which root each row goes with. A folder that leads a group is its own root.
		rootFor := make(map[string]string, len(p.Rows))
		for _, row := range p.Rows {
			switch {
			case row.Kind == "folder" && rootSet[row.ID]:
				rootFor[row.ID] = row.ID
			case row.Kind == "folder":
				r, err := rootOfDescendant(ctx, conn, row.ID, rootSet)
				if err != nil {
					return err
				}
				rootFor[row.ID] = r
			}
		}
		if len(taken) > 0 && len(roots) > 0 {
			// An asset goes with the root of a folder it lies in. Asked by the folders: a folder can hold more assets than
			// one statement takes parameters.
			going := make(map[string]bool, len(taken))
			for _, id := range taken {
				going[id] = true
			}
			rows, err := conn.QueryContext(ctx, `SELECT asset_id,collection_id FROM collection_items WHERE collection_id IN (`+placeholders(len(group))+`)`, toAny(group)...)
			if err != nil {
				return err
			}
			assigned := map[string]bool{}
			for rows.Next() {
				var aid, cid string
				if err := rows.Scan(&aid, &cid); err != nil {
					rows.Close()
					return err
				}
				if !going[aid] || assigned[aid] {
					continue
				}
				if r, ok := rootFor[cid]; ok && r != "" {
					rootFor[aid], assigned[aid] = r, true
				}
			}
			rows.Close()
			if err := rows.Err(); err != nil {
				return err
			}
		}
		// Write it.
		for i := range p.Rows {
			row := &p.Rows[i]
			root := rootFor[row.ID]
			row.After = trashRowState{DeletedAt: now, TrashRoot: root, ParentID: row.Before.ParentID, Position: row.Before.Position}
			if row.Kind == "folder" {
				if _, err := conn.ExecContext(ctx, `UPDATE collections SET deleted_at=?,trash_root=?,revision=revision+1,updated_at=? WHERE id=?`, now, root, now, row.ID); err != nil {
					return err
				}
				res.FolderIDs = append(res.FolderIDs, row.ID)
			} else {
				if _, err := conn.ExecContext(ctx, `UPDATE assets SET deleted_at=?,trash_root=?,revision=revision+1,updated_at=? WHERE id=?`, now, root, now, row.ID); err != nil {
					return err
				}
				var rowID int64
				_ = conn.QueryRowContext(ctx, `SELECT rowid FROM assets WHERE id=?`, row.ID).Scan(&rowID)
				_, _ = conn.ExecContext(ctx, `DELETE FROM asset_fts WHERE rowid=?`, rowID)
				res.AssetIDs = append(res.AssetIDs, row.ID)
			}
		}
		// keep_subfolders: the direct children in use of each root move up to its parent, to the end of that level.
		p.KeepSubfolders = spec.KeepSubfolders
		if spec.KeepSubfolders {
			for _, id := range roots {
				if err := moveChildrenUpTx(ctx, conn, id, now, &p); err != nil {
					return err
				}
			}
		}
		raw, err := json.Marshal(p)
		if err != nil {
			return err
		}
		// The route that moves subfolders up keeps the wording its history always had.
		verb := "Moved"
		if spec.KeepSubfolders {
			verb = "Deleted"
		}
		res.ChangeID, err = insertChangeLogWithEntityTx(ctx, conn, entityKindTrash, actor, trashSummary(verb, p.Rows), len(p.Rows), string(raw), string(raw))
		return err
	})
	if err != nil {
		return TrashResult{}, err
	}
	return res, nil
}

// trashSummary names what a step did, for the history. Deleting one folder keeps the wording it always had.
func trashSummary(verb string, rows []trashRow) string {
	folders, assets, movedUp := 0, 0, 0
	for _, r := range rows {
		switch {
		case r.Kind == "asset":
			assets++
		case r.Before.DeletedAt == "" && r.After.DeletedAt == "":
			movedUp++
		default:
			folders++
		}
	}
	if folders == 1 && assets == 0 {
		for _, r := range rows {
			if r.Kind == "folder" && r.After.DeletedAt != "" {
				noun := "folder"
				if r.Smart {
					noun = "smart folder"
				}
				if verb == "Moved" {
					return fmt.Sprintf("Moved %s %s to the trash", noun, r.Name)
				}
				return fmt.Sprintf("%s %s %s", verb, noun, r.Name)
			}
		}
	}
	noun := "things"
	switch {
	case assets == 0 && movedUp == 0:
		noun = "folders"
	case folders == 0 && movedUp == 0:
		noun = "assets"
	}
	if verb == "Deleted" {
		return fmt.Sprintf("%s %d %s", verb, folders+assets, noun)
	}
	return fmt.Sprintf("%s %d %s to the trash", verb, folders+assets, noun)
}

// moveChildrenUpTx moves the folders in use directly below one folder up to its parent, at the end of that level.
func moveChildrenUpTx(ctx context.Context, conn *sql.Conn, id, now string, p *trashPayload) error {
	var parent string
	if err := conn.QueryRowContext(ctx, `SELECT parent_id FROM collections WHERE id=?`, id).Scan(&parent); err != nil {
		return err
	}
	parent = strings.TrimSpace(parent)
	ids, err := loadStringCol(ctx, conn, `SELECT id FROM collections WHERE parent_id=? AND deleted_at='' ORDER BY position,created_at,id`, id)
	if err != nil {
		return err
	}
	pos, err := nextCollectionPositionTx(ctx, conn, parent, domain.CollectionFolder)
	if err != nil {
		return err
	}
	for _, child := range ids {
		name, _, before, err := folderRowTx(ctx, conn, child)
		if err != nil {
			return err
		}
		after := before
		after.ParentID, after.Position = parent, pos
		if _, err := conn.ExecContext(ctx, `UPDATE collections SET parent_id=?,position=?,revision=revision+1,updated_at=? WHERE id=?`, parent, pos, now, child); err != nil {
			return err
		}
		pos += collectionPositionStep
		p.Rows = append(p.Rows, trashRow{Kind: "folder", ID: child, Name: name, Before: before, After: after})
	}
	return nil
}

// assetsToTakeAlongTx returns the assets in use that lie in the given folders and in no other folder in use, and how
// many lie in another folder in use as well and so stay. One query: an asset goes when every folder in use it lies in
// is one of these.
func assetsToTakeAlongTx(ctx context.Context, conn *sql.Conn, folderIDs []string) ([]string, int, error) {
	// The list of folders appears twice in the statement, so it is given twice.
	args := append(append([]any{}, toAny(folderIDs)...), toAny(folderIDs)...)
	rows, err := conn.QueryContext(ctx, `
SELECT ci.asset_id,
       COUNT(DISTINCT c.id) AS live_folders,
       COUNT(DISTINCT CASE WHEN c.id IN (`+placeholders(len(folderIDs))+`) THEN c.id END) AS group_folders
FROM collection_items ci
JOIN collections c ON c.id=ci.collection_id AND c.deleted_at=''
WHERE ci.asset_id IN (SELECT id FROM assets WHERE deleted_at IS NULL)
  AND ci.asset_id IN (SELECT asset_id FROM collection_items WHERE collection_id IN (`+placeholders(len(folderIDs))+`))
GROUP BY ci.asset_id ORDER BY ci.asset_id`, args...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	var taken []string
	kept := 0
	for rows.Next() {
		var aid string
		var live, inG int
		if err := rows.Scan(&aid, &live, &inG); err != nil {
			return nil, 0, err
		}
		if inG == live {
			taken = append(taken, aid)
		} else {
			kept++
		}
	}
	return taken, kept, rows.Err()
}

// RestoreTrash puts things back where they were. A folder brings back everything that carries its ID as trash_root. It
// goes under its old parent; if that is in the trash or gone, under the nearest ancestor in use, otherwise to the top.
// Into files the assets in that folder as well and puts the folders under it. Everything is one step to undo.
func (s *Store) RestoreTrash(ctx context.Context, spec RestoreSpec) (RestoreResult, error) {
	assetIDs, err := dedupeIDs(spec.AssetIDs)
	if err != nil {
		return RestoreResult{}, err
	}
	folderIDs, err := dedupeIDs(spec.FolderIDs)
	if err != nil {
		return RestoreResult{}, err
	}
	into := strings.TrimSpace(spec.Into)
	if len(assetIDs)+len(folderIDs) == 0 && !spec.All {
		return RestoreResult{}, nil
	}
	actor := actorOrDefault(spec.Actor)
	var res RestoreResult
	err = s.withWriteTx(ctx, func(conn *sql.Conn) error {
		now := formatTime(time.Now().UTC())
		p := trashPayload{}
		if spec.All {
			assetIDs, err = loadStringCol(ctx, conn, `SELECT id FROM assets WHERE deleted_at IS NOT NULL AND trash_root='' ORDER BY deleted_at,id`)
			if err != nil {
				return err
			}
			folderIDs, err = loadStringCol(ctx, conn, `SELECT id FROM collections WHERE deleted_at!='' AND trash_root=id ORDER BY deleted_at,id`)
			if err != nil {
				return err
			}
		}
		if into != "" {
			var kind string
			err := conn.QueryRowContext(ctx, `SELECT kind FROM collections WHERE id=? AND deleted_at=''`, into).Scan(&kind)
			if errors.Is(err, sql.ErrNoRows) {
				return domain.NewError(domain.ErrNotFound, "folder to put things into not found")
			}
			if err != nil {
				return err
			}
			if kind == string(domain.CollectionSmart) {
				return domain.NewError(domain.ErrInvalidArgument, "things cannot be put into a smart folder")
			}
		}
		seenAsset := map[string]bool{}
		// Folders first: each brings back what went with it.
		for _, fid := range folderIDs {
			name, _, st, err := folderRowTx(ctx, conn, fid)
			if errors.Is(err, sql.ErrNoRows) || (err == nil && st.DeletedAt == "") {
				continue // gone for good, or already back
			}
			if err != nil {
				return err
			}
			// Everything that went with it, or, for a folder inside another one, the branch that starts here.
			part, err := trashPartTx(ctx, conn, fid)
			if err != nil {
				return err
			}
			parent := st.ParentID
			if into != "" {
				parent = into
			} else {
				parent = restoreParentTx(ctx, conn, st.ParentID)
			}
			if err := restoreFolderRowTx(ctx, conn, fid, name, st, parent, now, &p); err != nil {
				return err
			}
			res.RestoredFolders = append(res.RestoredFolders, fid)
			// The folders below it stay where they were, under folders that are coming back too.
			for _, sid := range part.Folders[1:] {
				sname, _, sst, err := folderRowTx(ctx, conn, sid)
				if err != nil {
					return err
				}
				if err := restoreFolderRowTx(ctx, conn, sid, sname, sst, sst.ParentID, now, &p); err != nil {
					return err
				}
				res.RestoredFolders = append(res.RestoredFolders, sid)
			}
			for _, aid := range part.Assets {
				if seenAsset[aid] {
					continue
				}
				seenAsset[aid] = true
				ok, err := restoreAssetRowTx(ctx, conn, aid, now, &p)
				if err != nil {
					return err
				}
				if ok {
					res.RestoredIDs = append(res.RestoredIDs, aid)
				}
			}
		}
		for _, id := range assetIDs {
			if seenAsset[id] {
				continue
			}
			seenAsset[id] = true
			ok, err := restoreAssetRowTx(ctx, conn, id, now, &p)
			if err != nil {
				return err
			}
			if ok {
				res.RestoredIDs = append(res.RestoredIDs, id)
			}
		}
		if len(p.Rows) == 0 {
			return nil
		}
		// into: file the assets that came back in that folder as well.
		if into != "" {
			for _, id := range res.RestoredIDs {
				res2, err := conn.ExecContext(ctx, `INSERT OR IGNORE INTO collection_items(collection_id,asset_id,position) VALUES(?,?,(SELECT COALESCE(MAX(position),0) FROM collection_items WHERE collection_id=?))`, into, id, into)
				if err != nil {
					return err
				}
				n, _ := res2.RowsAffected()
				var pos float64
				_ = conn.QueryRowContext(ctx, `SELECT position FROM collection_items WHERE collection_id=? AND asset_id=?`, into, id).Scan(&pos)
				p.Memberships = append(p.Memberships, trashMembership{CollectionID: into, AssetID: id, Position: pos, Added: n > 0})
			}
			if _, err := conn.ExecContext(ctx, `UPDATE collections SET revision=revision+1,updated_at=? WHERE id=?`, now, into); err != nil {
				return err
			}
		}
		raw, err := json.Marshal(p)
		if err != nil {
			return err
		}
		summary := fmt.Sprintf("Put back %d assets and %d folders", len(res.RestoredIDs), len(res.RestoredFolders))
		switch {
		case len(res.RestoredFolders) == 0:
			summary = fmt.Sprintf("Put back %d assets", len(res.RestoredIDs))
		case len(res.RestoredIDs) == 0:
			summary = fmt.Sprintf("Put back %d folders", len(res.RestoredFolders))
		}
		res.ChangeID, err = insertChangeLogWithEntityTx(ctx, conn, entityKindTrash, actor, summary, len(p.Rows), string(raw), string(raw))
		return err
	})
	if err != nil {
		return RestoreResult{}, err
	}
	return res, nil
}

// restoreFolderRowTx brings one folder back under a parent.
func restoreFolderRowTx(ctx context.Context, conn *sql.Conn, id, name string, before trashRowState, parent, now string, p *trashPayload) error {
	after := before
	after.DeletedAt, after.TrashRoot, after.ParentID = "", "", parent
	if _, err := conn.ExecContext(ctx, `UPDATE collections SET deleted_at='',trash_root='',parent_id=?,revision=revision+1,updated_at=? WHERE id=?`, parent, now, id); err != nil {
		return err
	}
	p.Rows = append(p.Rows, trashRow{Kind: "folder", ID: id, Name: name, Before: before, After: after})
	return nil
}

// restoreAssetRowTx brings one asset back: in use again, in the folders it was in as far as these are in use. It says
// whether it was in the trash.
func restoreAssetRowTx(ctx context.Context, conn *sql.Conn, id, now string, p *trashPayload) (bool, error) {
	title, before, err := assetRowTx(ctx, conn, id)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	if before.DeletedAt == "" {
		return false, nil
	}
	if _, err := conn.ExecContext(ctx, `UPDATE assets SET deleted_at=NULL,trash_root='',revision=revision+1,updated_at=? WHERE id=?`, now, id); err != nil {
		return false, err
	}
	if err := refreshAssetRevisionAndFTS(ctx, conn, id, now); err != nil {
		return false, err
	}
	p.Rows = append(p.Rows, trashRow{Kind: "asset", ID: id, Name: title, Before: before, After: trashRowState{}})
	return true, nil
}

// restoreParentTx says where a folder goes back to: the old parent if it is in use, otherwise the nearest ancestor in
// use, otherwise the top level. A loop with a visited set.
func restoreParentTx(ctx context.Context, conn *sql.Conn, parentID string) string {
	cur, seen := strings.TrimSpace(parentID), map[string]bool{}
	for cur != "" && !seen[cur] {
		seen[cur] = true
		var deleted, next string
		err := conn.QueryRowContext(ctx, `SELECT deleted_at,parent_id FROM collections WHERE id=?`, cur).Scan(&deleted, &next)
		if errors.Is(err, sql.ErrNoRows) {
			return ""
		}
		if err != nil || deleted == "" {
			return cur
		}
		cur = strings.TrimSpace(next)
	}
	return ""
}

// applyTrashPayloadTx writes the state before the step (undo) or after it (redo). A row is left alone when it is no
// longer in the state the step left it in: somebody has done something else with it since. It returns the IDs touched.
// A redo that moves subfolders up, as the step did, takes along the ones made since and keeps them in the payload, so
// the next undo brings them back too.
func applyTrashPayloadTx(ctx context.Context, conn *sql.Conn, payload string, undo bool, now, changeID string) ([]string, error) {
	var p trashPayload
	if err := json.Unmarshal([]byte(payload), &p); err != nil {
		return nil, domain.WrapError(domain.ErrInternal, "corrupt trash undo payload", err)
	}
	var touched []string
	toTrash := []string{}
	// A folder that leads a group goes first, so that the rest finds it in the trash.
	rows := make([]trashRow, 0, len(p.Rows))
	for _, first := range []bool{true, false} {
		for _, row := range p.Rows {
			want := row.Before
			if !undo {
				want = row.After
			}
			if (want.DeletedAt != "" && want.TrashRoot == row.ID) == first {
				rows = append(rows, row)
			}
		}
	}
	for _, row := range rows {
		want, expect := row.Before, row.After
		if !undo {
			want, expect = row.After, row.Before
		}
		var current trashRowState
		var err error
		if row.Kind == "folder" {
			_, _, current, err = folderRowTx(ctx, conn, row.ID)
		} else {
			_, current, err = assetRowTx(ctx, conn, row.ID)
		}
		if errors.Is(err, sql.ErrNoRows) {
			continue // gone for good
		}
		if err != nil {
			return nil, err
		}
		if current.TrashRoot = expect.TrashRoot; current != expect {
			continue // somebody has done something else with it since
		}
		if want.DeletedAt != "" {
			if want.TrashRoot, err = trashPlaceTx(ctx, conn, row, want); err != nil {
				return nil, err
			}
		}
		if row.Kind == "folder" {
			parent := want.ParentID
			if want.DeletedAt == "" {
				// Coming back: under the old parent, or the nearest one in use when that is in the trash or gone.
				parent = restoreParentTx(ctx, conn, parent)
			} else {
				toTrash = append(toTrash, row.ID)
			}
			if _, err := conn.ExecContext(ctx, `UPDATE collections SET deleted_at=?,trash_root=?,parent_id=?,position=?,revision=revision+1,updated_at=? WHERE id=?`,
				want.DeletedAt, want.TrashRoot, parent, want.Position, now, row.ID); err != nil {
				return nil, err
			}
		} else {
			// In use is NULL in the database, and empty in the payload.
			deletedAt := any(want.DeletedAt)
			if want.DeletedAt == "" {
				deletedAt = nil
			}
			if _, err := conn.ExecContext(ctx, `UPDATE assets SET deleted_at=?,trash_root=?,revision=revision+1,updated_at=? WHERE id=?`, deletedAt, want.TrashRoot, now, row.ID); err != nil {
				return nil, err
			}
			if want.DeletedAt == "" {
				if err := refreshAssetRevisionAndFTS(ctx, conn, row.ID, now); err != nil {
					return nil, err
				}
			} else {
				var rowID int64
				_ = conn.QueryRowContext(ctx, `SELECT rowid FROM assets WHERE id=?`, row.ID).Scan(&rowID)
				_, _ = conn.ExecContext(ctx, `DELETE FROM asset_fts WHERE rowid=?`, rowID)
			}
		}
		touched = append(touched, row.ID)
	}
	// A redo of a step that moved subfolders up moves up the ones made below the folders since, and keeps them.
	if !undo && p.KeepSubfolders && len(toTrash) > 0 {
		before := len(p.Rows)
		for _, id := range toTrash {
			if err := moveChildrenUpTx(ctx, conn, id, now, &p); err != nil {
				return nil, err
			}
		}
		for _, row := range p.Rows[before:] {
			touched = append(touched, row.ID)
		}
		if fresh, err := json.Marshal(p); err == nil {
			_, _ = conn.ExecContext(ctx, `UPDATE change_log SET undo_payload_json=? WHERE id=?`, string(fresh), changeID)
		}
	}
	// Memberships "into" added go on undo, and come back on redo. One removed by hand since is not re-added blindly:
	// the INSERT below only adds it when the asset is in use.
	for _, m := range p.Memberships {
		if !m.Added {
			continue
		}
		if undo {
			if _, err := conn.ExecContext(ctx, `DELETE FROM collection_items WHERE collection_id=? AND asset_id=?`, m.CollectionID, m.AssetID); err != nil {
				return nil, err
			}
		} else {
			if _, err := conn.ExecContext(ctx, `INSERT OR IGNORE INTO collection_items(collection_id,asset_id,position) SELECT ?,id,? FROM assets WHERE id=? AND deleted_at IS NULL`, m.CollectionID, m.Position, m.AssetID); err != nil {
				return nil, err
			}
		}
	}
	return touched, nil
}

// ListTrash lists the trash: the entries on their own, and about the whole trash. "in" lists the inside of a folder.
// The assets of the page come back as well, in the order of the items, for the caller to describe them fully.
func (s *Store) ListTrash(ctx context.Context, in string, limit int, cursor string) (apitypes.ListTrashResponse, []domain.Asset, error) {
	if limit <= 0 {
		limit = trashPage
	}
	limit = min(limit, trashPageMax)
	offset := 0
	if c := strings.TrimSpace(cursor); c != "" {
		n, err := strconv.Atoi(c)
		if err != nil || n < 0 {
			return apitypes.ListTrashResponse{}, nil, domain.NewError(domain.ErrInvalidArgument, "invalid pagination cursor")
		}
		offset = n
	}
	tx, err := s.db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return apitypes.ListTrashResponse{}, nil, err
	}
	defer tx.Rollback()
	if strings.TrimSpace(in) != "" {
		return listTrashInTx(ctx, tx, strings.TrimSpace(in), offset, limit)
	}
	autoClear := trashAutoClearDaysTx(ctx, tx)
	resp := apitypes.ListTrashResponse{Items: []apitypes.TrashAssetDTO{}, Folders: []apitypes.TrashFolderDTO{}, AutoClearDays: autoClear}

	assetEntries, err := loadStringCol(ctx, tx, `SELECT id FROM assets WHERE deleted_at IS NOT NULL AND trash_root='' ORDER BY deleted_at DESC,id DESC`)
	if err != nil {
		return resp, nil, err
	}
	folderEntries, err := loadStringCol(ctx, tx, `SELECT id FROM collections WHERE deleted_at!='' AND trash_root=id ORDER BY deleted_at DESC,id DESC`)
	if err != nil {
		return resp, nil, err
	}
	resp.EntryCount = len(assetEntries) + len(folderEntries)
	// Folders all come on the first page; assets fill the pages after them.
	end := min(offset+limit, len(assetEntries))
	for _, id := range folderEntries {
		if offset > 0 {
			break
		}
		dto, err := trashFolderDTO(ctx, tx, id, autoClear)
		if err != nil {
			return resp, nil, err
		}
		resp.Folders = append(resp.Folders, dto)
	}
	var assets []domain.Asset
	for _, id := range assetEntries[offset:end] {
		dto, a, err := trashAssetDTO(ctx, tx, id, autoClear)
		if err != nil {
			return resp, nil, err
		}
		resp.Items = append(resp.Items, dto)
		assets = append(assets, a)
	}
	resp.Total = resp.EntryCount
	if end < len(assetEntries) {
		resp.NextCursor = strconv.Itoa(end)
	}
	if err := trashTotalsTx(ctx, tx, &resp); err != nil {
		return resp, nil, err
	}
	return resp, assets, nil
}

func listTrashInTx(ctx context.Context, q dbExecQuerier, folderID string, offset, limit int) (apitypes.ListTrashResponse, []domain.Asset, error) {
	autoClear := trashAutoClearDaysTx(ctx, q)
	resp := apitypes.ListTrashResponse{Items: []apitypes.TrashAssetDTO{}, Folders: []apitypes.TrashFolderDTO{}, AutoClearDays: autoClear}
	var deleted, root string
	if err := q.QueryRowContext(ctx, `SELECT deleted_at,trash_root FROM collections WHERE id=?`, folderID).Scan(&deleted, &root); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return resp, nil, domain.NewError(domain.ErrNotFound, "folder not found in the trash")
		}
		return resp, nil, err
	}
	if deleted == "" {
		return resp, nil, domain.NewError(domain.ErrNotFound, "folder is not in the trash")
	}
	if root == "" {
		root = folderID
	}
	subs, ids, err := trashInside(ctx, q, folderID, root)
	if err != nil {
		return resp, nil, err
	}
	here, err := trashFolderDTO(ctx, q, folderID, autoClear)
	if err != nil {
		return resp, nil, err
	}
	resp.Folder = &here
	if resp.Trail, err = trashTrailTx(ctx, q, folderID, root); err != nil {
		return resp, nil, err
	}
	resp.Total = len(ids) + len(subs)
	if offset == 0 {
		for _, id := range subs {
			dto, err := trashFolderDTO(ctx, q, id, autoClear)
			if err != nil {
				return resp, nil, err
			}
			resp.Folders = append(resp.Folders, dto)
		}
	}
	end := min(offset+limit, len(ids))
	var assets []domain.Asset
	for _, id := range ids[offset:end] {
		dto, a, err := trashAssetDTO(ctx, q, id, autoClear)
		if err != nil {
			return resp, nil, err
		}
		resp.Items = append(resp.Items, dto)
		assets = append(assets, a)
	}
	if end < len(ids) {
		resp.NextCursor = strconv.Itoa(end)
	}
	if err := trashTotalsTx(ctx, q, &resp); err != nil {
		return resp, nil, err
	}
	return resp, assets, nil
}

// trashTotalsTx fills in the numbers about the whole trash, whatever part was asked for.
func trashTotalsTx(ctx context.Context, q dbExecQuerier, resp *apitypes.ListTrashResponse) error {
	// Entries on their own: assets that went alone, and folders that lead a group.
	var loneAssets, leadFolders int
	err := q.QueryRowContext(ctx, `SELECT
	  (SELECT COUNT(*) FROM assets WHERE deleted_at IS NOT NULL),
	  (SELECT COUNT(*) FROM collections WHERE deleted_at!=''),
	  (SELECT COALESCE(SUM(b.size),0) FROM blobs b
	    WHERE EXISTS (SELECT 1 FROM assets a WHERE a.blob_sha256=b.sha256 AND a.deleted_at IS NOT NULL)
	      AND NOT EXISTS (SELECT 1 FROM assets a WHERE a.blob_sha256=b.sha256 AND a.deleted_at IS NULL)),
	  (SELECT COUNT(*) FROM assets WHERE deleted_at IS NOT NULL AND trash_root=''),
	  (SELECT COUNT(*) FROM collections WHERE deleted_at!='' AND trash_root=id)`).
		Scan(&resp.AssetCount, &resp.FolderCount, &resp.FreesBytes, &loneAssets, &leadFolders)
	resp.EntryCount = loneAssets + leadFolders
	return err
}

func trashAutoClearDaysTx(ctx context.Context, q dbExecQuerier) int {
	var days int
	_ = q.QueryRowContext(ctx, `SELECT auto_clear_days FROM trash_settings WHERE id=1`).Scan(&days)
	return days
}

// retentionDaysLeft is nil unless clearing is switched on.
func retentionDaysLeft(deletedAt string, autoClear int, now time.Time) *int {
	if autoClear <= 0 {
		return nil
	}
	elapsedDays := int(now.Sub(parseTime(deletedAt)).Hours() / 24)
	left := max(0, autoClear-elapsedDays)
	return &left
}

func trashAssetDTO(ctx context.Context, q dbExecQuerier, id string, autoClear int) (apitypes.TrashAssetDTO, domain.Asset, error) {
	a, err := loadTrashedAssetByID(ctx, q, id)
	if err != nil {
		return apitypes.TrashAssetDTO{}, domain.Asset{}, err
	}
	mediaKind := "document"
	if a.Blob != nil && a.Blob.MediaKind != "" {
		mediaKind = a.Blob.MediaKind
	}
	deletedAt := ""
	if a.DeletedAt != nil {
		deletedAt = formatTime(*a.DeletedAt)
	}
	dto := apitypes.TrashAssetDTO{
		ID: a.ID, Title: a.Title, MediaKind: mediaKind, Stage: string(a.Stage), DeletedAt: deletedAt,
		Tags: make([]string, 0, len(a.Tags)),
	}
	if a.Blob != nil && a.Blob.MediaKind == "image" {
		dto.ThumbURL = DerivedURL(a.ID, "thumb256") + "&trashed=1"
	}
	dto.RetentionDaysLeft = retentionDaysLeft(deletedAt, autoClear, time.Now().UTC())
	for _, t := range a.Tags {
		dto.Tags = append(dto.Tags, t.Key())
	}
	dto.From = trashPlacesTx(ctx, q, a.CollectionIDs)
	return dto, a, nil
}

// trashPlacesTx says where a thing goes back to: every folder it is filed in, with its path. A folder that lies in the
// trash itself is named, and Live is false for it.
func trashPlacesTx(ctx context.Context, q dbExecQuerier, collectionIDs []string) []apitypes.TrashPlaceDTO {
	out := make([]apitypes.TrashPlaceDTO, 0, len(collectionIDs))
	for _, id := range collectionIDs {
		var deleted string
		if err := q.QueryRowContext(ctx, `SELECT deleted_at FROM collections WHERE id=?`, id).Scan(&deleted); err != nil {
			continue
		}
		out = append(out, apitypes.TrashPlaceDTO{ID: id, Path: collectionPathTx(ctx, q, id), Live: deleted == ""})
	}
	return out
}

// collectionPathTx builds "Objects / Bronze": a loop up the tree with a visited set.
func collectionPathTx(ctx context.Context, q dbExecQuerier, id string) string {
	var parts []string
	cur, seen := id, map[string]bool{}
	for cur != "" && !seen[cur] {
		seen[cur] = true
		var name, parent string
		if err := q.QueryRowContext(ctx, `SELECT name,parent_id FROM collections WHERE id=?`, cur).Scan(&name, &parent); err != nil {
			break
		}
		parts = append([]string{name}, parts...)
		cur = strings.TrimSpace(parent)
	}
	return strings.Join(parts, " / ")
}

func trashFolderDTO(ctx context.Context, q dbExecQuerier, id string, autoClear int) (apitypes.TrashFolderDTO, error) {
	var kind, name, icon, color, note, parent, deleted string
	err := q.QueryRowContext(ctx, `SELECT kind,name,icon,color,note,parent_id,deleted_at FROM collections WHERE id=?`, id).Scan(&kind, &name, &icon, &color, &note, &parent, &deleted)
	if err != nil {
		return apitypes.TrashFolderDTO{}, err
	}
	dto := apitypes.TrashFolderDTO{ID: id, Kind: string(normalizeCollectionKind(domain.CollectionKind(kind))), Name: name, Icon: icon, Color: color, Note: note, DeletedAt: deleted, PreviewURLs: []string{}}
	if p := strings.TrimSpace(parent); p != "" {
		dto.ParentPath = collectionPathTx(ctx, q, p)
	}
	part, err := trashPartTx(ctx, q, id)
	if err != nil {
		return apitypes.TrashFolderDTO{}, err
	}
	dto.AssetCount, dto.FolderCount = len(part.Assets), len(part.Folders)-1
	in := placeholders(len(part.Folders))
	if err := q.QueryRowContext(ctx, `SELECT COUNT(DISTINCT ci.asset_id) FROM collection_items ci JOIN assets a ON a.id=ci.asset_id
	  WHERE ci.collection_id IN (`+in+`) AND a.deleted_at IS NULL`, toAny(part.Folders)...).Scan(&dto.ItemCount); err != nil {
		return apitypes.TrashFolderDTO{}, err
	}
	// Up to four small pictures of what lies inside, newest first: of what went along, and of what stayed in the library.
	ids, err := loadStringCol(ctx, q, `SELECT a.id FROM assets a JOIN blobs b ON b.sha256=a.blob_sha256
	  WHERE b.media_kind='image' AND a.id IN (SELECT asset_id FROM collection_items WHERE collection_id IN (`+in+`))
	    AND (a.deleted_at IS NULL OR a.trash_root=?)
	  ORDER BY a.created_at DESC,a.id DESC LIMIT ?`, append(toAny(part.Folders), part.Root, trashFolderPreviews)...)
	if err != nil {
		return apitypes.TrashFolderDTO{}, err
	}
	for _, aid := range ids {
		if len(dto.PreviewURLs) == trashFolderPreviews {
			break
		}
		dto.PreviewURLs = append(dto.PreviewURLs, DerivedURL(aid, "thumb256")+"&trashed=1")
	}
	dto.RetentionDaysLeft = retentionDaysLeft(deleted, autoClear, time.Now().UTC())
	return dto, nil
}

// PurgeTargets lists the entries a request deletes for good, without changing anything. Only what lies in the trash
// can go; an ID that is in use or unknown is left out.
func (s *Store) PurgeTargets(ctx context.Context, spec PurgeSpec) ([]PurgeTarget, error) {
	assetIDs, err := dedupeIDs(spec.AssetIDs)
	if err != nil {
		return nil, err
	}
	folderIDs, err := dedupeIDs(spec.FolderIDs)
	if err != nil {
		return nil, err
	}
	var before time.Time
	if spec.All {
		if strings.TrimSpace(spec.Before) == "" {
			return nil, domain.NewError(domain.ErrInvalidArgument, "before is required when emptying the whole trash")
		}
		before = parseTime(strings.TrimSpace(spec.Before))
		if before.IsZero() {
			return nil, domain.NewError(domain.ErrInvalidArgument, "before must be a time")
		}
	}
	var targets []PurgeTarget
	err = s.withWriteTx(ctx, func(conn *sql.Conn) error {
		if spec.All {
			ids, err := loadStringCol(ctx, conn, `SELECT id FROM assets WHERE deleted_at IS NOT NULL AND trash_root='' ORDER BY deleted_at,id`)
			if err != nil {
				return err
			}
			for _, id := range ids {
				targets = append(targets, PurgeTarget{Kind: "asset", ID: id})
			}
			ids, err = loadStringCol(ctx, conn, `SELECT id FROM collections WHERE deleted_at!='' AND trash_root=id ORDER BY deleted_at,id`)
			if err != nil {
				return err
			}
			for _, id := range ids {
				targets = append(targets, PurgeTarget{Kind: "folder", ID: id})
			}
			// What landed after the person looked stays. before is compared with the stored text as times.
			var kept []PurgeTarget
			for _, t := range targets {
				var deletedAt string
				table := `assets`
				if t.Kind == "folder" {
					table = `collections`
				}
				if err := conn.QueryRowContext(ctx, `SELECT deleted_at FROM `+table+` WHERE id=?`, t.ID).Scan(&deletedAt); err != nil {
					return err
				}
				if !parseTime(deletedAt).After(before) {
					kept = append(kept, t)
				}
			}
			targets = kept
			return nil
		}
		for _, id := range assetIDs {
			var n int
			if err := conn.QueryRowContext(ctx, `SELECT COUNT(*) FROM assets WHERE id=? AND deleted_at IS NOT NULL`, id).Scan(&n); err != nil {
				return err
			}
			if n > 0 {
				targets = append(targets, PurgeTarget{Kind: "asset", ID: id})
			}
		}
		for _, id := range folderIDs {
			var n int
			if err := conn.QueryRowContext(ctx, `SELECT COUNT(*) FROM collections WHERE id=? AND deleted_at!=''`, id).Scan(&n); err != nil {
				return err
			}
			if n > 0 {
				targets = append(targets, PurgeTarget{Kind: "folder", ID: id})
			}
		}
		return nil
	})
	return targets, err
}

// PurgeEntry deletes one entry of the trash for good, in one transaction, and says which content nobody holds any
// more. The caller removes the files only after this has committed.
func (s *Store) PurgeEntry(ctx context.Context, t PurgeTarget) (PurgeResult, error) {
	var res PurgeResult
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		if t.Kind == "folder" {
			return purgeFolderTx(ctx, conn, t.ID, &res)
		}
		return purgeAssetTx(ctx, conn, t.ID, &res)
	})
	return res, err
}

// purgeAssetTx deletes one asset for good. Render evidence is an immutable record, so the asset it names as output
// stays in the trash and is named in Kept.
func purgeAssetTx(ctx context.Context, conn *sql.Conn, id string, res *PurgeResult) error {
	var sha, title string
	var size int64
	var deleted sql.NullString
	err := conn.QueryRowContext(ctx, `SELECT a.blob_sha256,a.title,b.size,a.deleted_at FROM assets a JOIN blobs b ON b.sha256=a.blob_sha256 WHERE a.id=?`, id).Scan(&sha, &title, &size, &deleted)
	if errors.Is(err, sql.ErrNoRows) {
		return nil // already gone
	}
	if err != nil {
		return err
	}
	if !deleted.Valid {
		return domain.NewError(domain.ErrInvalidArgument, "only what lies in the trash can be deleted for good")
	}
	var pinned int
	if err := conn.QueryRowContext(ctx, `SELECT COUNT(*) FROM render_evidence WHERE output_asset_id=?`, id).Scan(&pinned); err != nil {
		return err
	}
	if pinned > 0 {
		res.Kept = append(res.Kept, apitypes.TrashKeptDTO{ID: id, Title: title, Reason: trashEvidenceReason})
		// It stays, as an entry of its own, so the person can find it again.
		_, err := conn.ExecContext(ctx, `UPDATE assets SET trash_root='' WHERE id=?`, id)
		return err
	}
	// A live asset keeps its memberships, so look in the trash before removing anything.
	folders, err := loadStringCol(ctx, conn, `SELECT collection_id FROM collection_items WHERE asset_id=?`, id)
	if err != nil {
		return err
	}
	for _, q := range []string{`DELETE FROM collection_items WHERE asset_id=?`, `DELETE FROM template_asset_links WHERE asset_id=?`} {
		if _, err := conn.ExecContext(ctx, q, id); err != nil {
			return err
		}
	}
	if _, err := conn.ExecContext(ctx, `DELETE FROM assets WHERE id=?`, id); err != nil {
		return err
	}
	// The file goes only when no other asset, trashed or not, has the same content. The check and the deletion of the
	// row are in this one transaction.
	var others int
	if err := conn.QueryRowContext(ctx, `SELECT COUNT(*) FROM assets WHERE blob_sha256=?`, sha).Scan(&others); err != nil {
		return err
	}
	if others == 0 {
		if err := deleteBlobRowsTx(ctx, conn, sha); err != nil {
			return err
		}
		var kept bool
		if err := conn.QueryRowContext(ctx, `SELECT `+fmt.Sprintf(contentKeptElsewhere, "?1"), sha).Scan(&kept); err != nil {
			return err
		}
		if !kept {
			res.Unreferenced = append(res.Unreferenced, sha)
			res.FreedBytes += size
		}
	}
	res.AssetCount++
	for _, f := range folders {
		if !containsString(res.TouchedFolderIDs, f) {
			res.TouchedFolderIDs = append(res.TouchedFolderIDs, f)
		}
	}
	return nil
}

func containsString(ss []string, s string) bool {
	for _, x := range ss {
		if x == s {
			return true
		}
	}
	return false
}

// deleteBlobRowsTx removes what the vault knows about a content hash nobody holds.
func deleteBlobRowsTx(ctx context.Context, conn *sql.Conn, sha string) error {
	if _, err := conn.ExecContext(ctx, `DELETE FROM blob_text WHERE rowid=(SELECT text_rowid FROM blob_facts WHERE blob_sha256=?)`, sha); err != nil {
		return err
	}
	_, err := conn.ExecContext(ctx, `DELETE FROM blobs WHERE sha256=?`, sha)
	return err
}

// purgeFolderTx deletes a folder for good, with everything that went with it. For a folder inside another one that is the
// branch that starts with it, without the assets that lie in the rest of the group as well. The memberships go with the
// rows.
func purgeFolderTx(ctx context.Context, conn *sql.Conn, id string, res *PurgeResult) error {
	part, err := trashPartTx(ctx, conn, id)
	if errors.Is(err, sql.ErrNoRows) {
		var n int
		if err := conn.QueryRowContext(ctx, `SELECT COUNT(*) FROM collections WHERE id=?`, id).Scan(&n); err != nil {
			return err
		}
		if n > 0 {
			return domain.NewError(domain.ErrInvalidArgument, "only what lies in the trash can be deleted for good")
		}
		return nil // already gone
	}
	if err != nil {
		return err
	}
	ids, err := part.onlyHereTx(ctx, conn)
	if err != nil {
		return err
	}
	for _, aid := range ids {
		if err := purgeAssetTx(ctx, conn, aid, res); err != nil {
			return err
		}
	}
	for i := len(part.Folders) - 1; i >= 0; i-- {
		if _, err := conn.ExecContext(ctx, `DELETE FROM collections WHERE id=?`, part.Folders[i]); err != nil {
			return err
		}
		res.FolderCount++
	}
	return nil
}

// PurgeTrashItem deletes one trashed asset for good and names the folders it was filed in. Kept says what stayed.
func (s *Store) PurgeTrashItem(ctx context.Context, assetID string) ([]string, error) {
	assetID = strings.TrimSpace(assetID)
	var res PurgeResult
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		var n int
		if err := conn.QueryRowContext(ctx, `SELECT COUNT(*) FROM assets WHERE id=? AND deleted_at IS NOT NULL`, assetID).Scan(&n); err != nil {
			return err
		}
		if n == 0 {
			return domain.NewError(domain.ErrNotFound, "trash item not found")
		}
		return purgeAssetTx(ctx, conn, assetID, &res)
	})
	if err != nil {
		return nil, err
	}
	if len(res.Kept) > 0 {
		// The old caller expects a refusal for evidence; the row is untouched.
		return nil, domain.NewError(domain.ErrEvidenceImmutable, "this asset is the output of a render evidence record and cannot be permanently deleted")
	}
	return res.TouchedFolderIDs, nil
}

// TrashSettings reads the clearing choice: 0 (never), 7, 30 or 90 days.
func (s *Store) TrashSettings(ctx context.Context) (apitypes.TrashSettingsDTO, error) {
	var days int
	err := s.db.QueryRowContext(ctx, `SELECT auto_clear_days FROM trash_settings WHERE id=1`).Scan(&days)
	if errors.Is(err, sql.ErrNoRows) {
		return apitypes.TrashSettingsDTO{}, nil
	}
	return apitypes.TrashSettingsDTO{AutoClearDays: days}, err
}

// SetTrashSettings writes the clearing choice.
func (s *Store) SetTrashSettings(ctx context.Context, days int) (apitypes.TrashSettingsDTO, error) {
	switch days {
	case 0, 7, 30, 90:
	default:
		return apitypes.TrashSettingsDTO{}, domain.NewError(domain.ErrInvalidArgument, "auto_clear_days must be 0, 7, 30 or 90")
	}
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		_, err := conn.ExecContext(ctx, `UPDATE trash_settings SET auto_clear_days=?,updated_at=? WHERE id=1`, days, formatTime(time.Now().UTC()))
		return err
	})
	return apitypes.TrashSettingsDTO{AutoClearDays: days}, err
}

// AutoClearDue names the entries that have lain in the trash long enough, when clearing is switched on. Nothing is due
// when it is off.
func (s *Store) AutoClearDue(ctx context.Context, now time.Time) ([]PurgeTarget, error) {
	days := trashAutoClearDaysTx(ctx, s.db)
	if days <= 0 {
		return nil, nil
	}
	cutoff := formatTime(now.UTC().AddDate(0, 0, -days))
	assets, err := loadStringCol(ctx, s.db, `SELECT id FROM assets WHERE deleted_at IS NOT NULL AND trash_root='' AND deleted_at<=? ORDER BY deleted_at,id`, cutoff)
	if err != nil {
		return nil, err
	}
	folders, err := loadStringCol(ctx, s.db, `SELECT id FROM collections WHERE deleted_at!='' AND trash_root=id AND deleted_at<=? ORDER BY deleted_at,id`, cutoff)
	if err != nil {
		return nil, err
	}
	targets := make([]PurgeTarget, 0, len(assets)+len(folders))
	for _, id := range assets {
		targets = append(targets, PurgeTarget{Kind: "asset", ID: id})
	}
	for _, id := range folders {
		targets = append(targets, PurgeTarget{Kind: "folder", ID: id})
	}
	return targets, nil
}
