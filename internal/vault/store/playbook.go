package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
)

// --- Pattern / Feature Cards ---

type PlaybookFilter struct {
	Category       string
	Tag            string
	Query          string
	Visibility     string
	IncludePrivate bool
}

func (s *Store) ListPatternCards(ctx context.Context, filter PlaybookFilter) ([]domain.PatternCard, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, slug, title, summary, user_flow_json, states_matrix_json, layout_notes_md,
		       acceptance_json, snippet_html_blob_sha256, source_asset_ids_json, source_screen_id,
		       tags_json, rating, use_count, visibility, created_at, updated_at
		FROM pattern_cards WHERE deleted_at IS NULL ORDER BY rating DESC, use_count DESC, updated_at DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	needle := strings.ToLower(strings.TrimSpace(filter.Query))
	tagNeedle := strings.ToLower(strings.TrimSpace(filter.Tag))
	out := make([]domain.PatternCard, 0)
	for rows.Next() {
		c, err := scanPatternCard(rows)
		if err != nil {
			return nil, err
		}
		if !filter.IncludePrivate && filter.Visibility == "shareable" && c.Visibility != domain.PlaybookShareable {
			continue
		}
		if needle != "" && !strings.Contains(strings.ToLower(c.Title+" "+c.Summary+" "+c.LayoutNotesMD+" "+strings.Join(c.Tags, " ")), needle) {
			continue
		}
		if tagNeedle != "" && !containsNormalizedTag(c.Tags, tagNeedle) {
			continue
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

func (s *Store) GetPatternCard(ctx context.Context, idOrSlug string) (domain.PatternCard, error) {
	key := strings.TrimSpace(idOrSlug)
	row := s.approvalReader().QueryRowContext(ctx, `
		SELECT id, slug, title, summary, user_flow_json, states_matrix_json, layout_notes_md,
		       acceptance_json, snippet_html_blob_sha256, source_asset_ids_json, source_screen_id,
		       tags_json, rating, use_count, visibility, created_at, updated_at
		FROM pattern_cards WHERE (id=? OR slug=?) AND deleted_at IS NULL LIMIT 1`, key, key)
	c, err := scanPatternCard(row)
	if errors.Is(err, sql.ErrNoRows) {
		return domain.PatternCard{}, domain.NewError(domain.ErrNotFound, "pattern card not found")
	}
	return c, err
}

func (s *Store) CreatePatternCard(ctx context.Context, c domain.PatternCard) (domain.PatternCard, error) {
	if strings.TrimSpace(c.Title) == "" {
		return domain.PatternCard{}, domain.NewError(domain.ErrInvalidArgument, "pattern card title is required")
	}
	if c.ID == "" {
		c.ID = "pat_" + NewULID()
	}
	if c.Slug == "" {
		c.Slug = slugifySafe(c.Title, "pattern") + "-" + strings.ToLower(c.ID[len(c.ID)-6:])
	}
	if c.UserFlow == nil {
		c.UserFlow = []string{}
	}
	if c.StatesMatrix == nil {
		c.StatesMatrix = map[string]string{}
	}
	if c.Acceptance == nil {
		c.Acceptance = []string{}
	}
	if c.SourceAssetIDs == nil {
		c.SourceAssetIDs = []string{}
	}
	if c.Tags == nil {
		c.Tags = []string{}
	}
	if !c.Visibility.Valid() {
		c.Visibility = domain.PlaybookShareable
	}
	if c.Rating < 0 {
		c.Rating = 0
	} else if c.Rating > 5 {
		c.Rating = 5
	}
	now := time.Now().UTC()
	c.CreatedAt = now
	c.UpdatedAt = now
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		_, err := conn.ExecContext(ctx, `
			INSERT INTO pattern_cards(
				id, slug, title, summary, user_flow_json, states_matrix_json, layout_notes_md,
				acceptance_json, snippet_html_blob_sha256, source_asset_ids_json, source_screen_id,
				tags_json, rating, use_count, visibility, created_at, updated_at
			) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
			c.ID, c.Slug, c.Title, c.Summary, marshalJSONString(c.UserFlow, "[]"),
			marshalJSONString(c.StatesMatrix, "{}"), c.LayoutNotesMD,
			marshalJSONString(c.Acceptance, "[]"), c.SnippetHTMLBlobSHA256,
			marshalJSONString(c.SourceAssetIDs, "[]"), c.SourceScreenID,
			marshalJSONString(c.Tags, "[]"), c.Rating, c.UseCount, string(c.Visibility),
			formatTime(c.CreatedAt), formatTime(c.UpdatedAt),
		)
		return err
	})
	return c, err
}

type PatternCardPatch struct {
	SourceAssetIDs        []string
	Title                 *string
	Summary               *string
	UserFlow              *[]string
	StatesMatrix          map[string]string
	LayoutNotesMD         *string
	Acceptance            *[]string
	SnippetHTMLBlobSHA256 *string
	Tags                  *[]string
	Rating                *int
	Visibility            *domain.PlaybookVisibility
}

func (s *Store) UpdatePatternCard(ctx context.Context, id string, patch PatternCardPatch) (domain.PatternCard, error) {
	cur, err := s.GetPatternCard(ctx, id)
	if err != nil {
		return domain.PatternCard{}, err
	}
	if patch.Title != nil && strings.TrimSpace(*patch.Title) != "" {
		cur.Title = strings.TrimSpace(*patch.Title)
	}
	if patch.Summary != nil {
		cur.Summary = *patch.Summary
	}
	if patch.SourceAssetIDs != nil {
		cur.SourceAssetIDs = patch.SourceAssetIDs
	}
	if patch.UserFlow != nil {
		cur.UserFlow = *patch.UserFlow
	}
	if patch.StatesMatrix != nil {
		cur.StatesMatrix = patch.StatesMatrix
	}
	if patch.LayoutNotesMD != nil {
		cur.LayoutNotesMD = *patch.LayoutNotesMD
	}
	if patch.Acceptance != nil {
		cur.Acceptance = *patch.Acceptance
	}
	if patch.SnippetHTMLBlobSHA256 != nil {
		cur.SnippetHTMLBlobSHA256 = *patch.SnippetHTMLBlobSHA256
	}
	if patch.Tags != nil {
		cur.Tags = *patch.Tags
	}
	if patch.Rating != nil && *patch.Rating >= 0 && *patch.Rating <= 5 {
		cur.Rating = *patch.Rating
	}
	if patch.Visibility != nil && patch.Visibility.Valid() {
		cur.Visibility = *patch.Visibility
	}
	cur.UpdatedAt = time.Now().UTC()
	err = s.withWriteTx(ctx, func(conn *sql.Conn) error {
		_, err := conn.ExecContext(ctx, `
			UPDATE pattern_cards SET
				title=?, summary=?, user_flow_json=?, states_matrix_json=?, layout_notes_md=?,
				acceptance_json=?, snippet_html_blob_sha256=?, source_asset_ids_json=?, tags_json=?, rating=?, visibility=?, updated_at=?
			WHERE id=?`,
			cur.Title, cur.Summary, marshalJSONString(cur.UserFlow, "[]"),
			marshalJSONString(cur.StatesMatrix, "{}"), cur.LayoutNotesMD,
			marshalJSONString(cur.Acceptance, "[]"), cur.SnippetHTMLBlobSHA256, marshalJSONString(cur.SourceAssetIDs, "[]"),
			marshalJSONString(cur.Tags, "[]"), cur.Rating, string(cur.Visibility),
			formatTime(cur.UpdatedAt), cur.ID,
		)
		return err
	})
	return cur, err
}

func (s *Store) IncrementPatternCardUse(ctx context.Context, id string) error {
	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		_, err := conn.ExecContext(ctx, `UPDATE pattern_cards SET use_count = use_count + 1, updated_at = ? WHERE id = ?`, formatTime(time.Now().UTC()), id)
		return err
	})
}

func (s *Store) DeletePatternCard(ctx context.Context, id string) error {
	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		now := formatTime(time.Now().UTC())
		res, err := conn.ExecContext(ctx, `UPDATE pattern_cards SET deleted_at=?, updated_at=? WHERE (id=? OR slug=?) AND deleted_at IS NULL`, now, now, id, id)
		if err != nil {
			return err
		}
		if aff, _ := res.RowsAffected(); aff == 0 {
			return domain.NewError(domain.ErrNotFound, "pattern card not found")
		}
		return nil
	})
}

func scanPatternCard(row rowScanner) (domain.PatternCard, error) {
	var c domain.PatternCard
	var flowJSON, statesJSON, accJSON, srcJSON, tagsJSON, vis, createdAt, updatedAt string
	if err := row.Scan(
		&c.ID, &c.Slug, &c.Title, &c.Summary, &flowJSON, &statesJSON, &c.LayoutNotesMD,
		&accJSON, &c.SnippetHTMLBlobSHA256, &srcJSON, &c.SourceScreenID, &tagsJSON,
		&c.Rating, &c.UseCount, &vis, &createdAt, &updatedAt,
	); err != nil {
		return domain.PatternCard{}, err
	}
	c.Visibility = domain.PlaybookVisibility(vis)
	_ = json.Unmarshal([]byte(flowJSON), &c.UserFlow)
	_ = json.Unmarshal([]byte(statesJSON), &c.StatesMatrix)
	_ = json.Unmarshal([]byte(accJSON), &c.Acceptance)
	_ = json.Unmarshal([]byte(srcJSON), &c.SourceAssetIDs)
	_ = json.Unmarshal([]byte(tagsJSON), &c.Tags)
	if c.UserFlow == nil {
		c.UserFlow = []string{}
	}
	if c.StatesMatrix == nil {
		c.StatesMatrix = map[string]string{}
	}
	if c.Acceptance == nil {
		c.Acceptance = []string{}
	}
	if c.SourceAssetIDs == nil {
		c.SourceAssetIDs = []string{}
	}
	if c.Tags == nil {
		c.Tags = []string{}
	}
	c.CreatedAt = parseTime(createdAt)
	c.UpdatedAt = parseTime(updatedAt)
	return c, nil
}

// --- Parameterized Prompt Recipes ---

func (s *Store) ListPromptRecipes(ctx context.Context, filter PlaybookFilter) ([]domain.PromptRecipe, error) {
	q := `SELECT id, slug, title, summary, category, template_body, variables_json,
	             negative_constraints, target_surface, model_hint, proof_asset_id, proof_screen_id,
	             source_kind, tags_json, rating, use_count, visibility, last_used_at, created_at, updated_at
	      FROM prompt_recipes WHERE deleted_at IS NULL`
	var args []any
	if cat := strings.TrimSpace(filter.Category); cat != "" {
		q += ` AND category = ?`
		args = append(args, cat)
	}
	q += ` ORDER BY rating DESC, use_count DESC, updated_at DESC`
	rows, err := s.db.QueryContext(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	needle := strings.ToLower(strings.TrimSpace(filter.Query))
	tagNeedle := strings.ToLower(strings.TrimSpace(filter.Tag))
	out := make([]domain.PromptRecipe, 0)
	for rows.Next() {
		r, err := scanPromptRecipe(rows)
		if err != nil {
			return nil, err
		}
		if !filter.IncludePrivate && filter.Visibility == "shareable" && r.Visibility != domain.PlaybookShareable {
			continue
		}
		if needle != "" && !strings.Contains(strings.ToLower(r.Title+" "+r.Summary+" "+r.TemplateBody+" "+strings.Join(r.Tags, " ")), needle) {
			continue
		}
		if tagNeedle != "" && !containsNormalizedTag(r.Tags, tagNeedle) {
			continue
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

func (s *Store) GetPromptRecipe(ctx context.Context, idOrSlug string) (domain.PromptRecipe, error) {
	key := strings.TrimSpace(idOrSlug)
	row := s.approvalReader().QueryRowContext(ctx, `
		SELECT id, slug, title, summary, category, template_body, variables_json,
		       negative_constraints, target_surface, model_hint, proof_asset_id, proof_screen_id,
		       source_kind, tags_json, rating, use_count, visibility, last_used_at, created_at, updated_at
		FROM prompt_recipes WHERE (id=? OR slug=?) AND deleted_at IS NULL LIMIT 1`, key, key)
	r, err := scanPromptRecipe(row)
	if errors.Is(err, sql.ErrNoRows) {
		return domain.PromptRecipe{}, domain.NewError(domain.ErrNotFound, "prompt recipe not found")
	}
	return r, err
}

func (s *Store) CreatePromptRecipe(ctx context.Context, r domain.PromptRecipe) (domain.PromptRecipe, error) {
	if strings.TrimSpace(r.Title) == "" || strings.TrimSpace(r.TemplateBody) == "" {
		return domain.PromptRecipe{}, domain.NewError(domain.ErrInvalidArgument, "prompt recipe title and template_body are required")
	}
	if r.ID == "" {
		r.ID = "prm_" + NewULID()
	}
	if r.Slug == "" {
		r.Slug = slugifySafe(r.Title, "prompt") + "-" + strings.ToLower(r.ID[len(r.ID)-6:])
	}
	if !r.Category.Valid() {
		r.Category = domain.PromptCatPrototype
	}
	if !r.SourceKind.Valid() {
		r.SourceKind = domain.PromptSourceManual
	}
	if r.TargetSurface == "" {
		r.TargetSurface = "prototype"
	}
	if !r.Visibility.Valid() {
		r.Visibility = domain.PlaybookShareable
	}
	if r.Variables == nil {
		r.Variables = []domain.PromptVariable{}
	}
	if r.Tags == nil {
		r.Tags = []string{}
	}
	if r.Rating < 0 {
		r.Rating = 0
	} else if r.Rating > 5 {
		r.Rating = 5
	}
	now := time.Now().UTC()
	r.CreatedAt = now
	r.UpdatedAt = now
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		_, err := conn.ExecContext(ctx, `
			INSERT INTO prompt_recipes(
				id, slug, title, summary, category, template_body, variables_json,
				negative_constraints, target_surface, model_hint, proof_asset_id, proof_screen_id,
				source_kind, tags_json, rating, use_count, visibility, last_used_at, created_at, updated_at
			) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
			r.ID, r.Slug, r.Title, r.Summary, string(r.Category), r.TemplateBody,
			marshalJSONString(r.Variables, "[]"), r.NegativeConstraints, r.TargetSurface,
			r.ModelHint, r.ProofAssetID, r.ProofScreenID, string(r.SourceKind),
			marshalJSONString(r.Tags, "[]"), r.Rating, r.UseCount, string(r.Visibility),
			r.LastUsedAt, formatTime(r.CreatedAt), formatTime(r.UpdatedAt),
		)
		return err
	})
	return r, err
}

type PromptRecipePatch struct {
	Title               *string
	Summary             *string
	Category            *domain.PromptCategory
	TemplateBody        *string
	Variables           *[]domain.PromptVariable
	NegativeConstraints *string
	TargetSurface       *string
	ModelHint           *string
	ProofAssetID        *string
	ProofScreenID       *string
	Tags                *[]string
	Rating              *int
	Visibility          *domain.PlaybookVisibility
}

func (s *Store) UpdatePromptRecipe(ctx context.Context, id string, patch PromptRecipePatch) (domain.PromptRecipe, error) {
	cur, err := s.GetPromptRecipe(ctx, id)
	if err != nil {
		return domain.PromptRecipe{}, err
	}
	if patch.Title != nil && strings.TrimSpace(*patch.Title) != "" {
		cur.Title = strings.TrimSpace(*patch.Title)
	}
	if patch.Summary != nil {
		cur.Summary = *patch.Summary
	}
	if patch.Category != nil && patch.Category.Valid() {
		cur.Category = *patch.Category
	}
	if patch.TemplateBody != nil && strings.TrimSpace(*patch.TemplateBody) != "" {
		cur.TemplateBody = *patch.TemplateBody
	}
	if patch.Variables != nil {
		cur.Variables = *patch.Variables
	}
	if patch.NegativeConstraints != nil {
		cur.NegativeConstraints = *patch.NegativeConstraints
	}
	if patch.TargetSurface != nil {
		cur.TargetSurface = *patch.TargetSurface
	}
	if patch.ModelHint != nil {
		cur.ModelHint = *patch.ModelHint
	}
	if patch.ProofAssetID != nil {
		cur.ProofAssetID = *patch.ProofAssetID
	}
	if patch.ProofScreenID != nil {
		cur.ProofScreenID = *patch.ProofScreenID
	}
	if patch.Tags != nil {
		cur.Tags = *patch.Tags
	}
	if patch.Rating != nil && *patch.Rating >= 0 && *patch.Rating <= 5 {
		cur.Rating = *patch.Rating
	}
	if patch.Visibility != nil && patch.Visibility.Valid() {
		cur.Visibility = *patch.Visibility
	}
	cur.UpdatedAt = time.Now().UTC()
	err = s.withWriteTx(ctx, func(conn *sql.Conn) error {
		_, err := conn.ExecContext(ctx, `
			UPDATE prompt_recipes SET
				title=?, summary=?, category=?, template_body=?, variables_json=?,
				negative_constraints=?, target_surface=?, model_hint=?, proof_asset_id=?,
				proof_screen_id=?, tags_json=?, rating=?, visibility=?, updated_at=?
			WHERE id=?`,
			cur.Title, cur.Summary, string(cur.Category), cur.TemplateBody,
			marshalJSONString(cur.Variables, "[]"), cur.NegativeConstraints, cur.TargetSurface,
			cur.ModelHint, cur.ProofAssetID, cur.ProofScreenID, marshalJSONString(cur.Tags, "[]"),
			cur.Rating, string(cur.Visibility), formatTime(cur.UpdatedAt), cur.ID,
		)
		return err
	})
	return cur, err
}

func (s *Store) IncrementPromptRecipeUse(ctx context.Context, id string) (int64, error) {
	var cnt int64
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		now := formatTime(time.Now().UTC())
		if _, err := conn.ExecContext(ctx, `UPDATE prompt_recipes SET use_count = use_count + 1, last_used_at = ?, updated_at = ? WHERE id = ?`, now, now, id); err != nil {
			return err
		}
		return conn.QueryRowContext(ctx, `SELECT use_count FROM prompt_recipes WHERE id = ?`, id).Scan(&cnt)
	})
	return cnt, err
}

