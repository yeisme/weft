package httpapi

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/prototype"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

// prototypePreviewCSP enforces an opaque origin without granting same-origin access, blocks all
// outbound/API network connections (connect-src 'none'), and allows inline scripts/styles
// strictly inside the sandboxed preview document without ever relaxing Studio's DefaultCSP.
const prototypePreviewCSP = "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src http://127.0.0.1:* data: blob:; font-src data:; media-src http://127.0.0.1:* blob:; connect-src 'none'; form-action 'none'; base-uri 'none'"

const prototypePreviewCapTTL = 30 * time.Minute

func (s *Server) registerPrototypeRoutes() {
	m := s.mux
	// Design Systems (DESIGN.md + tokens.css)
	m.HandleFunc("GET /api/v1/design-systems", s.handleListDesignSystems)
	m.HandleFunc("POST /api/v1/design-systems", s.handleCreateDesignSystem)
	m.HandleFunc("POST /api/v1/design-systems:extract", s.handleExtractDesignSystem)
	m.HandleFunc("GET /api/v1/design-systems/{id}", s.handleGetDesignSystem)
	m.HandleFunc("PATCH /api/v1/design-systems/{id}", s.handlePatchDesignSystem)
	m.HandleFunc("DELETE /api/v1/design-systems/{id}", s.handleDeleteDesignSystem)

	// Prototypes & Screens
	m.HandleFunc("GET /api/v1/prototypes", s.handleListPrototypes)
	m.HandleFunc("POST /api/v1/prototypes", s.handleCreatePrototype)
	m.HandleFunc("GET /api/v1/prototype-preview/{cap}", s.handlePrototypePreview)
	m.HandleFunc("GET /api/v1/prototypes/{id}", s.handleGetPrototype)
	m.HandleFunc("PATCH /api/v1/prototypes/{id}", s.handlePatchPrototype)
	m.HandleFunc("DELETE /api/v1/prototypes/{id}", s.handleDeletePrototype)
	m.HandleFunc("POST /api/v1/prototypes/{id}", s.handlePrototypeAction)

	// Screens, Revisions & Annotations
	m.HandleFunc("POST /api/v1/prototypes/{id}/screens", s.handleCreatePrototypeScreen)
	m.HandleFunc("PATCH /api/v1/prototypes/{id}/screens/{sid}", s.handlePatchPrototypeScreen)
	m.HandleFunc("DELETE /api/v1/prototypes/{id}/screens/{sid}", s.handleDeletePrototypeScreen)
	m.HandleFunc("POST /api/v1/prototypes/{id}/screens/{sid}", s.handlePrototypeScreenAction)
	m.HandleFunc("GET /api/v1/prototypes/{id}/screens/{sid}/observation", s.handleGetScreenObservation)
	m.HandleFunc("GET /api/v1/prototypes/{id}/screens/{sid}/diff", s.handleGetScreenRevisionDiff)
	m.HandleFunc("GET /api/v1/prototypes/{id}/screens/{sid}/revisions", s.handleListPrototypeRevisions)
	m.HandleFunc("GET /api/v1/prototypes/{id}/annotations", s.handleListPrototypeAnnotations)
	m.HandleFunc("POST /api/v1/prototypes/{id}/annotations", s.handleCreatePrototypeAnnotation)
	m.HandleFunc("PATCH /api/v1/prototypes/{id}/annotations/{aid}", s.handlePatchPrototypeAnnotation)
	m.HandleFunc("DELETE /api/v1/prototypes/{id}/annotations/{aid}", s.handleDeletePrototypeAnnotation)
}

func (s *Server) ensureProtoSvc(w http.ResponseWriter) (*prototype.Service, bool) {
	if s.protoSvc == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "prototype service unavailable", nil)
		return nil, false
	}
	return s.protoSvc, true
}

func (s *Server) issuePreviewCap(protoID, screenID string) (string, string, time.Time, error) {
	var nonceRaw [16]byte
	if _, err := rand.Read(nonceRaw[:]); err != nil {
		return "", "", time.Time{}, err
	}
	bridgeNonce := hex.EncodeToString(nonceRaw[:])
	exp := time.Now().UTC().Add(prototypePreviewCapTTL).Truncate(time.Second)
	payload := fmt.Sprintf("%s|%s|%s|%d", protoID, screenID, bridgeNonce, exp.Unix())
	payloadB64 := base64.RawURLEncoding.EncodeToString([]byte(payload))
	mac := hmac.New(sha256.New, s.previewSecret)
	_, _ = mac.Write([]byte(payloadB64))
	sigB64 := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
	return payloadB64 + "." + sigB64, bridgeNonce, exp, nil
}

