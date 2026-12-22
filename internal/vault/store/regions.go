package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/yeisme/weft/internal/domain"
)

// NewAssetRegionID returns an asset region identifier ("rgn_" + ULID).
func NewAssetRegionID() string { return "rgn_" + NewULID() }

// AssetRegionPatch holds optional field mutations for an existing asset region.
type AssetRegionPatch struct {
	Kind      *domain.AssetRegionKind
	X, Y      *float64
	W, H      *float64
	Label     *string
	Note      *string
	ColorHex  *string
	Tags      *[]string
	LinkedRef *string
}

func normalizeRegionTags(raw []string) ([]string, error) {
	if len(raw) == 0 {
		return []string{}, nil
	}
	if len(raw) > 32 {
		return nil, domain.NewError(domain.ErrInvalidArgument, "at most 32 tags are allowed per region")
	}
	seen := make(map[string]struct{}, len(raw))
	out := make([]string, 0, len(raw))
	for _, item := range raw {
		s := strings.TrimSpace(strings.TrimPrefix(strings.TrimSpace(item), "#"))
		if s == "" {
			continue
		}
		if strings.ContainsAny(s, "\r\n\x00") || utf8.RuneCountInString(s) > 64 {
			return nil, domain.NewError(domain.ErrInvalidArgument, fmt.Sprintf("invalid region tag %q", item))
		}
		key := strings.ToLower(s)
		if _, dup := seen[key]; dup {
			continue
		}
		seen[key] = struct{}{}
		out = append(out, s)
	}
	return out, nil
}

func validateRegionLinkedRef(raw string) (string, error) {
	s := strings.TrimSpace(raw)
	if s == "" {
		return "", nil
	}
	if len(s) > 256 || strings.ContainsAny(s, " \t\r\n\x00") || !strings.HasPrefix(s, "weft://") {
		return "", domain.NewError(domain.ErrInvalidArgument, "linked_ref must be a valid weft:// reference")
	}
	return s, nil
}

func marshalRegionTags(tags []string) string {
	if len(tags) == 0 {
		return "[]"
	}
	b, err := json.Marshal(tags)
	if err != nil {
		return "[]"
	}
	return string(b)
}

func scanAssetRegion(sc rowScanner) (domain.AssetRegion, error) {
	var r domain.AssetRegion
	var kind, tagsJSON, cr, up string
	var del sql.NullString
	err := sc.Scan(
		&r.ID, &r.AssetID, &kind, &r.X, &r.Y, &r.W, &r.H,
		&r.Label, &r.Note, &r.ColorHex, &tagsJSON, &r.LinkedRef,
		&r.Revision, &cr, &up, &del,
	)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return domain.AssetRegion{}, domain.NewError(domain.ErrNotFound, "asset region not found")
		}
		return domain.AssetRegion{}, err
	}
	r.Kind = domain.AssetRegionKind(kind)
	r.Tags = []string{}
	if strings.TrimSpace(tagsJSON) != "" {
		_ = json.Unmarshal([]byte(tagsJSON), &r.Tags)
		if r.Tags == nil {
			r.Tags = []string{}
		}
	}
	r.CreatedAt = parseTime(cr)
	r.UpdatedAt = parseTime(up)
	if del.Valid && strings.TrimSpace(del.String) != "" {
		t := parseTime(del.String)
		r.DeletedAt = &t
	}
	return r, nil
}

const assetRegionCols = `r.id, r.asset_id, r.kind, r.x, r.y, r.w, r.h, r.label, r.note, r.color_hex, r.tags_json, r.linked_ref, r.revision, r.created_at, r.updated_at, r.deleted_at`

func ensureActiveAssetTx(ctx context.Context, q dbExecQuerier, assetID string) error {
	assetID = strings.TrimSpace(assetID)
	if assetID == "" {
		return domain.NewError(domain.ErrInvalidArgument, "asset_id is required")
	}
	var cnt int
	if err := q.QueryRowContext(ctx, `SELECT COUNT(*) FROM assets WHERE id=? AND deleted_at IS NULL`, assetID).Scan(&cnt); err != nil {
		return err
	}
	if cnt == 0 {
		return domain.NewError(domain.ErrNotFound, "asset not found")
	}
	return nil
}

