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

const entityKindFolderPlace = "folder_place"

// placeRow is one folder's place among its siblings, as a move or pin step found and left it.
type placeRow struct {
	ID           string  `json:"id"`
	BeforeParent string  `json:"before_parent"`
	AfterParent  string  `json:"after_parent"`
	BeforePos    float64 `json:"before_position"`
	AfterPos     float64 `json:"after_position"`
	BeforePin    float64 `json:"before_pin_position"`
	AfterPin     float64 `json:"after_pin_position"`
}

// placePayload is what the change log keeps for a move or pin step.
type placePayload struct {
	Rows []placeRow `json:"rows"`
}

// MoveSpec moves several folders in one step: under a parent, in front of a sibling, in the order given.
type MoveSpec struct {
	IDs      []string
	ParentID string
	BeforeID string
	Actor    string
}

// PinSpec pins or unpins several folders in one step. Pinned ones stand in the order given, in front of BeforeID.
type PinSpec struct {
	IDs      []string
	Pinned   bool
	BeforeID string
	Actor    string
}

// PlaceResult says what a move or pin did.
type PlaceResult struct {
	Items    []domain.Collection
	ChangeID string
}

// placeGap is the room between two neighbours: after lo (when hasLo) and before hi (when hi > 0).
type placeGap struct {
	lo, hi float64
	hasLo  bool
}

// sibling is one folder at a level with its place.
type sibling struct {
	id  string
	pos float64
}

// gapBefore finds the room for things that go in front of beforeID among these siblings. An empty beforeID is the end,
// a beforeID that is not among them is the end too.
func gapBefore(sibs []sibling, beforeID string) placeGap {
	if beforeID == "" {
		if len(sibs) == 0 {
			return placeGap{}
		}
		return placeGap{lo: sibs[len(sibs)-1].pos, hasLo: true}
	}
	for i, s := range sibs {
		if s.id == beforeID {
			g := placeGap{hi: s.pos}
			if i > 0 {
				g.lo, g.hasLo = sibs[i-1].pos, true
			}
			return g
		}
	}
	if len(sibs) == 0 {
		return placeGap{}
	}
	return placeGap{lo: sibs[len(sibs)-1].pos, hasLo: true}
}

// ranOut says the gap is too small to be halved even once: between two neighbours, or in front of the first one.
func (g placeGap) ranOut() bool {
	if g.hi <= 0 {
		return false
	}
	if g.hasLo {
		return g.hi-g.lo < collectionMinPositionGap
	}
	return g.hi < collectionMinPositionGap
}

// spreadPlaces returns n places evenly inside the gap.
func spreadPlaces(g placeGap, n int) []float64 {
	out := make([]float64, n)
	for i := range out {
		k := float64(i + 1)
		switch {
		case !g.hasLo && g.hi <= 0: // an empty level
			out[i] = collectionPositionStep * k
		case !g.hasLo: // in front of the first one
			out[i] = g.hi * k / float64(n+1)
		case g.hi <= g.lo: // after the last one
			out[i] = g.lo + collectionPositionStep*k
		default: // between two
			out[i] = g.lo + (g.hi-g.lo)*k/float64(n+1)
		}
	}
	return out
}

// levelSiblingsTx reads the folders in use at a level, in order, without the excluded ones.
func levelSiblingsTx(ctx context.Context, conn *sql.Conn, parent string, kind domain.CollectionKind, exclude []string) ([]sibling, error) {
	args := append([]any{parent, kind == domain.CollectionSmart}, toAny(exclude)...)
	return querySiblings(ctx, conn, `SELECT id,position FROM collections WHERE parent_id=? AND (kind='smart')=(?) AND deleted_at='' AND id NOT IN (`+placeholders(len(exclude))+`) ORDER BY position,created_at,id`, args...)
}

// pinnedSiblingsTx reads the pinned folders in use, in order, without the excluded ones.
func pinnedSiblingsTx(ctx context.Context, conn *sql.Conn, exclude []string) ([]sibling, error) {
	return querySiblings(ctx, conn, `SELECT id,pin_position FROM collections WHERE pin_position>0 AND deleted_at='' AND id NOT IN (`+placeholders(len(exclude))+`) ORDER BY pin_position,created_at,id`, toAny(exclude)...)
}