func (s *Server) verifyPreviewCap(capToken string) (protoID, screenID, bridgeNonce string, err error) {
	payloadB64, sigB64, ok := strings.Cut(strings.TrimSpace(capToken), ".")
	if !ok || payloadB64 == "" || sigB64 == "" {
		return "", "", "", domain.NewError(domain.ErrForbiddenOrigin, "invalid preview capability token")
	}
	gotSig, err := base64.RawURLEncoding.DecodeString(sigB64)
	if err != nil {
		return "", "", "", domain.NewError(domain.ErrForbiddenOrigin, "invalid preview capability signature")
	}
	mac := hmac.New(sha256.New, s.previewSecret)
	_, _ = mac.Write([]byte(payloadB64))
	if !hmac.Equal(gotSig, mac.Sum(nil)) {
		return "", "", "", domain.NewError(domain.ErrForbiddenOrigin, "preview capability signature mismatch")
	}
	raw, err := base64.RawURLEncoding.DecodeString(payloadB64)
	if err != nil {
		return "", "", "", domain.NewError(domain.ErrForbiddenOrigin, "malformed preview capability")
	}
	parts := strings.Split(string(raw), "|")
	if len(parts) != 4 || parts[0] == "" || parts[1] == "" || parts[2] == "" {
		return "", "", "", domain.NewError(domain.ErrForbiddenOrigin, "malformed preview capability payload")
	}
	expUnix, err := strconv.ParseInt(parts[3], 10, 64)
	if err != nil || time.Now().UTC().After(time.Unix(expUnix, 0).UTC()) {
		return "", "", "", domain.NewError(domain.ErrForbiddenOrigin, "preview capability expired")
	}
	return parts[0], parts[1], parts[2], nil
}

func (s *Server) handlePrototypePreview(w http.ResponseWriter, r *http.Request) {
	svc, ok := s.ensureProtoSvc(w)
	if !ok {
		return
	}
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	protoID, screenID, bridgeNonce, err := s.verifyPreviewCap(r.PathValue("cap"))
	if err != nil {
		WriteError(w, err)
		return
	}
	p, err := st.GetPrototype(r.Context(), protoID)
	if err != nil {
		WriteError(w, err)
		return
	}
	sc, err := st.GetPrototypeScreen(r.Context(), screenID)
	if err != nil || sc.PrototypeID != p.ID {
		WriteError(w, domain.NewError(domain.ErrNotFound, "prototype screen not found"))
		return
	}
	var ds *domain.DesignSystem
	if p.DesignSystemID != "" {
		if found, dErr := st.GetDesignSystem(r.Context(), p.DesignSystemID); dErr == nil {
			ds = &found
		}
	}
	rawHTML := svc.ReadHTMLBlob(sc.HTMLBlobSHA256)
	assetResolver := func(assetID string) string {
		if s.mediaServer != nil {
			if capInfo, cErr := s.mediaServer.IssueCapability(assetID, "original"); cErr == nil && capInfo.URL != "" {
				return capInfo.URL
			}
		}
		return "/api/v1/vault/assets/" + assetID + "/content"
	}
	compiled := prototype.CompileScreenHTML(rawHTML, ds, p.TweaksState, prototype.CompileOptions{
		BridgeNonce:   bridgeNonce,
		IncludeBridge: true,
		AssetURLFunc:  assetResolver,
	})
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Security-Policy", prototypePreviewCSP)
	if compiled.StrippedExternalScripts > 0 {
		w.Header().Set("X-Weft-Stripped-Scripts", strconv.Itoa(compiled.StrippedExternalScripts))
	}
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write([]byte(compiled.HTML))
}

// --- Design Systems Handlers ---

func (s *Server) handleListDesignSystems(w http.ResponseWriter, r *http.Request) {
	svc, ok := s.ensureProtoSvc(w)
	if !ok {
		return
	}
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	_ = svc.EnsureDefaultDesignSystems(r.Context())
	items, err := st.ListDesignSystems(r.Context())
	if err != nil {
		WriteError(w, err)
		return
	}
	dtos := make([]apitypes.DesignSystemDTO, 0, len(items))
	for _, it := range items {
		dtos = append(dtos, toDesignSystemDTO(it))
	}
	WriteJSON(w, http.StatusOK, map[string]any{"items": dtos, "total": len(dtos)})
}

func (s *Server) handleCreateDesignSystem(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.CreateDesignSystemRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	var tokens domain.DesignTokens
	if req.Tokens != nil {
		tokens = fromDesignTokensDTO(*req.Tokens)
	} else if strings.TrimSpace(req.DesignMD) != "" {
		_, _, tokens = prototype.ParseDesignMD(req.DesignMD)
	} else {
		tokens = prototype.BuiltinDesignSystems()[0].Tokens
	}
	css := strings.TrimSpace(req.TokensCSS)
	if css == "" {
		css = prototype.CompileTokensCSS(tokens)
	}
	md := strings.TrimSpace(req.DesignMD)
	if md == "" {
		md = prototype.CompileDesignMD(req.Name, req.Category, req.Summary, tokens)
	}
	created, err := st.CreateDesignSystem(r.Context(), domain.DesignSystem{
		Slug:       req.Slug,
		Name:       req.Name,
		Category:   req.Category,
		Summary:    req.Summary,
		SourceKind: domain.DesignSystemSource(req.SourceKind),
		DesignMD:   md,
		TokensCSS:  css,
		Tokens:     tokens,
		IsDefault:  req.IsDefault,
	})
	if err != nil {
		WriteError(w, err)
		return
	}
	s.publishEvent(r.Context(), domain.EventDesignSystemUpdated, map[string]any{"op": "created", "id": created.ID})
	WriteJSON(w, http.StatusCreated, toDesignSystemDTO(created))
}

func (s *Server) handleExtractDesignSystem(w http.ResponseWriter, r *http.Request) {
	svc, ok := s.ensureProtoSvc(w)
	if !ok {
		return
	}
	var req apitypes.ExtractDesignSystemRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	ds, err := svc.ExtractDesignSystem(r.Context(), req)
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusCreated, toDesignSystemDTO(ds))
}

func (s *Server) handleGetDesignSystem(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	ds, err := st.GetDesignSystem(r.Context(), r.PathValue("id"))
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, toDesignSystemDTO(ds))
}

