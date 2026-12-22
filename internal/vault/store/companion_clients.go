package store

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/yeisme/weft/internal/domain"
)

// NewCompanionClientID returns a companion client identifier ("cmp_" + ULID).
func NewCompanionClientID() string { return "cmp_" + NewULID() }

// HashCompanionToken returns the lowercase hex SHA-256 digest of a companion bearer token.
func HashCompanionToken(rawToken string) string {
	sum := sha256.Sum256([]byte(strings.TrimSpace(rawToken)))
	return hex.EncodeToString(sum[:])
}

func normalizeCompanionScopes(raw []domain.CompanionScope) ([]domain.CompanionScope, error) {
	if len(raw) == 0 {
		return []domain.CompanionScope{domain.ScopeCapture, domain.ScopeRead}, nil
	}
	seen := make(map[domain.CompanionScope]struct{}, len(raw))
	out := make([]domain.CompanionScope, 0, len(raw))
	for _, s := range raw {
		norm := domain.CompanionScope(strings.ToLower(strings.TrimSpace(string(s))))
		if !norm.Valid() {
			return nil, domain.NewError(domain.ErrInvalidArgument, "invalid companion scope")
		}
		if _, dup := seen[norm]; dup {
			continue
		}
		seen[norm] = struct{}{}
		out = append(out, norm)
	}
	if len(out) == 0 {
		return []domain.CompanionScope{domain.ScopeCapture, domain.ScopeRead}, nil
	}
	return out, nil
}

func scanCompanionClient(sc rowScanner) (domain.CompanionClient, error) {
	var c domain.CompanionClient
	var kind, scopesJSON, cr string
	var lastUsed, revoked sql.NullString
	err := sc.Scan(&c.ID, &c.Name, &kind, &c.AllowedOrigin, &scopesJSON, &c.TokenHash, &cr, &lastUsed, &revoked)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return domain.CompanionClient{}, domain.NewError(domain.ErrNotFound, "companion client not found")
		}
		return domain.CompanionClient{}, err
	}
	c.Kind = domain.CompanionClientKind(kind)
	c.Scopes = []domain.CompanionScope{}
	if strings.TrimSpace(scopesJSON) != "" {
		var rawScopes []string
		if json.Unmarshal([]byte(scopesJSON), &rawScopes) == nil {
			for _, rs := range rawScopes {
				sc := domain.CompanionScope(rs)
				if sc.Valid() {
					c.Scopes = append(c.Scopes, sc)
				}
			}
		}
	}
	c.CreatedAt = parseTime(cr)
	if lastUsed.Valid && strings.TrimSpace(lastUsed.String) != "" {
		t := parseTime(lastUsed.String)
		c.LastUsedAt = &t
	}
	if revoked.Valid && strings.TrimSpace(revoked.String) != "" {
		t := parseTime(revoked.String)
		c.RevokedAt = &t
	}
	return c, nil
}

const companionClientCols = `id, name, kind, allowed_origin, scopes_json, token_hash, created_at, last_used_at, revoked_at`

// CreateCompanionClient stores a newly paired companion client using only the SHA-256 hash of rawToken.
func (s *Store) CreateCompanionClient(ctx context.Context, client domain.CompanionClient, rawToken string) (domain.CompanionClient, error) {
	client.Name = strings.TrimSpace(client.Name)
	if client.Name == "" || utf8.RuneCountInString(client.Name) > 128 || strings.ContainsAny(client.Name, "\r\n\x00") {
		return domain.CompanionClient{}, domain.NewError(domain.ErrInvalidArgument, "valid companion client name is required")
	}
	if client.Kind == "" {
		client.Kind = domain.CompanionCustom
	}
	if !client.Kind.Valid() {
		return domain.CompanionClient{}, domain.NewError(domain.ErrInvalidArgument, "invalid companion client kind")
	}
	scopes, err := normalizeCompanionScopes(client.Scopes)
	if err != nil {
		return domain.CompanionClient{}, err
	}
	client.Scopes = scopes
	rawToken = strings.TrimSpace(rawToken)
	if len(rawToken) < 16 {
		return domain.CompanionClient{}, domain.NewError(domain.ErrInvalidArgument, "companion token must be at least 16 characters")
	}
	client.AllowedOrigin = strings.ToLower(strings.TrimSpace(client.AllowedOrigin))
	if client.ID == "" {
		client.ID = NewCompanionClientID()
	}
	now := time.Now().UTC()
	if client.CreatedAt.IsZero() {
		client.CreatedAt = now
	}
	tokenHash := HashCompanionToken(rawToken)
	scopesJSON, _ := json.Marshal(client.Scopes)

	var created domain.CompanionClient
	err = s.withWriteTx(ctx, func(conn *sql.Conn) error {
		if _, err := conn.ExecContext(ctx,
			`INSERT INTO companion_clients(id,name,kind,allowed_origin,scopes_json,token_hash,created_at,last_used_at,revoked_at) VALUES(?,?,?,?,?,?,?,NULL,NULL)`,
			client.ID, client.Name, string(client.Kind), client.AllowedOrigin, string(scopesJSON), tokenHash, formatTime(client.CreatedAt),
		); err != nil {
			return err
		}
		var scanErr error
		created, scanErr = scanCompanionClient(conn.QueryRowContext(ctx, `SELECT `+companionClientCols+` FROM companion_clients WHERE id=?`, client.ID))
		return scanErr
	})
	return created, err
}

