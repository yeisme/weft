package evidence

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/cas"
	"github.com/yeisme/weft/internal/vault/store"
)

// Compile-time assertion that *Store implements kernel.EvidenceStore.
var _ kernel.EvidenceStore = (*Store)(nil)

const (
	// StaleDigestTag is persisted in failure_tags when a caller records
	// evidence with Force=true against a drifted template_digest.
	StaleDigestTag = "stale_template_digest"

	defaultListLimit = 50
	maxListLimit     = 200
)

// DigestResolver resolves the current authoritative template_digest for a
// versioned solution_ref, role, and locale (e.g. from the in-process promptrepo
// read model). Returning ("", nil) skips stale-digest comparison when the
// template cannot be resolved locally.
type DigestResolver interface {
	ResolveTemplateDigest(ctx context.Context, solutionRef, role, locale string) (string, error)
}

// DigestResolverFunc adapts a plain function to DigestResolver.
type DigestResolverFunc func(ctx context.Context, solutionRef, role, locale string) (string, error)

// ResolveTemplateDigest calls f.
func (f DigestResolverFunc) ResolveTemplateDigest(ctx context.Context, solutionRef, role, locale string) (string, error) {
	return f(ctx, solutionRef, role, locale)
}

// Options configures an append-only Evidence Store.
type Options struct {
	DigestResolver DigestResolver
}

// RecordInput supplies fields for recording a new immutable render_evidence row.
type RecordInput struct {
	ID                 string
	OutputAssetID      string
	SolutionRef        string
	Role               string
	Locale             string
	TemplateDigest     string
	ContractDigest     string
	Variables          map[string]any
	VariablesJSON      json.RawMessage
	SensitiveKeys      []string
	InputAssetIDs      []string
	Provider           string
	Model              string
	Seed               string
	RunID              string
	ResultID           string
	RegistrySessionRef string
	Canonical          bool
	QAStatus           domain.QAStatus
	FailureTags        []string
	ParentEvidenceID   string
	Force              bool
	CreatedAt          time.Time
}

// Store provides append-only, immutable access to the render_evidence table in
// Weft's Vault SQLite database. It intentionally exposes NO Update or Delete
// methods; SQLite's BEFORE UPDATE trigger (evidence_immutable) also blocks
// direct SQL mutation of lineage columns with EVIDENCE_IMMUTABLE.
type Store struct {
	db       *sql.DB
	readOnly bool
	resolver DigestResolver
}

// NewStore creates an append-only Evidence Store backed by an existing Vault
// *store.Store (sharing its WAL SQLite handle and read-only mode).
func NewStore(vaultStore *store.Store, opts ...Options) (*Store, error) {
	if vaultStore == nil || vaultStore.DB() == nil {
		return nil, domain.NewError(domain.ErrInvalidArgument, "vault store is required")
	}
	var cfg Options
	if len(opts) > 0 {
		cfg = opts[0]
	}
	return &Store{
		db:       vaultStore.DB(),
		readOnly: vaultStore.ReadOnly(),
		resolver: cfg.DigestResolver,
	}, nil
}

// NewStoreFromDB creates an append-only Evidence Store directly from a *sql.DB.
func NewStoreFromDB(db *sql.DB, readOnly bool, opts ...Options) (*Store, error) {
	if db == nil {
		return nil, domain.NewError(domain.ErrInvalidArgument, "sqlite database handle is required")
	}
	var cfg Options
	if len(opts) > 0 {
		cfg = opts[0]
	}
	return &Store{
		db:       db,
		readOnly: readOnly,
		resolver: cfg.DigestResolver,
	}, nil
}

// NewEvidenceID returns a unique Vault render evidence identifier ("evd_" + ULID).
func NewEvidenceID() string {
	return "evd_" + store.NewULID()
}