func (s *Server) handlePatchDesignSystem(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.UpdateDesignSystemRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	patch := store.DesignSystemPatch{
		Name: req.Name, Category: req.Category, Summary: req.Summary,
		DesignMD: req.DesignMD, TokensCSS: req.TokensCSS, IsDefault: req.IsDefault,
	}
	if req.Tokens != nil {
		t := fromDesignTokensDTO(*req.Tokens)
		patch.Tokens = &t
		if patch.TokensCSS == nil {
			css := prototype.CompileTokensCSS(t)
			patch.TokensCSS = &css
		}
	}
	upd, err := st.UpdateDesignSystem(r.Context(), r.PathValue("id"), patch)
	if err != nil {
		WriteError(w, err)
		return
	}
	s.publishEvent(r.Context(), domain.EventDesignSystemUpdated, map[string]any{"op": "updated", "id": upd.ID})
	WriteJSON(w, http.StatusOK, toDesignSystemDTO(upd))
}

func (s *Server) handleDeleteDesignSystem(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	if err := st.DeleteDesignSystem(r.Context(), r.PathValue("id")); err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, map[string]any{"deleted": true})
}

// --- Prototypes Handlers ---

func (s *Server) handleListPrototypes(w http.ResponseWriter, r *http.Request) {
	svc, ok := s.ensureProtoSvc(w)
	if !ok {
		return
	}
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	_ = svc.EnsureDefaultDesignSystems(r.Context())
	q := r.URL.Query()
	items, err := st.ListPrototypes(r.Context(), store.PrototypeFilter{
		ArtifactKind: q.Get("artifact_kind"),
		ProjectID:    q.Get("project_id"),
		TopicID:      q.Get("topic_id"),
		Tag:          q.Get("tag"),
		Query:        q.Get("q"),
	})
	if err != nil {
		WriteError(w, err)
		return
	}
	dtos := make([]apitypes.PrototypeDTO, 0, len(items))
	for _, it := range items {
		dtos = append(dtos, toPrototypeDTO(it))
	}
	WriteJSON(w, http.StatusOK, map[string]any{"items": dtos, "total": len(dtos)})
}

func (s *Server) handleCreatePrototype(w http.ResponseWriter, r *http.Request) {
	svc, ok := s.ensureProtoSvc(w)
	if !ok {
		return
	}
	var req apitypes.CreatePrototypeRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	p, err := svc.CreatePrototype(r.Context(), req)
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusCreated, toPrototypeDTO(p))
}

func (s *Server) handleGetPrototype(w http.ResponseWriter, r *http.Request) {
	svc, ok := s.ensureProtoSvc(w)
	if !ok {
		return
	}
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	p, err := st.GetPrototype(r.Context(), r.PathValue("id"))
	if err != nil {
		WriteError(w, err)
		return
	}
	svc.HydratePrototypeHTML(&p)
	WriteJSON(w, http.StatusOK, toPrototypeDTO(p))
}

func (s *Server) handlePatchPrototype(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.UpdatePrototypeRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	patch := store.PrototypePatch{
		Title: req.Title, Summary: req.Summary, DesignSystemID: req.DesignSystemID,
		EntryScreenID: req.EntryScreenID, TweaksState: req.TweaksState,
	}
	if req.ArtifactKind != nil {
		k := domain.ArtifactKind(*req.ArtifactKind)
		patch.ArtifactKind = &k
	}
	if req.DeviceType != nil {
		d := domain.DeviceType(*req.DeviceType)
		patch.DeviceType = &d
	}
	if req.LinkedAssetIDs != nil {
		patch.LinkedAssetIDs = &req.LinkedAssetIDs
	}
	if req.LinkedPatternIDs != nil {
		patch.LinkedPatternIDs = &req.LinkedPatternIDs
	}
	if req.Tags != nil {
		patch.Tags = &req.Tags
	}
	if req.Flow != nil {
		edges := make([]domain.PrototypeFlowEdge, 0, len(*req.Flow))
		for _, e := range *req.Flow {
			edges = append(edges, domain.PrototypeFlowEdge{
				ID: e.ID, FromScreenID: e.FromScreenID, ToScreenID: e.ToScreenID, Trigger: e.Trigger, Label: e.Label,
			})
		}
		patch.Flow = &edges
	}
	upd, err := st.UpdatePrototype(r.Context(), r.PathValue("id"), patch)
	if err != nil {
		WriteError(w, err)
		return
	}
	s.publishEvent(r.Context(), domain.EventPrototypeUpdated, map[string]any{"op": "updated", "id": upd.ID})
	WriteJSON(w, http.StatusOK, toPrototypeDTO(upd))
}

func (s *Server) handleDeletePrototype(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	if err := st.DeletePrototype(r.Context(), r.PathValue("id")); err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, map[string]any{"deleted": true})
}

