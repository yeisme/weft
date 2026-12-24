package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"net/url"
	"strconv"
	"strings"
	"time"
	"unicode"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/format"
)

const PreviewVersion = format.PreviewVersion

// DerivedQuery asks for a picture made from an asset. It names the edition, so the answer can be kept for good.
func DerivedQuery(variant string) string {
	return "?variant=" + variant + "&v=" + strconv.Itoa(PreviewVersion)
}

// DerivedURL is the address of a picture made from an asset.
func DerivedURL(id, variant string) string {
	return "/api/v1/vault/assets/" + url.PathEscape(id) + "/content" + DerivedQuery(variant)
}

// TextTokens is shared by the FTS writer and the phrase query.
func TextTokens(text string) string {
	var b strings.Builder
	var prev rune
	paired := false
	for _, r := range text {
		if unicode.In(r, unicode.Han, unicode.Hiragana, unicode.Katakana, unicode.Hangul) {
			if prev != 0 {
				b.WriteRune(prev)
				b.WriteRune(r)
				b.WriteByte(' ')
				paired = true
			} else {
				b.WriteByte(' ')
			}
			prev = r
			continue
		}
		if prev != 0 && !paired {
			b.WriteRune(prev)
			b.WriteByte(' ')
		}
		prev = 0
		paired = false
		b.WriteRune(r)
	}
	if prev != 0 && !paired {
		b.WriteRune(prev)
	}
	return b.String()
}

func (s *Store) RefineFormat(ctx context.Context, a domain.Asset, name string, f format.Format) error {
	return s.withWriteTx(ctx, func(c *sql.Conn) error {
		if _, err := c.ExecContext(ctx, `UPDATE assets SET original_name=? WHERE id=?`, OriginalName(name), a.ID); err != nil {
			return err
		}
		if _, err := c.ExecContext(ctx, `UPDATE blobs SET mime=?,media_kind=? WHERE sha256=?`, f.MIME, f.Kind, a.BlobSHA256); err != nil {
			return err
		}
		_, err := c.ExecContext(ctx, `INSERT INTO blob_facts(blob_sha256,format,family,updated_at) VALUES(?,?,?,?) ON CONFLICT(blob_sha256) DO UPDATE SET format=excluded.format,family=excluded.family,preview='pending',version=0,note=''`, a.BlobSHA256, f.ID, f.Family, formatTime(time.Now().UTC()))
		return err
	})
}

func (s *Store) SavePreview(ctx context.Context, b domain.BlobMeta, by, text, expectedFormat string, client bool) error {
	raw, err := json.Marshal(b.Facts)
	if err != nil {
		return err
	}
	tokens := TextTokens(text)
	excerpt := []rune(text)
	excerpt = excerpt[:min(320, len(excerpt))]
	var palette sql.NullString
	if len(b.Palette) > 0 {
		colors, _ := json.Marshal(b.Palette)
		palette = sql.NullString{String: string(colors), Valid: true}
	}
	return s.withWriteTx(ctx, func(c *sql.Conn) error {
		var row int64
		var current string
		err := c.QueryRowContext(ctx, `SELECT text_rowid,format FROM blob_facts WHERE blob_sha256=?`, b.SHA256).Scan(&row, &current)
		// A better filename may have arrived while a tool was working.
		if err == nil && current != expectedFormat {
			return domain.NewError(domain.ErrRepoBusy, "file format changed during preview")
		}
		if err != nil && err != sql.ErrNoRows {
			return err
		}
		if !client {
			if row != 0 {
				if _, err = c.ExecContext(ctx, `DELETE FROM blob_text WHERE rowid=?`, row); err != nil {
					return err
				}
				row = 0
			}
			if text != "" {
				result, e := c.ExecContext(ctx, `INSERT INTO blob_text(body) VALUES(?)`, tokens)
				if e != nil {
					return e
				}
				row, err = result.LastInsertId()
				if err != nil {
					return err
				}
				if _, err = c.ExecContext(ctx, `UPDATE assets SET excerpt=? WHERE blob_sha256=? AND excerpt=''`, string(excerpt), b.SHA256); err != nil {
					return err
				}
			}
		}
		if _, err = c.ExecContext(ctx, `UPDATE blobs SET mime=?,media_kind=?,width=coalesce(?,width),height=coalesce(?,height),duration_ms=CASE WHEN duration_ms>0 THEN duration_ms ELSE ? END,palette=coalesce(?,palette),phash=coalesce(?,phash) WHERE sha256=?`, b.MIME, b.MediaKind, nullInt(b.Width), nullInt(b.Height), b.DurationMS, palette, nullUint64Ptr(b.PHash), b.SHA256); err != nil {
			return err
		}
		_, err = c.ExecContext(ctx, `INSERT INTO blob_facts(blob_sha256,format,family,facts_json,preview,preview_w,preview_h,preview_by,note,text_rowid,version,updated_at)
 VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(blob_sha256) DO UPDATE SET format=excluded.format,family=excluded.family,facts_json=excluded.facts_json,preview=excluded.preview,preview_w=excluded.preview_w,preview_h=excluded.preview_h,preview_by=excluded.preview_by,note=excluded.note,text_rowid=excluded.text_rowid,version=excluded.version,updated_at=excluded.updated_at`, b.SHA256, b.Format, b.Family, string(raw), b.Preview, b.PreviewWidth, b.PreviewHeight, by, b.PreviewNote, row, PreviewVersion, formatTime(time.Now().UTC()))
		return err
	})
}

func (s *Store) MatchFileText(term string) []string {
	phrase := `"` + strings.ReplaceAll(TextTokens(term), `"`, `""`) + `"`
	runes := []rune(strings.TrimSpace(term))
	if len(runes) > 1 || len(runes) == 1 && unicode.In(runes[0], unicode.Han, unicode.Hiragana, unicode.Katakana, unicode.Hangul) {
		phrase += "*"
	}
	rows, err := s.db.Query(`SELECT a.id FROM blob_text t JOIN blob_facts f ON f.text_rowid=t.rowid JOIN assets a ON a.blob_sha256=f.blob_sha256 WHERE blob_text MATCH ? AND a.deleted_at IS NULL`, phrase)
	if err != nil {
		return nil
	}
	defer rows.Close()
	var ids []string
	for rows.Next() {
		var id string
		if rows.Scan(&id) == nil {
			ids = append(ids, id)
		}
	}
	return ids
}
