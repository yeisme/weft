package httpapi

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"fmt"
	"math/big"
	"net/http"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/pkg/apitypes"
)

const (
	companionTokenPrefix        = "wft_cmp_"
	companionChallengeTTL       = 120 * time.Second
	companionClaimGraceWindow   = 60 * time.Second
	companionExpiredRetention   = 60 * time.Second
	maxPendingPairingChallenges = 32
)

type pairingChallenge struct {
	ChallengeID   string
	Code          string
	Name          string
	Kind          domain.CompanionClientKind
	AllowedOrigin string
	Scopes        []domain.CompanionScope
	Status        string // "pending" | "approving" | "approved" | "denied" | "claimed"
	CreatedAt     time.Time
	ExpiresAt     time.Time
	IssuedToken   string // held ONLY in memory until claimed once via GET, then wiped immediately
	Client        *domain.CompanionClient
}

type companionPairingManager struct {
	mu         sync.Mutex
	challenges map[string]*pairingChallenge
	now        func() time.Time
}

func newCompanionPairingManager() *companionPairingManager {
	return &companionPairingManager{
		challenges: make(map[string]*pairingChallenge),
		now:        func() time.Time { return time.Now().UTC() },
	}
}

func generateCompanionChallengeID() (string, error) {
	var raw [16]byte
	if _, err := rand.Read(raw[:]); err != nil {
		return "", err
	}
	return "pair_" + hex.EncodeToString(raw[:]), nil
}

func generateCompanionPairCode() (string, error) {
	n, err := rand.Int(rand.Reader, big.NewInt(1_000_000))
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("%06d", n.Int64()), nil
}

func generateCompanionToken() (string, error) {
	var raw [32]byte
	if _, err := rand.Read(raw[:]); err != nil {
		return "", err
	}
	return companionTokenPrefix + hex.EncodeToString(raw[:]), nil
}

func parseCompanionScopes(raw []string) ([]domain.CompanionScope, error) {
	if len(raw) == 0 {
		return []domain.CompanionScope{domain.ScopeCapture, domain.ScopeRead}, nil
	}
	seen := make(map[domain.CompanionScope]struct{}, len(raw))
	out := make([]domain.CompanionScope, 0, len(raw))
	for _, s := range raw {
		sc := domain.CompanionScope(strings.ToLower(strings.TrimSpace(s)))
		if !sc.Valid() {
			return nil, domain.NewError(domain.ErrInvalidArgument, fmt.Sprintf("invalid companion scope %q", s))
		}
		if _, dup := seen[sc]; dup {
			continue
		}
		seen[sc] = struct{}{}
		out = append(out, sc)
	}
	if len(out) == 0 {
		return []domain.CompanionScope{domain.ScopeCapture, domain.ScopeRead}, nil
	}
	return out, nil
}

func (m *companionPairingManager) pruneLocked(now time.Time) {
	for id, ch := range m.challenges {
		if ch.Status == "approving" {
			continue
		}
		if now.After(ch.ExpiresAt) {
			ch.IssuedToken = ""
			if now.After(ch.ExpiresAt.Add(companionExpiredRetention)) {
				delete(m.challenges, id)
			}
		}
	}
}

// Called before inserting a challenge, with m.mu held. In-flight clients and
// unclaimed approvals must remain reachable until the extension can poll them.
func (m *companionPairingManager) makeRoomLocked() bool {
	if len(m.challenges) < maxPendingPairingChallenges {
		return true
	}
	var oldest *pairingChallenge
	for _, ch := range m.challenges {
		if ch.Status == "approving" || ch.IssuedToken != "" {
			continue
		}
		if oldest == nil || ch.CreatedAt.Before(oldest.CreatedAt) {
			oldest = ch
		}
	}
	if oldest == nil {
		return false
	}
	delete(m.challenges, oldest.ChallengeID)
	return true
}

