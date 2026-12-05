package evidence

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/store"
)

func openTestVaultWithAsset(t *testing.T, slot domain.AssetSlot) (*store.Store, domain.Asset) {
	t.Helper()
	ctx := context.Background()
	dbPath := filepath.Join(t.TempDir(), "weft.db")
	st, err := store.Open(ctx, dbPath)
	if err != nil {
		t.Fatalf("open vault store: %v", err)
	}
	t.Cleanup(func() { _ = st.Close() })

	sum := sha256.Sum256([]byte("test-render-output-" + string(slot)))
	shaHex := hex.EncodeToString(sum[:])

	asset, err := st.CreateAsset(ctx, domain.Asset{
		Kind:        domain.AssetKindRender,
		Slot:        slot,
		Title:       "Render Output",
		Rights:      domain.RightsInternal,
		Sensitivity: domain.SensitivityNormal,
	}, domain.BlobMeta{
		SHA256: shaHex,
		Size:   1024,
		MIME:   "image/png",
		Width:  512,
		Height: 512,
	})
	if err != nil {
		t.Fatalf("create test asset: %v", err)
	}
	return st, asset
}

func makeDigest(seed string) string {
	sum := sha256.Sum256([]byte(seed))
	return "sha256:" + hex.EncodeToString(sum[:])
}

func TestEvidenceImmutable(t *testing.T) {
	// 1. Go API reflection guard: *Store MUST NOT expose Update or Delete methods.
	storeType := reflect.TypeOf(&Store{})
	for i := 0; i < storeType.NumMethod(); i++ {
		name := storeType.Method(i).Name
		lower := strings.ToLower(name)
		if strings.Contains(lower, "update") || strings.Contains(lower, "delete") || strings.Contains(lower, "remove") || strings.Contains(lower, "mutate") {
			t.Fatalf("evidence.Store must be append-only; found forbidden method %s", name)
		}
	}

	ctx := context.Background()
	st, asset := openTestVaultWithAsset(t, domain.SlotHeadCore)
	evStore, err := NewStore(st)
	if err != nil {
		t.Fatalf("NewStore: %v", err)
	}

	tplDigest := makeDigest("template-v1")
	recorded, err := evStore.Record(ctx, RecordInput{
		OutputAssetID:      asset.ID,
		SolutionRef:        "promptrepo://official/image/eikona-human-realtexture@1.0.0-beta.1",
		Role:               "main",
		Locale:             "en",
		TemplateDigest:     tplDigest,
		ContractDigest:     makeDigest("contract-v1"),
		Variables:          map[string]any{"subject": "portrait", "lighting": "rembrandt"},
		Provider:           "eikona",
		Model:              "flux-pro",
		Seed:               "42",
		RunID:              "run_001",
		ResultID:           "res_001",
		RegistrySessionRef: "template-registry://session/sess_abc123/state",
		Canonical:          true,
		QAStatus:           domain.QAApproved,
		FailureTags:        []string{"plastic_skin_sheen"},
	})
	if err != nil {
		t.Fatalf("Record: %v", err)
	}
	if !strings.HasPrefix(recorded.ID, "evd_") {
		t.Fatalf("expected evd_ prefix, got %q", recorded.ID)
	}
	if !recorded.Canonical {
		t.Fatalf("expected canonical=true for non-preview role and slot")
	}
	if recorded.RegistrySessionRef != "template-registry://session/sess_abc123/state" {
		t.Fatalf("unexpected registry_session_ref: %q", recorded.RegistrySessionRef)
	}

	// 2. Direct SQL updates to immutable lineage columns MUST trigger EVIDENCE_IMMUTABLE.
	for _, stmt := range []struct {
		name string
		sql  string
		arg  string
	}{
		{"template_digest", `UPDATE render_evidence SET template_digest = ? WHERE id = ?`, makeDigest("tampered")},
		{"variables_digest", `UPDATE render_evidence SET variables_digest = ? WHERE id = ?`, makeDigest("tampered-vars")},
		{"output_asset_id", `UPDATE render_evidence SET output_asset_id = ? WHERE id = ?`, "ast_TAMPERED"},
	} {
		_, updateErr := st.DB().ExecContext(ctx, stmt.sql, stmt.arg, recorded.ID)
		if updateErr == nil {
			t.Fatalf("expected SQLite trigger to abort UPDATE on %s", stmt.name)
		}
		if !strings.Contains(updateErr.Error(), "EVIDENCE_IMMUTABLE") {
			t.Fatalf("expected EVIDENCE_IMMUTABLE trigger error for %s, got: %v", stmt.name, updateErr)
		}
	}

	// 3. Re-reading confirms record is completely untouched.
	loaded, err := evStore.GetEvidence(ctx, recorded.ID)
	if err != nil {
		t.Fatalf("GetEvidence: %v", err)
	}
	if loaded.TemplateDigest != tplDigest || loaded.VariablesDigest != recorded.VariablesDigest {
		t.Fatalf("loaded record mutated unexpectedly: %+v", loaded)
	}

	// 4. Child evidence lineage via parent_evidence_id works cleanly.
	child, err := evStore.Record(ctx, RecordInput{
		OutputAssetID:    asset.ID,
		SolutionRef:      recorded.SolutionRef,
		Role:             "main",
		Locale:           "en",
		TemplateDigest:   tplDigest,
		Variables:        map[string]any{"subject": "portrait", "pass": 2},
		ParentEvidenceID: recorded.ID,
		Canonical:        true,
	})
	if err != nil {
		t.Fatalf("Record child evidence: %v", err)
	}
	if child.ParentEvidenceID != recorded.ID {
		t.Fatalf("expected parent_evidence_id %q, got %q", recorded.ID, child.ParentEvidenceID)
	}
}