// ListAssetRegions returns all active regions for an asset ordered by creation time.
func (s *Store) ListAssetRegions(ctx context.Context, assetID string) ([]domain.AssetRegion, error) {
	if err := ensureActiveAssetTx(ctx, s.db, assetID); err != nil {
		return nil, err
	}
	rows, err := s.db.QueryContext(ctx,
		`SELECT `+assetRegionCols+` FROM asset_regions r WHERE r.asset_id=? AND r.deleted_at IS NULL ORDER BY r.created_at ASC, r.id ASC`,
		strings.TrimSpace(assetID),
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []domain.AssetRegion{}
	for rows.Next() {
		r, err := scanAssetRegion(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

// ListAssetRegionsBatch loads all active regions grouped by asset_id.
func (s *Store) ListAssetRegionsBatch(ctx context.Context, assetIDs []string) (map[string][]domain.AssetRegion, error) {
	out := make(map[string][]domain.AssetRegion, len(assetIDs))
	if len(assetIDs) == 0 {
		return out, nil
	}
	placeholders := make([]string, 0, len(assetIDs))
	args := make([]any, 0, len(assetIDs))
	for _, id := range assetIDs {
		if id = strings.TrimSpace(id); id != "" {
			placeholders = append(placeholders, "?")
			args = append(args, id)
		}
	}
	if len(args) == 0 {
		return out, nil
	}
	query := `SELECT ` + assetRegionCols + ` FROM asset_regions r JOIN assets a ON a.id = r.asset_id WHERE a.deleted_at IS NULL AND r.deleted_at IS NULL AND r.asset_id IN (` + strings.Join(placeholders, ",") + `) ORDER BY r.asset_id ASC, r.created_at ASC, r.id ASC`
	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		r, err := scanAssetRegion(rows)
		if err != nil {
			return nil, err
		}
		out[r.AssetID] = append(out[r.AssetID], r)
	}
	return out, rows.Err()
}

// GetAssetRegion loads one active region belonging to an active asset.
// If assetID is empty, looks up by regionID alone.
func (s *Store) GetAssetRegion(ctx context.Context, assetID, regionID string) (domain.AssetRegion, error) {
	regionID = strings.TrimSpace(regionID)
	assetID = strings.TrimSpace(assetID)
	if regionID == "" {
		return domain.AssetRegion{}, domain.NewError(domain.ErrInvalidArgument, "region id is required")
	}
	if assetID != "" {
		return scanAssetRegion(s.db.QueryRowContext(ctx,
			`SELECT `+assetRegionCols+` FROM asset_regions r JOIN assets a ON a.id=r.asset_id WHERE r.id=? AND r.asset_id=? AND r.deleted_at IS NULL AND a.deleted_at IS NULL`,
			regionID, assetID,
		))
	}
	return scanAssetRegion(s.db.QueryRowContext(ctx,
		`SELECT `+assetRegionCols+` FROM asset_regions r JOIN assets a ON a.id=r.asset_id WHERE r.id=? AND r.deleted_at IS NULL AND a.deleted_at IS NULL`,
		regionID,
	))
}

// CreateAssetRegion validates and inserts a new normalized region annotation on an asset.
func (s *Store) CreateAssetRegion(ctx context.Context, r domain.AssetRegion) (domain.AssetRegion, error) {
	r.AssetID = strings.TrimSpace(r.AssetID)
	if r.Kind == "" {
		if r.W == 0 && r.H == 0 {
			r.Kind = domain.RegionKindPin
		} else {
			r.Kind = domain.RegionKindRect
		}
	}
	if r.Kind == domain.RegionKindPin {
		r.W, r.H = 0, 0
	}
	if err := domain.ValidateRegionGeometry(r.Kind, r.X, r.Y, r.W, r.H); err != nil {
		return domain.AssetRegion{}, err
	}
	normHex, ok := domain.NormalizeColorHex(r.ColorHex)
	if !ok {
		return domain.AssetRegion{}, domain.NewError(domain.ErrInvalidArgument, "invalid color_hex")
	}
	r.ColorHex = normHex
	tags, err := normalizeRegionTags(r.Tags)
	if err != nil {
		return domain.AssetRegion{}, err
	}
	r.Tags = tags
	linkedRef, err := validateRegionLinkedRef(r.LinkedRef)
	if err != nil {
		return domain.AssetRegion{}, err
	}
	r.LinkedRef = linkedRef
	r.Label = strings.TrimSpace(r.Label)
	r.Note = strings.TrimSpace(r.Note)
	if r.ID == "" {
		r.ID = NewAssetRegionID()
	}
	now := time.Now().UTC()
	if r.CreatedAt.IsZero() {
		r.CreatedAt = now
	}
	if r.UpdatedAt.IsZero() {
		r.UpdatedAt = r.CreatedAt
	}

	var created domain.AssetRegion
	err = s.withWriteTx(ctx, func(conn *sql.Conn) error {
		if err := ensureActiveAssetTx(ctx, conn, r.AssetID); err != nil {
			return err
		}
		if _, err := conn.ExecContext(ctx,
			`INSERT INTO asset_regions(id,asset_id,kind,x,y,w,h,label,note,color_hex,tags_json,linked_ref,revision,created_at,updated_at,deleted_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,1,?,?,NULL)`,
			r.ID, r.AssetID, string(r.Kind), r.X, r.Y, r.W, r.H, r.Label, r.Note, r.ColorHex, marshalRegionTags(r.Tags), r.LinkedRef, formatTime(r.CreatedAt), formatTime(r.UpdatedAt),
		); err != nil {
			return err
		}
		var scanErr error
		created, scanErr = scanAssetRegion(conn.QueryRowContext(ctx,
			`SELECT `+assetRegionCols+` FROM asset_regions r WHERE r.id=?`, r.ID,
		))
		return scanErr
	})
	return created, err
}

// UpdateAssetRegion applies a surgical patch to an active region and records a change_log entry for undo/redo.
func (s *Store) UpdateAssetRegion(ctx context.Context, assetID, regionID string, expectedRev int64, patch AssetRegionPatch, actor string) (domain.AssetRegion, string, error) {
	assetID = strings.TrimSpace(assetID)
	regionID = strings.TrimSpace(regionID)
	if regionID == "" {
		return domain.AssetRegion{}, "", domain.NewError(domain.ErrInvalidArgument, "region id is required")
	}
	if strings.TrimSpace(actor) == "" {
		actor = "user"
	}
	var updated domain.AssetRegion
	var changeID string
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		cur, err := loadActiveRegionTx(ctx, conn, assetID, regionID)
		if err != nil {
			return err
		}
		if expectedRev > 0 && expectedRev != cur.Revision {
			return domain.NewError(domain.ErrRevisionConflict, "region revision conflict").WithDetails(map[string]any{"current_revision": cur.Revision})
		}
		next := cur
		if patch.Kind != nil {
			next.Kind = *patch.Kind
		}
		if patch.X != nil {
			next.X = *patch.X
		}
		if patch.Y != nil {
			next.Y = *patch.Y
		}
		if patch.W != nil {
			next.W = *patch.W
		}
		if patch.H != nil {
			next.H = *patch.H
		}
		if next.Kind == domain.RegionKindPin {
			next.W, next.H = 0, 0
		}
		if err := domain.ValidateRegionGeometry(next.Kind, next.X, next.Y, next.W, next.H); err != nil {
			return err
		}
		if patch.Label != nil {
			next.Label = strings.TrimSpace(*patch.Label)
		}
		if patch.Note != nil {
			next.Note = strings.TrimSpace(*patch.Note)
		}
		if patch.ColorHex != nil {
			normHex, ok := domain.NormalizeColorHex(*patch.ColorHex)
			if !ok {
				return domain.NewError(domain.ErrInvalidArgument, "invalid color_hex")
			}
			next.ColorHex = normHex
		}
		if patch.Tags != nil {
			tags, err := normalizeRegionTags(*patch.Tags)
			if err != nil {
				return err
			}
			next.Tags = tags
		}
		if patch.LinkedRef != nil {
			lr, err := validateRegionLinkedRef(*patch.LinkedRef)
			if err != nil {
				return err
			}
			next.LinkedRef = lr
		}
		now := formatTime(time.Now().UTC())
		if _, err := conn.ExecContext(ctx,
			`UPDATE asset_regions SET kind=?,x=?,y=?,w=?,h=?,label=?,note=?,color_hex=?,tags_json=?,linked_ref=?,revision=revision+1,updated_at=? WHERE id=? AND deleted_at IS NULL`,
			string(next.Kind), next.X, next.Y, next.W, next.H, next.Label, next.Note, next.ColorHex, marshalRegionTags(next.Tags), next.LinkedRef, now, cur.ID,
		); err != nil {
			return err
		}
		updated, err = scanAssetRegion(conn.QueryRowContext(ctx, `SELECT `+assetRegionCols+` FROM asset_regions r WHERE r.id=?`, cur.ID))
		if err != nil {
			return err
		}
		undoPayload, _ := json.Marshal([]domain.AssetRegionUndoSnapshot{{Region: cur, Deleted: false}})
		redoPayload, _ := json.Marshal([]domain.AssetRegionUndoSnapshot{{Region: updated, Deleted: false}})
		summary := fmt.Sprintf("Updated region %s", firstNonEmptyStr(updated.Label, updated.ID))
		changeID, err = insertChangeLogWithEntityTx(ctx, conn, "region", actor, summary, 1, string(undoPayload), string(redoPayload))
		return err
	})
	return updated, changeID, err
}

// DeleteAssetRegion soft-deletes an active region and writes an undoable change_log entry.
func (s *Store) DeleteAssetRegion(ctx context.Context, assetID, regionID string, expectedRev int64, actor string) (string, error) {
	assetID = strings.TrimSpace(assetID)
	regionID = strings.TrimSpace(regionID)
	if regionID == "" {
		return "", domain.NewError(domain.ErrInvalidArgument, "region id is required")
	}
	if strings.TrimSpace(actor) == "" {
		actor = "user"
	}
	var changeID string
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		cur, err := loadActiveRegionTx(ctx, conn, assetID, regionID)
		if err != nil {
			return err
		}
		if expectedRev > 0 && expectedRev != cur.Revision {
			return domain.NewError(domain.ErrRevisionConflict, "region revision conflict").WithDetails(map[string]any{"current_revision": cur.Revision})
		}
		now := formatTime(time.Now().UTC())
		if _, err := conn.ExecContext(ctx,
			`UPDATE asset_regions SET deleted_at=?, updated_at=?, revision=revision+1 WHERE id=? AND deleted_at IS NULL`,
			now, now, cur.ID,
		); err != nil {
			return err
		}
		undoPayload, _ := json.Marshal([]domain.AssetRegionUndoSnapshot{{Region: cur, Deleted: false}})
		redoPayload, _ := json.Marshal([]domain.AssetRegionUndoSnapshot{{Region: cur, Deleted: true}})
		summary := fmt.Sprintf("Deleted region %s", firstNonEmptyStr(cur.Label, cur.ID))
		changeID, err = insertChangeLogWithEntityTx(ctx, conn, "region", actor, summary, 1, string(undoPayload), string(redoPayload))
		return err
	})
	return changeID, err
}

