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

func (s *Store) ListTagGroups(ctx context.Context) ([]domain.TagGroup, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT id,name,color,position,created_at FROM tag_groups ORDER BY position ASC,name ASC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []domain.TagGroup{}
	for rows.Next() {
		var g domain.TagGroup
		var cr string
		if rows.Scan(&g.ID, &g.Name, &g.Color, &g.Position, &cr) == nil {
			g.CreatedAt = parseTime(cr)
			out = append(out, g)
		}
	}
	return out, rows.Err()
}

func (s *Store) CreateTagGroup(ctx context.Context, name, color string) (domain.TagGroup, error) {
	if name = strings.TrimSpace(name); name == "" {
		return domain.TagGroup{}, domain.NewError(domain.ErrInvalidArgument, "tag group name is required")
	}
	if color = strings.TrimSpace(color); color == "" {
		color = "#6B7280"
	}
	g := domain.TagGroup{ID: NewTagGroupID(), Name: name, Color: color, CreatedAt: time.Now().UTC()}
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		_ = conn.QueryRowContext(ctx, `SELECT COALESCE(MAX(position),0)+1 FROM tag_groups`).Scan(&g.Position)
		if _, err := conn.ExecContext(ctx, `INSERT INTO tag_groups(id,name,color,position,created_at) VALUES(?,?,?,?,?)`, g.ID, g.Name, g.Color, g.Position, formatTime(g.CreatedAt)); err != nil {
			return domain.WrapError(domain.ErrInvalidArgument, "duplicate or invalid tag group", err)
		}
		return nil
	})
	return g, err
}

func (s *Store) DeleteTagGroup(ctx context.Context, id string) error {
	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		res, err := conn.ExecContext(ctx, `DELETE FROM tag_groups WHERE id=?`, id)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return domain.NewError(domain.ErrNotFound, "tag group not found")
		}
		return nil
	})
}

