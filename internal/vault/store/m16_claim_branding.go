package store

import (
	"context"
	"database/sql"

	"github.com/yeisme/weft/internal/auth"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/pkg/apitypes"
)

func (s *Store) HasUnclaimedLocal(ctx context.Context, currentUserID string) (bool, error) {
	if currentUserID == auth.LocalOwner {
		return false, nil
	}
	var n int
	err := s.db.QueryRowContext(ctx, `SELECT EXISTS(
		SELECT 1 FROM workspaces WHERE owner_user_id=? AND owner_user_id<>?
		UNION ALL SELECT 1 FROM sync_devices WHERE user_id=? AND id<>'local'
		UNION ALL SELECT 1 FROM sync_oplog WHERE user_id=? LIMIT 1
	)`, auth.LocalOwner, currentUserID, auth.LocalOwner, auth.LocalOwner).Scan(&n)
	return n != 0, err
}

func (s *Store) ClaimLocal(ctx context.Context, toUserID string) (apitypes.IdentityClaimDTO, error) {
	if toUserID == "" || toUserID == auth.LocalOwner {
		return apitypes.IdentityClaimDTO{}, domain.NewError(domain.ErrInvalidArgument, "local owner cannot claim local data")
	}
	var claim apitypes.IdentityClaimDTO
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		if err := conn.QueryRowContext(ctx, `SELECT id,from_user_id,to_user_id,migrated_workspaces,migrated_devices,migrated_oplog,claimed_at FROM identity_claims WHERE from_user_id=? AND to_user_id=? ORDER BY claimed_at DESC LIMIT 1`, auth.LocalOwner, toUserID).Scan(&claim.ID, &claim.FromUserID, &claim.ToUserID, &claim.MigratedWorkspaces, &claim.MigratedDevices, &claim.MigratedOplog, &claim.ClaimedAt); err == nil {
			return nil
		} else if err != sql.ErrNoRows {
			return err
		}
		res, err := conn.ExecContext(ctx, `UPDATE workspaces SET owner_user_id=?,updated_at=? WHERE owner_user_id=?`, toUserID, stamp(), auth.LocalOwner)
		if err != nil {
			return err
		}
		rows, _ := res.RowsAffected()
		claim.MigratedWorkspaces = int(rows)
		res, err = conn.ExecContext(ctx, `UPDATE sync_devices SET user_id=?,updated_at=? WHERE user_id=?`, toUserID, stamp(), auth.LocalOwner)
		if err != nil {
			return err
		}
		rows, _ = res.RowsAffected()
		claim.MigratedDevices = int(rows)
		res, err = conn.ExecContext(ctx, `UPDATE sync_oplog SET user_id=? WHERE user_id=?`, toUserID, auth.LocalOwner)
		if err != nil {
			return err
		}
		rows, _ = res.RowsAffected()
		claim.MigratedOplog = int(rows)
		claim.ID, claim.FromUserID, claim.ToUserID, claim.ClaimedAt = "claim_"+NewULID(), auth.LocalOwner, toUserID, stamp()
		_, err = conn.ExecContext(ctx, `INSERT INTO identity_claims(id,from_user_id,to_user_id,migrated_workspaces,migrated_devices,migrated_oplog,claimed_at) VALUES(?,?,?,?,?,?,?)`, claim.ID, claim.FromUserID, claim.ToUserID, claim.MigratedWorkspaces, claim.MigratedDevices, claim.MigratedOplog, claim.ClaimedAt)
		return err
	})
	return claim, err
}
