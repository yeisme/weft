package store

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
)

const deploymentSelectCols = `id,provider,target_kind,COALESCE(project_id,''),site_name,locale,status,url,inspect_url,account_name,summary,error_message,duration_ms,created_at,updated_at`

func scanDeployment(sc rowScanner) (domain.Deployment, error) {
	var d domain.Deployment
	var prov, target, status, cr, up string
	if err := sc.Scan(
		&d.ID, &prov, &target, &d.ProjectID, &d.SiteName, &d.Locale, &status,
		&d.URL, &d.InspectURL, &d.AccountName, &d.Summary, &d.ErrorMessage, &d.DurationMS,
		&cr, &up,
	); err != nil {
		return domain.Deployment{}, err
	}
	d.Provider = domain.DeployProvider(prov)
	d.TargetKind = domain.DeployTargetKind(target)
	d.Status = domain.DeployStatus(status)
	d.CreatedAt = parseTime(cr)
	d.UpdatedAt = parseTime(up)
	return d, nil
}

func (s *Store) CreateDeployment(ctx context.Context, d domain.Deployment) (domain.Deployment, error) {
	if !d.Provider.Valid() {
		return domain.Deployment{}, domain.NewError(domain.ErrInvalidArgument, "invalid deploy provider")
	}
	if !d.TargetKind.Valid() {
		return domain.Deployment{}, domain.NewError(domain.ErrInvalidArgument, "invalid deploy target_kind")
	}
	if d.Status == "" {
		d.Status = domain.DeployPending
	}
	if !d.Status.Valid() {
		return domain.Deployment{}, domain.NewError(domain.ErrInvalidArgument, "invalid deploy status")
	}
	if d.ID == "" {
		d.ID = NewDeploymentID()
	}
	if strings.TrimSpace(d.Locale) == "" {
		d.Locale = "bilingual"
	}
	now := time.Now().UTC()
	if d.CreatedAt.IsZero() {
		d.CreatedAt = now
	}
	if d.UpdatedAt.IsZero() {
		d.UpdatedAt = d.CreatedAt
	}
	d.Summary = domain.RedactSensitiveText(d.Summary)
	d.ErrorMessage = domain.RedactSensitiveText(d.ErrorMessage)

	var created domain.Deployment
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		if _, err := conn.ExecContext(ctx,
			`INSERT INTO deployments(id,provider,target_kind,project_id,site_name,locale,status,url,inspect_url,account_name,summary,error_message,duration_ms,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
			d.ID, string(d.Provider), string(d.TargetKind), nullIfEmpty(d.ProjectID),
			strings.TrimSpace(d.SiteName), strings.TrimSpace(d.Locale), string(d.Status),
			strings.TrimSpace(d.URL), strings.TrimSpace(d.InspectURL), strings.TrimSpace(d.AccountName),
			d.Summary, d.ErrorMessage, d.DurationMS, formatTime(d.CreatedAt), formatTime(d.UpdatedAt),
		); err != nil {
			return domain.WrapError(domain.ErrInvalidArgument, "create deployment failed", err)
		}
		var err error
		created, err = scanDeployment(conn.QueryRowContext(ctx, `SELECT `+deploymentSelectCols+` FROM deployments WHERE id=?`, d.ID))
		return err
	})
	return created, err
}

func (s *Store) UpdateDeployment(ctx context.Context, d domain.Deployment) (domain.Deployment, error) {
	if strings.TrimSpace(d.ID) == "" {
		return domain.Deployment{}, domain.NewError(domain.ErrInvalidArgument, "deployment id is required")
	}
	if !d.Status.Valid() {
		return domain.Deployment{}, domain.NewError(domain.ErrInvalidArgument, "invalid deploy status")
	}
	d.Summary = domain.RedactSensitiveText(d.Summary)
	d.ErrorMessage = domain.RedactSensitiveText(d.ErrorMessage)
	now := time.Now().UTC()

	var updated domain.Deployment
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		res, err := conn.ExecContext(ctx,
			`UPDATE deployments SET status=?,url=?,inspect_url=?,account_name=?,summary=?,error_message=?,duration_ms=?,updated_at=? WHERE id=?`,
			string(d.Status), strings.TrimSpace(d.URL), strings.TrimSpace(d.InspectURL),
			strings.TrimSpace(d.AccountName), d.Summary, d.ErrorMessage, d.DurationMS,
			formatTime(now), d.ID,
		)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return domain.NewError(domain.ErrNotFound, "deployment not found")
		}
		updated, err = scanDeployment(conn.QueryRowContext(ctx, `SELECT `+deploymentSelectCols+` FROM deployments WHERE id=?`, d.ID))
		return err
	})
	return updated, err
}

func (s *Store) GetDeployment(ctx context.Context, id string) (domain.Deployment, error) {
	d, err := scanDeployment(s.db.QueryRowContext(ctx, `SELECT `+deploymentSelectCols+` FROM deployments WHERE id=?`, strings.TrimSpace(id)))
	if errors.Is(err, sql.ErrNoRows) {
		return domain.Deployment{}, domain.NewError(domain.ErrNotFound, "deployment not found")
	}
	return d, err
}

func (s *Store) ListDeployments(ctx context.Context, limit int) ([]domain.Deployment, error) {
	if limit <= 0 {
		limit = 30
	}
	if limit > 200 {
		limit = 200
	}
	rows, err := s.db.QueryContext(ctx, `SELECT `+deploymentSelectCols+` FROM deployments ORDER BY created_at DESC, id DESC LIMIT ?`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]domain.Deployment, 0)
	for rows.Next() {
		d, err := scanDeployment(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, d)
	}
	return out, rows.Err()
}
