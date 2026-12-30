package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"regexp"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
)

const (
	topicSelectCols  = `id,slug,name,description,color,icon,status,COALESCE(cover_asset_id,''),tags_json,sort_order,created_at,updated_at`
	moduleSelectCols = `id,topic_id,COALESCE(project_id,''),name,summary,kind,status,sort_order,asset_ids_json,tags_json,created_at,updated_at`
	taskOrdering     = "sort_order ASC, CASE priority WHEN 'p0' THEN 0 WHEN 'p1' THEN 1 WHEN 'p2' THEN 2 ELSE 3 END ASC, updated_at DESC, id DESC"
	taskSelectCols   = `id,title,description_md,status,priority,due_at,COALESCE(topic_id,''),COALESCE(module_id,''),COALESCE(project_id,''),asset_ids_json,tags_json,assignee_kind,assignee_agent_id,source_md_line,sort_order,created_at,updated_at`
)

// TopicPatch defines mutable fields for UpdateTopic.
type TopicPatch struct {
	Name         *string
	Description  *string
	Color        *string
	Icon         *string
	Status       *domain.TopicStatus
	CoverAssetID *string
	Tags         *[]string
	SortOrder    *int
}

// ModulePatch defines mutable fields for UpdateModule.
type ModulePatch struct {
	ProjectID *string
	Name      *string
	Summary   *string
	Kind      *domain.ModuleKind
	Status    *domain.ModuleStatus
	SortOrder *int
	AssetIDs  *[]string
	Tags      *[]string
}

// TaskFilter constrains ListTasks results.
type TaskFilter struct {
	Status       domain.TaskStatus
	Priority     domain.TaskPriority
	TopicID      string
	ModuleID     string
	ProjectID    string
	AssigneeKind domain.AssigneeKind
	Tag          string
}

// TaskPatch defines mutable fields for UpdateTask.
type TaskPatch struct {
	ExpectedUpdatedAt time.Time
	MoveBeforeID      *string // nil leaves order alone, empty appends to the destination column.
	Title             *string
	DescriptionMD     *string
	Status            *domain.TaskStatus
	Priority          *domain.TaskPriority
	DueAt             *string
	TopicID           *string
	ModuleID          *string
	ProjectID         *string
	AssetIDs          *[]string
	Tags              *[]string
	AssigneeKind      *domain.AssigneeKind
	AssigneeAgentID   *string
	SourceMDLine      *int
	SortOrder         *int
}

// SyncTasksResult reports counts and resulting tasks after syncing a project's Markdown checklists.
type SyncTasksResult struct {
	Synced          int
	Created         int
	Updated         int
	MarkdownUpdated bool
	Items           []domain.CreatorTask
}

// TagEntitiesResult aggregates all entities referencing a single normalized tag key.
type TagEntitiesResult struct {
	Tag     string
	Assets  []domain.Asset
	Tasks   []domain.CreatorTask
	Topics  []domain.Topic
	Modules []domain.TopicModule
}

func normalizeStringSlice(raw []string) []string {
	out := make([]string, 0, len(raw))
	seen := make(map[string]struct{}, len(raw))
	for _, s := range raw {
		s = strings.TrimSpace(s)
		if s == "" {
			continue
		}
		if _, ok := seen[s]; ok {
			continue
		}
		seen[s] = struct{}{}
		out = append(out, s)
	}
	return out
}

func normalizeTagSlice(raw []string) []string {
	out := make([]string, 0, len(raw))
	seen := make(map[string]struct{}, len(raw))
	for _, s := range raw {
		s = strings.TrimSpace(s)
		if s == "" {
			continue
		}
		key := strings.ToLower(strings.TrimPrefix(s, "#"))
		if parsed, err := domain.ParseTag(s); err == nil {
			key = parsed.Key()
		}
		if key == "" {
			continue
		}
		if _, ok := seen[key]; ok {
			continue
		}
		seen[key] = struct{}{}
		out = append(out, key)
	}
	return out
}

func canonicalTagKey(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	if parsed, err := domain.ParseTag(s); err == nil {
		return parsed.Key()
	}
	return strings.ToLower(strings.TrimPrefix(s, "#"))
}

func hasMatchingTag(tags []string, want string) bool {
	target := canonicalTagKey(want)
	if target == "" {
		return false
	}
	for _, t := range tags {
		if canonicalTagKey(t) == target {
			return true
		}
	}
	return false
}

func marshalStrSlice(s []string) string {
	if s == nil {
		s = []string{}
	}
	raw, _ := json.Marshal(s)
	return string(raw)
}

func unmarshalStrSlice(raw string) []string {
	var out []string
	_ = json.Unmarshal([]byte(raw), &out)
	if out == nil {
		return []string{}
	}
	return out
}

// --- Topics ---

func scanTopic(sc rowScanner) (domain.Topic, error) {
	var t domain.Topic
	var status, tagsRaw, cr, up string
	if err := sc.Scan(
		&t.ID, &t.Slug, &t.Name, &t.Description, &t.Color, &t.Icon,
		&status, &t.CoverAssetID, &tagsRaw, &t.SortOrder, &cr, &up,
	); err != nil {
		return domain.Topic{}, err
	}
	t.Status = domain.TopicStatus(status)
	t.Tags = unmarshalStrSlice(tagsRaw)
	t.Modules = []domain.TopicModule{}
	t.CreatedAt = parseTime(cr)
	t.UpdatedAt = parseTime(up)
	return t, nil
}