func (s *Server) handlePrototypeAction(w http.ResponseWriter, r *http.Request) {
	svc, ok := s.ensureProtoSvc(w)
	if !ok {
		return
	}
	rawID := r.PathValue("id")
	id, action, hasColon := strings.Cut(rawID, ":")
	if !hasColon {
		writeErrorCode(w, domain.ErrInvalidArgument, "expected /api/v1/prototypes/{id}:<action>", nil)
		return
	}
	switch action {
	case "generate":
		var req apitypes.GeneratePrototypeRequest
		if !decodeOrErr(w, r, &req) {
			return
		}
		p, mode, err := svc.GenerateScreens(r.Context(), id, req)
		if err != nil {
			WriteError(w, err)
			return
		}
		WriteJSON(w, http.StatusOK, map[string]any{"prototype": toPrototypeDTO(p), "mode": mode})
	case "handoff":
		var req struct {
			OutputDir string `json:"output_dir"`
		}
		_ = decodeJSONBody(r, &req)
		res, err := svc.ExportHandoff(r.Context(), id, req.OutputDir)
		if err != nil {
			WriteError(w, err)
			return
		}
		WriteJSON(w, http.StatusOK, res)
	case "sync-canvas":
		st, ok := s.storeOrErr(w)
		if !ok {
			return
		}
		p, err := st.GetPrototype(r.Context(), id)
		if err != nil {
			WriteError(w, err)
			return
		}
		boardID := p.CanvasBoardID
		if boardID == "" {
			boardID = "default"
		}
		nodeIDs := map[string]string{}
		createdNodes := 0
		for i, sc := range p.Screens {
			node, cErr := st.CreateCanvasNode(r.Context(), domain.CanvasNode{
				BoardID: boardID,
				Kind:    domain.CanvasNodePrototype,
				RefID:   p.ID + ":" + sc.ID,
				Title:   sc.Title,
				BodyMD:  fmt.Sprintf("`%s` · `%s`", p.ArtifactKind, sc.DeviceType),
				X:       float64(80 + i*340),
				Y:       120,
				W:       280,
				H:       190,
				Meta:    map[string]any{"prototype_id": p.ID, "screen_id": sc.ID, "device_type": string(sc.DeviceType), "slug": sc.Slug},
			})
			if cErr == nil {
				nodeIDs[sc.ID] = node.ID
				createdNodes++
			}
		}
		for _, edge := range p.Flow {
			if fromNode, ok1 := nodeIDs[edge.FromScreenID]; ok1 {
				if toNode, ok2 := nodeIDs[edge.ToScreenID]; ok2 {
					_, _ = st.CreateCanvasEdge(r.Context(), domain.CanvasEdge{
						BoardID: boardID, SourceNodeID: fromNode, TargetNodeID: toNode, Label: edge.Label, Style: domain.CanvasEdgeFlow,
					})
				}
			}
		}
		s.publishEvent(r.Context(), domain.EventCanvasUpdated, map[string]any{"board_id": boardID, "source": "prototype:" + p.ID})
		WriteJSON(w, http.StatusOK, map[string]any{"board_id": boardID, "created_nodes": createdNodes})
	default:
		writeErrorCode(w, domain.ErrInvalidArgument, "unsupported prototype action", nil)
	}
}

func (s *Server) handleCreatePrototypeScreen(w http.ResponseWriter, r *http.Request) {
	svc, ok := s.ensureProtoSvc(w)
	if !ok {
		return
	}
	var req apitypes.CreatePrototypeScreenRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	sc, err := svc.AddScreen(r.Context(), r.PathValue("id"), req)
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusCreated, toPrototypeScreenDTO(sc))
}

func (s *Server) handlePatchPrototypeScreen(w http.ResponseWriter, r *http.Request) {
	svc, ok := s.ensureProtoSvc(w)
	if !ok {
		return
	}
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.UpdatePrototypeScreenRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	protoID, sid := r.PathValue("id"), r.PathValue("sid")
	if req.HTML != nil {
		upd, _, err := svc.UpdateScreenHTML(r.Context(), protoID, sid, *req.HTML, req.Prompt, "creator", "Manual HTML edit")
		if err != nil {
			WriteError(w, err)
			return
		}
		WriteJSON(w, http.StatusOK, toPrototypeScreenDTO(upd))
		return
	}
	patch := store.PrototypeScreenPatch{Title: req.Title, Position: req.Position, X: req.X, Y: req.Y, W: req.W, H: req.H}
	if req.DeviceType != nil {
		d := domain.DeviceType(*req.DeviceType)
		patch.DeviceType = &d
	}
	upd, err := st.UpdatePrototypeScreen(r.Context(), sid, patch)
	if err != nil {
		WriteError(w, err)
		return
	}
	upd.HTML = svc.ReadHTMLBlob(upd.HTMLBlobSHA256)
	WriteJSON(w, http.StatusOK, toPrototypeScreenDTO(upd))
}

func (s *Server) handleDeletePrototypeScreen(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	if err := st.DeletePrototypeScreen(r.Context(), r.PathValue("sid")); err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, map[string]any{"deleted": true})
}