func (s *Store) DeletePromptRecipe(ctx context.Context, id string) error {
	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		now := formatTime(time.Now().UTC())
		res, err := conn.ExecContext(ctx, `UPDATE prompt_recipes SET deleted_at=?, updated_at=? WHERE (id=? OR slug=?) AND deleted_at IS NULL`, now, now, id, id)
		if err != nil {
			return err
		}
		if aff, _ := res.RowsAffected(); aff == 0 {
			return domain.NewError(domain.ErrNotFound, "prompt recipe not found")
		}
		return nil
	})
}

func scanPromptRecipe(row rowScanner) (domain.PromptRecipe, error) {
	var r domain.PromptRecipe
	var cat, varsJSON, srcKind, tagsJSON, vis, createdAt, updatedAt string
	if err := row.Scan(
		&r.ID, &r.Slug, &r.Title, &r.Summary, &cat, &r.TemplateBody, &varsJSON,
		&r.NegativeConstraints, &r.TargetSurface, &r.ModelHint, &r.ProofAssetID, &r.ProofScreenID,
		&srcKind, &tagsJSON, &r.Rating, &r.UseCount, &vis, &r.LastUsedAt, &createdAt, &updatedAt,
	); err != nil {
		return domain.PromptRecipe{}, err
	}
	r.Category = domain.PromptCategory(cat)
	r.SourceKind = domain.PromptSourceKind(srcKind)
	r.Visibility = domain.PlaybookVisibility(vis)
	_ = json.Unmarshal([]byte(varsJSON), &r.Variables)
	_ = json.Unmarshal([]byte(tagsJSON), &r.Tags)
	if r.Variables == nil {
		r.Variables = []domain.PromptVariable{}
	}
	if r.Tags == nil {
		r.Tags = []string{}
	}
	r.CreatedAt = parseTime(createdAt)
	r.UpdatedAt = parseTime(updatedAt)
	return r, nil
}