func (s *Store) TagMetaMap(ctx context.Context) (map[string]domain.TagMeta, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT tag_key,COALESCE(group_id,''),color,pinned,updated_at FROM tag_meta`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make(map[string]domain.TagMeta)
	for rows.Next() {
		var m domain.TagMeta
		var pin int
		var upd string
		if rows.Scan(&m.TagKey, &m.GroupID, &m.Color, &pin, &upd) == nil {
			m.Pinned, m.UpdatedAt = pin != 0, parseTime(upd)
			out[m.TagKey] = m
		}
	}
	return out, rows.Err()
}

func (s *Store) UpsertTagMeta(ctx context.Context, rawKey string, groupID, color *string, pinned *bool) (domain.TagMeta, error) {
	t, err := domain.ParseTag(rawKey)
	if err != nil {
		return domain.TagMeta{}, err
	}
	var res domain.TagMeta
	err = s.withWriteTx(ctx, func(conn *sql.Conn) error {
		cur := domain.TagMeta{TagKey: t.Key()}
		var pinInt int
		var upd string
		if conn.QueryRowContext(ctx, `SELECT COALESCE(group_id,''),color,pinned,updated_at FROM tag_meta WHERE tag_key=?`, cur.TagKey).Scan(&cur.GroupID, &cur.Color, &pinInt, &upd) == nil {
			cur.Pinned = pinInt != 0
		}
		if groupID != nil {
			cur.GroupID = strings.TrimSpace(*groupID)
		}
		if color != nil {
			cur.Color = strings.TrimSpace(*color)
		}
		if pinned != nil {
			cur.Pinned = *pinned
		}
		cur.UpdatedAt = time.Now().UTC()
		pv := 0
		if cur.Pinned {
			pv = 1
		}
		if _, err := conn.ExecContext(ctx, `INSERT INTO tag_meta(tag_key,group_id,color,pinned,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(tag_key) DO UPDATE SET group_id=excluded.group_id,color=excluded.color,pinned=excluded.pinned,updated_at=excluded.updated_at`, cur.TagKey, nullIfEmpty(cur.GroupID), cur.Color, pv, formatTime(cur.UpdatedAt)); err != nil {
			return domain.WrapError(domain.ErrInvalidArgument, "invalid tag group or tag metadata", err)
		}
		res = cur
		return nil
	})
	return res, err
}

func (s *Store) RenameTag(ctx context.Context, fromRaw, toRaw, actor string) (int, string, []string, error) {
	f, err := domain.ParseTag(fromRaw)
	if err != nil {
		return 0, "", nil, err
	}
	to, err := domain.ParseTag(toRaw)
	if err != nil || f == to {
		return 0, "", nil, err
	}
	return s.mergeTagsInternal(ctx, []domain.AssetTag{f}, to, actor, fmt.Sprintf("Renamed #%s to #%s", f.Key(), to.Key()))
}

func (s *Store) MergeTags(ctx context.Context, sourcesRaw []string, targetRaw, actor string) (int, string, []string, error) {
	if len(sourcesRaw) == 0 {
		return 0, "", nil, domain.NewError(domain.ErrInvalidArgument, "sources are required")
	}
	target, err := domain.ParseTag(targetRaw)
	if err != nil {
		return 0, "", nil, err
	}
	sources := make([]domain.AssetTag, 0, len(sourcesRaw))
	for _, raw := range sourcesRaw {
		t, err := domain.ParseTag(raw)
		if err != nil {
			return 0, "", nil, err
		}
		if t != target {
			sources = append(sources, t)
		}
	}
	if len(sources) == 0 {
		return 0, "", nil, nil
	}
	return s.mergeTagsInternal(ctx, sources, target, actor, fmt.Sprintf("Merged %d tags into #%s", len(sources), target.Key()))
}

func (s *Store) DeleteTag(ctx context.Context, rawKey, actor string) (int, string, []string, error) {
	tg, err := domain.ParseTag(rawKey)
	if err != nil {
		return 0, "", nil, err
	}
	if actor == "" {
		actor = "user"
	}
	var ids []string
	var changeID string
	err = s.withWriteTx(ctx, func(conn *sql.Conn) error {
		if ids, err = findAssetsWithTag(ctx, conn, tg); err != nil {
			return err
		}
		if len(ids) == 0 {
			if _, err := conn.ExecContext(ctx, `DELETE FROM tag_meta WHERE tag_key=?`, tg.Key()); err != nil {
				return err
			}
			return nil
		}
		snaps, err := captureAssetSnapshots(ctx, conn, ids)
		if err != nil {
			return err
		}

		if _, err := conn.ExecContext(ctx, `DELETE FROM asset_tags WHERE ns=? AND value=?`, tg.NS, tg.Value); err != nil {
			return err
		}

		if _, err := conn.ExecContext(ctx, `DELETE FROM tag_meta WHERE tag_key=?`, tg.Key()); err != nil {
			return err
		}
		now := formatTime(time.Now().UTC())
		for _, id := range ids {
			if err := refreshAssetRevisionAndFTS(ctx, conn, id, now); err != nil {
				return err
			}
		}
		payload, _ := json.Marshal(snaps)
		changeID, err = insertChangeLogTx(ctx, conn, actor, fmt.Sprintf("Deleted #%s from %d assets", tg.Key(), len(ids)), len(ids), string(payload))
		return err
	})
	return len(ids), changeID, ids, err
}

func (s *Store) mergeTagsInternal(ctx context.Context, sources []domain.AssetTag, target domain.AssetTag, actor, summary string) (int, string, []string, error) {
	if actor == "" {
		actor = "user"
	}
	var ids []string
	var changeID string
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		seen := make(map[string]struct{})
		for _, src := range sources {
			found, err := findAssetsWithTag(ctx, conn, src)
			if err != nil {
				return err
			}
			for _, id := range found {
				if _, ok := seen[id]; !ok {
					seen[id] = struct{}{}
					ids = append(ids, id)
				}
			}
		}
		if len(ids) == 0 {
			return nil
		}
		snaps, err := captureAssetSnapshots(ctx, conn, ids)
		if err != nil {
			return err
		}
		for _, src := range sources {
			if _, err := conn.ExecContext(ctx, `INSERT OR IGNORE INTO asset_tags(asset_id,ns,value) SELECT asset_id,?,? FROM asset_tags WHERE ns=? AND value=?`, target.NS, target.Value, src.NS, src.Value); err != nil {
				return err
			}

			if _, err := conn.ExecContext(ctx, `DELETE FROM asset_tags WHERE ns=? AND value=?`, src.NS, src.Value); err != nil {
				return err
			}

			if _, err := conn.ExecContext(ctx, `UPDATE OR IGNORE tag_meta SET tag_key=? WHERE tag_key=?`, target.Key(), src.Key()); err != nil {
				return err
			}

			if _, err := conn.ExecContext(ctx, `DELETE FROM tag_meta WHERE tag_key=?`, src.Key()); err != nil {
				return err
			}
		}
		now := formatTime(time.Now().UTC())
		for _, id := range ids {
			if err := refreshAssetRevisionAndFTS(ctx, conn, id, now); err != nil {
				return err
			}
		}
		payload, _ := json.Marshal(snaps)
		changeID, err = insertChangeLogTx(ctx, conn, actor, fmt.Sprintf("%s (%d assets)", summary, len(ids)), len(ids), string(payload))
		return err
	})
	return len(ids), changeID, ids, err
}

func findAssetsWithTag(ctx context.Context, q dbExecQuerier, tg domain.AssetTag) ([]string, error) {
	return loadStringCol(ctx, q, `SELECT t.asset_id FROM asset_tags t JOIN assets a ON a.id=t.asset_id WHERE a.deleted_at IS NULL AND t.ns=? AND t.value=? ORDER BY t.asset_id`, tg.NS, tg.Value)
}

// TagPreviewAsset holds lightweight media metadata for a tag's visual gallery card.
type TagPreviewAsset struct {
	HasPicture bool
	ID         string
	Title      string
	MediaKind  string
	MIMEType   string
	Palette    []string
}

// TagPreviewSummary holds up to 4 preview assets and up to 5 dominant hex palette colors for a tag key.
type TagPreviewSummary struct {
	Assets  []TagPreviewAsset
	Palette []string
}

// TagPreviews fetches up to 4 preview assets and up to 5 palette colors per tag in a single aggregate SQL query (zero N+1).
func (s *Store) TagPreviews(ctx context.Context) (map[string]TagPreviewSummary, error) {
	rows, err := s.db.QueryContext(ctx, `
WITH ranked AS (
  SELECT
    CASE WHEN t.ns = 'tag' THEN LOWER(t.value) ELSE LOWER(t.ns || ':' || t.value) END AS tag_key,
    a.id AS asset_id,
    a.title,
    COALESCE(b.media_kind, 'document') AS media_kind,
    COALESCE(b.mime, 'application/octet-stream') AS mime_type,
    COALESCE(b.palette, '[]') AS palette_json,COALESCE(f.preview='ready',b.media_kind='image',0) AS has_picture,
    ROW_NUMBER() OVER (
      PARTITION BY CASE WHEN t.ns = 'tag' THEN LOWER(t.value) ELSE LOWER(t.ns || ':' || t.value) END
      ORDER BY CASE WHEN COALESCE(f.preview='ready',b.media_kind='image',0) THEN 0 ELSE 1 END ASC, a.rating DESC, a.updated_at DESC, a.id DESC
    ) AS rn
  FROM asset_tags t
  JOIN assets a ON a.id = t.asset_id AND a.deleted_at IS NULL
  LEFT JOIN blobs b ON b.sha256 = a.blob_sha256 LEFT JOIN blob_facts f ON f.blob_sha256=b.sha256
)
SELECT tag_key, asset_id, title, media_kind, mime_type, palette_json,has_picture
FROM ranked
WHERE rn <= 4
ORDER BY tag_key ASC, rn ASC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make(map[string]TagPreviewSummary)
	seenPalette := make(map[string]map[string]bool)
	for rows.Next() {
		var hasPicture bool
		var tagKey, assetID, title, mediaKind, mimeType, palJSON string
		if err := rows.Scan(&tagKey, &assetID, &title, &mediaKind, &mimeType, &palJSON, &hasPicture); err != nil {
			return nil, err
		}
		var pal []string
		_ = json.Unmarshal([]byte(palJSON), &pal)
		cleanPal := make([]string, 0, min(5, len(pal)))
		for _, hx := range pal {
			hx = strings.ToUpper(strings.TrimSpace(hx))
			if len(hx) == 7 && hx[0] == '#' {
				cleanPal = append(cleanPal, hx)
				if len(cleanPal) >= 5 {
					break
				}
			}
		}
		sum := out[tagKey]
		sum.Assets = append(sum.Assets, TagPreviewAsset{
			HasPicture: hasPicture, ID: assetID, Title: title, MediaKind: mediaKind, MIMEType: mimeType, Palette: cleanPal,
		})
		if seenPalette[tagKey] == nil {
			seenPalette[tagKey] = make(map[string]bool)
		}
		for _, hx := range cleanPal {
			if len(sum.Palette) >= 5 {
				break
			}
			if !seenPalette[tagKey][hx] {
				seenPalette[tagKey][hx] = true
				sum.Palette = append(sum.Palette, hx)
			}
		}
		out[tagKey] = sum
	}
	return out, rows.Err()
}

// TagCooccurrencePair records how many active assets share both TagA and TagB.
type TagCooccurrencePair struct {
	TagA  string
	TagB  string
	Count int
}

// TagCooccurrence computes top co-occurring pairs across the top N tags by usage count in one SQL query.
func (s *Store) TagCooccurrence(ctx context.Context, topN int) ([]TagCooccurrencePair, error) {
	if topN <= 0 {
		topN = 8
	}
	rows, err := s.db.QueryContext(ctx, `
WITH norm AS (
  SELECT DISTINCT
    t.asset_id,
    CASE WHEN t.ns = 'tag' THEN LOWER(t.value) ELSE LOWER(t.ns || ':' || t.value) END AS tag_key
  FROM asset_tags t
  JOIN assets a ON a.id = t.asset_id AND a.deleted_at IS NULL
),
top_tags AS (
  SELECT tag_key
  FROM norm
  GROUP BY tag_key
  ORDER BY COUNT(*) DESC, tag_key ASC
  LIMIT ?
),
filtered AS (
  SELECT n.asset_id, n.tag_key
  FROM norm n
  JOIN top_tags tt ON tt.tag_key = n.tag_key
)
SELECT f1.tag_key AS tag_a, f2.tag_key AS tag_b, COUNT(*) AS cnt
FROM filtered f1
JOIN filtered f2 ON f1.asset_id = f2.asset_id AND f1.tag_key < f2.tag_key
GROUP BY f1.tag_key, f2.tag_key
ORDER BY cnt DESC, tag_a ASC, tag_b ASC`, topN)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []TagCooccurrencePair{}
	for rows.Next() {
		var p TagCooccurrencePair
		if err := rows.Scan(&p.TagA, &p.TagB, &p.Count); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}