func challengeToDTO(ch *pairingChallenge, now time.Time, includeToken string) apitypes.PairingChallengeDTO {
	scopes := make([]string, len(ch.Scopes))
	for i, s := range ch.Scopes {
		scopes[i] = string(s)
	}
	status := ch.Status
	if (status == "pending" || status == "approved") && !now.Before(ch.ExpiresAt) {
		status = "expired"
	}
	dto := apitypes.PairingChallengeDTO{
		ChallengeID:   ch.ChallengeID,
		Code:          ch.Code,
		Name:          SanitizeString(ch.Name),
		Kind:          string(ch.Kind),
		AllowedOrigin: ch.AllowedOrigin,
		Scopes:        scopes,
		Status:        status,
		Approved:      status == "approved" || status == "claimed",
		Denied:        status == "denied",
		ExpiresAt:     ch.ExpiresAt,
		CreatedAt:     ch.CreatedAt,
		Token:         includeToken,
	}
	if ch.Client != nil {
		cdto := toCompanionClientDTO(*ch.Client)
		dto.Client = &cdto
		dto.ClientID = cdto.ID
	}
	return dto
}

func (s *Server) requirePrimaryAuth(w http.ResponseWriter, r *http.Request) bool {
	if !s.requireAuth {
		return true
	}
	if s.auth == nil || !s.auth.AuthenticatePrimaryRequest(r) {
		writeErrorCode(w, domain.ErrForbiddenOrigin, "primary studio authentication required", nil)
		return false
	}
	return true
}

func (s *Server) handleCompanionPairStart(w http.ResponseWriter, r *http.Request) {
	if !s.requireWritable(w) {
		return
	}
	if s.companionPairing == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "companion pairing unavailable", nil)
		return
	}
	var req apitypes.CreatePairingChallengeRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	name := strings.TrimSpace(req.Name)
	if name == "" || utf8.RuneCountInString(name) > 128 || strings.ContainsAny(name, "\r\n\x00") {
		writeErrorCode(w, domain.ErrInvalidArgument, "companion client name is required", nil)
		return
	}
	kind := domain.CompanionClientKind(strings.ToLower(strings.TrimSpace(req.Kind)))
	if kind == "" {
		kind = domain.CompanionCustom
	}
	if !kind.Valid() {
		writeErrorCode(w, domain.ErrInvalidArgument, "invalid companion client kind", nil)
		return
	}
	scopes, err := parseCompanionScopes(req.Scopes)
	if err != nil {
		WriteError(w, err)
		return
	}

	// Bind AllowedOrigin strictly from the verified HTTP Origin header (never trust body).
	allowedOrigin := ""
	if rawOrigin := strings.TrimSpace(r.Header.Get("Origin")); rawOrigin != "" {
		if norm, ok := normalizeOrigin(rawOrigin); ok && isExtensionOrigin(norm) {
			allowedOrigin = norm
		}
	}

	challengeID, err := generateCompanionChallengeID()
	if err != nil {
		WriteError(w, domain.WrapError(domain.ErrInternal, "generate pairing challenge id", err))
		return
	}
	code, err := generateCompanionPairCode()
	if err != nil {
		WriteError(w, domain.WrapError(domain.ErrInternal, "generate pairing code", err))
		return
	}

	m := s.companionPairing
	m.mu.Lock()
	now := m.now()
	m.pruneLocked(now)
	if !m.makeRoomLocked() {
		m.mu.Unlock()
		writeErrorCode(w, domain.ErrRepoBusy, "pairing approvals are busy, please retry", nil)
		return
	}
	ch := &pairingChallenge{
		ChallengeID:   challengeID,
		Code:          code,
		Name:          name,
		Kind:          kind,
		AllowedOrigin: allowedOrigin,
		Scopes:        scopes,
		Status:        "pending",
		CreatedAt:     now,
		ExpiresAt:     now.Add(companionChallengeTTL),
	}
	m.challenges[challengeID] = ch
	dto := challengeToDTO(ch, now, "")
	m.mu.Unlock()

	s.publishEvent(r.Context(), domain.EventCompanionPairRequested, dto)
	w.Header().Set("Cache-Control", "no-store")
	WriteJSON(w, http.StatusCreated, dto)
}