func querySiblings(ctx context.Context, conn *sql.Conn, q string, args ...any) ([]sibling, error) {
	rows, err := conn.QueryContext(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []sibling
	for rows.Next() {
		var s sibling
		if err := rows.Scan(&s.id, &s.pos); err != nil {
			return nil, err
		}
		out = append(out, s)
	}
	return out, rows.Err()
}

// renumberLevelTx gives the folders at a level fresh places with full gaps, in their current order.
func renumberLevelTx(ctx context.Context, conn *sql.Conn, parent string, kind domain.CollectionKind) error {
	sibs, err := levelSiblingsTx(ctx, conn, parent, kind, nil)
	if err != nil {
		return err
	}
	for i, s := range sibs {
		if _, err := conn.ExecContext(ctx, `UPDATE collections SET position=? WHERE id=?`, collectionPositionStep*float64(i+1), s.id); err != nil {
			return err
		}
	}
	return nil
}

// renumberPinnedTx gives the pinned folders fresh places among the pinned ones, in their current order.
func renumberPinnedTx(ctx context.Context, conn *sql.Conn) error {
	sibs, err := pinnedSiblingsTx(ctx, conn, nil)
	if err != nil {
		return err
	}
	for i, s := range sibs {
		if _, err := conn.ExecContext(ctx, `UPDATE collections SET pin_position=? WHERE id=?`, collectionPositionStep*float64(i+1), s.id); err != nil {
			return err
		}
	}
	return nil
}

// requireFoldersInUseTx checks that every ID is a folder in use, and returns its kind.
func requireFoldersInUseTx(ctx context.Context, conn *sql.Conn, ids []string, verb string) (map[string]domain.CollectionKind, error) {
	kinds := make(map[string]domain.CollectionKind, len(ids))
	for _, id := range ids {
		_, kind, st, err := folderRowTx(ctx, conn, id)
		if errors.Is(err, sql.ErrNoRows) {
			return nil, domain.NewError(domain.ErrNotFound, "folder not found")
		}
		if err != nil {
			return nil, err
		}
		if st.DeletedAt != "" {
			return nil, domain.NewError(domain.ErrInvalidArgument, "a folder in the trash cannot be "+verb)
		}
		kinds[id] = domain.CollectionKind(kind)
	}
	return kinds, nil
}

// isBelowTx says whether id lies below candidate: candidate is id or one of its ancestors. A loop with a visited set.
func isBelowTx(ctx context.Context, conn *sql.Conn, id, candidate string) (bool, error) {
	cur, seen := candidate, map[string]bool{}
	for cur != "" && !seen[cur] {
		if cur == id {
			return true, nil
		}
		seen[cur] = true
		var p string
		err := conn.QueryRowContext(ctx, `SELECT parent_id FROM collections WHERE id=?`, cur).Scan(&p)
		if errors.Is(err, sql.ErrNoRows) {
			return false, nil
		}
		if err != nil {
			return false, err
		}
		cur = strings.TrimSpace(p)
	}
	return false, nil
}

// ancestorInTx says whether one of a folder's ancestors is in the set. A loop with a visited set.
func ancestorInTx(ctx context.Context, conn *sql.Conn, id string, set map[string]bool) (bool, error) {
	cur, seen := id, map[string]bool{}
	for cur != "" && !seen[cur] {
		seen[cur] = true
		var p string
		err := conn.QueryRowContext(ctx, `SELECT parent_id FROM collections WHERE id=?`, cur).Scan(&p)
		if errors.Is(err, sql.ErrNoRows) {
			return false, nil
		}
		if err != nil {
			return false, err
		}
		cur = strings.TrimSpace(p)
		if cur != "" && cur != id && set[cur] {
			return true, nil
		}
	}
	return false, nil
}

// MoveCollections moves folders under a parent, in front of a sibling, in the order given. It refuses a folder that
// would end up below itself, a smart folder with a parent, and a parent in the trash. Descendants of a folder that is
// also in the list are left out: they move with it. One undo step puts back parents and places.
func (s *Store) MoveCollections(ctx context.Context, spec MoveSpec) (PlaceResult, error) {
	ids, err := dedupeIDs(spec.IDs)
	if err != nil {
		return PlaceResult{}, err
	}
	if len(ids) == 0 {
		return PlaceResult{}, nil
	}
	parent, before := strings.TrimSpace(spec.ParentID), strings.TrimSpace(spec.BeforeID)
	actor := actorOrDefault(spec.Actor)
	var res PlaceResult
	err = s.withWriteTx(ctx, func(conn *sql.Conn) error {
		now := formatTime(time.Now().UTC())
		kinds, err := requireFoldersInUseTx(ctx, conn, ids, "moved")
		if err != nil {
			return err
		}
		if parent != "" {
			if err := validateCollectionParentTx(ctx, conn, "", parent); err != nil {
				return err
			}
		}
		// Leave out folders that lie below another one in the list: they move with it.
		inList := make(map[string]bool, len(ids))
		for _, id := range ids {
			inList[id] = true
		}
		var moving []string
		for _, id := range ids {
			below, err := ancestorInTx(ctx, conn, id, inList)
			if err != nil {
				return err
			}
			if !below {
				moving = append(moving, id)
			}
		}
		kind := kinds[moving[0]]
		for _, id := range moving {
			if kinds[id] == domain.CollectionSmart && parent != "" {
				return domain.NewError(domain.ErrInvalidArgument, "smart folder cannot have a parent folder")
			}
			if kinds[id] != kind {
				return domain.NewError(domain.ErrInvalidArgument, "a smart folder and a folder cannot be moved together")
			}
		}
		if parent != "" {
			for _, id := range moving {
				below, err := isBelowTx(ctx, conn, id, parent)
				if err != nil {
					return err
				}
				if below {
					return domain.NewError(domain.ErrInvalidArgument, "folder cannot be moved below itself")
				}
			}
		}
		// Places in their new level.
		sibs, err := levelSiblingsTx(ctx, conn, parent, kind, moving)
		if err != nil {
			return err
		}
		g := gapBefore(sibs, before)
		if g.ranOut() {
			if err := renumberLevelTx(ctx, conn, parent, kind); err != nil {
				return err
			}
			if sibs, err = levelSiblingsTx(ctx, conn, parent, kind, moving); err != nil {
				return err
			}
			g = gapBefore(sibs, before)
		}
		places := spreadPlaces(g, len(moving))
		p := placePayload{}
		for i, id := range moving {
			_, _, st, err := folderRowTx(ctx, conn, id)
			if err != nil {
				return err
			}
			var pin float64
			_ = conn.QueryRowContext(ctx, `SELECT pin_position FROM collections WHERE id=?`, id).Scan(&pin)
			p.Rows = append(p.Rows, placeRow{ID: id, BeforeParent: st.ParentID, AfterParent: parent, BeforePos: st.Position, AfterPos: places[i], BeforePin: pin, AfterPin: pin})
			if _, err := conn.ExecContext(ctx, `UPDATE collections SET parent_id=?,position=?,revision=revision+1,updated_at=? WHERE id=?`, parent, places[i], now, id); err != nil {
				return err
			}
		}
		raw, err := json.Marshal(p)
		if err != nil {
			return err
		}
		what := "folders"
		if kind == domain.CollectionSmart {
			what = "smart folders"
		}
		if len(moving) == 1 {
			what = strings.TrimSuffix(what, "s")
		}
		res.ChangeID, err = insertChangeLogWithEntityTx(ctx, conn, entityKindFolderPlace, actor, fmt.Sprintf("Moved %d %s", len(moving), what), len(moving), string(raw), string(raw))
		if err != nil {
			return err
		}
		for _, id := range moving {
			c, err := loadCollectionByID(ctx, conn, id)
			if err != nil {
				return err
			}
			res.Items = append(res.Items, c)
		}
		return nil
	})
	if err != nil {
		return PlaceResult{}, err
	}
	return res, nil
}

// PinCollections pins or unpins several folders. Pinned ones stand in the order given among all the pinned ones.
func (s *Store) PinCollections(ctx context.Context, spec PinSpec) (PlaceResult, error) {
	ids, err := dedupeIDs(spec.IDs)
	if err != nil {
		return PlaceResult{}, err
	}
	if len(ids) == 0 {
		return PlaceResult{}, nil
	}
	before := strings.TrimSpace(spec.BeforeID)
	actor := actorOrDefault(spec.Actor)
	var res PlaceResult
	err = s.withWriteTx(ctx, func(conn *sql.Conn) error {
		now := formatTime(time.Now().UTC())
		if _, err := requireFoldersInUseTx(ctx, conn, ids, "pinned"); err != nil {
			return err
		}
		g := placeGap{}
		if spec.Pinned {
			sibs, err := pinnedSiblingsTx(ctx, conn, ids)
			if err != nil {
				return err
			}
			g = gapBefore(sibs, before)
			if g.ranOut() {
				if err := renumberPinnedTx(ctx, conn); err != nil {
					return err
				}
				if sibs, err = pinnedSiblingsTx(ctx, conn, ids); err != nil {
					return err
				}
				g = gapBefore(sibs, before)
			}
		}
		places := spreadPlaces(g, len(ids))
		p := placePayload{}
		for i, id := range ids {
			_, _, st, err := folderRowTx(ctx, conn, id)
			if err != nil {
				return err
			}
			var pin float64
			_ = conn.QueryRowContext(ctx, `SELECT pin_position FROM collections WHERE id=?`, id).Scan(&pin)
			after := places[i]
			if !spec.Pinned {
				after = 0
			}
			p.Rows = append(p.Rows, placeRow{ID: id, BeforeParent: st.ParentID, AfterParent: st.ParentID, BeforePos: st.Position, AfterPos: st.Position, BeforePin: pin, AfterPin: after})
			if _, err := conn.ExecContext(ctx, `UPDATE collections SET pin_position=?,revision=revision+1,updated_at=? WHERE id=?`, after, now, id); err != nil {
				return err
			}
		}
		raw, err := json.Marshal(p)
		if err != nil {
			return err
		}
		verb, what := "Pinned", "folders"
		if !spec.Pinned {
			verb = "Unpinned"
		}
		if len(ids) == 1 {
			what = "folder"
		}
		res.ChangeID, err = insertChangeLogWithEntityTx(ctx, conn, entityKindFolderPlace, actor, fmt.Sprintf("%s %d %s", verb, len(ids), what), len(ids), string(raw), string(raw))
		if err != nil {
			return err
		}
		for _, id := range ids {
			c, err := loadCollectionByID(ctx, conn, id)
			if err != nil {
				return err
			}
			res.Items = append(res.Items, c)
		}
		return nil
	})
	if err != nil {
		return PlaceResult{}, err
	}
	return res, nil
}

// applyPlacePayloadTx puts back the places a move or pin step changed. A folder that has moved on since is left alone.
func applyPlacePayloadTx(ctx context.Context, conn *sql.Conn, payload string, undo bool, now string) ([]string, error) {
	var p placePayload
	if err := json.Unmarshal([]byte(payload), &p); err != nil {
		return nil, domain.WrapError(domain.ErrInternal, "corrupt folder place payload", err)
	}
	var touched []string
	for _, row := range p.Rows {
		var parent, deleted string
		var pos, pin float64
		err := conn.QueryRowContext(ctx, `SELECT parent_id,position,pin_position,deleted_at FROM collections WHERE id=?`, row.ID).Scan(&parent, &pos, &pin, &deleted)
		if errors.Is(err, sql.ErrNoRows) || deleted != "" {
			continue
		}
		wantParent, wantPos, wantPin := row.AfterParent, row.AfterPos, row.AfterPin
		expParent, expPos, expPin := row.BeforeParent, row.BeforePos, row.BeforePin
		if undo {
			wantParent, wantPos, wantPin, expParent, expPos, expPin = row.BeforeParent, row.BeforePos, row.BeforePin, row.AfterParent, row.AfterPos, row.AfterPin
		}
		if strings.TrimSpace(parent) != expParent || pos != expPos || pin != expPin {
			continue // it has moved on since
		}
		if _, err := conn.ExecContext(ctx, `UPDATE collections SET parent_id=?,position=?,pin_position=?,revision=revision+1,updated_at=? WHERE id=?`, wantParent, wantPos, wantPin, now, row.ID); err != nil {
			return nil, err
		}
		touched = append(touched, row.ID)
	}
	return touched, nil
}