func TestStaleDigestFlagged(t *testing.T) {
	ctx := context.Background()
	st, asset := openTestVaultWithAsset(t, domain.SlotHeadCore)

	currentDigest := makeDigest("template-v2-current")
	staleDigest := makeDigest("template-v1-stale")

	evStore, err := NewStore(st, Options{
		DigestResolver: DigestResolverFunc(func(ctx context.Context, solutionRef, role, locale string) (string, error) {
			return currentDigest, nil
		}),
	})
	if err != nil {
		t.Fatalf("NewStore: %v", err)
	}

	baseInput := RecordInput{
		OutputAssetID:  asset.ID,
		SolutionRef:    "promptrepo://official/image/eikona-human-realtexture@1.0.0-beta.1",
		Role:           "main",
		Locale:         "en",
		TemplateDigest: staleDigest,
		Variables:      map[string]any{"subject": "portrait"},
		Canonical:      true,
	}

	// Without Force=true: MUST fail with 409 STALE_TEMPLATE_DIGEST.
	_, err = evStore.Record(ctx, baseInput)
	if err == nil {
		t.Fatal("expected STALE_TEMPLATE_DIGEST error when digest mismatches and Force=false")
	}
	apiErr, ok := domain.AsAPIError(err)
	if !ok {
		t.Fatalf("expected *domain.APIError, got %T: %v", err, err)
	}
	if apiErr.Code != domain.ErrStaleTemplateDigest {
		t.Fatalf("expected code %s, got %s", domain.ErrStaleTemplateDigest, apiErr.Code)
	}
	if apiErr.HTTPStatus() != http.StatusConflict {
		t.Fatalf("expected HTTP 409, got %d", apiErr.HTTPStatus())
	}

	// With Force=true: succeeds and records stale marker flag + tag!
	baseInput.Force = true
	forced, err := evStore.Record(ctx, baseInput)
	if err != nil {
		t.Fatalf("Record with Force=true failed: %v", err)
	}
	if !forced.StaleDigest {
		t.Fatalf("expected StaleDigest=true when forced, got false")
	}
	hasTag := false
	for _, tag := range forced.FailureTags {
		if tag == StaleDigestTag {
			hasTag = true
			break
		}
	}
	if !hasTag {
		t.Fatalf("expected %q in failure_tags, got %v", StaleDigestTag, forced.FailureTags)
	}

	// Round-trip via GetEvidence preserves StaleDigest=true.
	reloaded, err := evStore.GetEvidence(ctx, forced.ID)
	if err != nil {
		t.Fatalf("GetEvidence: %v", err)
	}
	if !reloaded.StaleDigest {
		t.Fatalf("expected reloaded StaleDigest=true")
	}
}