func (s *Server) handlePrototypeScreenAction(w http.ResponseWriter, r *http.Request) {
	svc, ok := s.ensureProtoSvc(w)
	if !ok {
		return
	}
	protoID := r.PathValue("id")
	sid, action, hasColon := strings.Cut(r.PathValue("sid"), ":")
	if !hasColon {
		writeErrorCode(w, domain.ErrInvalidArgument, "expected /screens/{sid}:<action>", nil)
		return
	}
	switch action {
	case "preview-cap":
		st, ok := s.storeOrErr(w)
		if !ok {
			return
		}
		sc, err := st.GetPrototypeScreen(r.Context(), sid)
		if err != nil {
			WriteError(w, err)
			return
		}
		capTok, nonce, exp, err := s.issuePreviewCap(protoID, sc.ID)
		if err != nil {
			WriteError(w, err)
			return
		}
		rawHTML := svc.ReadHTMLBlob(sc.HTMLBlobSHA256)
		comp := prototype.CompileScreenHTML(rawHTML, nil, nil, prototype.CompileOptions{IncludeBridge: false})
		WriteJSON(w, http.StatusOK, apitypes.PrototypePreviewCapResponse{
			URL:                     "/api/v1/prototype-preview/" + capTok,
			BridgeNonce:             nonce,
			ExpiresAt:               exp,
			StrippedExternalScripts: comp.StrippedExternalScripts,
			CompatCSSActive:         comp.CompatCSSActive,
		})
	case "edit":
		var req apitypes.EditPrototypeScreenRequest
		if !decodeOrErr(w, r, &req) {
			return
		}
		sc, resolved, mode, err := svc.EditScreen(r.Context(), protoID, sid, req)
		if err != nil {
			WriteError(w, err)
			return
		}
		WriteJSON(w, http.StatusOK, map[string]any{"screen": toPrototypeScreenDTO(sc), "resolved_annotations": resolved, "mode": mode})
	case "variants":
		var req apitypes.GenerateVariantsRequest
		if !decodeOrErr(w, r, &req) {
			return
		}
		vars, err := svc.GenerateVariants(r.Context(), protoID, sid, req)
		if err != nil {
			WriteError(w, err)
			return
		}
		dtos := make([]apitypes.PrototypeScreenDTO, 0, len(vars))
		for _, v := range vars {
			dtos = append(dtos, toPrototypeScreenDTO(v))
		}
		WriteJSON(w, http.StatusCreated, map[string]any{"items": dtos, "total": len(dtos)})
	case "promote":
		upd, err := svc.PromoteVariant(r.Context(), protoID, sid)
		if err != nil {
			WriteError(w, err)
			return
		}
		WriteJSON(w, http.StatusOK, toPrototypeScreenDTO(upd))
	case "critique":
		rep, err := svc.CritiqueScreen(r.Context(), protoID, sid)
		if err != nil {
			WriteError(w, err)
			return
		}
		WriteJSON(w, http.StatusOK, toCritiqueDTO(&rep))
	case "observe":
		var req apitypes.ScreenObservationDTO
		if !decodeOrErr(w, r, &req) {
			return
		}
		rep, err := svc.RecordObservation(r.Context(), protoID, sid, fromScreenObservationDTO(req))
		if err != nil {
			WriteError(w, err)
			return
		}
		WriteJSON(w, http.StatusOK, toObservationReportDTO(rep))
	case "autofix":
		var req apitypes.AutoFixPrototypeScreenRequest
		_ = decodeJSONBody(r, &req)
		res, err := svc.AutoFixScreen(r.Context(), protoID, sid, req.ResolveQueuedPins)
		if err != nil {
			WriteError(w, err)
			return
		}
		WriteJSON(w, http.StatusOK, toAutoFixResponseDTO(res))
	case "restore":
		var req apitypes.RestorePrototypeRevisionRequest
		if !decodeOrErr(w, r, &req) {
			return
		}
		upd, rev, err := svc.RestoreRevision(r.Context(), protoID, sid, req.RevisionID, req.RevisionNo)
		if err != nil {
			WriteError(w, err)
			return
		}
		WriteJSON(w, http.StatusOK, map[string]any{
			"screen":   toPrototypeScreenDTO(upd),
			"revision": toPrototypeRevisionDTO(rev),
		})
	default:
		writeErrorCode(w, domain.ErrInvalidArgument, "unsupported screen action", nil)
	}
}

func (s *Server) handleGetScreenObservation(w http.ResponseWriter, r *http.Request) {
	svc, ok := s.ensureProtoSvc(w)
	if !ok {
		return
	}
	rep, err := svc.ObserveScreen(r.Context(), r.PathValue("id"), r.PathValue("sid"))
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, toObservationReportDTO(rep))
}

func (s *Server) handleGetScreenRevisionDiff(w http.ResponseWriter, r *http.Request) {
	svc, ok := s.ensureProtoSvc(w)
	if !ok {
		return
	}
	fromNo, _ := strconv.ParseInt(strings.TrimSpace(r.URL.Query().Get("from")), 10, 64)
	toNo, _ := strconv.ParseInt(strings.TrimSpace(r.URL.Query().Get("to")), 10, 64)
	diff, err := svc.DiffRevisions(r.Context(), r.PathValue("id"), r.PathValue("sid"), fromNo, toNo)
	if err != nil {
		WriteError(w, err)
		return
	}
	lines := make([]apitypes.ScreenDiffLineDTO, len(diff.Lines))
	for i, ln := range diff.Lines {
		lines[i] = apitypes.ScreenDiffLineDTO{
			Kind: ln.Kind, OldLine: ln.OldLine, NewLine: ln.NewLine, Text: ln.Text,
		}
	}
	WriteJSON(w, http.StatusOK, apitypes.ScreenRevisionDiffResponse{
		PrototypeID:  diff.PrototypeID,
		ScreenID:     diff.ScreenID,
		FromRevNo:    diff.FromRevNo,
		ToRevNo:      diff.ToRevNo,
		AddedLines:   diff.AddedLines,
		RemovedLines: diff.RemovedLines,
		Truncated:    diff.Truncated,
		Lines:        lines,
	})
}