func (s *Server) handleCompanionPairAction(w http.ResponseWriter, r *http.Request) {
	if !s.requireWritable(w) {
		return
	}
	if !s.requirePrimaryAuth(w, r) {
		return
	}
	challengeID, action, hasColon := strings.Cut(strings.TrimSpace(r.PathValue("challenge_id")), ":")
	if !hasColon || challengeID == "" || (action != "approve" && action != "deny") {
		writeErrorCode(w, domain.ErrNotFound, "unknown companion pairing action", nil)
		return
	}
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	if s.companionPairing == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "companion pairing unavailable", nil)
		return
	}

	var req apitypes.ApprovePairingRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	isDeny := action == "deny" || req.Deny || (req.Approved != nil && !*req.Approved)

	m := s.companionPairing
	decision, err := m.reservePairing(challengeID, req, isDeny)
	if err != nil {
		WriteError(w, err)
		return
	}
	if isDeny {
		s.publishEvent(r.Context(), domain.EventCompanionClientsUpdated, map[string]any{
			"op":           "denied",
			"challenge_id": challengeID,
		})
		w.Header().Set("Cache-Control", "no-store")
		WriteJSON(w, http.StatusOK, decision.denied)
		return
	}

	rawToken, err := generateCompanionToken()
	if err != nil {
		m.restorePending(challengeID)
		WriteError(w, domain.WrapError(domain.ErrInternal, "generate companion token", err))
		return
	}

	created, err := st.CreateCompanionClient(r.Context(), decision.client, rawToken)
	if err != nil {
		m.restorePending(challengeID)
		WriteError(w, err)
		return
	}

	dto := m.completePairing(decision.challenge, created, rawToken)
	s.publishEvent(r.Context(), domain.EventCompanionClientsUpdated, map[string]any{
		"op":           "paired",
		"challenge_id": challengeID,
		"client_id":    created.ID,
	})
	w.Header().Set("Cache-Control", "no-store")
	WriteJSON(w, http.StatusOK, dto)
}

// The challenge pointer is only accessed under the manager lock. The HTTP
// handler can persist the client snapshot without blocking other challenges.
type pairingDecision struct {
	challenge *pairingChallenge
	client    domain.CompanionClient
	denied    apitypes.PairingChallengeDTO
}

func (m *companionPairingManager) reservePairing(challengeID string, req apitypes.ApprovePairingRequest, isDeny bool) (pairingDecision, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	now := m.now()
	m.pruneLocked(now)
	ch, exists := m.challenges[challengeID]
	if !exists {
		return pairingDecision{}, domain.NewError(domain.ErrNotFound, "pairing challenge not found")
	}
	if !now.Before(ch.ExpiresAt) {
		ch.IssuedToken = ""
		return pairingDecision{}, domain.NewError(domain.ErrInvalidArgument, "pairing challenge has expired")
	}
	if ch.Status != "pending" {
		return pairingDecision{}, domain.NewError(domain.ErrRevisionConflict, "pairing challenge is already resolved")
	}

	if isDeny {
		ch.Status = "denied"
		ch.IssuedToken = ""
		return pairingDecision{denied: challengeToDTO(ch, now, "")}, nil
	}
	if code := strings.TrimSpace(req.Code); code != "" {
		if subtle.ConstantTimeCompare([]byte(code), []byte(ch.Code)) != 1 {
			return pairingDecision{}, domain.NewError(domain.ErrInvalidArgument, "invalid pairing verification code")
		}
	}

	clientName := ch.Name
	if n := strings.TrimSpace(req.Name); n != "" {
		if utf8.RuneCountInString(n) > 128 || strings.ContainsAny(n, "\r\n\x00") {
			return pairingDecision{}, domain.NewError(domain.ErrInvalidArgument, "invalid companion client name")
		}
		clientName = n
	}
	clientScopes := ch.Scopes
	if len(req.Scopes) > 0 {
		parsed, err := parseCompanionScopes(req.Scopes)
		if err != nil {
			return pairingDecision{}, err
		}
		clientScopes = parsed
	}
	ch.Status = "approving"
	return pairingDecision{challenge: ch, client: domain.CompanionClient{
		Name: clientName, Kind: ch.Kind, AllowedOrigin: ch.AllowedOrigin, Scopes: clientScopes,
	}}, nil
}

func (m *companionPairingManager) restorePending(challengeID string) {
	m.mu.Lock()
	if cur, ok := m.challenges[challengeID]; ok && cur.Status == "approving" {
		cur.Status = "pending"
	}
	m.mu.Unlock()
}

func (m *companionPairingManager) completePairing(ch *pairingChallenge, created domain.CompanionClient, rawToken string) apitypes.PairingChallengeDTO {
	m.mu.Lock()
	defer m.mu.Unlock()
	now := m.now()
	ch.Name = created.Name
	ch.Scopes = created.Scopes
	ch.Client = &created
	ch.IssuedToken = rawToken
	ch.Status = "approved"
	if grace := now.Add(companionClaimGraceWindow); grace.After(ch.ExpiresAt) {
		ch.ExpiresAt = grace
	}
	return challengeToDTO(ch, now, "")
}