func scanModule(sc rowScanner) (domain.TopicModule, error) {
	var m domain.TopicModule
	var kind, status, assetsRaw, tagsRaw, cr, up string
	if err := sc.Scan(
		&m.ID, &m.TopicID, &m.ProjectID, &m.Name, &m.Summary,
		&kind, &status, &m.SortOrder, &assetsRaw, &tagsRaw, &cr, &up,
	); err != nil {
		return domain.TopicModule{}, err
	}
	m.Kind = domain.ModuleKind(kind)
	m.Status = domain.ModuleStatus(status)
	m.AssetIDs = unmarshalStrSlice(assetsRaw)
	m.Tags = unmarshalStrSlice(tagsRaw)
	m.CreatedAt = parseTime(cr)
	m.UpdatedAt = parseTime(up)
	return m, nil
}

func scanTask(sc rowScanner) (domain.CreatorTask, error) {
	var t domain.CreatorTask
	var status, priority, assetsRaw, tagsRaw, assigneeKind, cr, up string
	if err := sc.Scan(
		&t.ID, &t.Title, &t.DescriptionMD, &status, &priority, &t.DueAt,
		&t.TopicID, &t.ModuleID, &t.ProjectID, &assetsRaw, &tagsRaw,
		&assigneeKind, &t.AssigneeAgentID, &t.SourceMDLine, &t.SortOrder, &cr, &up,
	); err != nil {
		return domain.CreatorTask{}, err
	}
	t.Status = domain.TaskStatus(status)
	t.Priority = domain.TaskPriority(priority)
	t.AssigneeKind = domain.AssigneeKind(assigneeKind)
	t.AssetIDs = unmarshalStrSlice(assetsRaw)
	t.Tags = unmarshalStrSlice(tagsRaw)
	t.CreatedAt = parseTime(cr)
	t.UpdatedAt = parseTime(up)
	return t, nil
}

func (s *Store) ListTopics(ctx context.Context, status domain.TopicStatus) ([]domain.Topic, error) {
	if status != "" && !status.Valid() {
		return nil, domain.NewError(domain.ErrInvalidArgument, "invalid topic status")
	}
	tx, err := s.db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	return listTopicsTx(ctx, tx, status)
}