// ListCompanionClients lists host-local paired companion clients.
func (s *Store) ListCompanionClients(ctx context.Context, includeRevoked bool) ([]domain.CompanionClient, error) {
	query := `SELECT ` + companionClientCols + ` FROM companion_clients`
	if !includeRevoked {
		query += ` WHERE revoked_at IS NULL`
	}
	query += ` ORDER BY created_at DESC, id DESC`
	rows, err := s.db.QueryContext(ctx, query)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []domain.CompanionClient{}
	for rows.Next() {
		c, err := scanCompanionClient(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

// GetCompanionClient returns one companion client record by ID.
func (s *Store) GetCompanionClient(ctx context.Context, id string) (domain.CompanionClient, error) {
	id = strings.TrimSpace(id)
	if id == "" {
		return domain.CompanionClient{}, domain.NewError(domain.ErrInvalidArgument, "companion client id is required")
	}
	return scanCompanionClient(s.db.QueryRowContext(ctx, `SELECT `+companionClientCols+` FROM companion_clients WHERE id=?`, id))
}

// AuthenticateCompanionToken verifies rawToken against active non-revoked companion client hashes
// using constant-time comparison across active rows, and updates last_used_at on match.
func (s *Store) AuthenticateCompanionToken(ctx context.Context, rawToken string) (domain.CompanionClient, bool, error) {
	rawToken = strings.TrimSpace(rawToken)
	if rawToken == "" || s == nil || s.db == nil {
		return domain.CompanionClient{}, false, nil
	}
	candidateHash := []byte(HashCompanionToken(rawToken))
	rows, err := s.db.QueryContext(ctx, `SELECT `+companionClientCols+` FROM companion_clients WHERE revoked_at IS NULL`)
	if err != nil {
		return domain.CompanionClient{}, false, err
	}
	var matched domain.CompanionClient
	found := false
	for rows.Next() {
		c, scanErr := scanCompanionClient(rows)
		if scanErr != nil {
			_ = rows.Close()
			return domain.CompanionClient{}, false, scanErr
		}
		if subtle.ConstantTimeCompare([]byte(c.TokenHash), candidateHash) == 1 {
			matched = c
			found = true
		}
	}
	if err := rows.Err(); err != nil {
		_ = rows.Close()
		return domain.CompanionClient{}, false, err
	}
	_ = rows.Close()
	if !found {
		return domain.CompanionClient{}, false, nil
	}
	now := time.Now().UTC()
	if !s.readOnly && (matched.LastUsedAt == nil || now.Sub(*matched.LastUsedAt) >= 10*time.Second) {
		_, _ = s.db.ExecContext(ctx, `UPDATE companion_clients SET last_used_at=? WHERE id=? AND revoked_at IS NULL`, formatTime(now), matched.ID)
		matched.LastUsedAt = &now
	}
	return matched, true, nil
}

// HasActiveCompanionOrigin reports whether origin matches at least one active non-revoked companion client.
func (s *Store) HasActiveCompanionOrigin(ctx context.Context, origin string) (bool, error) {
	origin = strings.ToLower(strings.TrimSpace(origin))
	if origin == "" || s == nil || s.db == nil {
		return false, nil
	}
	var cnt int
	if err := s.db.QueryRowContext(ctx,
		`SELECT COUNT(*) FROM companion_clients WHERE revoked_at IS NULL AND LOWER(allowed_origin)=?`,
		origin,
	).Scan(&cnt); err != nil {
		return false, err
	}
	return cnt > 0, nil
}

// RevokeCompanionClient immediately revokes a paired companion client so its token and origin are rejected.
func (s *Store) RevokeCompanionClient(ctx context.Context, id string) error {
	id = strings.TrimSpace(id)
	if id == "" {
		return domain.NewError(domain.ErrInvalidArgument, "companion client id is required")
	}
	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		var exists int
		if err := conn.QueryRowContext(ctx, `SELECT COUNT(*) FROM companion_clients WHERE id=?`, id).Scan(&exists); err != nil {
			return err
		}
		if exists == 0 {
			return domain.NewError(domain.ErrNotFound, "companion client not found")
		}
		now := formatTime(time.Now().UTC())
		_, err := conn.ExecContext(ctx, `UPDATE companion_clients SET revoked_at=COALESCE(revoked_at, ?) WHERE id=?`, now, id)
		return err
	})
}