func (s *Server) handleListPrototypeRevisions(w http.ResponseWriter, r *http.Request) {
	svc, ok := s.ensureProtoSvc(w)
	if !ok {
		return
	}
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	revs, err := st.ListPrototypeRevisions(r.Context(), r.PathValue("sid"), 30)
	if err != nil {
		WriteError(w, err)
		return
	}
	dtos := make([]apitypes.PrototypeRevisionDTO, 0, len(revs))
	for _, rv := range revs {
		dtos = append(dtos, apitypes.PrototypeRevisionDTO{
			ID: rv.ID, PrototypeID: rv.PrototypeID, ScreenID: rv.ScreenID,
			RevisionNo: rv.RevisionNo, HTMLBlobSHA256: rv.HTMLBlobSHA256,
			HTML: svc.ReadHTMLBlob(rv.HTMLBlobSHA256), Prompt: rv.Prompt,
			AgentSlug: rv.AgentSlug, DiffSummary: rv.DiffSummary, CreatedAt: rv.CreatedAt,
		})
	}
	WriteJSON(w, http.StatusOK, map[string]any{"items": dtos, "total": len(dtos)})
}

func (s *Server) handleListPrototypeAnnotations(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	items, err := st.ListPrototypeAnnotations(r.Context(), r.PathValue("id"), r.URL.Query().Get("screen_id"))
	if err != nil {
		WriteError(w, err)
		return
	}
	dtos := make([]apitypes.PrototypeAnnotationDTO, 0, len(items))
	for _, a := range items {
		dtos = append(dtos, toAnnotationDTO(a))
	}
	WriteJSON(w, http.StatusOK, map[string]any{"items": dtos, "total": len(dtos)})
}

func (s *Server) handleCreatePrototypeAnnotation(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req struct {
		ScreenID string `json:"screen_id"`
		apitypes.CreateAnnotationRequest
	}
	if !decodeOrErr(w, r, &req) {
		return
	}
	a, err := st.CreatePrototypeAnnotation(r.Context(), domain.PrototypeAnnotation{
		PrototypeID:  r.PathValue("id"),
		ScreenID:     req.ScreenID,
		Selector:     req.Selector,
		ElementLabel: req.ElementLabel,
		XPct:         req.XPct,
		YPct:         req.YPct,
		Author:       req.Author,
		Body:         req.Body,
		Status:       domain.AnnotationStatus(req.Status),
	})
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusCreated, toAnnotationDTO(a))
}

func (s *Server) handlePatchPrototypeAnnotation(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.UpdateAnnotationRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	var stPtr *domain.AnnotationStatus
	if req.Status != nil {
		v := domain.AnnotationStatus(*req.Status)
		stPtr = &v
	}
	upd, err := st.UpdatePrototypeAnnotation(r.Context(), r.PathValue("aid"), req.Body, stPtr, "")
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, toAnnotationDTO(upd))
}

func (s *Server) handleDeletePrototypeAnnotation(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	if err := st.DeletePrototypeAnnotation(r.Context(), r.PathValue("aid")); err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, map[string]any{"deleted": true})
}

// --- DTO Mappers ---

func toDesignSystemDTO(ds domain.DesignSystem) apitypes.DesignSystemDTO {
	return apitypes.DesignSystemDTO{
		ID: ds.ID, Slug: ds.Slug, Name: ds.Name, Category: ds.Category, Summary: ds.Summary,
		SourceKind: string(ds.SourceKind), SourceRef: ds.SourceRef, DesignMD: ds.DesignMD,
		TokensCSS: ds.TokensCSS, IsDefault: ds.IsDefault, Revision: ds.Revision,
		CreatedAt: ds.CreatedAt, UpdatedAt: ds.UpdatedAt,
		Tokens: apitypes.DesignTokensDTO{
			ColorMode: ds.Tokens.ColorMode, ColorVariant: ds.Tokens.ColorVariant,
			Colors: ds.Tokens.Colors, Typography: ds.Tokens.Typography,
			Shape: ds.Tokens.Shape, Spacing: ds.Tokens.Spacing,
		},
	}
}

func fromDesignTokensDTO(d apitypes.DesignTokensDTO) domain.DesignTokens {
	return domain.DesignTokens{
		ColorMode: d.ColorMode, ColorVariant: d.ColorVariant,
		Colors: d.Colors, Typography: d.Typography, Shape: d.Shape, Spacing: d.Spacing,
	}
}

func toPrototypeDTO(p domain.Prototype) apitypes.PrototypeDTO {
	edges := make([]apitypes.PrototypeFlowEdgeDTO, 0, len(p.Flow))
	for _, e := range p.Flow {
		edges = append(edges, apitypes.PrototypeFlowEdgeDTO{
			ID: e.ID, FromScreenID: e.FromScreenID, ToScreenID: e.ToScreenID, Trigger: e.Trigger, Label: e.Label,
		})
	}
	screens := make([]apitypes.PrototypeScreenDTO, 0, len(p.Screens))
	for _, sc := range p.Screens {
		screens = append(screens, toPrototypeScreenDTO(sc))
	}
	cleanTitle, cleanSummary := prototype.SanitizePrototypeDisplay(p.Title, p.Summary)
	return apitypes.PrototypeDTO{
		ID: p.ID, Slug: p.Slug, Title: cleanTitle, Summary: cleanSummary,
		ArtifactKind: string(p.ArtifactKind), DeviceType: string(p.DeviceType),
		DesignSystemID: p.DesignSystemID, ProjectID: p.ProjectID, TopicID: p.TopicID,
		CanvasBoardID: p.CanvasBoardID, EntryScreenID: p.EntryScreenID,
		LinkedAssetIDs: p.LinkedAssetIDs, LinkedPatternIDs: p.LinkedPatternIDs,
		Flow: edges, TweaksState: p.TweaksState, AgentID: p.AgentID, Tags: p.Tags,
		ActiveRevision: p.ActiveRevision, Screens: screens, CreatedAt: p.CreatedAt, UpdatedAt: p.UpdatedAt,
	}
}

