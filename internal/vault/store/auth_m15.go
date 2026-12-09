package store

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
	api "github.com/yeisme/weft/pkg/apitypes"
)

func stamp() string                  { return time.Now().UTC().Format(time.RFC3339Nano) }
func invalidIdentity(s string) error { return domain.NewError(domain.ErrInvalidArgument, s) }
func missingRow(err error) error {
	if errors.Is(err, sql.ErrNoRows) {
		return domain.NewError(domain.ErrNotFound, "record not found")
	}
	return err
}
func readList[T any](ctx context.Context, db dbExecQuerier, scan func(rowScanner) (T, error), query string, args ...any) ([]T, error) {
	rows, err := db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []T{}
	for rows.Next() {
		v, err := scan(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, rows.Err()
}

const userColumns = "id,handle,display_name,email,avatar_url,role,auth_kind,external_sub,is_active,created_at,updated_at"

func scanUser(row rowScanner) (v api.UserDTO, err error) {
	err = missingRow(row.Scan(&v.ID, &v.Handle, &v.DisplayName, &v.Email, &v.AvatarURL, &v.Role, &v.AuthKind, &v.ExternalSub, &v.IsActive, &v.CreatedAt, &v.UpdatedAt))
	return
}
func (s *Store) Users(ctx context.Context) ([]api.UserDTO, error) {
	return readList(ctx, s.db, scanUser, "SELECT "+userColumns+" FROM users WHERE is_active=1 ORDER BY created_at,id")
}
func (s *Store) User(ctx context.Context, id string) (api.UserDTO, error) {
	return scanUser(s.db.QueryRowContext(ctx, "SELECT "+userColumns+" FROM users WHERE id=? AND is_active=1", id))
}
func (s *Store) SaveIdentity(ctx context.Context, v api.UserDTO) (api.UserDTO, error) {
	if strings.TrimSpace(v.DisplayName) == "" || strings.TrimSpace(v.Handle) == "" {
		return v, invalidIdentity("handle and display name are required")
	}
	if err := domain.ValidatePublicData(v); err != nil {
		return v, err
	}
	if v.Role == "" {
		v.Role = "member"
	}
	if v.Role != "owner" && v.Role != "member" && v.Role != "guest" {
		return v, invalidIdentity("invalid user role")
	}
	if v.AuthKind == "" {
		v.AuthKind = "local"
	}
	id := "usr_" + NewULID()
	now := stamp()
	return scanUser(s.db.QueryRowContext(ctx, "INSERT INTO users("+userColumns+") VALUES(?,?,?,?,?,?,?,?,1,?,?) ON CONFLICT(auth_kind,external_sub) WHERE external_sub<>'' DO UPDATE SET handle=excluded.handle,display_name=excluded.display_name,email=excluded.email,avatar_url=excluded.avatar_url,updated_at=excluded.updated_at WHERE users.is_active=1 RETURNING "+userColumns, id, v.Handle, v.DisplayName, v.Email, v.AvatarURL, v.Role, v.AuthKind, v.ExternalSub, now, now))
}

const wsColumns = "id,owner_user_id,name,slug,is_default,created_at,updated_at"

func scanWorkspace(row rowScanner) (v api.WorkspaceDTO, err error) {
	err = missingRow(row.Scan(&v.ID, &v.OwnerUserID, &v.Name, &v.Slug, &v.IsDefault, &v.CreatedAt, &v.UpdatedAt))
	return
}
func (s *Store) Workspaces(ctx context.Context) ([]api.WorkspaceDTO, error) {
	return readList(ctx, s.db, scanWorkspace, "SELECT "+wsColumns+" FROM workspaces ORDER BY is_default DESC,name,id")
}
func (s *Store) Workspace(ctx context.Context, id string) (api.WorkspaceDTO, error) {
	return scanWorkspace(s.db.QueryRowContext(ctx, "SELECT "+wsColumns+" FROM workspaces WHERE id=?", id))
}
func (s *Store) NewWorkspace(ctx context.Context, owner, name, slug string) (api.WorkspaceDTO, error) {
	var v api.WorkspaceDTO
	if slug == "" {
		slug = "ws-" + strings.ToLower(NewULID())
	}
	if !domain.ValidSlug(slug) || strings.TrimSpace(name) == "" {
		return v, invalidIdentity("valid workspace name and slug required")
	}
	if err := domain.ValidatePublicData(name); err != nil {
		return v, err
	}
	now := stamp()
	return scanWorkspace(s.db.QueryRowContext(ctx, "INSERT INTO workspaces("+wsColumns+") VALUES(?,?,?,?,0,?,?) RETURNING "+wsColumns, "ws_"+NewULID(), owner, name, slug, now, now))
}

const providerCols = "id,provider,display_name,client_id,issuer_url,auth_url,token_url,userinfo_url,scopes,redirect_uri,enabled,updated_at"

func scanProvider(row rowScanner) (v api.OAuthProviderDTO, err error) {
	err = missingRow(row.Scan(&v.ID, &v.Provider, &v.DisplayName, &v.ClientID, &v.IssuerURL, &v.AuthURL, &v.TokenURL, &v.UserinfoURL, &v.Scopes, &v.RedirectURI, &v.Enabled, &v.UpdatedAt))
	return
}
func (s *Store) OAuthProviders(ctx context.Context) ([]api.OAuthProviderDTO, error) {
	return readList(ctx, s.db, scanProvider, "SELECT "+providerCols+" FROM oauth_providers ORDER BY id")
}
func (s *Store) OAuthProvider(ctx context.Context, key string) (api.OAuthProviderDTO, error) {
	return scanProvider(s.db.QueryRowContext(ctx, "SELECT "+providerCols+" FROM oauth_providers WHERE provider=?", key))
}
func (s *Store) SaveOAuthProvider(ctx context.Context, v api.OAuthProviderDTO) (api.OAuthProviderDTO, error) {
	return scanProvider(s.db.QueryRowContext(ctx, "UPDATE oauth_providers SET display_name=?,client_id=?,issuer_url=?,auth_url=?,token_url=?,userinfo_url=?,scopes=?,redirect_uri=?,enabled=?,updated_at=? WHERE provider=? RETURNING "+providerCols, v.DisplayName, v.ClientID, v.IssuerURL, v.AuthURL, v.TokenURL, v.UserinfoURL, v.Scopes, v.RedirectURI, v.Enabled, stamp(), v.Provider))
}