// SearchAssetRegions queries active regions by free-text (label/note/tags) and/or tag filter.
func (s *Store) SearchAssetRegions(ctx context.Context, query, tag string, limit int) ([]domain.AssetRegion, error) {
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	query = strings.ToLower(strings.TrimSpace(query))
	tag = strings.ToLower(strings.TrimSpace(strings.TrimPrefix(strings.TrimSpace(tag), "#")))

	var where []string
	var args []any
	where = append(where, "r.deleted_at IS NULL", "a.deleted_at IS NULL")
	if query != "" {
		like := "%" + query + "%"
		where = append(where, "(LOWER(r.label) LIKE ? OR LOWER(r.note) LIKE ? OR LOWER(r.tags_json) LIKE ?)")
		args = append(args, like, like, like)
	}
	if tag != "" {
		where = append(where, "LOWER(r.tags_json) LIKE ?")
		args = append(args, "%\""+tag+"\"%")
	}
	args = append(args, limit)
	rows, err := s.db.QueryContext(ctx,
		`SELECT `+assetRegionCols+` FROM asset_regions r JOIN assets a ON a.id=r.asset_id WHERE `+strings.Join(where, " AND ")+` ORDER BY r.updated_at DESC, r.id DESC LIMIT ?`,
		args...,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []domain.AssetRegion{}
	for rows.Next() {
		r, err := scanAssetRegion(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

func loadActiveRegionTx(ctx context.Context, conn *sql.Conn, assetID, regionID string) (domain.AssetRegion, error) {
	if assetID != "" {
		return scanAssetRegion(conn.QueryRowContext(ctx,
			`SELECT `+assetRegionCols+` FROM asset_regions r JOIN assets a ON a.id=r.asset_id WHERE r.id=? AND r.asset_id=? AND r.deleted_at IS NULL AND a.deleted_at IS NULL`,
			regionID, assetID,
		))
	}
	return scanAssetRegion(conn.QueryRowContext(ctx,
		`SELECT `+assetRegionCols+` FROM asset_regions r JOIN assets a ON a.id=r.asset_id WHERE r.id=? AND r.deleted_at IS NULL AND a.deleted_at IS NULL`,
		regionID,
	))
}

func applyRegionSnapshotsTx(ctx context.Context, conn *sql.Conn, snaps []domain.AssetRegionUndoSnapshot, now string) ([]string, error) {
	restoredAssetIDs := make([]string, 0, len(snaps))
	for _, snap := range snaps {
		r := snap.Region
		if strings.TrimSpace(r.ID) == "" {
			continue
		}
		if snap.Deleted {
			if _, err := conn.ExecContext(ctx,
				`UPDATE asset_regions SET deleted_at=?, updated_at=?, revision=revision+1 WHERE id=?`,
				now, now, r.ID,
			); err != nil {
				return nil, err
			}
			restoredAssetIDs = append(restoredAssetIDs, r.AssetID)
			continue
		}
		res, err := conn.ExecContext(ctx,
			`UPDATE asset_regions SET kind=?,x=?,y=?,w=?,h=?,label=?,note=?,color_hex=?,tags_json=?,linked_ref=?,deleted_at=NULL,updated_at=?,revision=revision+1 WHERE id=?`,
			string(r.Kind), r.X, r.Y, r.W, r.H, r.Label, r.Note, r.ColorHex, marshalRegionTags(r.Tags), r.LinkedRef, now, r.ID,
		)
		if err != nil {
			return nil, err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			// If row was physically removed, re-insert if parent asset still exists.
			if err := ensureActiveAssetTx(ctx, conn, r.AssetID); err == nil {
				if _, err := conn.ExecContext(ctx,
					`INSERT INTO asset_regions(id,asset_id,kind,x,y,w,h,label,note,color_hex,tags_json,linked_ref,revision,created_at,updated_at,deleted_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,1,?,?,NULL)`,
					r.ID, r.AssetID, string(r.Kind), r.X, r.Y, r.W, r.H, r.Label, r.Note, r.ColorHex, marshalRegionTags(r.Tags), r.LinkedRef, formatTime(r.CreatedAt), now,
				); err != nil {
					return nil, err
				}
			}
		}
		restoredAssetIDs = append(restoredAssetIDs, r.AssetID)
	}
	return restoredAssetIDs, nil
}

func firstNonEmptyStr(vals ...string) string {
	for _, v := range vals {
		if s := strings.TrimSpace(v); s != "" {
			return s
		}
	}
	return ""
}
