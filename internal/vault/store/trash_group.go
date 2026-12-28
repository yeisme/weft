package store

import (
	"context"
	"database/sql"
	"errors"
	"strings"

	"github.com/yeisme/weft/pkg/apitypes"
)

// trashPart is one folder in the trash with what lies below it there. For the folder that leads a group it is the whole
// group; for a folder inside a group, the branch that starts with it.
type trashPart struct {
	Leads   bool
	Root    string   // the folder that leads the group
	Folders []string // the folder itself first, then those below it
	Assets  []string // that went along and are filed in one of these
}

// trashPartTx reads the part that starts with one folder. Only a folder in the trash has one.
func trashPartTx(ctx context.Context, q dbExecQuerier, id string) (trashPart, error) {
	var deleted, root string
	if err := q.QueryRowContext(ctx, `SELECT deleted_at,trash_root FROM collections WHERE id=?`, id).Scan(&deleted, &root); err != nil {
		return trashPart{}, err
	}
	if deleted == "" {
		return trashPart{}, sql.ErrNoRows
	}
	part := trashPart{Leads: root == id || root == "", Root: root, Folders: []string{id}}
	if part.Leads {
		part.Root = id
		below, err := loadStringCol(ctx, q, `SELECT id FROM collections WHERE trash_root=? AND id!=? AND deleted_at!='' ORDER BY position,name,id`, id, id)
		if err != nil {
			return trashPart{}, err
		}
		part.Folders = append(part.Folders, below...)
		part.Assets, err = loadStringCol(ctx, q, `SELECT id FROM assets WHERE trash_root=? AND deleted_at IS NOT NULL ORDER BY id`, id)
		return part, err
	}
	// A loop with a visited set: a damaged tree must not hang it.
	seen := map[string]bool{id: true}
	for i := 0; i < len(part.Folders); i++ {
		below, err := loadStringCol(ctx, q, `SELECT id FROM collections WHERE parent_id=? AND trash_root=? AND deleted_at!='' ORDER BY position,name,id`, part.Folders[i], root)
		if err != nil {
			return trashPart{}, err
		}
		for _, sub := range below {
			if !seen[sub] {
				seen[sub] = true
				part.Folders = append(part.Folders, sub)
			}
		}
	}
	var err error
	part.Assets, err = loadStringCol(ctx, q, `SELECT id FROM assets WHERE trash_root=? AND deleted_at IS NOT NULL
	  AND id IN (SELECT asset_id FROM collection_items WHERE collection_id IN (`+placeholders(len(part.Folders))+`)) ORDER BY id`, append([]any{root}, toAny(part.Folders)...)...)
	return part, err
}

// onlyHereTx keeps the assets of a branch that lie in no other folder of their group. The others belong to a folder that
// stays in the trash, so they stay with it when the branch is deleted for good.
func (p trashPart) onlyHereTx(ctx context.Context, q dbExecQuerier) ([]string, error) {
	if p.Leads || len(p.Assets) == 0 {
		return p.Assets, nil
	}
	return loadStringCol(ctx, q, `SELECT id FROM assets WHERE trash_root=? AND deleted_at IS NOT NULL
	  AND id IN (SELECT asset_id FROM collection_items WHERE collection_id IN (`+placeholders(len(p.Folders))+`))
	  AND NOT EXISTS (SELECT 1 FROM collection_items ci JOIN collections c ON c.id=ci.collection_id
	    WHERE ci.asset_id=assets.id AND c.trash_root=? AND c.deleted_at!='' AND c.id NOT IN (`+placeholders(len(p.Folders))+`)) ORDER BY id`,
		append(append(append([]any{p.Root}, toAny(p.Folders)...), p.Root), toAny(p.Folders)...)...)
}

// trashInside lists what lies directly in a folder of the trash: the folders right below it, in their order, and the
// assets filed in it. An asset that went along with the group but is filed in none of its folders shows up at the top.
func trashInside(ctx context.Context, q dbExecQuerier, id, root string) (folders, assets []string, err error) {
	folders, err = loadStringCol(ctx, q, `SELECT id FROM collections WHERE parent_id=? AND trash_root=? AND id!=? AND deleted_at!='' ORDER BY position,name,id`, id, root, id)
	if err != nil {
		return nil, nil, err
	}
	loose := ``
	args := []any{root, id}
	if id == root {
		loose = ` OR NOT EXISTS (SELECT 1 FROM collection_items ci JOIN collections c ON c.id=ci.collection_id WHERE ci.asset_id=assets.id AND c.trash_root=?)`
		args = append(args, root)
	}
	assets, err = loadStringCol(ctx, q, `SELECT id FROM assets WHERE trash_root=? AND deleted_at IS NOT NULL
	  AND (id IN (SELECT asset_id FROM collection_items WHERE collection_id=?)`+loose+`) ORDER BY deleted_at DESC,id DESC`, args...)
	return folders, assets, err
}

// trashTrailTx names the folders above one inside its group, from the entry of the trash down.
func trashTrailTx(ctx context.Context, q dbExecQuerier, id, root string) ([]apitypes.TrashStepDTO, error) {
	trail := []apitypes.TrashStepDTO{}
	seen := map[string]bool{id: true}
	for cur := id; cur != root; {
		var parent string
		if err := q.QueryRowContext(ctx, `SELECT parent_id FROM collections WHERE id=?`, cur).Scan(&parent); err != nil {
			return nil, err
		}
		parent = strings.TrimSpace(parent)
		if parent == "" || seen[parent] {
			break
		}
		seen[parent] = true
		step := apitypes.TrashStepDTO{ID: parent}
		var itsRoot string
		if err := q.QueryRowContext(ctx, `SELECT name,trash_root FROM collections WHERE id=?`, parent).Scan(&step.Name, &itsRoot); err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				break
			}
			return nil, err
		}
		if itsRoot != root {
			break
		}
		trail = append([]apitypes.TrashStepDTO{step}, trail...)
		cur = parent
	}
	return trail, nil
}

// trashPlaceTx says under which folder a thing that goes back to the trash lies there. The one that led its group may have
// been put back or deleted for good since. Then what went together stays together under the topmost folder of it that is
// left, or lies in the trash on its own. Otherwise nobody would find it again. Folders come before what is in them.
func trashPlaceTx(ctx context.Context, q dbExecQuerier, row trashRow, want trashRowState) (string, error) {
	if want.TrashRoot == "" || want.TrashRoot == row.ID {
		return want.TrashRoot, nil
	}
	var leads int
	if err := q.QueryRowContext(ctx, `SELECT COUNT(*) FROM collections WHERE id=? AND deleted_at!='' AND trash_root=id`, want.TrashRoot).Scan(&leads); err != nil {
		return "", err
	}
	if leads > 0 {
		return want.TrashRoot, nil
	}
	own, query, of := "", `SELECT c.trash_root FROM collection_items ci JOIN collections c ON c.id=ci.collection_id WHERE ci.asset_id=? AND c.deleted_at=? AND c.trash_root!='' ORDER BY c.id LIMIT 1`, row.ID
	if row.Kind == "folder" {
		own, query, of = row.ID, `SELECT trash_root FROM collections WHERE id=? AND deleted_at=? AND trash_root!=''`, want.ParentID
	}
	var root string
	err := q.QueryRowContext(ctx, query, of, want.DeletedAt).Scan(&root)
	if errors.Is(err, sql.ErrNoRows) {
		return own, nil
	}
	return root, err
}