func toPrototypeScreenDTO(sc domain.PrototypeScreen) apitypes.PrototypeScreenDTO {
	tweaks := make([]apitypes.TweakFieldDTO, 0, len(sc.TweaksSchema))
	for _, tf := range sc.TweaksSchema {
		tweaks = append(tweaks, apitypes.TweakFieldDTO{
			Key: tf.Key, Label: tf.Label, Kind: tf.Kind, CSSVar: tf.CSSVar,
			Default: tf.Default, Min: tf.Min, Max: tf.Max, Step: tf.Step, Unit: tf.Unit, Options: tf.Options,
		})
	}
	return apitypes.PrototypeScreenDTO{
		ID: sc.ID, PrototypeID: sc.PrototypeID, ParentScreenID: sc.ParentScreenID,
		VariantKind: string(sc.VariantKind), Title: sc.Title, Slug: sc.Slug,
		DeviceType: string(sc.DeviceType), Position: sc.Position,
		X: sc.X, Y: sc.Y, W: sc.W, H: sc.H, HTMLBlobSHA256: sc.HTMLBlobSHA256,
		HTML: sc.HTML, TweaksSchema: tweaks, States: sc.States,
		Critique: toCritiqueDTO(sc.Critique), Revision: sc.Revision,
		CreatedAt: sc.CreatedAt, UpdatedAt: sc.UpdatedAt,
	}
}

func toCritiqueDTO(c *domain.CritiqueReport) *apitypes.CritiqueReportDTO {
	if c == nil {
		return nil
	}
	issues := make([]apitypes.CritiqueIssueDTO, 0, len(c.Issues))
	for _, is := range c.Issues {
		issues = append(issues, apitypes.CritiqueIssueDTO{
			Axis: is.Axis, Severity: is.Severity, Selector: is.Selector, Message: is.Message, Suggestion: is.Suggestion,
		})
	}
	return &apitypes.CritiqueReportDTO{
		Mode: c.Mode, Composite: c.Composite, Scores: c.Scores,
		Issues: issues, Summary: c.Summary, EvaluatedAt: c.EvaluatedAt,
	}
}

func toAnnotationDTO(a domain.PrototypeAnnotation) apitypes.PrototypeAnnotationDTO {
	return apitypes.PrototypeAnnotationDTO{
		ID: a.ID, PrototypeID: a.PrototypeID, ScreenID: a.ScreenID,
		Selector: a.Selector, ElementLabel: a.ElementLabel, XPct: a.XPct, YPct: a.YPct,
		Author: a.Author, Body: a.Body, Status: string(a.Status),
		ResolvedRevisionID: a.ResolvedRevisionID, CreatedAt: a.CreatedAt, UpdatedAt: a.UpdatedAt,
	}
}

func toPrototypeRevisionDTO(rv domain.PrototypeRevision) apitypes.PrototypeRevisionDTO {
	return apitypes.PrototypeRevisionDTO{
		ID: rv.ID, PrototypeID: rv.PrototypeID, ScreenID: rv.ScreenID,
		RevisionNo: rv.RevisionNo, HTMLBlobSHA256: rv.HTMLBlobSHA256,
		HTML: rv.HTML, Prompt: rv.Prompt, AgentSlug: rv.AgentSlug,
		DiffSummary: rv.DiffSummary, CreatedAt: rv.CreatedAt,
	}
}

func fromScreenObservationDTO(d apitypes.ScreenObservationDTO) domain.ScreenObservation {
	errs := make([]domain.ScreenRuntimeError, 0, len(d.RuntimeErrors))
	for _, e := range d.RuntimeErrors {
		errs = append(errs, domain.ScreenRuntimeError{Kind: e.Kind, Message: e.Message, Line: e.Line, Col: e.Col})
	}
	broken := make([]domain.ScreenElementRef, 0, len(d.BrokenImages))
	for _, b := range d.BrokenImages {
		broken = append(broken, domain.ScreenElementRef{Selector: b.Selector, Label: b.Label, Detail: b.Detail})
	}
	unlabeled := make([]domain.ScreenElementRef, 0, len(d.UnlabeledControls))
	for _, u := range d.UnlabeledControls {
		unlabeled = append(unlabeled, domain.ScreenElementRef{Selector: u.Selector, Label: u.Label, Detail: u.Detail})
	}
	contrast := make([]domain.ScreenContrastSample, 0, len(d.ContrastSamples))
	for _, c := range d.ContrastSamples {
		contrast = append(contrast, domain.ScreenContrastSample{
			Selector: c.Selector, Text: c.Text, Foreground: c.Foreground,
			Background: c.Background, Ratio: c.Ratio, PassesAA: c.PassesAA,
		})
	}
	return domain.ScreenObservation{
		Device: d.Device, PreviewState: d.PreviewState,
		ViewportWidth: d.ViewportWidth, ViewportHeight: d.ViewportHeight,
		ScrollWidth: d.ScrollWidth, ScrollHeight: d.ScrollHeight,
		HorizontalOverflow: d.HorizontalOverflow, OverflowSelectors: d.OverflowSelectors,
		RuntimeErrors: errs, BrokenImages: broken, UnlabeledControls: unlabeled,
		ContrastSamples: contrast, NavTargets: d.NavTargets, Headings: d.Headings,
		InteractiveCount: d.InteractiveCount, VisibleTextSample: d.VisibleTextSample,
		ObservedAt: d.ObservedAt,
	}
}