// --- Personal Taste Memory Rules ---

func (s *Store) ListTasteRules(ctx context.Context, scope string, enabledOnly, includePrivate bool) ([]domain.TasteRule, error) {
	var where []string
	var args []any
	if enabledOnly {
		where = append(where, "enabled = 1")
	}
	if !includePrivate {
		where = append(where, "private_only = 0")
	}
	if sc := strings.TrimSpace(scope); sc != "" {
		where = append(where, "(scope = 'global' OR scope = ?)")
		args = append(args, sc)
	}
	q := `SELECT id, kind, scope, title, rule_text, rationale, evidence_refs_json, confidence, enabled, private_only, created_at, updated_at FROM taste_rules`
	if len(where) > 0 {
		q += ` WHERE ` + strings.Join(where, " AND ")
	}
	q += ` ORDER BY enabled DESC, confidence DESC, updated_at DESC`
	rows, err := s.db.QueryContext(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]domain.TasteRule, 0)
	for rows.Next() {
		r, err := scanTasteRule(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

func (s *Store) GetTasteRule(ctx context.Context, id string) (domain.TasteRule, error) {
	row := s.approvalReader().QueryRowContext(ctx, `
		SELECT id, kind, scope, title, rule_text, rationale, evidence_refs_json, confidence, enabled, private_only, created_at, updated_at
		FROM taste_rules WHERE id=?`, id)
	r, err := scanTasteRule(row)
	if errors.Is(err, sql.ErrNoRows) {
		return domain.TasteRule{}, domain.NewError(domain.ErrNotFound, "taste rule not found")
	}
	return r, err
}

func (s *Store) CreateTasteRule(ctx context.Context, r domain.TasteRule) (domain.TasteRule, error) {
	if strings.TrimSpace(r.Title) == "" || strings.TrimSpace(r.RuleText) == "" {
		return domain.TasteRule{}, domain.NewError(domain.ErrInvalidArgument, "taste rule title and rule_text are required")
	}
	if r.ID == "" {
		r.ID = "tst_" + NewULID()
	}
	if !r.Kind.Valid() {
		r.Kind = domain.TastePrefer
	}
	if strings.TrimSpace(r.Scope) == "" {
		r.Scope = "global"
	}
	if r.EvidenceRefs == nil {
		r.EvidenceRefs = []string{}
	}
	if r.Confidence <= 0 || r.Confidence > 1 {
		r.Confidence = 1.0
	}
	now := time.Now().UTC()
	r.CreatedAt = now
	r.UpdatedAt = now
	en, priv := 0, 0
	if r.Enabled {
		en = 1
	}
	if r.PrivateOnly {
		priv = 1
	}
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		_, err := conn.ExecContext(ctx, `
			INSERT INTO taste_rules(
				id, kind, scope, title, rule_text, rationale, evidence_refs_json,
				confidence, enabled, private_only, created_at, updated_at
			) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
			r.ID, string(r.Kind), r.Scope, r.Title, r.RuleText, r.Rationale,
			marshalJSONString(r.EvidenceRefs, "[]"), r.Confidence, en, priv,
			formatTime(r.CreatedAt), formatTime(r.UpdatedAt),
		)
		return err
	})
	return r, err
}

type TasteRulePatch struct {
	Kind        *domain.TasteRuleKind
	Scope       *string
	Title       *string
	RuleText    *string
	Rationale   *string
	Enabled     *bool
	PrivateOnly *bool
}

func (s *Store) UpdateTasteRule(ctx context.Context, id string, patch TasteRulePatch) (domain.TasteRule, error) {
	cur, err := s.GetTasteRule(ctx, id)
	if err != nil {
		return domain.TasteRule{}, err
	}
	if patch.Kind != nil && patch.Kind.Valid() {
		cur.Kind = *patch.Kind
	}
	if patch.Scope != nil && strings.TrimSpace(*patch.Scope) != "" {
		cur.Scope = strings.TrimSpace(*patch.Scope)
	}
	if patch.Title != nil && strings.TrimSpace(*patch.Title) != "" {
		cur.Title = strings.TrimSpace(*patch.Title)
	}
	if patch.RuleText != nil && strings.TrimSpace(*patch.RuleText) != "" {
		cur.RuleText = strings.TrimSpace(*patch.RuleText)
	}
	if patch.Rationale != nil {
		cur.Rationale = *patch.Rationale
	}
	if patch.Enabled != nil {
		cur.Enabled = *patch.Enabled
	}
	if patch.PrivateOnly != nil {
		cur.PrivateOnly = *patch.PrivateOnly
	}
	cur.UpdatedAt = time.Now().UTC()
	en, priv := 0, 0
	if cur.Enabled {
		en = 1
	}
	if cur.PrivateOnly {
		priv = 1
	}
	err = s.withWriteTx(ctx, func(conn *sql.Conn) error {
		_, err := conn.ExecContext(ctx, `
			UPDATE taste_rules SET kind=?, scope=?, title=?, rule_text=?, rationale=?, enabled=?, private_only=?, updated_at=? WHERE id=?`,
			string(cur.Kind), cur.Scope, cur.Title, cur.RuleText, cur.Rationale, en, priv, formatTime(cur.UpdatedAt), cur.ID)
		return err
	})
	return cur, err
}

func (s *Store) DeleteTasteRule(ctx context.Context, id string) error {
	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		res, err := conn.ExecContext(ctx, `DELETE FROM taste_rules WHERE id=?`, id)
		if err != nil {
			return err
		}
		if aff, _ := res.RowsAffected(); aff == 0 {
			return domain.NewError(domain.ErrNotFound, "taste rule not found")
		}
		return nil
	})
}

func scanTasteRule(row rowScanner) (domain.TasteRule, error) {
	var r domain.TasteRule
	var kind, evJSON, createdAt, updatedAt string
	var en, priv int
	if err := row.Scan(&r.ID, &kind, &r.Scope, &r.Title, &r.RuleText, &r.Rationale, &evJSON, &r.Confidence, &en, &priv, &createdAt, &updatedAt); err != nil {
		return domain.TasteRule{}, err
	}
	r.Kind = domain.TasteRuleKind(kind)
	r.Enabled = en != 0
	r.PrivateOnly = priv != 0
	_ = json.Unmarshal([]byte(evJSON), &r.EvidenceRefs)
	if r.EvidenceRefs == nil {
		r.EvidenceRefs = []string{}
	}
	r.CreatedAt = parseTime(createdAt)
	r.UpdatedAt = parseTime(updatedAt)
	return r, nil
}

// --- Distill Inbox ---

func (s *Store) ListDistillInbox(ctx context.Context, status, kind string) ([]domain.DistillInboxItem, error) {
	var where []string
	var args []any
	if st := strings.TrimSpace(status); st != "" {
		where = append(where, "status = ?")
		args = append(args, st)
	}
	if k := strings.TrimSpace(kind); k != "" {
		where = append(where, "proposal_kind = ?")
		args = append(args, k)
	}
	q := `SELECT id, proposal_kind, trigger_source, title, summary, payload_json, source_refs_json, status, committed_ref_id, created_at, updated_at FROM distill_inbox`
	if len(where) > 0 {
		q += ` WHERE ` + strings.Join(where, " AND ")
	}
	q += ` ORDER BY created_at DESC LIMIT 100`
	rows, err := s.db.QueryContext(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]domain.DistillInboxItem, 0)
	for rows.Next() {
		it, err := scanDistillInbox(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, it)
	}
	return out, rows.Err()
}

func (s *Store) GetDistillInboxItem(ctx context.Context, id string) (domain.DistillInboxItem, error) {
	row := s.approvalReader().QueryRowContext(ctx, `
		SELECT id, proposal_kind, trigger_source, title, summary, payload_json, source_refs_json, status, committed_ref_id, created_at, updated_at
		FROM distill_inbox WHERE id=?`, id)
	it, err := scanDistillInbox(row)
	if errors.Is(err, sql.ErrNoRows) {
		return domain.DistillInboxItem{}, domain.NewError(domain.ErrNotFound, "distill inbox item not found")
	}
	return it, err
}

func (s *Store) CreateDistillInboxItem(ctx context.Context, it domain.DistillInboxItem) (domain.DistillInboxItem, error) {
	if strings.TrimSpace(it.Title) == "" || !it.ProposalKind.Valid() {
		return domain.DistillInboxItem{}, domain.NewError(domain.ErrInvalidArgument, "valid proposal_kind and title are required")
	}
	if it.ID == "" {
		it.ID = "dst_" + NewULID()
	}
	if it.TriggerSource == "" {
		it.TriggerSource = "manual"
	}
	if it.Payload == nil {
		it.Payload = map[string]any{}
	}
	if it.SourceRefs == nil {
		it.SourceRefs = []string{}
	}
	if !it.Status.Valid() {
		it.Status = domain.DistillPending
	}
	now := time.Now().UTC()
	it.CreatedAt = now
	it.UpdatedAt = now
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		_, err := conn.ExecContext(ctx, `
			INSERT INTO distill_inbox(
				id, proposal_kind, trigger_source, title, summary, payload_json,
				source_refs_json, status, committed_ref_id, created_at, updated_at
			) VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
			it.ID, string(it.ProposalKind), it.TriggerSource, it.Title, it.Summary,
			marshalJSONString(it.Payload, "{}"), marshalJSONString(it.SourceRefs, "[]"),
			string(it.Status), it.CommittedRefID, formatTime(it.CreatedAt), formatTime(it.UpdatedAt),
		)
		return err
	})
	return it, err
}