func (s *Server) handleCompanionPairPoll(w http.ResponseWriter, r *http.Request) {
	if s.companionPairing == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "companion pairing unavailable", nil)
		return
	}
	challengeID := strings.TrimSpace(r.PathValue("challenge_id"))
	if challengeID == "" {
		writeErrorCode(w, domain.ErrInvalidArgument, "challenge_id is required", nil)
		return
	}

	rawOrigin := strings.TrimSpace(r.Header.Get("Origin"))
	normOrigin := ""
	if rawOrigin != "" {
		if n, ok := normalizeOrigin(rawOrigin); ok {
			normOrigin = n
		}
	}

	m := s.companionPairing
	m.mu.Lock()
	now := m.now()
	m.pruneLocked(now)
	ch, exists := m.challenges[challengeID]
	if !exists {
		m.mu.Unlock()
		writeErrorCode(w, domain.ErrNotFound, "pairing challenge not found", nil)
		return
	}

	// Enforce origin binding when the challenge was started by a browser extension.
	if ch.AllowedOrigin != "" {
		if normOrigin != "" && !strings.EqualFold(normOrigin, ch.AllowedOrigin) {
			m.mu.Unlock()
			writeErrorCode(w, domain.ErrForbiddenOrigin, "pairing challenge belongs to a different origin", nil)
			return
		}
		// If a non-extension loopback caller polls without an Origin header (e.g. Studio
		// inspecting a deep-linked challenge), never let it claim the extension's token.
		if normOrigin == "" && ch.Status == "approved" {
			if s.requireAuth && (s.auth == nil || !s.auth.AuthenticatePrimaryRequest(r)) {
				m.mu.Unlock()
				writeErrorCode(w, domain.ErrForbiddenOrigin, "matching extension origin required to claim token", nil)
				return
			}
			dto := challengeToDTO(ch, now, "")
			m.mu.Unlock()
			w.Header().Set("Cache-Control", "no-store")
			WriteJSON(w, http.StatusOK, dto)
			return
		}
	}

	if !now.Before(ch.ExpiresAt) {
		ch.IssuedToken = ""
		dto := challengeToDTO(ch, now, "")
		m.mu.Unlock()
		w.Header().Set("Cache-Control", "no-store")
		WriteJSON(w, http.StatusOK, dto)
		return
	}

	var claimedToken string
	if ch.Status == "approved" && ch.IssuedToken != "" {
		claimedToken = ch.IssuedToken
		ch.IssuedToken = ""
		dto := challengeToDTO(ch, now, claimedToken)
		ch.Status = "claimed"
		m.mu.Unlock()
		w.Header().Set("Cache-Control", "no-store")
		WriteJSON(w, http.StatusOK, dto)
		return
	}

	dto := challengeToDTO(ch, now, "")
	m.mu.Unlock()
	w.Header().Set("Cache-Control", "no-store")
	WriteJSON(w, http.StatusOK, dto)
}

func (s *Server) handleListCompanionClients(w http.ResponseWriter, r *http.Request) {
	if !s.requirePrimaryAuth(w, r) {
		return
	}
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	includeRevoked := strings.EqualFold(strings.TrimSpace(r.URL.Query().Get("include_revoked")), "true")
	clients, err := st.ListCompanionClients(r.Context(), includeRevoked)
	if err != nil {
		WriteError(w, err)
		return
	}
	items := make([]apitypes.CompanionClientDTO, len(clients))
	for i, c := range clients {
		items[i] = toCompanionClientDTO(c)
	}
	w.Header().Set("Cache-Control", "no-store")
	WriteJSON(w, http.StatusOK, apitypes.ListCompanionClientsResponse{Items: items})
}

func (s *Server) handleRevokeCompanionClient(w http.ResponseWriter, r *http.Request) {
	if !s.requireWritable(w) {
		return
	}
	if !s.requirePrimaryAuth(w, r) {
		return
	}
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	id := strings.TrimSpace(r.PathValue("id"))
	if err := st.RevokeCompanionClient(r.Context(), id); err != nil {
		WriteError(w, err)
		return
	}
	s.publishEvent(r.Context(), domain.EventCompanionClientsUpdated, map[string]any{
		"op": "revoked",
		"id": id,
	})
	WriteJSON(w, http.StatusOK, map[string]any{"revoked": true, "id": id})
}