func listTopicsTx(ctx context.Context, q dbExecQuerier, status domain.TopicStatus) ([]domain.Topic, error) {
	query := `SELECT ` + topicSelectCols + ` FROM topics`
	var args []any
	if status != "" {
		query += ` WHERE status=?`
		args = append(args, string(status))
	}
	query += ` ORDER BY sort_order ASC, updated_at DESC, id DESC`
	rows, err := q.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	topics := make([]domain.Topic, 0)
	byID := make(map[string]int)
	for rows.Next() {
		t, err := scanTopic(rows)
		if err != nil {
			return nil, err
		}
		byID[t.ID] = len(topics)
		topics = append(topics, t)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if len(topics) == 0 {
		return topics, nil
	}

	modRows, err := q.QueryContext(ctx, `SELECT `+moduleSelectCols+` FROM topic_modules ORDER BY topic_id, sort_order ASC, created_at ASC, id ASC`)
	if err != nil {
		return nil, err
	}
	for modRows.Next() {
		m, mErr := scanModule(modRows)
		if mErr != nil {
			modRows.Close()
			return nil, mErr
		}
		if idx, ok := byID[m.TopicID]; ok {
			topics[idx].Modules = append(topics[idx].Modules, m)
		}
	}
	if err := modRows.Err(); err != nil {
		modRows.Close()
		return nil, err
	}
	modRows.Close()

	cntRows, err := q.QueryContext(ctx, `
		SELECT topic_id, COUNT(*), COALESCE(SUM(CASE WHEN status != 'done' THEN 1 ELSE 0 END), 0)
		FROM creator_tasks
		WHERE topic_id IS NOT NULL AND topic_id != ''
		GROUP BY topic_id`)
	if err != nil {
		return nil, err
	}
	defer cntRows.Close()
	for cntRows.Next() {
		var tid string
		var total, open int
		if cntRows.Scan(&tid, &total, &open) == nil {
			if idx, ok := byID[tid]; ok {
				topics[idx].TotalTaskCount = total
				topics[idx].OpenTaskCount = open
			}
		}
	}
	return topics, cntRows.Err()
}

func (s *Store) GetTopic(ctx context.Context, idOrSlug string) (domain.Topic, error) {
	key := strings.TrimSpace(idOrSlug)
	if key == "" {
		return domain.Topic{}, domain.NewError(domain.ErrInvalidArgument, "topic id is required")
	}
	return loadTopic(ctx, s.approvalReader(), key)
}

func loadTopic(ctx context.Context, q dbExecQuerier, idOrSlug string) (domain.Topic, error) {
	t, err := scanTopic(q.QueryRowContext(ctx, `SELECT `+topicSelectCols+` FROM topics WHERE id=? OR slug=?`, idOrSlug, idOrSlug))
	if errors.Is(err, sql.ErrNoRows) {
		return domain.Topic{}, domain.NewError(domain.ErrNotFound, "topic not found")
	}
	if err != nil {
		return domain.Topic{}, err
	}
	modRows, err := q.QueryContext(ctx, `SELECT `+moduleSelectCols+` FROM topic_modules WHERE topic_id=? ORDER BY sort_order ASC, created_at ASC, id ASC`, t.ID)
	if err != nil {
		return domain.Topic{}, err
	}
	for modRows.Next() {
		if m, mErr := scanModule(modRows); mErr == nil {
			t.Modules = append(t.Modules, m)
		}
	}
	modRows.Close()
	_ = q.QueryRowContext(ctx, `SELECT COUNT(*), COALESCE(SUM(CASE WHEN status != 'done' THEN 1 ELSE 0 END), 0) FROM creator_tasks WHERE topic_id=?`, t.ID).
		Scan(&t.TotalTaskCount, &t.OpenTaskCount)
	return t, nil
}

func (s *Store) CreateTopic(ctx context.Context, t domain.Topic) (domain.Topic, error) {
	t.Name = strings.TrimSpace(t.Name)
	if t.Name == "" {
		return domain.Topic{}, domain.NewError(domain.ErrInvalidArgument, "topic name is required")
	}
	if t.ID == "" {
		t.ID = NewTopicID()
	}
	if strings.TrimSpace(t.Slug) == "" {
		t.Slug = slugifyProjectTitle(t.Name)
	}
	if strings.TrimSpace(t.Color) == "" {
		t.Color = "#D95D39"
	}
	if strings.TrimSpace(t.Icon) == "" {
		t.Icon = "layers"
	}
	if t.Status == "" {
		t.Status = domain.TopicActive
	}
	if !t.Status.Valid() {
		return domain.Topic{}, domain.NewError(domain.ErrInvalidArgument, "invalid topic status")
	}
	t.Tags = normalizeTagSlice(t.Tags)
	now := time.Now().UTC()
	if t.CreatedAt.IsZero() {
		t.CreatedAt = now
	}
	if t.UpdatedAt.IsZero() {
		t.UpdatedAt = t.CreatedAt
	}

	var created domain.Topic
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		var exists int
		_ = conn.QueryRowContext(ctx, `SELECT COUNT(*) FROM topics WHERE slug=?`, t.Slug).Scan(&exists)
		if exists > 0 {
			t.Slug += "-" + strings.ToLower(t.ID[len(t.ID)-6:])
		}
		if _, err := conn.ExecContext(ctx,
			`INSERT INTO topics(id,slug,name,description,color,icon,status,cover_asset_id,tags_json,sort_order,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
			t.ID, t.Slug, t.Name, t.Description, t.Color, t.Icon, string(t.Status),
			nullIfEmpty(t.CoverAssetID), marshalStrSlice(t.Tags), t.SortOrder,
			formatTime(t.CreatedAt), formatTime(t.UpdatedAt),
		); err != nil {
			return domain.WrapError(domain.ErrInvalidArgument, "create topic failed", err)
		}
		var err error
		created, err = loadTopic(ctx, conn, t.ID)
		return err
	})
	return created, err
}

func (s *Store) UpdateTopic(ctx context.Context, id string, patch TopicPatch) (domain.Topic, error) {
	if strings.TrimSpace(id) == "" {
		return domain.Topic{}, domain.NewError(domain.ErrInvalidArgument, "topic id is required")
	}
	var updated domain.Topic
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		cur, err := loadTopic(ctx, conn, id)
		if err != nil {
			return err
		}
		if patch.Name != nil {
			if cur.Name = strings.TrimSpace(*patch.Name); cur.Name == "" {
				return domain.NewError(domain.ErrInvalidArgument, "topic name cannot be empty")
			}
		}
		if patch.Description != nil {
			cur.Description = *patch.Description
		}
		if patch.Color != nil && strings.TrimSpace(*patch.Color) != "" {
			cur.Color = strings.TrimSpace(*patch.Color)
		}
		if patch.Icon != nil && strings.TrimSpace(*patch.Icon) != "" {
			cur.Icon = strings.TrimSpace(*patch.Icon)
		}
		if patch.Status != nil {
			if !patch.Status.Valid() {
				return domain.NewError(domain.ErrInvalidArgument, "invalid topic status")
			}
			cur.Status = *patch.Status
		}
		if patch.CoverAssetID != nil {
			cur.CoverAssetID = strings.TrimSpace(*patch.CoverAssetID)
		}
		if patch.Tags != nil {
			cur.Tags = normalizeTagSlice(*patch.Tags)
		}
		if patch.SortOrder != nil {
			cur.SortOrder = *patch.SortOrder
		}
		if _, err := conn.ExecContext(ctx,
			`UPDATE topics SET name=?,description=?,color=?,icon=?,status=?,cover_asset_id=?,tags_json=?,sort_order=?,updated_at=? WHERE id=?`,
			cur.Name, cur.Description, cur.Color, cur.Icon, string(cur.Status),
			nullIfEmpty(cur.CoverAssetID), marshalStrSlice(cur.Tags), cur.SortOrder,
			formatTime(time.Now().UTC()), cur.ID,
		); err != nil {
			return domain.WrapError(domain.ErrInvalidArgument, "update topic failed", err)
		}
		updated, err = loadTopic(ctx, conn, cur.ID)
		return err
	})
	return updated, err
}

func (s *Store) DeleteTopic(ctx context.Context, id string) error {
	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		res, err := conn.ExecContext(ctx, `DELETE FROM topics WHERE id=? OR slug=?`, id, id)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return domain.NewError(domain.ErrNotFound, "topic not found")
		}
		return nil
	})
}

// --- Topic Modules ---

func (s *Store) GetModule(ctx context.Context, id string) (domain.TopicModule, error) {
	id = strings.TrimSpace(id)
	if id == "" {
		return domain.TopicModule{}, domain.NewError(domain.ErrInvalidArgument, "module id is required")
	}
	m, err := scanModule(s.db.QueryRowContext(ctx, `SELECT `+moduleSelectCols+` FROM topic_modules WHERE id=?`, id))
	if errors.Is(err, sql.ErrNoRows) {
		return domain.TopicModule{}, domain.NewError(domain.ErrNotFound, "module not found")
	}
	return m, err
}

func (s *Store) CreateModule(ctx context.Context, m domain.TopicModule) (domain.TopicModule, error) {
	m.TopicID = strings.TrimSpace(m.TopicID)
	m.Name = strings.TrimSpace(m.Name)
	if m.TopicID == "" || m.Name == "" {
		return domain.TopicModule{}, domain.NewError(domain.ErrInvalidArgument, "topic_id and module name are required")
	}
	if m.ID == "" {
		m.ID = NewModuleID()
	}
	if m.Kind == "" {
		m.Kind = domain.ModuleDesign
	}
	if m.Status == "" {
		m.Status = domain.ModuleTodo
	}
	if !m.Kind.Valid() || !m.Status.Valid() {
		return domain.TopicModule{}, domain.NewError(domain.ErrInvalidArgument, "invalid module kind or status")
	}
	m.AssetIDs = normalizeStringSlice(m.AssetIDs)
	m.Tags = normalizeTagSlice(m.Tags)
	now := time.Now().UTC()
	if m.CreatedAt.IsZero() {
		m.CreatedAt = now
	}
	if m.UpdatedAt.IsZero() {
		m.UpdatedAt = m.CreatedAt
	}

	var created domain.TopicModule
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		var realTopicID string
		if err := conn.QueryRowContext(ctx, `SELECT id FROM topics WHERE id=? OR slug=?`, m.TopicID, m.TopicID).Scan(&realTopicID); err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				return domain.NewError(domain.ErrNotFound, "topic not found")
			}
			return err
		}
		m.TopicID = realTopicID
		if m.SortOrder == 0 {
			_ = conn.QueryRowContext(ctx, `SELECT COALESCE(MAX(sort_order),0)+1 FROM topic_modules WHERE topic_id=?`, m.TopicID).Scan(&m.SortOrder)
		}
		if _, err := conn.ExecContext(ctx,
			`INSERT INTO topic_modules(id,topic_id,project_id,name,summary,kind,status,sort_order,asset_ids_json,tags_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
			m.ID, m.TopicID, nullIfEmpty(m.ProjectID), m.Name, m.Summary,
			string(m.Kind), string(m.Status), m.SortOrder,
			marshalStrSlice(m.AssetIDs), marshalStrSlice(m.Tags),
			formatTime(m.CreatedAt), formatTime(m.UpdatedAt),
		); err != nil {
			return domain.WrapError(domain.ErrInvalidArgument, "create module failed", err)
		}
		_, _ = conn.ExecContext(ctx, `UPDATE topics SET updated_at=? WHERE id=?`, formatTime(now), m.TopicID)
		var err error
		created, err = scanModule(conn.QueryRowContext(ctx, `SELECT `+moduleSelectCols+` FROM topic_modules WHERE id=?`, m.ID))
		return err
	})
	return created, err
}

