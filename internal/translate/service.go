package translate

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"regexp"
	"sort"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/acp"
	"github.com/yeisme/weft/internal/agent"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/events"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

// Service orchestrates placeholder-preserving translations across BYOK LLM,
// ACP / Headless agents, and deterministic offline glossary fallback.
type Service struct {
	store      *store.Store
	creds      *agent.Credentials
	acpMgr     *acp.Manager
	hub        events.Publisher
	httpClient *http.Client
}

func NewService(st *store.Store, creds *agent.Credentials, acpMgr *acp.Manager, hub events.Publisher, cli *http.Client) *Service {
	return &Service{
		store:      st,
		creds:      creds,
		acpMgr:     acpMgr,
		hub:        hub,
		httpClient: cli,
	}
}

// NormalizeLocale canonicalizes common locale aliases (zh -> zh-CN, en-US -> en).
func NormalizeLocale(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return "en"
	}
	low := strings.ToLower(s)
	switch {
	case low == "zh" || low == "zh-cn" || low == "zh_cn" || strings.HasPrefix(low, "zh-hans"):
		return "zh-CN"
	case low == "en" || strings.HasPrefix(low, "en-") || strings.HasPrefix(low, "en_"):
		return "en"
	default:
		return s
	}
}

// SourceHashForEntity computes the live SHA-256 source hash for an asset or project.
func (s *Service) SourceHashForEntity(ctx context.Context, entityType, entityID string) (string, error) {
	if s.store == nil {
		return "", domain.NewError(domain.ErrDaemonRequired, "store unavailable")
	}
	switch entityType {
	case "asset":
		a, err := s.store.GetAsset(ctx, entityID)
		if err != nil {
			return "", err
		}
		return ComputeSourceHash(a.Title, a.Summary, a.Note, ""), nil
	case "project":
		p, err := s.store.GetProject(ctx, entityID)
		if err != nil {
			return "", err
		}
		return ComputeSourceHash(p.Title, p.Summary, "", p.MarkdownDoc), nil
	default:
		return "", domain.NewError(domain.ErrInvalidArgument, "entity_type must be asset or project")
	}
}

