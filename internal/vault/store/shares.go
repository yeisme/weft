package store

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/pkg/apitypes"
)

type ProjectShareRecord struct {
	ID            string
	ProjectID     string
	Token         string
	TitleOverride string
	Locale        string
	ShowTOC       bool
	AllowDownload bool
	PasscodeHash  string
	ExpiresAt     string
	RevokedAt     string
	ViewCount     int
	CreatedAt     string
	UpdatedAt     string
}

func (r ProjectShareRecord) DTO(baseURL string) apitypes.ProjectShareDTO {
	urlPath := "/s/" + r.Token
	if baseURL != "" {
		urlPath = strings.TrimRight(baseURL, "/") + urlPath
	}
	return apitypes.ProjectShareDTO{
		ID:            r.ID,
		ProjectID:     r.ProjectID,
		Token:         r.Token,
		ShareURL:      urlPath,
		TitleOverride: r.TitleOverride,
		Locale:        r.Locale,
		ShowTOC:       r.ShowTOC,
		AllowDownload: r.AllowDownload,
		HasPasscode:   r.PasscodeHash != "",
		ExpiresAt:     r.ExpiresAt,
		RevokedAt:     r.RevokedAt,
		ViewCount:     r.ViewCount,
		CreatedAt:     r.CreatedAt,
		UpdatedAt:     r.UpdatedAt,
	}
}

func normalizeShareLocale(raw string) (string, error) {
	v := strings.TrimSpace(raw)
	if v == "" {
		return "auto", nil
	}
	switch v {
	case "auto", "zh-CN", "en", "bilingual":
		return v, nil
	default:
		return "", domain.NewError(domain.ErrInvalidArgument, "invalid share locale")
	}
}

func hashSharePasscode(passcode string) (string, error) {
	clean := strings.TrimSpace(passcode)
	if clean == "" {
		return "", nil
	}
	if len(clean) < 4 || len(clean) > 32 {
		return "", domain.NewError(domain.ErrInvalidArgument, "share passcode must be 4-32 characters")
	}
	sum := sha256.Sum256([]byte("weft-share-passcode:" + clean))
	return hex.EncodeToString(sum[:]), nil
}

func VerifySharePasscode(passcodeHash, candidate string) bool {
	if passcodeHash == "" {
		return true
	}
	candHash, err := hashSharePasscode(candidate)
	if err != nil || candHash == "" {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(passcodeHash), []byte(candHash)) == 1
}

func generateShareToken() (string, error) {
	var raw [18]byte
	if _, err := rand.Read(raw[:]); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(raw[:]), nil
}