func (s *Store) UpdateModule(ctx context.Context, id string, patch ModulePatch) (domain.TopicModule, error) {
	if strings.TrimSpace(id) == "" {
		return domain.TopicModule{}, domain.NewError(domain.ErrInvalidArgument, "module id is required")
	}
	var updated domain.TopicModule
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		cur, err := scanModule(conn.QueryRowContext(ctx, `SELECT `+moduleSelectCols+` FROM topic_modules WHERE id=?`, id))
		if errors.Is(err, sql.ErrNoRows) {
			return domain.NewError(domain.ErrNotFound, "module not found")
		}
		if err != nil {
			return err
		}
		if patch.ProjectID != nil {
			cur.ProjectID = strings.TrimSpace(*patch.ProjectID)
		}
		if patch.Name != nil {
			if cur.Name = strings.TrimSpace(*patch.Name); cur.Name == "" {
				return domain.NewError(domain.ErrInvalidArgument, "module name cannot be empty")
			}
		}
		if patch.Summary != nil {
			cur.Summary = *patch.Summary
		}
		if patch.Kind != nil {
			if !patch.Kind.Valid() {
				return domain.NewError(domain.ErrInvalidArgument, "invalid module kind")
			}
			cur.Kind = *patch.Kind
		}
		if patch.Status != nil {
			if !patch.Status.Valid() {
				return domain.NewError(domain.ErrInvalidArgument, "invalid module status")
			}
			cur.Status = *patch.Status
		}
		if patch.SortOrder != nil {
			cur.SortOrder = *patch.SortOrder
		}
		if patch.AssetIDs != nil {
			cur.AssetIDs = normalizeStringSlice(*patch.AssetIDs)
		}
		if patch.Tags != nil {
			cur.Tags = normalizeTagSlice(*patch.Tags)
		}
		now := formatTime(time.Now().UTC())
		if _, err := conn.ExecContext(ctx,
			`UPDATE topic_modules SET project_id=?,name=?,summary=?,kind=?,status=?,sort_order=?,asset_ids_json=?,tags_json=?,updated_at=? WHERE id=?`,
			nullIfEmpty(cur.ProjectID), cur.Name, cur.Summary, string(cur.Kind), string(cur.Status),
			cur.SortOrder, marshalStrSlice(cur.AssetIDs), marshalStrSlice(cur.Tags), now, cur.ID,
		); err != nil {
			return domain.WrapError(domain.ErrInvalidArgument, "update module failed", err)
		}
		_, _ = conn.ExecContext(ctx, `UPDATE topics SET updated_at=? WHERE id=?`, now, cur.TopicID)
		updated, err = scanModule(conn.QueryRowContext(ctx, `SELECT `+moduleSelectCols+` FROM topic_modules WHERE id=?`, cur.ID))
		return err
	})
	return updated, err
}

