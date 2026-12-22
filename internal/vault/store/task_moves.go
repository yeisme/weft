package store

import (
	"context"
	"database/sql"
	"errors"
	"strings"

	"github.com/yeisme/weft/internal/domain"
)

func validateTaskModule(ctx context.Context, q dbExecQuerier, t *domain.CreatorTask) error {
	if t.ModuleID == "" {
		return nil
	}
	var owner string
	err := q.QueryRowContext(ctx, "SELECT topic_id FROM topic_modules WHERE id=?", t.ModuleID).Scan(&owner)
	if errors.Is(err, sql.ErrNoRows) || err == nil && t.TopicID != "" && t.TopicID != owner {
		return domain.NewError(domain.ErrInvalidArgument, "module does not belong to task topic")
	}
	if err != nil {
		return err
	}
	t.TopicID = owner
	return nil
}

// positionTask works inside UpdateTask's write transaction. Order across a
// status is shared by all views, including filtered and grouped boards.
func positionTask(ctx context.Context, q dbExecQuerier, t *domain.CreatorTask, patch TaskPatch) error {
	before := strings.TrimSpace(*patch.MoveBeforeID)
	if before == t.ID || patch.ExpectedUpdatedAt.IsZero() {
		return domain.NewError(domain.ErrInvalidArgument, "move requires a version and a distinct anchor")
	}
	rows, err := q.QueryContext(ctx, "SELECT id,sort_order FROM creator_tasks WHERE status=? AND id<>? ORDER BY "+taskOrdering, t.Status, t.ID)
	if err != nil {
		return err
	}
	defer rows.Close()
	type peer struct {
		id    string
		order int
	}
	var peers []peer
	index := -1
	for rows.Next() {
		var p peer
		if err := rows.Scan(&p.id, &p.order); err != nil {
			return err
		}
		if p.id == before {
			index = len(peers)
		}
		peers = append(peers, p)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	if before == "" {
		index = len(peers)
	} else if index == -1 {
		return domain.NewError(domain.ErrRevisionConflict, "move anchor no longer in destination")
	}
	t.SortOrder = index + 1
	// Do not bump peers' updated_at. Markdown sync uses it for edit precedence.
	for i, p := range peers {
		order := i + 1
		if i >= index {
			order++
		}
		if p.order != order {
			if _, err := q.ExecContext(ctx, "UPDATE creator_tasks SET sort_order=? WHERE id=?", order, p.id); err != nil {
				return err
			}
		}
	}
	return nil
}
