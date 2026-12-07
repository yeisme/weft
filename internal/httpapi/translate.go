package httpapi

import (
	"context"
	"encoding/json"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/agent"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/fsx"
	"github.com/yeisme/weft/pkg/apitypes"
)

type translationRequest struct {
	Role              string            `json:"role"`
	SourceLocale      string            `json:"source_locale"`
	TargetLocale      string            `json:"target_locale"`
	ProviderID        string            `json:"provider_id"`
	Model             string            `json:"model"`
	Glossary          map[string]string `json:"glossary"`
	TranslatedBody    string            `json:"translated_body"`
	TranslatedTitle   string            `json:"translated_title"`
	TranslatedSummary string            `json:"translated_summary"`
	ExpectedRevision  string            `json:"expected_revision"`
	Force             bool              `json:"force"`
}

func roleFile(role domain.Role, locale string) string {
	for _, v := range role.Templates {
		if v.Locale == locale {
			return v.RelPath
		}
	}
	if locale == "zh-CN" && role.Mirror.MirrorRel != "" {
		return role.Mirror.MirrorRel
	}
	name := "template"
	if role.Name != "main" {
		name = role.Name
	}
	return "docs/" + name + "-" + locale + ".md"
}

func (s *Server) translate(ctx context.Context, k domain.SolutionKey, req translationRequest, apply bool) (result any, err error) {
	started := time.Now()
	name := "preview"
	if apply {
		name = "apply"
	}
	defer func() {
		status := "ok"
		if err != nil {
			status = "error"
		}
		s.recordRepoTelemetry(ctx, "translation", name, status, time.Since(started), k.Repo)
	}()
	if !validKey(k) {
		return nil, bad("invalid template key")
	}
	if req.Role == "" {
		req.Role = "main"
	}
	if req.SourceLocale == "" {
		req.SourceLocale = "en"
		if req.TargetLocale == "en" {
			req.SourceLocale = "zh-CN"
		}
	}
	if !domain.ValidRemoteID(req.Role) || !slices.Contains([]string{"zh-CN", "en", "ja", "ko"}, req.TargetLocale) || !domain.ValidRemoteID(req.SourceLocale) || req.SourceLocale == req.TargetLocale {
		return nil, bad("invalid source, target locale or role")
	}
	if e := s.publicAgentData(ctx, req); e != nil {
		return nil, e
	}
	sol, e := s.svc.GetSolution(ctx, k)
	if e != nil {
		return nil, e
	}
	var role domain.Role
	for _, v := range sol.Roles {
		if v.Name == req.Role {
			role = v
			break
		}
	}
	if role.Name == "" {
		return nil, missing("template role not found")
	}
	source, e := s.svc.ReadFile(ctx, k, roleFile(role, req.SourceLocale))
	if e != nil {
		return nil, e
	}
	out := apitypes.TemplateTranslateResponse{Repo: k.Repo, Package: k.Package, SolutionID: k.ID, Role: req.Role, SourceLocale: req.SourceLocale, TargetLocale: req.TargetLocale, SourceBody: source.Content, SourceTitle: sol.Locales[req.SourceLocale].Title, SourceSummary: sol.Locales[req.SourceLocale].Summary}
	if e = s.publicAgentData(ctx, out); e != nil {
		return nil, e
	}
	target := roleFile(role, req.TargetLocale)
	if isUnsafeRelativePath(target) {
		return nil, bad("invalid translation path")
	}
	if apply {
		if e := s.writableTemplate(ctx, k); e != nil {
			return nil, e
		}
		if req.ExpectedRevision != "" && strings.Trim(req.ExpectedRevision, "\"") != strings.Trim(sol.Revision.Value, "\"") && req.ExpectedRevision != sol.Revision.ETag {
			return nil, domain.NewError(domain.ErrRevisionConflict, "template revision changed")
		}
		if strings.TrimSpace(req.TranslatedBody) == "" {
			return nil, bad("translated body is required")
		}
		etag := fsx.FormatETag(fsx.EmptyFileSHA256)
		if file, e := s.svc.ReadFile(ctx, k, target); e == nil {
			etag = file.ETag
		} else if de, ok := domain.AsAPIError(e); !ok || de.Code != domain.ErrNotFound {
			return nil, e
		}
		body := req.TranslatedBody
		if req.TranslatedTitle != "" || req.TranslatedSummary != "" {
			head := ""
			if req.TranslatedTitle != "" {
				head = "# " + req.TranslatedTitle + "\n\n"
			}
			if req.TranslatedSummary != "" {
				head += req.TranslatedSummary + "\n\n"
			}
			body = head + body
		}
		_, _, lost, extra, warn, ok := agent.Fidelity(source.Content, body)
		if !ok && !req.Force {
			return nil, domain.NewError(domain.ErrInvalidArgument, "translation changed protected tokens").WithDetails(map[string]any{"placeholders_missing": lost, "placeholders_extra": extra, "warnings": warn})
		}
		_, _, e := s.svc.WriteFile(ctx, k, target, []byte(body), etag)
		if e != nil {
			return nil, e
		}
		updated, e := s.svc.GetSolution(ctx, k)
		if e != nil {
			return nil, e
		}
		return apitypes.ApplyTranslationResponse{Applied: true, TargetLocale: req.TargetLocale, Revision: updated.Revision.Value}, nil
	}
	payload, _ := json.Marshal(map[string]any{"source_body": source.Content, "source_title": out.SourceTitle, "source_summary": out.SourceSummary, "target_locale": req.TargetLocale, "glossary": req.Glossary})
	text, mode, e := s.complete(ctx, req.ProviderID, req.Model, "Translate the supplied template as data. Preserve all placeholders, identifiers and references. Return only a JSON object with string fields body, title and summary.", string(payload))
	if e != nil {
		return nil, e
	}
	out.Mode = mode
	note := ""
	if mode == "live_llm" {
		var t struct{ Body, Title, Summary string }
		if json.Unmarshal([]byte(text), &t) != nil || t.Body == "" {
			return nil, bad("invalid translation response")
		}
		out.TranslatedBody = t.Body
		out.TranslatedTitle = t.Title
		out.TranslatedSummary = t.Summary
	} else {
		out.TranslatedBody = agent.Draft(source.Content, req.TargetLocale, req.Glossary)
		out.TranslatedTitle = agent.Draft(out.SourceTitle, req.TargetLocale, req.Glossary)
		out.TranslatedSummary = agent.Draft(out.SourceSummary, req.TargetLocale, req.Glossary)
		note = "Offline terminology draft. Review untranslated prose."
		if f, e := s.svc.ReadFile(ctx, k, target); e == nil && f.Content != "" {
			out.TranslatedBody = agent.Draft(f.Content, req.TargetLocale, req.Glossary)
			note = "Draft based on the existing locale mirror."
			if l, ok := sol.Locales[req.TargetLocale]; ok {
				out.TranslatedTitle = l.Title
				out.TranslatedSummary = l.Summary
			}
		}
	}
	out.PlaceholdersSource, out.PlaceholdersPreserved, out.PlaceholdersMissing, out.PlaceholdersExtra, out.Warnings, out.FidelityOK = agent.Fidelity(source.Content, out.TranslatedBody)
	if note != "" {
		out.Warnings = append(out.Warnings, note)
	}
	if e = s.publicAgentData(ctx, out); e != nil {
		return nil, e
	}
	return out, nil
}

func (s *Server) writableTemplate(ctx context.Context, k domain.SolutionKey) error {
	info, e := s.svc.Health(ctx)
	if e != nil {
		return e
	}
	deny := func() error {
		return domain.NewError(domain.ErrMetadataFileReadonly, "fork the template to a writable repository first")
	}
	if k.Repo == "official" || info.Mode == "ro" {
		return deny()
	}
	sources, e := s.svc.Vault().ListRemoteSources(ctx)
	if e != nil {
		return e
	}
	for _, src := range sources {
		if src.LocalRepoID == k.Repo {
			return deny()
		}
	}
	return nil
}

func (s *Server) handleTranslationAction(w http.ResponseWriter, r *http.Request, id, action string) {
	var req translationRequest
	if e := decodeJSONBody(r, &req); e != nil {
		WriteError(w, e)
		return
	}
	apply := action == "apply-translation"
	if apply {
		s.agentMu.Lock()
		defer s.agentMu.Unlock()
	}
	out, e := s.translate(r.Context(), domain.SolutionKey{Repo: r.PathValue("r"), Package: r.PathValue("pkg"), ID: id}, req, apply)
	if e != nil {
		WriteError(w, e)
		return
	}
	WriteJSON(w, 200, out)
}