func (s *Store) UpdateDistillInboxStatus(ctx context.Context, id string, status domain.DistillStatus, committedRefID string) (domain.DistillInboxItem, error) {
	cur, err := s.GetDistillInboxItem(ctx, id)
	if err != nil {
		return domain.DistillInboxItem{}, err
	}
	cur.Status = status
	if committedRefID != "" {
		cur.CommittedRefID = committedRefID
	}
	cur.UpdatedAt = time.Now().UTC()
	err = s.withWriteTx(ctx, func(conn *sql.Conn) error {
		return execOne(ctx, conn, `UPDATE distill_inbox SET status=?, committed_ref_id=?, updated_at=? WHERE id=? AND status='pending'`,
			string(cur.Status), cur.CommittedRefID, formatTime(cur.UpdatedAt), cur.ID)
	})
	return cur, err
}

func scanDistillInbox(row rowScanner) (domain.DistillInboxItem, error) {
	var it domain.DistillInboxItem
	var kind, payloadJSON, refsJSON, st, createdAt, updatedAt string
	if err := row.Scan(&it.ID, &kind, &it.TriggerSource, &it.Title, &it.Summary, &payloadJSON, &refsJSON, &st, &it.CommittedRefID, &createdAt, &updatedAt); err != nil {
		return domain.DistillInboxItem{}, err
	}
	it.ProposalKind = domain.DistillProposalKind(kind)
	it.Status = domain.DistillStatus(st)
	_ = json.Unmarshal([]byte(payloadJSON), &it.Payload)
	_ = json.Unmarshal([]byte(refsJSON), &it.SourceRefs)
	if it.Payload == nil {
		it.Payload = map[string]any{}
	}
	if it.SourceRefs == nil {
		it.SourceRefs = []string{}
	}
	it.CreatedAt = parseTime(createdAt)
	it.UpdatedAt = parseTime(updatedAt)
	return it, nil
}