func (s *Store) ListProjectShares(ctx context.Context, projectID string) ([]ProjectShareRecord, error) {
	projectID = strings.TrimSpace(projectID)
	if projectID == "" {
		return nil, domain.NewError(domain.ErrInvalidArgument, "project id is required")
	}
	if _, err := s.GetProject(ctx, projectID); err != nil {
		return nil, err
	}
	rows, err := s.db.QueryContext(ctx, `
SELECT id, project_id, token, title_override, locale, show_toc, allow_download, passcode_hash, expires_at, revoked_at, view_count, created_at, updated_at
FROM project_shares
WHERE project_id=?
ORDER BY created_at DESC`, projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []ProjectShareRecord
	for rows.Next() {
		var r ProjectShareRecord
		var showTOC, allowDL int
		if err := rows.Scan(&r.ID, &r.ProjectID, &r.Token, &r.TitleOverride, &r.Locale, &showTOC, &allowDL, &r.PasscodeHash, &r.ExpiresAt, &r.RevokedAt, &r.ViewCount, &r.CreatedAt, &r.UpdatedAt); err != nil {
			return nil, err
		}
		r.ShowTOC = showTOC != 0
		r.AllowDownload = allowDL != 0
		out = append(out, r)
	}
	return out, rows.Err()
}

func (s *Store) CreateProjectShare(ctx context.Context, projectID string, req apitypes.CreateProjectShareRequest) (ProjectShareRecord, error) {
	projectID = strings.TrimSpace(projectID)
	if projectID == "" {
		return ProjectShareRecord{}, domain.NewError(domain.ErrInvalidArgument, "project id is required")
	}
	if _, err := s.GetProject(ctx, projectID); err != nil {
		return ProjectShareRecord{}, err
	}
	locale, err := normalizeShareLocale(req.Locale)
	if err != nil {
		return ProjectShareRecord{}, err
	}
	passHash, err := hashSharePasscode(req.Passcode)
	if err != nil {
		return ProjectShareRecord{}, err
	}
	tok, err := generateShareToken()
	if err != nil {
		return ProjectShareRecord{}, domain.WrapError(domain.ErrInternal, "generate share token failed", err)
	}
	nowTime := time.Now().UTC()
	now := formatTime(nowTime)
	expiresAt := ""
	if req.ExpiresInHours != nil && *req.ExpiresInHours > 0 {
		expiresAt = formatTime(nowTime.Add(time.Duration(*req.ExpiresInHours) * time.Hour))
	}
	showTOC := true
	if req.ShowTOC != nil {
		showTOC = *req.ShowTOC
	}
	allowDL := true
	if req.AllowDownload != nil {
		allowDL = *req.AllowDownload
	}
	rec := ProjectShareRecord{
		ID:            "shr_" + NewULID(),
		ProjectID:     projectID,
		Token:         tok,
		TitleOverride: strings.TrimSpace(req.TitleOverride),
		Locale:        locale,
		ShowTOC:       showTOC,
		AllowDownload: allowDL,
		PasscodeHash:  passHash,
		ExpiresAt:     expiresAt,
		CreatedAt:     now,
		UpdatedAt:     now,
	}
	err = s.withWriteTx(ctx, func(conn *sql.Conn) error {
		_, err := conn.ExecContext(ctx, `
INSERT INTO project_shares(id, project_id, token, title_override, locale, show_toc, allow_download, passcode_hash, expires_at, revoked_at, view_count, created_at, updated_at)
VALUES(?,?,?,?,?,?,?,?,?,'',0,?,?)`,
			rec.ID, rec.ProjectID, rec.Token, rec.TitleOverride, rec.Locale,
			boolToInt(rec.ShowTOC), boolToInt(rec.AllowDownload), rec.PasscodeHash, rec.ExpiresAt, rec.CreatedAt, rec.UpdatedAt)
		return err
	})
	return rec, err
}

func (s *Store) PatchProjectShare(ctx context.Context, projectID, shareID string, req apitypes.PatchProjectShareRequest) (ProjectShareRecord, error) {
	projectID = strings.TrimSpace(projectID)
	shareID = strings.TrimSpace(shareID)
	if projectID == "" || shareID == "" {
		return ProjectShareRecord{}, domain.NewError(domain.ErrInvalidArgument, "project_id and share_id are required")
	}
	var updated ProjectShareRecord
	nowTime := time.Now().UTC()
	now := formatTime(nowTime)
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		rec, err := getProjectShareTx(ctx, conn, projectID, shareID)
		if err != nil {
			return err
		}
		if req.TitleOverride != nil {
			rec.TitleOverride = strings.TrimSpace(*req.TitleOverride)
		}
		if req.Locale != nil {
			loc, err := normalizeShareLocale(*req.Locale)
			if err != nil {
				return err
			}
			rec.Locale = loc
		}
		if req.ShowTOC != nil {
			rec.ShowTOC = *req.ShowTOC
		}
		if req.AllowDownload != nil {
			rec.AllowDownload = *req.AllowDownload
		}
		if req.ExpiresInHours != nil {
			if *req.ExpiresInHours <= 0 {
				rec.ExpiresAt = ""
			} else {
				rec.ExpiresAt = formatTime(nowTime.Add(time.Duration(*req.ExpiresInHours) * time.Hour))
			}
		}
		if req.Passcode != nil {
			h, err := hashSharePasscode(*req.Passcode)
			if err != nil {
				return err
			}
			rec.PasscodeHash = h
		}
		if req.Revoked != nil {
			if *req.Revoked {
				rec.RevokedAt = now
			} else {
				rec.RevokedAt = ""
			}
		}
		rec.UpdatedAt = now
		_, err = conn.ExecContext(ctx, `
UPDATE project_shares
SET title_override=?, locale=?, show_toc=?, allow_download=?, passcode_hash=?, expires_at=?, revoked_at=?, updated_at=?
WHERE id=? AND project_id=?`,
			rec.TitleOverride, rec.Locale, boolToInt(rec.ShowTOC), boolToInt(rec.AllowDownload),
			rec.PasscodeHash, rec.ExpiresAt, rec.RevokedAt, rec.UpdatedAt, rec.ID, rec.ProjectID)
		if err != nil {
			return err
		}
		updated = rec
		return nil
	})
	return updated, err
}