func toScreenObservationDTO(o *domain.ScreenObservation) *apitypes.ScreenObservationDTO {
	if o == nil {
		return nil
	}
	errs := make([]apitypes.ScreenRuntimeErrorDTO, 0, len(o.RuntimeErrors))
	for _, e := range o.RuntimeErrors {
		errs = append(errs, apitypes.ScreenRuntimeErrorDTO{Kind: e.Kind, Message: e.Message, Line: e.Line, Col: e.Col})
	}
	broken := make([]apitypes.ScreenElementRefDTO, 0, len(o.BrokenImages))
	for _, b := range o.BrokenImages {
		broken = append(broken, apitypes.ScreenElementRefDTO{Selector: b.Selector, Label: b.Label, Detail: b.Detail})
	}
	unlabeled := make([]apitypes.ScreenElementRefDTO, 0, len(o.UnlabeledControls))
	for _, u := range o.UnlabeledControls {
		unlabeled = append(unlabeled, apitypes.ScreenElementRefDTO{Selector: u.Selector, Label: u.Label, Detail: u.Detail})
	}
	contrast := make([]apitypes.ScreenContrastSampleDTO, 0, len(o.ContrastSamples))
	for _, c := range o.ContrastSamples {
		contrast = append(contrast, apitypes.ScreenContrastSampleDTO{
			Selector: c.Selector, Text: c.Text, Foreground: c.Foreground,
			Background: c.Background, Ratio: c.Ratio, PassesAA: c.PassesAA,
		})
	}
	return &apitypes.ScreenObservationDTO{
		Device: o.Device, PreviewState: o.PreviewState,
		ViewportWidth: o.ViewportWidth, ViewportHeight: o.ViewportHeight,
		ScrollWidth: o.ScrollWidth, ScrollHeight: o.ScrollHeight,
		HorizontalOverflow: o.HorizontalOverflow, OverflowSelectors: o.OverflowSelectors,
		RuntimeErrors: errs, BrokenImages: broken, UnlabeledControls: unlabeled,
		ContrastSamples: contrast, NavTargets: o.NavTargets, Headings: o.Headings,
		InteractiveCount: o.InteractiveCount, VisibleTextSample: o.VisibleTextSample,
		ObservedAt: o.ObservedAt,
	}
}

func toObservationReportDTO(r domain.ScreenObservationReport) apitypes.ScreenObservationReportDTO {
	anns := make([]apitypes.PrototypeAnnotationDTO, 0, len(r.QueuedAnnotations))
	for _, a := range r.QueuedAnnotations {
		anns = append(anns, toAnnotationDTO(a))
	}
	crit := toCritiqueDTO(&r.Critique)
	var critVal apitypes.CritiqueReportDTO
	if crit != nil {
		critVal = *crit
	}
	return apitypes.ScreenObservationReportDTO{
		PrototypeID:          r.PrototypeID,
		ScreenID:             r.ScreenID,
		ScreenTitle:          r.ScreenTitle,
		ScreenSlug:           r.ScreenSlug,
		Revision:             r.Revision,
		LiveObservation:      toScreenObservationDTO(r.LiveObservation),
		LiveObservationRev:   r.LiveObservationRev,
		LiveObservationStale: r.LiveObservationStale,
		StaticSummary: apitypes.ScreenStaticSummaryDTO{
			HTMLBytes:            r.StaticSummary.HTMLBytes,
			HasViewportMeta:      r.StaticSummary.HasViewportMeta,
			UsesDesignTokens:     r.StaticSummary.UsesDesignTokens,
			ExternalScriptCount:  r.StaticSummary.ExternalScriptCount,
			ExternalStyleCount:   r.StaticSummary.ExternalStyleCount,
			ImageCount:           r.StaticSummary.ImageCount,
			MissingAltCount:      r.StaticSummary.MissingAltCount,
			UnlabeledButtonCount: r.StaticSummary.UnlabeledButtonCount,
			Headings:             r.StaticSummary.Headings,
			NavTargets:           r.StaticSummary.NavTargets,
			TweaksCount:          r.StaticSummary.TweaksCount,
		},
		Critique:          critVal,
		QueuedAnnotations: anns,
	}
}

func toAutoFixResponseDTO(r domain.ScreenAutoFixResult) apitypes.ScreenAutoFixResponse {
	beforeCrit := toCritiqueDTO(&r.BeforeCritique)
	afterCrit := toCritiqueDTO(&r.AfterCritique)
	rem := make([]apitypes.CritiqueIssueDTO, 0, len(r.RemainingIssues))
	for _, is := range r.RemainingIssues {
		rem = append(rem, apitypes.CritiqueIssueDTO{
			Axis: is.Axis, Severity: is.Severity, Selector: is.Selector, Message: is.Message, Suggestion: is.Suggestion,
		})
	}
	var bc, ac apitypes.CritiqueReportDTO
	if beforeCrit != nil {
		bc = *beforeCrit
	}
	if afterCrit != nil {
		ac = *afterCrit
	}
	return apitypes.ScreenAutoFixResponse{
		Screen:              toPrototypeScreenDTO(r.Screen),
		Revision:            toPrototypeRevisionDTO(r.Revision),
		BeforeScore:         r.BeforeScore,
		AfterScore:          r.AfterScore,
		BeforeCritique:      bc,
		AfterCritique:       ac,
		AppliedFixes:        nonNilStrs(r.AppliedFixes),
		RemainingIssues:     rem,
		ResolvedAnnotations: r.ResolvedAnnotations,
	}
}
