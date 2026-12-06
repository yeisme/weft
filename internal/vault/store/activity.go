package store

import (
	"context"

	"github.com/yeisme/weft/internal/domain"
)

// EvidenceActivity includes older evidence in the lifetime total while grouping
// only the requested UTC calendar days for the trend.
func (s *Store) EvidenceActivity(ctx context.Context, repoID, since string) (int, []domain.EvidenceDay, error) {
	rows, e := s.db.QueryContext(ctx, `SELECT CASE WHEN date(created_at)>=? THEN date(created_at) ELSE '' END AS day,COUNT(*),SUM(qa_status='approved') FROM render_evidence WHERE ?='' OR instr(solution_ref,?)=1 GROUP BY day ORDER BY day`, since, repoID, "promptrepo://"+repoID+"/")
	if e != nil {
		return 0, nil, studioError(e)
	}
	defer rows.Close()
	days := []domain.EvidenceDay{}
	total := 0
	for rows.Next() {
		var d domain.EvidenceDay
		if e := rows.Scan(&d.Date, &d.Total, &d.Approved); e != nil {
			return 0, nil, studioError(e)
		}
		total += d.Total
		if d.Date != "" {
			days = append(days, d)
		}
	}
	return total, days, studioError(rows.Err())
}