func (s *Store) DeleteModule(ctx context.Context, id string) error {
	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		var topicID string
		_ = conn.QueryRowContext(ctx, `SELECT topic_id FROM topic_modules WHERE id=?`, id).Scan(&topicID)
		res, err := conn.ExecContext(ctx, `DELETE FROM topic_modules WHERE id=?`, id)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return domain.NewError(domain.ErrNotFound, "module not found")
		}
		if topicID != "" {
			_, _ = conn.ExecContext(ctx, `UPDATE topics SET updated_at=? WHERE id=?`, formatTime(time.Now().UTC()), topicID)
		}
		return nil
	})
}

// --- Creator Tasks ---

func (s *Store) ListTasks(ctx context.Context, f TaskFilter) ([]domain.CreatorTask, error) {
	if f.Status != "" && !f.Status.Valid() {
		return nil, domain.NewError(domain.ErrInvalidArgument, "invalid task status")
	}
	if f.Priority != "" && !f.Priority.Valid() {
		return nil, domain.NewError(domain.ErrInvalidArgument, "invalid task priority")
	}
	if f.AssigneeKind != "" && !f.AssigneeKind.Valid() {
		return nil, domain.NewError(domain.ErrInvalidArgument, "invalid assignee kind")
	}
	var conds []string
	var args []any
	if f.Status != "" {
		conds = append(conds, "status=?")
		args = append(args, string(f.Status))
	}
	if f.Priority != "" {
		conds = append(conds, "priority=?")
		args = append(args, string(f.Priority))
	}
	if strings.TrimSpace(f.TopicID) != "" {
		conds = append(conds, "topic_id=?")
		args = append(args, strings.TrimSpace(f.TopicID))
	}
	if strings.TrimSpace(f.ModuleID) != "" {
		conds = append(conds, "module_id=?")
		args = append(args, strings.TrimSpace(f.ModuleID))
	}
	if strings.TrimSpace(f.ProjectID) != "" {
		conds = append(conds, "project_id=?")
		args = append(args, strings.TrimSpace(f.ProjectID))
	}
	if f.AssigneeKind != "" {
		conds = append(conds, "assignee_kind=?")
		args = append(args, string(f.AssigneeKind))
	}
	query := `SELECT ` + taskSelectCols + ` FROM creator_tasks`
	if len(conds) > 0 {
		query += ` WHERE ` + strings.Join(conds, " AND ")
	}
	query += " ORDER BY " + taskOrdering

	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	wantTag := canonicalTagKey(f.Tag)
	out := make([]domain.CreatorTask, 0)
	for rows.Next() {
		t, err := scanTask(rows)
		if err != nil {
			return nil, err
		}
		if wantTag != "" && !hasMatchingTag(t.Tags, wantTag) {
			continue
		}
		out = append(out, t)
	}
	return out, rows.Err()
}

func (s *Store) GetTask(ctx context.Context, id string) (domain.CreatorTask, error) {
	id = strings.TrimSpace(id)
	if id == "" {
		return domain.CreatorTask{}, domain.NewError(domain.ErrInvalidArgument, "task id is required")
	}
	t, err := scanTask(s.db.QueryRowContext(ctx, `SELECT `+taskSelectCols+` FROM creator_tasks WHERE id=?`, id))
	if errors.Is(err, sql.ErrNoRows) {
		return domain.CreatorTask{}, domain.NewError(domain.ErrNotFound, "task not found")
	}
	return t, err
}