func TestVariablesRedacted(t *testing.T) {
	ctx := context.Background()
	st, asset := openTestVaultWithAsset(t, domain.SlotHeadCore)
	evStore, err := NewStore(st)
	if err != nil {
		t.Fatalf("NewStore: %v", err)
	}

	secretPEM := "-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIB\n-----END PRIVATE KEY-----"
	ev, err := evStore.Record(ctx, RecordInput{
		OutputAssetID:  asset.ID,
		SolutionRef:    "promptrepo://official/image/eikona-human-realtexture@1.0.0-beta.1",
		Role:           "main",
		Locale:         "en",
		TemplateDigest: makeDigest("tpl-redact"),
		SensitiveKeys:  []string{"custom_private_note"},
		Variables: map[string]any{
			"subject":             "editorial studio portrait",
			"api_key":             "sk-proj-supersecretkey999",
			"authorization":       "Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig",
			"bearer":              "my-bearer-val",
			"secret":              "top-secret-value",
			"token":               "tok_live_123456",
			"password":            "CorrectHorseBatteryStaple",
			"credential":          "cred-blob-999",
			"custom_private_note": "personal-client-name",
			"inline_note":         "used key sk-inline123456 at /Users/alice/secret/shot.png",
			"key_material":        secretPEM,
			"provider_payload": map[string]any{
				"raw_http_body": "must-never-be-persisted",
				"api_key":       "sk-nested-9999",
			},
			"nested": map[string]any{
				"client_secret": "nested-secret-xyz",
				"safe_field":    "45mm lens",
			},
		},
	})
	if err != nil {
		t.Fatalf("Record: %v", err)
	}

	rawJSON := string(ev.VariablesRedactedJSON)
	forbiddenSubstrings := []string{
		"sk-proj-supersecretkey999",
		"eyJhbGciOiJIUzI1NiJ9",
		"my-bearer-val",
		"top-secret-value",
		"tok_live_123456",
		"CorrectHorseBatteryStaple",
		"cred-blob-999",
		"personal-client-name",
		"sk-inline123456",
		"BEGIN PRIVATE KEY",
		"MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIB",
		"provider_payload",
		"must-never-be-persisted",
		"nested-secret-xyz",
		"/Users/alice",
	}
	for _, bad := range forbiddenSubstrings {
		if strings.Contains(rawJSON, bad) {
			t.Errorf("variables_redacted_json leaked forbidden substring %q: %s", bad, rawJSON)
		}
	}

	var decoded map[string]any
	if err := json.Unmarshal(ev.VariablesRedactedJSON, &decoded); err != nil {
		t.Fatalf("unmarshal variables_redacted_json: %v", err)
	}
	if decoded["subject"] != "editorial studio portrait" {
		t.Errorf("safe variable was altered: %v", decoded["subject"])
	}
	for _, k := range []string{"api_key", "authorization", "bearer", "secret", "token", "password", "credential", "custom_private_note", "key_material"} {
		if decoded[k] != RedactedPlaceholder {
			t.Errorf("expected key %q to be %q, got %v", k, RedactedPlaceholder, decoded[k])
		}
	}
	if _, exists := decoded["provider_payload"]; exists {
		t.Errorf("provider_payload key must be stripped completely")
	}

	// Verify variables_digest is valid sha256:<64hex> and changes when sensitive values differ.
	if !strings.HasPrefix(ev.VariablesDigest, "sha256:") || len(ev.VariablesDigest) != len("sha256:")+64 {
		t.Fatalf("invalid variables_digest format: %q", ev.VariablesDigest)
	}
	ev2, err := evStore.Record(ctx, RecordInput{
		OutputAssetID:  asset.ID,
		SolutionRef:    "promptrepo://official/image/eikona-human-realtexture@1.0.0-beta.1",
		Role:           "main",
		Locale:         "en",
		TemplateDigest: makeDigest("tpl-redact"),
		Variables: map[string]any{
			"subject": "editorial studio portrait",
			"api_key": "sk-proj-DIFFERENT-SECRET",
		},
	})
	if err != nil {
		t.Fatalf("Record second evidence: %v", err)
	}
	if ev2.VariablesDigest == ev.VariablesDigest {
		t.Fatalf("expected distinct variables_digest for distinct inputs")
	}

	// Metadata fields containing raw secrets MUST be rejected outright.
	_, err = evStore.Record(ctx, RecordInput{
		OutputAssetID:  asset.ID,
		SolutionRef:    "promptrepo://official/image/eikona-human-realtexture@1.0.0-beta.1",
		Role:           "main",
		Locale:         "en",
		TemplateDigest: makeDigest("tpl-redact"),
		Provider:       "Bearer sk-secret-token-1234",
	})
	if err == nil {
		t.Fatal("expected rejection when metadata field contains credentials")
	}
}