func (s *Store) DeleteProjectShare(ctx context.Context, projectID, shareID string) error {
	projectID = strings.TrimSpace(projectID)
	shareID = strings.TrimSpace(shareID)
	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		res, err := conn.ExecContext(ctx, `DELETE FROM project_shares WHERE id=? AND project_id=?`, shareID, projectID)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return domain.NewError(domain.ErrNotFound, "share link not found")
		}
		return nil
	})
}

func (s *Store) GetShareByToken(ctx context.Context, token string) (ProjectShareRecord, error) {
	token = strings.TrimSpace(token)
	if token == "" {
		return ProjectShareRecord{}, domain.NewError(domain.ErrNotFound, "share link not found")
	}
	var r ProjectShareRecord
	var showTOC, allowDL int
	err := s.db.QueryRowContext(ctx, `
SELECT id, project_id, token, title_override, locale, show_toc, allow_download, passcode_hash, expires_at, revoked_at, view_count, created_at, updated_at
FROM project_shares
WHERE token=?`, token).Scan(
		&r.ID, &r.ProjectID, &r.Token, &r.TitleOverride, &r.Locale, &showTOC, &allowDL,
		&r.PasscodeHash, &r.ExpiresAt, &r.RevokedAt, &r.ViewCount, &r.CreatedAt, &r.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return ProjectShareRecord{}, domain.NewError(domain.ErrNotFound, "share link not found")
	}
	if err != nil {
		return ProjectShareRecord{}, err
	}
	r.ShowTOC = showTOC != 0
	r.AllowDownload = allowDL != 0
	return r, nil
}

func (s *Store) IncrementShareViewCount(ctx context.Context, shareID string) error {
	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		_, err := conn.ExecContext(ctx, `UPDATE project_shares SET view_count = view_count + 1 WHERE id=?`, shareID)
		return err
	})
}

func getProjectShareTx(ctx context.Context, conn *sql.Conn, projectID, shareID string) (ProjectShareRecord, error) {
	var r ProjectShareRecord
	var showTOC, allowDL int
	err := conn.QueryRowContext(ctx, `
SELECT id, project_id, token, title_override, locale, show_toc, allow_download, passcode_hash, expires_at, revoked_at, view_count, created_at, updated_at
FROM project_shares
WHERE id=? AND project_id=?`, shareID, projectID).Scan(
		&r.ID, &r.ProjectID, &r.Token, &r.TitleOverride, &r.Locale, &showTOC, &allowDL,
		&r.PasscodeHash, &r.ExpiresAt, &r.RevokedAt, &r.ViewCount, &r.CreatedAt, &r.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return ProjectShareRecord{}, domain.NewError(domain.ErrNotFound, "share link not found")
	}
	if err != nil {
		return ProjectShareRecord{}, err
	}
	r.ShowTOC = showTOC != 0
	r.AllowDownload = allowDL != 0
	return r, nil
}

func boolToInt(v bool) int {
	if v {
		return 1
	}
	return 0
}