func (s *Store) CreateTask(ctx context.Context, t domain.CreatorTask) (domain.CreatorTask, error) {
	t.Title = strings.TrimSpace(t.Title)
	if t.Title == "" {
		return domain.CreatorTask{}, domain.NewError(domain.ErrInvalidArgument, "task title is required")
	}
	if t.ID == "" {
		t.ID = NewTaskID()
	}
	if t.Status == "" {
		t.Status = domain.TaskTodo
	}
	if t.Priority == "" {
		t.Priority = domain.PriorityP2
	}
	if t.AssigneeKind == "" {
		t.AssigneeKind = domain.AssigneeUser
	}
	if !t.Status.Valid() || !t.Priority.Valid() || !t.AssigneeKind.Valid() {
		return domain.CreatorTask{}, domain.NewError(domain.ErrInvalidArgument, "invalid task status, priority, or assignee_kind")
	}
	if t.AssigneeKind == domain.AssigneeAgent && strings.TrimSpace(t.AssigneeAgentID) == "" {
		t.AssigneeAgentID = "weft-byok"
	}
	t.DueAt = strings.TrimSpace(t.DueAt)
	t.TopicID = strings.TrimSpace(t.TopicID)
	t.ModuleID = strings.TrimSpace(t.ModuleID)
	t.ProjectID = strings.TrimSpace(t.ProjectID)
	t.AssetIDs = normalizeStringSlice(t.AssetIDs)
	t.Tags = normalizeTagSlice(t.Tags)
	now := time.Now().UTC()
	if t.CreatedAt.IsZero() {
		t.CreatedAt = now
	}
	if t.UpdatedAt.IsZero() {
		t.UpdatedAt = t.CreatedAt
	}

	var created domain.CreatorTask
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		if err := validateTaskModule(ctx, conn, &t); err != nil {
			return err
		}
		if t.AssigneeKind == domain.AssigneeUser {
			t.AssigneeAgentID = ""
		}
		if _, err := conn.ExecContext(ctx,
			`INSERT INTO creator_tasks(id,title,description_md,status,priority,due_at,topic_id,module_id,project_id,asset_ids_json,tags_json,assignee_kind,assignee_agent_id,source_md_line,sort_order,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
			t.ID, t.Title, t.DescriptionMD, string(t.Status), string(t.Priority), t.DueAt,
			nullIfEmpty(t.TopicID), nullIfEmpty(t.ModuleID), nullIfEmpty(t.ProjectID),
			marshalStrSlice(t.AssetIDs), marshalStrSlice(t.Tags),
			string(t.AssigneeKind), strings.TrimSpace(t.AssigneeAgentID),
			t.SourceMDLine, t.SortOrder, formatTime(t.CreatedAt), formatTime(t.UpdatedAt),
		); err != nil {
			return domain.WrapError(domain.ErrInvalidArgument, "create task failed", err)
		}
		var err error
		created, err = scanTask(conn.QueryRowContext(ctx, `SELECT `+taskSelectCols+` FROM creator_tasks WHERE id=?`, t.ID))
		return err
	})
	return created, err
}

func (s *Store) UpdateTask(ctx context.Context, id string, patch TaskPatch) (domain.CreatorTask, error) {
	if strings.TrimSpace(id) == "" {
		return domain.CreatorTask{}, domain.NewError(domain.ErrInvalidArgument, "task id is required")
	}
	var updated domain.CreatorTask
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		cur, err := scanTask(conn.QueryRowContext(ctx, `SELECT `+taskSelectCols+` FROM creator_tasks WHERE id=?`, id))
		if errors.Is(err, sql.ErrNoRows) {
			return domain.NewError(domain.ErrNotFound, "task not found")
		}
		if err != nil {
			return err
		}
		if !patch.ExpectedUpdatedAt.IsZero() && !cur.UpdatedAt.Equal(patch.ExpectedUpdatedAt) {
			return domain.NewError(domain.ErrRevisionConflict, "task has changed")
		}
		if patch.Title != nil {
			if cur.Title = strings.TrimSpace(*patch.Title); cur.Title == "" {
				return domain.NewError(domain.ErrInvalidArgument, "task title cannot be empty")
			}
		}
		if patch.DescriptionMD != nil {
			cur.DescriptionMD = *patch.DescriptionMD
		}
		if patch.Status != nil {
			if !patch.Status.Valid() {
				return domain.NewError(domain.ErrInvalidArgument, "invalid task status")
			}
			cur.Status = *patch.Status
		}
		if patch.Priority != nil {
			if !patch.Priority.Valid() {
				return domain.NewError(domain.ErrInvalidArgument, "invalid task priority")
			}
			cur.Priority = *patch.Priority
		}
		if patch.DueAt != nil {
			cur.DueAt = strings.TrimSpace(*patch.DueAt)
		}
		if patch.TopicID != nil {
			if topic := strings.TrimSpace(*patch.TopicID); topic != cur.TopicID {
				cur.TopicID, cur.ModuleID = topic, ""
			}
		}
		if patch.ModuleID != nil {
			cur.ModuleID = strings.TrimSpace(*patch.ModuleID)
			if err := validateTaskModule(ctx, conn, &cur); err != nil {
				return err
			}
		}
		if patch.ProjectID != nil {
			if project := strings.TrimSpace(*patch.ProjectID); project != cur.ProjectID {
				cur.ProjectID, cur.SourceMDLine = project, 0
			}
		}
		if patch.AssetIDs != nil {
			cur.AssetIDs = normalizeStringSlice(*patch.AssetIDs)
		}
		if patch.Tags != nil {
			cur.Tags = normalizeTagSlice(*patch.Tags)
		}
		if patch.AssigneeKind != nil {
			if !patch.AssigneeKind.Valid() {
				return domain.NewError(domain.ErrInvalidArgument, "invalid assignee_kind")
			}
			cur.AssigneeKind = *patch.AssigneeKind
		}
		if patch.AssigneeAgentID != nil {
			cur.AssigneeAgentID = strings.TrimSpace(*patch.AssigneeAgentID)
		}
		if cur.AssigneeKind == domain.AssigneeUser {
			cur.AssigneeAgentID = ""
		} else if cur.AssigneeAgentID == "" {
			cur.AssigneeAgentID = "weft-byok"
		}
		if patch.SourceMDLine != nil {
			cur.SourceMDLine = *patch.SourceMDLine
		}
		if patch.SortOrder != nil {
			cur.SortOrder = *patch.SortOrder
		}
		if patch.MoveBeforeID != nil {
			if err := positionTask(ctx, conn, &cur, patch); err != nil {
				return err
			}
		}
		if _, err := conn.ExecContext(ctx,
			`UPDATE creator_tasks SET title=?,description_md=?,status=?,priority=?,due_at=?,topic_id=?,module_id=?,project_id=?,asset_ids_json=?,tags_json=?,assignee_kind=?,assignee_agent_id=?,source_md_line=?,sort_order=?,updated_at=? WHERE id=?`,
			cur.Title, cur.DescriptionMD, string(cur.Status), string(cur.Priority), cur.DueAt,
			nullIfEmpty(cur.TopicID), nullIfEmpty(cur.ModuleID), nullIfEmpty(cur.ProjectID),
			marshalStrSlice(cur.AssetIDs), marshalStrSlice(cur.Tags),
			string(cur.AssigneeKind), cur.AssigneeAgentID, cur.SourceMDLine, cur.SortOrder,
			formatTime(time.Now().UTC()), cur.ID,
		); err != nil {
			return domain.WrapError(domain.ErrInvalidArgument, "update task failed", err)
		}
		updated, err = scanTask(conn.QueryRowContext(ctx, `SELECT `+taskSelectCols+` FROM creator_tasks WHERE id=?`, cur.ID))
		return err
	})
	return updated, err
}

func (s *Store) DeleteTask(ctx context.Context, id string) error {
	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		res, err := conn.ExecContext(ctx, `DELETE FROM creator_tasks WHERE id=?`, id)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return domain.NewError(domain.ErrNotFound, "task not found")
		}
		return nil
	})
}

// --- Two-Way Project Markdown Checklist Sync ---

var reChecklistLine = regexp.MustCompile(`^(\s*[-*+]\s+\[)([ xX])(\]\s+)(.+?)\s*$`)

// SyncProjectChecklistTasks idempotently syncs `- [ ]` / `- [x]` lines in a project's
// Markdown blueprint with `creator_tasks`. When syncBack is true and a linked task
// was updated more recently than the project document, its done/open state is synced
// back into the Markdown checklist line.
func (s *Store) SyncProjectChecklistTasks(ctx context.Context, projectIDOrSlug string, syncBack bool) (SyncTasksResult, error) {
	if strings.TrimSpace(projectIDOrSlug) == "" {
		return SyncTasksResult{}, domain.NewError(domain.ErrInvalidArgument, "project id is required")
	}
	var res SyncTasksResult
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		proj, err := loadProject(ctx, conn, strings.TrimSpace(projectIDOrSlug), false)
		if err != nil {
			return err
		}
		rows, err := conn.QueryContext(ctx, `SELECT `+taskSelectCols+` FROM creator_tasks WHERE project_id=? ORDER BY source_md_line ASC, sort_order ASC, created_at ASC`, proj.ID)
		if err != nil {
			return err
		}
		var existing []domain.CreatorTask
		for rows.Next() {
			if t, sErr := scanTask(rows); sErr == nil {
				existing = append(existing, t)
			}
		}
		rows.Close()

		byLine := make(map[int]int, len(existing))
		byTitle := make(map[string]int, len(existing))
		matchedIdx := make(map[int]bool, len(existing))
		for i, t := range existing {
			if t.SourceMDLine > 0 {
				byLine[t.SourceMDLine] = i
			}
			k := strings.ToLower(strings.TrimSpace(t.Title))
			if _, exists := byTitle[k]; !exists {
				byTitle[k] = i
			}
		}

		lines := strings.Split(proj.MarkdownDoc, "\n")
		inFence := false
		now := time.Now().UTC()
		nowStr := formatTime(now)

		for i, rawLine := range lines {
			trimmed := strings.TrimSpace(rawLine)
			if strings.HasPrefix(trimmed, "```") || strings.HasPrefix(trimmed, "~~~") {
				inFence = !inFence
				continue
			}
			if inFence {
				continue
			}
			m := reChecklistLine.FindStringSubmatch(rawLine)
			if len(m) != 5 {
				continue
			}
			lineNum := i + 1
			checked := m[2] == "x" || m[2] == "X"
			title := strings.TrimSpace(m[4])
			if title == "" {
				continue
			}

			res.Synced++
			idx := -1
			if candidate, ok := byLine[lineNum]; ok && !matchedIdx[candidate] {
				idx = candidate
			} else if candidate, ok := byTitle[strings.ToLower(title)]; ok && !matchedIdx[candidate] {
				idx = candidate
			}

			if idx < 0 {
				// Create new task linked to this markdown checklist line.
				stVal := domain.TaskTodo
				if checked {
					stVal = domain.TaskDone
				}
				newID := NewTaskID()
				if _, err := conn.ExecContext(ctx,
					`INSERT INTO creator_tasks(id,title,description_md,status,priority,due_at,topic_id,module_id,project_id,asset_ids_json,tags_json,assignee_kind,assignee_agent_id,source_md_line,sort_order,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
					newID, title, "", string(stVal), string(domain.PriorityP2), "",
					nil, nil, proj.ID,
					"[]", marshalStrSlice(normalizeTagSlice(proj.Tags)),
					string(domain.AssigneeUser), "", lineNum, lineNum, nowStr, nowStr,
				); err != nil {
					return err
				}
				res.Created++
				continue
			}

			matchedIdx[idx] = true
			cur := existing[idx]
			taskWins := syncBack && cur.UpdatedAt.After(proj.UpdatedAt)
			changedTask := false

			if cur.SourceMDLine != lineNum {
				cur.SourceMDLine = lineNum
				changedTask = true
			}
			if cur.Title != title {
				cur.Title = title
				changedTask = true
			}

			if taskWins {
				taskIsDone := cur.Status == domain.TaskDone
				if taskIsDone != checked {
					mark := " "
					if taskIsDone {
						mark = "x"
					}
					lines[i] = m[1] + mark + m[3] + m[4]
					res.MarkdownUpdated = true
				}
			} else {
				if checked && cur.Status != domain.TaskDone {
					cur.Status = domain.TaskDone
					changedTask = true
				} else if !checked && cur.Status == domain.TaskDone {
					cur.Status = domain.TaskTodo
					changedTask = true
				}
			}

			if changedTask {
				if _, err := conn.ExecContext(ctx,
					`UPDATE creator_tasks SET title=?,status=?,source_md_line=?,updated_at=? WHERE id=?`,
					cur.Title, string(cur.Status), cur.SourceMDLine, nowStr, cur.ID,
				); err != nil {
					return err
				}
				res.Updated++
			}
		}

		if res.MarkdownUpdated {
			newDoc := strings.Join(lines, "\n")
			if _, err := conn.ExecContext(ctx,
				`UPDATE creator_projects SET markdown_doc=?,revision=revision+1,updated_at=? WHERE id=?`,
				newDoc, nowStr, proj.ID,
			); err != nil {
				return err
			}
		}

		outRows, err := conn.QueryContext(ctx, `SELECT `+taskSelectCols+` FROM creator_tasks WHERE project_id=? ORDER BY source_md_line ASC, sort_order ASC, created_at ASC`, proj.ID)
		if err != nil {
			return err
		}
		defer outRows.Close()
		res.Items = make([]domain.CreatorTask, 0)
		for outRows.Next() {
			if t, sErr := scanTask(outRows); sErr == nil {
				res.Items = append(res.Items, t)
			}
		}
		return outRows.Err()
	})
	return res, err
}

// --- Cross-Entity Tag Resolution ---

func (s *Store) ListTagEntities(ctx context.Context, rawKey string) (TagEntitiesResult, error) {
	parsed, err := domain.ParseTag(rawKey)
	if err != nil {
		return TagEntitiesResult{}, err
	}
	key := parsed.Key()
	res := TagEntitiesResult{
		Tag:     key,
		Assets:  []domain.Asset{},
		Tasks:   []domain.CreatorTask{},
		Topics:  []domain.Topic{},
		Modules: []domain.TopicModule{},
	}

	tx, err := s.db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return TagEntitiesResult{}, err
	}
	defer tx.Rollback()

	assetIDs, err := findAssetsWithTag(ctx, tx, parsed)
	if err != nil {
		return TagEntitiesResult{}, err
	}
	for _, aid := range assetIDs {
		if a, lErr := loadAssetByID(ctx, tx, aid); lErr == nil {
			res.Assets = append(res.Assets, a)
		}
	}

	taskRows, err := tx.QueryContext(ctx, `SELECT `+taskSelectCols+` FROM creator_tasks ORDER BY sort_order ASC, updated_at DESC, id DESC`)
	if err != nil {
		return TagEntitiesResult{}, err
	}
	for taskRows.Next() {
		if t, sErr := scanTask(taskRows); sErr == nil && hasMatchingTag(t.Tags, key) {
			res.Tasks = append(res.Tasks, t)
		}
	}
	taskRows.Close()

	allTopics, err := listTopicsTx(ctx, tx, "")
	if err != nil {
		return TagEntitiesResult{}, err
	}
	for _, top := range allTopics {
		if hasMatchingTag(top.Tags, key) {
			res.Topics = append(res.Topics, top)
		}
		for _, mod := range top.Modules {
			if hasMatchingTag(mod.Tags, key) {
				res.Modules = append(res.Modules, mod)
			}
		}
	}
	return res, nil
}