// Record validates, redacts, checks digest freshness, enforces preview
// canonical=false rules, and appends a new immutable render_evidence row.
func (s *Store) Record(ctx context.Context, in RecordInput) (domain.RenderEvidence, error) {
	if s == nil || s.db == nil {
		return domain.RenderEvidence{}, domain.NewError(domain.ErrDaemonRequired, "evidence store is not initialized")
	}
	if s.readOnly {
		return domain.RenderEvidence{}, domain.NewError(domain.ErrDaemonRequired, "vault is running in read-only mode; leader daemon required for recording evidence")
	}

	solutionRef := strings.TrimSpace(in.SolutionRef)
	if !store.ValidateVersionedSolutionRef(solutionRef) {
		return domain.RenderEvidence{}, domain.NewError(domain.ErrInvalidArgument, "solution_ref must be a valid versioned promptrepo:// reference")
	}
	role := strings.TrimSpace(in.Role)
	if role == "" {
		return domain.RenderEvidence{}, domain.NewError(domain.ErrInvalidArgument, "role is required")
	}
	locale := strings.TrimSpace(in.Locale)
	if locale == "" {
		return domain.RenderEvidence{}, domain.NewError(domain.ErrInvalidArgument, "locale is required")
	}
	outputAssetID := strings.TrimSpace(in.OutputAssetID)
	if outputAssetID == "" {
		return domain.RenderEvidence{}, domain.NewError(domain.ErrInvalidArgument, "output_asset_id is required")
	}

	templateDigest, ok := normalizeSHA256Digest(in.TemplateDigest)
	if !ok {
		return domain.RenderEvidence{}, domain.NewError(domain.ErrInvalidArgument, "template_digest must be in sha256:<64-hex> format")
	}

	var contractDigest string
	if strings.TrimSpace(in.ContractDigest) != "" {
		var valid bool
		contractDigest, valid = normalizeSHA256Digest(in.ContractDigest)
		if !valid {
			return domain.RenderEvidence{}, domain.NewError(domain.ErrInvalidArgument, "contract_digest must be in sha256:<64-hex> format")
		}
	}

	qaStatus := in.QAStatus
	if qaStatus == "" {
		qaStatus = domain.QAPending
	}
	if !qaStatus.Valid() {
		return domain.RenderEvidence{}, domain.NewError(domain.ErrInvalidArgument, "invalid qa_status")
	}

	if err := validateMetadataNoSecrets(in); err != nil {
		return domain.RenderEvidence{}, err
	}

	// Redact sensitive variables and strip raw provider payloads.
	var (
		redacted RedactionResult
		err      error
	)
	if in.Variables != nil {
		redacted, err = RedactVariables(in.Variables, in.SensitiveKeys)
	} else {
		redacted, err = RedactVariablesJSON(in.VariablesJSON, in.SensitiveKeys)
	}
	if err != nil {
		return domain.RenderEvidence{}, err
	}

	// Verify template digest freshness if a DigestResolver is configured.
	staleDigest := false
	if s.resolver != nil {
		currentRaw, resolveErr := s.resolver.ResolveTemplateDigest(ctx, solutionRef, role, locale)
		if resolveErr != nil {
			if apiErr, ok := domain.AsAPIError(resolveErr); ok {
				return domain.RenderEvidence{}, apiErr
			}
			return domain.RenderEvidence{}, domain.WrapError(domain.ErrInternal, "failed to resolve current template digest", resolveErr)
		}
		if strings.TrimSpace(currentRaw) != "" {
			currentDigest, valid := normalizeSHA256Digest(currentRaw)
			if !valid {
				currentDigest = strings.TrimSpace(currentRaw)
			}
			if currentDigest != templateDigest {
				if !in.Force {
					return domain.RenderEvidence{}, domain.NewError(
						domain.ErrStaleTemplateDigest,
						"template_digest does not match current template digest",
					).WithDetails(map[string]any{
						"solution_ref":             solutionRef,
						"role":                     role,
						"locale":                   locale,
						"provided_template_digest": templateDigest,
						"current_template_digest":  currentDigest,
					})
				}
				staleDigest = true
			}
		}
	}

	failureTags := sanitizeStringSlice(in.FailureTags)
	if staleDigest {
		failureTags = appendUniqueString(failureTags, StaleDigestTag)
	}
	inputAssetIDs := sanitizeStringSlice(in.InputAssetIDs)

	evID := strings.TrimSpace(in.ID)
	if evID == "" {
		evID = NewEvidenceID()
	}
	createdAt := in.CreatedAt
	if createdAt.IsZero() {
		createdAt = time.Now().UTC()
	} else {
		createdAt = createdAt.UTC()
	}

	provider := SanitizeHostPaths(strings.TrimSpace(in.Provider))
	model := SanitizeHostPaths(strings.TrimSpace(in.Model))
	seed := SanitizeHostPaths(strings.TrimSpace(in.Seed))
	runID := SanitizeHostPaths(strings.TrimSpace(in.RunID))
	resultID := SanitizeHostPaths(strings.TrimSpace(in.ResultID))
	sessionRef := SanitizeHostPaths(strings.TrimSpace(in.RegistrySessionRef))
	parentID := strings.TrimSpace(in.ParentEvidenceID)

	var inputAssetsJSON sql.NullString
	if len(inputAssetIDs) > 0 {
		raw, mErr := json.Marshal(inputAssetIDs)
		if mErr != nil {
			return domain.RenderEvidence{}, domain.WrapError(domain.ErrInternal, "failed to encode input_asset_ids", mErr)
		}
		inputAssetsJSON = sql.NullString{String: string(raw), Valid: true}
	}

	var failureTagsJSON sql.NullString
	if len(failureTags) > 0 {
		raw, mErr := json.Marshal(failureTags)
		if mErr != nil {
			return domain.RenderEvidence{}, domain.WrapError(domain.ErrInternal, "failed to encode failure_tags", mErr)
		}
		failureTagsJSON = sql.NullString{String: string(raw), Valid: true}
	}

	var recorded domain.RenderEvidence
	err = s.withWriteTx(ctx, func(conn *sql.Conn) error {
		var slotNull sql.NullString
		rowErr := conn.QueryRowContext(ctx,
			`SELECT slot FROM assets WHERE id = ? AND deleted_at IS NULL`, outputAssetID,
		).Scan(&slotNull)
		if errors.Is(rowErr, sql.ErrNoRows) {
			return domain.NewError(domain.ErrNotFound, "output asset not found")
		}
		if rowErr != nil {
			return domain.WrapError(domain.ErrInternal, "failed to verify output asset", rowErr)
		}

		if parentID != "" {
			var parentCount int
			if pErr := conn.QueryRowContext(ctx,
				`SELECT COUNT(*) FROM render_evidence WHERE id = ?`, parentID,
			).Scan(&parentCount); pErr != nil {
				return domain.WrapError(domain.ErrInternal, "failed to verify parent evidence", pErr)
			}
			if parentCount == 0 {
				return domain.NewError(domain.ErrNotFound, "parent evidence not found")
			}
		}

		// Enforce canonical=false whenever role contains "preview" OR output asset slot == "preview".
		canonical := in.Canonical
		if isPreviewRoleOrSlot(role, domain.AssetSlot(slotNull.String)) {
			canonical = false
		}
		canonicalInt := 0
		if canonical {
			canonicalInt = 1
		}

		_, execErr := conn.ExecContext(ctx, `
			INSERT INTO render_evidence(
				id, output_asset_id, solution_ref, role, locale,
				template_digest, contract_digest,
				variables_redacted_json, variables_digest,
				input_asset_ids, provider, model, seed, run_id, result_id,
				registry_session_ref, canonical, qa_status, failure_tags,
				parent_evidence_id, created_at
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			evID,
			outputAssetID,
			solutionRef,
			SanitizeHostPaths(role),
			SanitizeHostPaths(locale),
			templateDigest,
			nullIfEmpty(contractDigest),
			string(redacted.RedactedJSON),
			redacted.Digest,
			inputAssetsJSON,
			nullIfEmpty(provider),
			nullIfEmpty(model),
			nullIfEmpty(seed),
			nullIfEmpty(runID),
			nullIfEmpty(resultID),
			nullIfEmpty(sessionRef),
			canonicalInt,
			string(qaStatus),
			failureTagsJSON,
			nullIfEmpty(parentID),
			createdAt.Format(time.RFC3339Nano),
		)
		if execErr != nil {
			if strings.Contains(strings.ToUpper(execErr.Error()), "UNIQUE") {
				return domain.NewError(domain.ErrEvidenceImmutable, "evidence record with this id already exists")
			}
			return domain.WrapError(domain.ErrInternal, "failed to insert render evidence", execErr)
		}

		loaded, loadErr := loadEvidenceByID(ctx, conn, evID)
		if loadErr != nil {
			return loadErr
		}
		if staleDigest {
			loaded.StaleDigest = true
		}
		recorded = loaded
		return nil
	})
	if err != nil {
		return domain.RenderEvidence{}, err
	}
	return recorded, nil
}

// RecordEvidence implements kernel.EvidenceStore by routing through Record with
// full validation, digest freshness check, redaction, and preview enforcement.
func (s *Store) RecordEvidence(ctx context.Context, ev domain.RenderEvidence, forceStale bool) (domain.RenderEvidence, error) {
	return s.Record(ctx, RecordInput{
		ID:                 ev.ID,
		OutputAssetID:      ev.OutputAssetID,
		SolutionRef:        ev.SolutionRef,
		Role:               ev.Role,
		Locale:             ev.Locale,
		TemplateDigest:     ev.TemplateDigest,
		ContractDigest:     ev.ContractDigest,
		VariablesJSON:      ev.VariablesRedactedJSON,
		InputAssetIDs:      ev.InputAssetIDs,
		Provider:           ev.Provider,
		Model:              ev.Model,
		Seed:               ev.Seed,
		RunID:              ev.RunID,
		ResultID:           ev.ResultID,
		RegistrySessionRef: ev.RegistrySessionRef,
		Canonical:          ev.Canonical,
		QAStatus:           ev.QAStatus,
		FailureTags:        ev.FailureTags,
		ParentEvidenceID:   ev.ParentEvidenceID,
		Force:              forceStale,
		CreatedAt:          ev.CreatedAt,
	})
}

// GetEvidence loads a single immutable render_evidence record by ID.
func (s *Store) GetEvidence(ctx context.Context, id string) (domain.RenderEvidence, error) {
	if s == nil || s.db == nil {
		return domain.RenderEvidence{}, domain.NewError(domain.ErrDaemonRequired, "evidence store is not initialized")
	}
	trimmed := strings.TrimSpace(id)
	if trimmed == "" {
		return domain.RenderEvidence{}, domain.NewError(domain.ErrInvalidArgument, "evidence id is required")
	}
	return loadEvidenceByID(ctx, s.db, trimmed)
}

// ListEvidence queries render_evidence filtered by optional solution_ref, role,
// locale, canonical flag, and bounded limit (default 50, max 200).
func (s *Store) ListEvidence(ctx context.Context, q kernel.ListEvidenceQuery) ([]domain.RenderEvidence, error) {
	if s == nil || s.db == nil {
		return nil, domain.NewError(domain.ErrDaemonRequired, "evidence store is not initialized")
	}

	limit := q.Limit
	if limit <= 0 {
		limit = defaultListLimit
	}
	if limit > maxListLimit {
		limit = maxListLimit
	}

	where := make([]string, 0, 4)
	args := make([]any, 0, 5)
	if ref := strings.TrimSpace(q.SolutionRef); ref != "" {
		where = append(where, `solution_ref = ?`)
		args = append(args, ref)
	}
	if role := strings.TrimSpace(q.Role); role != "" {
		where = append(where, `role = ?`)
		args = append(args, role)
	}
	if locale := strings.TrimSpace(q.Locale); locale != "" {
		where = append(where, `locale = ?`)
		args = append(args, locale)
	}
	if q.Canonical != nil {
		if *q.Canonical {
			where = append(where, `canonical = 1`)
		} else {
			where = append(where, `canonical = 0`)
		}
	}

	query := `
		SELECT id, output_asset_id, solution_ref, role, locale,
		       template_digest, contract_digest,
		       variables_redacted_json, variables_digest,
		       input_asset_ids, provider, model, seed, run_id, result_id,
		       registry_session_ref, canonical, qa_status, failure_tags,
		       parent_evidence_id, created_at
		FROM render_evidence`
	if len(where) > 0 {
		query += ` WHERE ` + strings.Join(where, " AND ")
	}
	query += ` ORDER BY created_at DESC, id DESC LIMIT ?`
	args = append(args, limit)

	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, domain.WrapError(domain.ErrInternal, "failed to query render evidence", err)
	}
	defer rows.Close()

	items := make([]domain.RenderEvidence, 0)
	for rows.Next() {
		ev, scanErr := scanEvidence(rows)
		if scanErr != nil {
			return nil, domain.WrapError(domain.ErrInternal, "failed to scan render evidence", scanErr)
		}
		items = append(items, ev)
	}
	if err := rows.Err(); err != nil {
		return nil, domain.WrapError(domain.ErrInternal, "failed iterating render evidence", err)
	}
	return items, nil
}

// SummarizeEvidence streams a narrow projection in one read snapshot. Only four
// recent asset IDs per solution survive the scan, regardless of history size.
func (s *Store) SummarizeEvidence(ctx context.Context, repoID string) ([]domain.SolutionEvidenceSummary, error) {
	query := `SELECT solution_ref, output_asset_id, qa_status, canonical, created_at FROM render_evidence`
	var args []any
	if repoID != "" {
		query += ` WHERE instr(solution_ref, ?) = 1`
		args = append(args, "promptrepo://"+repoID+"/")
	}
	// UTC RFC3339Nano drops trailing fractional zeros. Strip Z so an exact
	// second sorts before a fractional timestamp within that second.
	query += ` ORDER BY rtrim(created_at,'Z') DESC, id DESC`
	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, domain.WrapError(domain.ErrInternal, "failed to summarize evidence", err)
	}
	defer rows.Close()
	type group struct {
		index     int
		coverRank int
	}
	groups := make(map[string]group)
	items := make([]domain.SolutionEvidenceSummary, 0)
	for rows.Next() {
		var ref, asset, created string
		var qa domain.QAStatus
		var canonical bool
		if err := rows.Scan(&ref, &asset, &qa, &canonical, &created); err != nil {
			return nil, err
		}
		g, ok := groups[ref]
		if !ok {
			g = group{index: len(items), coverRank: -1}
			items = append(items, domain.SolutionEvidenceSummary{SolutionRef: ref, LatestCreatedAt: parseTimestamp(created)})
		}
		item := &items[g.index]
		item.TotalCount++
		rank := 0
		if qa == domain.QAApproved {
			item.ApprovedCount++
			rank = 1
			if canonical {
				rank = 2
			}
		}
		if rank > g.coverRank {
			g.coverRank = rank
			item.LatestOutputAssetID = asset
			groups[ref] = g
		}
		if len(item.RecentAssetIDs) < 4 && !slices.Contains(item.RecentAssetIDs, asset) {
			item.RecentAssetIDs = append(item.RecentAssetIDs, asset)
		}
	}
	return items, rows.Err()
}

type queryRower interface {
	QueryRowContext(ctx context.Context, query string, args ...any) *sql.Row
}

type rowScanner interface {
	Scan(dest ...any) error
}

func loadEvidenceByID(ctx context.Context, q queryRower, id string) (domain.RenderEvidence, error) {
	row := q.QueryRowContext(ctx, `
		SELECT id, output_asset_id, solution_ref, role, locale,
		       template_digest, contract_digest,
		       variables_redacted_json, variables_digest,
		       input_asset_ids, provider, model, seed, run_id, result_id,
		       registry_session_ref, canonical, qa_status, failure_tags,
		       parent_evidence_id, created_at
		FROM render_evidence
		WHERE id = ?`, id)
	ev, err := scanEvidence(row)
	if errors.Is(err, sql.ErrNoRows) {
		return domain.RenderEvidence{}, domain.NewError(domain.ErrNotFound, "render evidence not found")
	}
	if err != nil {
		return domain.RenderEvidence{}, domain.WrapError(domain.ErrInternal, "failed to load render evidence", err)
	}
	return ev, nil
}

func scanEvidence(sc rowScanner) (domain.RenderEvidence, error) {
	var (
		ev           domain.RenderEvidence
		contractDig  sql.NullString
		varsJSON     string
		inputAssets  sql.NullString
		provider     sql.NullString
		model        sql.NullString
		seed         sql.NullString
		runID        sql.NullString
		resultID     sql.NullString
		sessionRef   sql.NullString
		canonicalInt int
		qaStatus     string
		failureTags  sql.NullString
		parentID     sql.NullString
		createdAt    string
	)
	if err := sc.Scan(
		&ev.ID, &ev.OutputAssetID, &ev.SolutionRef, &ev.Role, &ev.Locale,
		&ev.TemplateDigest, &contractDig,
		&varsJSON, &ev.VariablesDigest,
		&inputAssets, &provider, &model, &seed, &runID, &resultID,
		&sessionRef, &canonicalInt, &qaStatus, &failureTags,
		&parentID, &createdAt,
	); err != nil {
		return domain.RenderEvidence{}, err
	}

	if contractDig.Valid {
		ev.ContractDigest = contractDig.String
	}
	if varsJSON != "" {
		ev.VariablesRedactedJSON = json.RawMessage(varsJSON)
	} else {
		ev.VariablesRedactedJSON = json.RawMessage(`{}`)
	}
	if inputAssets.Valid && inputAssets.String != "" {
		var ids []string
		if json.Unmarshal([]byte(inputAssets.String), &ids) == nil {
			ev.InputAssetIDs = ids
		}
	}
	if provider.Valid {
		ev.Provider = provider.String
	}
	if model.Valid {
		ev.Model = model.String
	}
	if seed.Valid {
		ev.Seed = seed.String
	}
	if runID.Valid {
		ev.RunID = runID.String
	}
	if resultID.Valid {
		ev.ResultID = resultID.String
	}
	if sessionRef.Valid {
		ev.RegistrySessionRef = sessionRef.String
	}
	ev.Canonical = canonicalInt != 0
	ev.QAStatus = domain.QAStatus(qaStatus)
	if failureTags.Valid && failureTags.String != "" {
		var tags []string
		if json.Unmarshal([]byte(failureTags.String), &tags) == nil {
			ev.FailureTags = tags
			for _, t := range tags {
				if t == StaleDigestTag {
					ev.StaleDigest = true
					break
				}
			}
		}
	}
	if parentID.Valid {
		ev.ParentEvidenceID = parentID.String
	}
	ev.CreatedAt = parseTimestamp(createdAt)
	return ev, nil
}

func (s *Store) withWriteTx(ctx context.Context, fn func(conn *sql.Conn) error) error {
	conn, err := s.db.Conn(ctx)
	if err != nil {
		return domain.WrapError(domain.ErrInternal, "failed to acquire vault DB connection", err)
	}
	defer conn.Close()

	if _, err := conn.ExecContext(ctx, "BEGIN IMMEDIATE"); err != nil {
		return domain.WrapError(domain.ErrRepoBusy, "failed to start vault write transaction", err)
	}

	committed := false
	defer func() {
		if !committed {
			_, _ = conn.ExecContext(context.Background(), "ROLLBACK")
		}
	}()

	if err := fn(conn); err != nil {
		return err
	}
	if _, err := conn.ExecContext(ctx, "COMMIT"); err != nil {
		return domain.WrapError(domain.ErrInternal, "failed to commit vault write transaction", err)
	}
	committed = true
	return nil
}

func validateMetadataNoSecrets(in RecordInput) error {
	fields := []struct {
		name  string
		value string
	}{
		{"provider", in.Provider},
		{"model", in.Model},
		{"seed", in.Seed},
		{"run_id", in.RunID},
		{"result_id", in.ResultID},
		{"registry_session_ref", in.RegistrySessionRef},
		{"role", in.Role},
		{"locale", in.Locale},
	}
	for _, f := range fields {
		if ContainsSecretValue(f.value) {
			return domain.NewError(domain.ErrInvalidArgument, "credentials, API keys, and raw provider payloads are forbidden in evidence metadata").
				WithDetails(map[string]any{"field": f.name})
		}
	}
	for _, tag := range in.FailureTags {
		if ContainsSecretValue(tag) {
			return domain.NewError(domain.ErrInvalidArgument, "credentials or secrets are forbidden in failure_tags")
		}
	}
	return nil
}

func normalizeSHA256Digest(raw string) (string, bool) {
	s := strings.TrimSpace(raw)
	if !strings.HasPrefix(strings.ToLower(s), "sha256:") {
		return "", false
	}
	hexPart := strings.ToLower(strings.TrimSpace(s[len("sha256:"):]))
	if !cas.IsValidSHA256(hexPart) {
		return "", false
	}
	return "sha256:" + hexPart, true
}

func isPreviewRoleOrSlot(role string, slot domain.AssetSlot) bool {
	if slot == domain.SlotPreview {
		return true
	}
	return strings.Contains(strings.ToLower(strings.TrimSpace(role)), "preview")
}

func sanitizeStringSlice(in []string) []string {
	if len(in) == 0 {
		return nil
	}
	seen := make(map[string]struct{}, len(in))
	out := make([]string, 0, len(in))
	for _, raw := range in {
		s := SanitizeHostPaths(strings.TrimSpace(raw))
		if s == "" {
			continue
		}
		if _, dup := seen[s]; dup {
			continue
		}
		seen[s] = struct{}{}
		out = append(out, s)
	}
	return out
}

func appendUniqueString(slice []string, item string) []string {
	for _, existing := range slice {
		if existing == item {
			return slice
		}
	}
	return append(slice, item)
}

func nullIfEmpty(s string) sql.NullString {
	if strings.TrimSpace(s) == "" {
		return sql.NullString{}
	}
	return sql.NullString{String: s, Valid: true}
}

func parseTimestamp(raw string) time.Time {
	if raw == "" {
		return time.Time{}
	}
	if t, err := time.Parse(time.RFC3339Nano, raw); err == nil {
		return t.UTC()
	}
	if t, err := time.Parse(time.RFC3339, raw); err == nil {
		return t.UTC()
	}
	return time.Time{}
}