// --- Tag Aliases (Six-Dimensional Taxonomy) ---

func (s *Store) ListTagAliases(ctx context.Context) ([]domain.TagAlias, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT alias_key, canonical_key, locale, created_at FROM tag_aliases ORDER BY canonical_key ASC, alias_key ASC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]domain.TagAlias, 0)
	for rows.Next() {
		var a domain.TagAlias
		var createdAt string
		if err := rows.Scan(&a.AliasKey, &a.CanonicalKey, &a.Locale, &createdAt); err != nil {
			return nil, err
		}
		a.CreatedAt = parseTime(createdAt)
		out = append(out, a)
	}
	return out, rows.Err()
}

func (s *Store) UpsertTagAlias(ctx context.Context, alias domain.TagAlias) (domain.TagAlias, error) {
	aKey := strings.ToLower(strings.TrimPrefix(strings.TrimSpace(alias.AliasKey), "#"))
	cKey := strings.ToLower(strings.TrimPrefix(strings.TrimSpace(alias.CanonicalKey), "#"))
	if aKey == "" || cKey == "" {
		return domain.TagAlias{}, domain.NewError(domain.ErrInvalidArgument, "alias_key and canonical_key are required")
	}
	if _, err := domain.ParseTag(cKey); err != nil {
		return domain.TagAlias{}, err
	}
	alias.AliasKey = aKey
	alias.CanonicalKey = cKey
	alias.CreatedAt = time.Now().UTC()
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		_, err := conn.ExecContext(ctx, `
			INSERT INTO tag_aliases(alias_key, canonical_key, locale, created_at)
			VALUES(?,?,?,?)
			ON CONFLICT(alias_key) DO UPDATE SET canonical_key=excluded.canonical_key, locale=excluded.locale`,
			alias.AliasKey, alias.CanonicalKey, alias.Locale, formatTime(alias.CreatedAt))
		return err
	})
	return alias, err
}