func TestPreviewEnforcesCanonicalFalseAndListFilters(t *testing.T) {
	ctx := context.Background()
	st, previewAsset := openTestVaultWithAsset(t, domain.SlotPreview)
	evStore, err := NewStore(st)
	if err != nil {
		t.Fatalf("NewStore: %v", err)
	}

	// 1. Asset with slot == "preview" forces canonical=false even if caller passes Canonical=true.
	ev1, err := evStore.Record(ctx, RecordInput{
		OutputAssetID:  previewAsset.ID,
		SolutionRef:    "promptrepo://official/image/demo@1.0.0-beta.1",
		Role:           "main",
		Locale:         "en",
		TemplateDigest: makeDigest("tpl-p1"),
		Canonical:      true,
	})
	if err != nil {
		t.Fatalf("Record preview slot: %v", err)
	}
	if ev1.Canonical {
		t.Fatalf("expected canonical=false when output asset slot is preview")
	}

	// 2. Role containing "preview" forces canonical=false even on non-preview slot asset.
	sum := sha256.Sum256([]byte("non-preview-slot-asset"))
	normalAsset, err := st.CreateAsset(ctx, domain.Asset{
		Kind:        domain.AssetKindRender,
		Slot:        domain.SlotHeadCore,
		Title:       "Head Core",
		Rights:      domain.RightsInternal,
		Sensitivity: domain.SensitivityNormal,
	}, domain.BlobMeta{
		SHA256: hex.EncodeToString(sum[:]),
		Size:   512,
		MIME:   "image/png",
	})
	if err != nil {
		t.Fatalf("CreateAsset: %v", err)
	}

	ev2, err := evStore.RecordEvidence(ctx, domain.RenderEvidence{
		OutputAssetID:         normalAsset.ID,
		SolutionRef:           "promptrepo://official/image/demo@1.0.0-beta.1",
		Role:                  "preview-draft",
		Locale:                "en",
		TemplateDigest:        makeDigest("tpl-p2"),
		VariablesRedactedJSON: json.RawMessage(`{"subject":"head"}`),
		Canonical:             true,
	}, false)
	if err != nil {
		t.Fatalf("RecordEvidence preview role: %v", err)
	}
	if ev2.Canonical {
		t.Fatalf("expected canonical=false when role contains preview")
	}

	// 3. ListEvidence filter by canonical=false returns both.
	f := false
	list, err := evStore.ListEvidence(ctx, kernel.ListEvidenceQuery{
		SolutionRef: "promptrepo://official/image/demo@1.0.0-beta.1",
		Canonical:   &f,
	})
	if err != nil {
		t.Fatalf("ListEvidence: %v", err)
	}
	if len(list) != 2 {
		t.Fatalf("expected 2 non-canonical evidence records, got %d", len(list))
	}
}