// Run translates an asset, project, or free-text payload while strictly preserving
// fenced code blocks, inline code, weft://asset/<id> links, URLs, YAML frontmatter keys, and locked glossary terms.
func (s *Service) Run(ctx context.Context, req apitypes.TranslateRunRequest) (apitypes.TranslateRunResponse, error) {
	started := time.Now()
	targetLocale := NormalizeLocale(req.TargetLocale)
	if strings.TrimSpace(req.TargetLocale) == "" {
		return apitypes.TranslateRunResponse{}, domain.NewError(domain.ErrInvalidArgument, "target_locale is required")
	}

	title, summary, note, markdownDoc, freeText := req.Title, req.Summary, req.Note, req.MarkdownDoc, req.Text
	entityType := strings.TrimSpace(req.EntityType)
	entityID := strings.TrimSpace(req.EntityID)

	if entityType != "" && entityID != "" {
		if s.store == nil {
			return apitypes.TranslateRunResponse{}, domain.NewError(domain.ErrDaemonRequired, "store unavailable")
		}
		switch entityType {
		case "asset":
			a, err := s.store.GetAsset(ctx, entityID)
			if err != nil {
				return apitypes.TranslateRunResponse{}, err
			}
			if title == "" {
				title = a.Title
			}
			if summary == "" {
				summary = a.Summary
			}
			if note == "" {
				note = a.Note
			}
		case "project":
			p, err := s.store.GetProject(ctx, entityID)
			if err != nil {
				return apitypes.TranslateRunResponse{}, err
			}
			if title == "" {
				title = p.Title
			}
			if summary == "" {
				summary = p.Summary
			}
			if markdownDoc == "" {
				markdownDoc = p.MarkdownDoc
			}
		default:
			return apitypes.TranslateRunResponse{}, domain.NewError(domain.ErrInvalidArgument, "entity_type must be asset or project")
		}
	}

	sourceHash := ComputeSourceHash(title, summary, note, markdownDoc)
	var glossary []domain.GlossaryTerm
	if s.store != nil {
		glossary, _ = s.store.ListGlossaryTerms(ctx, targetLocale)
	}

	pTitle := ProtectTokens(title, glossary)
	pSummary := ProtectTokens(summary, glossary)
	pNote := ProtectTokens(note, glossary)
	pDoc := ProtectTokens(markdownDoc, glossary)
	pText := ProtectTokens(freeText, glossary)
	preservedCount := len(pTitle.Tokens) + len(pSummary.Tokens) + len(pNote.Tokens) + len(pDoc.Tokens) + len(pText.Tokens)

	outTitle, outSummary, outNote, outDoc, outText := pTitle.Masked, pSummary.Masked, pNote.Masked, pDoc.Masked, pText.Masked
	providerMode := "offline_glossary"

	payloadMap := map[string]string{}
	if pTitle.Masked != "" {
		payloadMap["title"] = pTitle.Masked
	}
	if pSummary.Masked != "" {
		payloadMap["summary"] = pSummary.Masked
	}
	if pNote.Masked != "" {
		payloadMap["note"] = pNote.Masked
	}
	if pDoc.Masked != "" {
		payloadMap["markdown_doc"] = pDoc.Masked
	}
	if pText.Masked != "" {
		payloadMap["text"] = pText.Masked
	}

	if len(payloadMap) > 0 {
		if translatedMap, mode, ok := s.translateFieldsRemote(ctx, targetLocale, req.AgentID, req.ProviderID, payloadMap); ok {
			providerMode = mode
			if v, exists := translatedMap["title"]; exists {
				outTitle = v
			}
			if v, exists := translatedMap["summary"]; exists {
				outSummary = v
			}
			if v, exists := translatedMap["note"]; exists {
				outNote = v
			}
			if v, exists := translatedMap["markdown_doc"]; exists {
				outDoc = v
			}
			if v, exists := translatedMap["text"]; exists {
				outText = v
			}
		}
	}

	outTitle = RestoreTokens(outTitle, pTitle.Tokens)
	outSummary = RestoreTokens(outSummary, pSummary.Tokens)
	outNote = RestoreTokens(outNote, pNote.Tokens)
	outDoc = RestoreTokens(outDoc, pDoc.Tokens)
	outText = RestoreTokens(outText, pText.Tokens)

	notice := ""
	if providerMode == "offline_glossary" {
		notice = "Offline glossary mode: protected tokens and locked glossary terms applied; configure a BYOK provider or enable a local ACP agent for full prose translation."
	}
	resp := apitypes.TranslateRunResponse{
		EntityType:      entityType,
		EntityID:        entityID,
		TargetLocale:    targetLocale,
		ProviderMode:    providerMode,
		PreservedTokens: preservedCount,
		Title:           outTitle,
		Summary:         outSummary,
		Note:            outNote,
		MarkdownDoc:     outDoc,
		Text:            outText,
		TranslatedText:  outText,
		Notice:          notice,
	}

	if req.Persist && entityType != "" && entityID != "" && s.store != nil && !s.store.ReadOnly() {
		saved, err := s.store.UpsertTranslation(ctx, domain.ContentTranslation{
			EntityType:   entityType,
			EntityID:     entityID,
			Locale:       targetLocale,
			Title:        outTitle,
			Summary:      outSummary,
			Note:         outNote,
			MarkdownDoc:  outDoc,
			SourceHash:   sourceHash,
			ProviderMode: providerMode,
		})
		if err != nil {
			return apitypes.TranslateRunResponse{}, err
		}
		resp.Persisted = true
		resp.Translation = &apitypes.ContentTranslationDTO{
			EntityType:   saved.EntityType,
			EntityID:     saved.EntityID,
			Locale:       saved.Locale,
			Title:        saved.Title,
			Summary:      saved.Summary,
			Note:         saved.Note,
			MarkdownDoc:  saved.MarkdownDoc,
			SourceHash:   saved.SourceHash,
			ProviderMode: saved.ProviderMode,
			Stale:        false,
			UpdatedAt:    saved.UpdatedAt,
		}
		_ = s.store.RecordTelemetry(ctx, store.NewTelemetry("translation", entityType+":"+targetLocale, "ok", time.Since(started)))
		if s.hub != nil {
			_, _ = s.hub.Publish(ctx, domain.EventTranslation, map[string]any{
				"entity_type":   entityType,
				"entity_id":     entityID,
				"locale":        targetLocale,
				"provider_mode": providerMode,
			})
		}
	}

	return resp, nil
}