func (s *Store) DeleteTagAlias(ctx context.Context, aliasKey string) error {
	aKey := strings.ToLower(strings.TrimPrefix(strings.TrimSpace(aliasKey), "#"))
	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		_, err := conn.ExecContext(ctx, `DELETE FROM tag_aliases WHERE alias_key=?`, aKey)
		return err
	})
}

func (s *Store) ResolveTagAlias(ctx context.Context, raw string) string {
	norm := strings.ToLower(strings.TrimPrefix(strings.TrimSpace(raw), "#"))
	if norm == "" {
		return ""
	}
	var canon string
	if err := s.approvalReader().QueryRowContext(ctx, `SELECT canonical_key FROM tag_aliases WHERE alias_key = ?`, norm).Scan(&canon); err == nil && canon != "" {
		return canon
	}
	return norm
}

func (s *Store) RestorePatternCard(ctx context.Context, id string) error {
	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		res, err := conn.ExecContext(ctx, `UPDATE pattern_cards SET deleted_at=NULL, updated_at=? WHERE (id=? OR slug=?) AND deleted_at IS NOT NULL`, formatTime(time.Now().UTC()), id, id)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return domain.NewError(domain.ErrNotFound, "deleted card not found")
		}
		return nil
	})
}

func (s *Store) RestorePromptRecipe(ctx context.Context, id string) error {
	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		res, err := conn.ExecContext(ctx, `UPDATE prompt_recipes SET deleted_at=NULL, updated_at=? WHERE (id=? OR slug=?) AND deleted_at IS NOT NULL`, formatTime(time.Now().UTC()), id, id)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return domain.NewError(domain.ErrNotFound, "deleted card not found")
		}
		return nil
	})
}