func (s *Service) translateFieldsRemote(ctx context.Context, targetLocale, agentID, providerID string, fields map[string]string) (map[string]string, string, bool) {
	rawIn, _ := json.Marshal(fields)
	sys := fmt.Sprintf(
		"You are a precise technical and editorial translator. Translate each field into %s. "+
			"STRICT RULE: Keep every [[WEFT_KEEP_N]] placeholder token verbatim and untouched. "+
			"Return each field wrapped exactly in <weft-field name=\"FIELD\">...translated content...</weft-field> tags. "+
			"Return the same field names and no commentary.",
		targetLocale,
	)
	userPrompt := string(rawIn)

	var rawOut, mode string
	if strings.TrimSpace(agentID) != "" && s.acpMgr != nil {
		if out, m, err := s.acpMgr.CompleteWithAgent(ctx, agentID, sys, userPrompt); err == nil && out != "" && m != "offline_fallback" {
			rawOut, mode = out, m
		}
	}
	if rawOut == "" {
		if out, ok := s.tryBYOK(ctx, providerID, sys, userPrompt); ok && out != "" {
			rawOut, mode = out, "live_llm"
		}
	}
	if rawOut == "" {
		return nil, "", false
	}
	keys := make([]string, 0, len(fields))
	for key := range fields {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	parsed, ok := parseTaggedFieldMap(rawOut, keys...)
	if !ok {
		parsed, ok = parseJSONStringMap(rawOut)
	}
	if !ok {
		return nil, "", false
	}
	return parsed, mode, true
}

func (s *Service) tryBYOK(ctx context.Context, providerID, system, prompt string) (string, bool) {
	if s.store == nil || s.creds == nil {
		return "", false
	}
	providers, err := s.store.Providers(ctx)
	if err != nil {
		return "", false
	}
	sort.SliceStable(providers, func(i, j int) bool { return providers[i].IsDefault && !providers[j].IsDefault })
	for _, p := range providers {
		if providerID != "" && p.ID != providerID {
			continue
		}
		key, err := s.creds.GetToken(p.CredentialRef)
		if err != nil {
			continue
		}
		if key == "" && p.Kind != "openai_compatible" {
			continue
		}
		if reply, err := (agent.Runner{Client: s.httpClient}).Complete(ctx, p.AgentProvider, key, "", system, prompt); err == nil && reply != "" {
			return reply, true
		}
	}
	return "", false
}

var taggedFieldRe = regexp.MustCompile(`(?s)<weft-field\s+name=["']([^"']+)["']\s*>(.*?)</weft-field\s*>`)

func parseTaggedFieldMap(raw string, expectedKeys ...string) (map[string]string, bool) {
	matches := taggedFieldRe.FindAllStringSubmatch(raw, -1)
	if len(matches) == 0 {
		return nil, false
	}
	allowed := make(map[string]struct{}, len(expectedKeys))
	for _, key := range expectedKeys {
		allowed[key] = struct{}{}
	}
	out := make(map[string]string, len(matches))
	for _, match := range matches {
		key := strings.TrimSpace(match[1])
		if _, ok := allowed[key]; !ok {
			return nil, false
		}
		if _, duplicate := out[key]; duplicate {
			return nil, false
		}
		out[key] = strings.Trim(match[2], "\r\n")
	}
	for _, key := range expectedKeys {
		if _, ok := out[key]; !ok {
			return nil, false
		}
	}
	return out, true
}

func parseJSONStringMap(raw string) (map[string]string, bool) {
	s := strings.TrimSpace(raw)
	if strings.HasPrefix(s, "```") {
		if nl := strings.IndexByte(s, '\n'); nl > 0 {
			s = s[nl+1:]
		}
		if end := strings.LastIndex(s, "```"); end > 0 {
			s = s[:end]
		}
		s = strings.TrimSpace(s)
	}
	if start := strings.IndexByte(s, '{'); start >= 0 {
		if end := strings.LastIndexByte(s, '}'); end > start {
			s = s[start : end+1]
		}
	}
	var out map[string]string
	if err := json.Unmarshal([]byte(s), &out); err != nil || len(out) == 0 {
		return nil, false
	}
	return out, true
}
