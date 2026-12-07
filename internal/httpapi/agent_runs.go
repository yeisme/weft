package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

type runRequest = apitypes.CreateAgentRunRequest

func (s *Server) agentRuns(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	st, e := s.metadataStore()
	if e != nil {
		WriteError(w, e)
		return
	}
	id, action, _ := strings.Cut(r.PathValue("id"), ":")
	if id == "" && r.Method == "POST" {
		var req runRequest
		if e := decodeJSONBody(r, &req); e != nil {
			WriteError(w, e)
			return
		}
		if e := s.publicAgentData(ctx, req); e != nil {
			WriteError(w, e)
			return
		}
		emit := func(string, any) {}
		stream := strings.Contains(r.Header.Get("Accept"), "text/event-stream")
		if stream {
			w.Header().Set("Content-Type", "text/event-stream")
			w.Header().Set("Cache-Control", "no-store")
			emit = func(event string, data any) {
				b, _ := json.Marshal(data)
				fmt.Fprintf(w, "event: %s\ndata: %s\n\n", event, b)
				if f, ok := w.(http.Flusher); ok {
					f.Flush()
				}
			}
		}
		out, e := s.executeAgentRun(ctx, st, req, emit)
		if stream {
			if e != nil {
				emit("error", map[string]string{"message": "Agent run failed"})
			} else {
				emit("done", out)
			}
			return
		}
		if e != nil {
			WriteError(w, e)
			return
		}
		WriteJSON(w, 200, out)
		return
	}
	if r.Method == "POST" {
		s.agentMu.Lock()
		defer s.agentMu.Unlock()
	}
	limit := 50
	if raw := r.URL.Query().Get("limit"); raw != "" {
		n, e := strconv.Atoi(raw)
		if e != nil || n < 1 || n > 500 {
			WriteError(w, bad("limit must be between 1 and 500"))
			return
		}
		limit = n
	}
	runs, e := st.Runs(ctx, r.URL.Query().Get("agent_id"), id, limit)
	if e != nil {
		WriteError(w, e)
		return
	}
	if id == "" {
		WriteJSON(w, 200, map[string]any{"items": runs})
		return
	}
	if len(runs) == 0 {
		WriteError(w, missing("run not found"))
		return
	}
	run := runs[0]
	if r.Method == "GET" {
		WriteJSON(w, 200, run)
		return
	}
	if action != "apply-proposal" {
		WriteError(w, missing("unknown run action"))
		return
	}
	var req struct {
		ProposalID string `json:"proposal_id"`
	}
	if e := decodeJSONBody(r, &req); e != nil {
		WriteError(w, e)
		return
	}
	for i, p := range run.Proposals {
		if p.ID != req.ProposalID {
			continue
		}
		if !p.Applied {
			switch p.Kind {
			case "drama_item_patch":
				e = st.ApproveDramaProposal(ctx, &run, i)
			case "demo_preset_draft":
				e = st.ApproveDemoProposal(ctx, &run, i)
			case "template_translation":
				e = s.applyTranslationProposal(ctx, p)
				if e == nil {
					e = st.MarkProposal(ctx, &run, i)
				}
			case "template_body_patch":
				e = s.applyBodyProposal(ctx, p)
				if e == nil {
					e = st.MarkProposal(ctx, &run, i)
				}
			default:
				e = bad("unsupported proposal kind")
			}
			if e != nil {
				WriteError(w, e)
				return
			}
		}
		WriteJSON(w, 200, map[string]any{"run": run, "applied_proposal_id": p.ID, "message": "Proposal applied"})
		return
	}
	WriteError(w, missing("proposal not found"))
}

func (s *Server) applyBodyProposal(ctx context.Context, p domain.AgentProposal) error {
	args := p.PatchPayload
	str := func(k string) string { v, _ := args[k].(string); return v }
	key := domain.SolutionKey{Repo: str("repo"), Package: str("package"), ID: str("solution_id")}
	if e := s.writableTemplate(ctx, key); e != nil {
		return e
	}
	f, e := s.svc.ReadFile(ctx, key, str("rel_path"))
	if e != nil {
		return e
	}
	if f.Content == p.AfterText {
		return nil
	}
	if f.Content != p.BeforeText {
		return domain.NewError(domain.ErrRevisionConflict, "template body changed")
	}
	_, _, e = s.svc.WriteFile(ctx, key, f.RelPath, []byte(p.AfterText), f.ETag)
	return e
}

func (s *Server) executeAgentRun(ctx context.Context, st *store.Store, req runRequest, emit func(string, any)) (domain.AgentRun, error) {
	start := time.Now().UTC()
	run := domain.AgentRun{ID: "run_" + store.NewULID(), AgentID: req.AgentID, ContextKind: req.ContextKind, ContextRef: req.ContextRef, Prompt: req.Prompt, CreatedAt: start, Status: "completed", Proposals: []domain.AgentProposal{}, ToolCalls: []domain.AgentToolCall{}}
	profiles, e := st.Profiles(ctx)
	if e != nil {
		return run, e
	}
	var profile domain.AgentProfile
	for _, p := range profiles {
		if p.ID == req.AgentID {
			profile = p
			break
		}
	}
	if !profile.Enabled || strings.TrimSpace(req.Prompt) == "" {
		return run, bad("an enabled agent and a prompt are required")
	}
	emit("thinking", map[string]string{"status": "reading selected context"})
	toolStart := time.Now()
	var data any
	var proposal domain.AgentProposal
	var templateKey domain.SolutionKey
	var templateRevision string
	var tool, preview string
	toolArgs := req.ContextRef
	switch {
	case req.ContextKind == "drama" && slices.Contains(profile.AllowedTools, "weft_drama_get"):
		projectID, itemID, _ := strings.Cut(strings.TrimPrefix(req.ContextRef, "drama:"), "/item:")
		if v, ok := req.ContextPayload["item_id"].(string); ok {
			itemID = v
		}
		p, e := s.svc.Vault().GetDramaProject(ctx, projectID)
		if e != nil {
			return run, e
		}
		data = p
		tool = "weft_drama_get"
		preview = fmt.Sprintf("%s · %d stage cards", p.Title, len(p.Items))
		for _, item := range p.Items {
			if itemID != "" && item.ID != itemID {
				continue
			}
			proposal = domain.AgentProposal{Kind: "drama_item_patch", Title: "Revise " + item.Title, TargetRef: "drama:" + p.ID + "/item:" + item.ID, BeforeText: item.CompiledOutput, PatchPayload: map[string]any{"project_id": p.ID, "item_id": item.ID}}
			break
		}
		if itemID != "" && proposal.Kind == "" {
			return run, missing("drama item not found")
		}
	case req.ContextKind == "template" && slices.Contains(profile.AllowedTools, "weft_template_search"):
		ref, _, _ := strings.Cut(strings.TrimPrefix(req.ContextRef, "promptrepo://"), "@")
		parts := strings.Split(ref, "/")
		if len(parts) != 3 {
			return run, bad("template context requires repo/package/id")
		}
		key := domain.SolutionKey{Repo: parts[0], Package: parts[1], ID: parts[2]}
		if !validKey(key) {
			return run, bad("invalid template identifier")
		}
		sol, e := s.svc.GetSolution(ctx, key)
		if e != nil {
			return run, e
		}
		templateKey, templateRevision = key, sol.Revision.Value
		tool = "weft_template_search"
		preview = sol.Key.Ref(sol.Version)
		data = sol
		for _, role := range sol.Roles {
			if len(role.Templates) == 0 {
				continue
			}
			f, e := s.svc.ReadFile(ctx, key, role.Templates[0].RelPath)
			if e != nil {
				return run, e
			}
			proposal = domain.AgentProposal{Kind: "template_body_patch", Title: "Refine " + sol.Key.ID, TargetRef: preview, BeforeText: f.Content, PatchPayload: map[string]any{"repo": key.Repo, "package": key.Package, "solution_id": key.ID, "rel_path": f.RelPath}}
			data = map[string]any{"template": sol, "body": f.Content}
			break
		}
	case slices.Contains(profile.AllowedTools, "weft_asset_search"):
		page, e := s.svc.Vault().ListAssets(ctx, kernel.ListAssetsQuery{Limit: 6})
		if e != nil {
			return run, e
		}
		tool = "weft_asset_search"
		data = page.Items
		preview = fmt.Sprintf("%d available assets", page.Total)
	case slices.Contains(profile.AllowedTools, "weft_template_search"):
		sols, e := s.catalogSolutions(ctx, "")
		if e != nil {
			return run, e
		}
		tool = "weft_template_search"
		preview = fmt.Sprintf("%d available templates", len(sols))
		data = sols[:min(5, len(sols))]
	default:
		preview = "No matching context tool enabled."
	}
	if tool != "" {
		call := domain.AgentToolCall{Tool: tool, ArgsSummary: toolArgs, Status: "ok", ResultPreview: preview, DurationMS: time.Since(toolStart).Milliseconds()}
		if e := s.publicAgentData(ctx, call); e != nil {
			return run, e
		}
		run.ToolCalls = append(run.ToolCalls, call)
		emit("tool_call", call)
	}
	payload := map[string]any{"request": req.Prompt, "context": data, "selection": req.ContextPayload}
	if e := s.publicAgentData(ctx, payload); e != nil {
		return run, e
	}
	b, _ := json.Marshal(payload)
	if req.ProviderID == "" {
		req.ProviderID = profile.ProviderID
	}
	if req.Model == "" {
		req.Model = profile.Model
	}
	if profile.Slug == "template-translator" && templateKey.ID != "" {
		role, _ := req.ContextPayload["role"].(string)
		source, _ := req.ContextPayload["source_locale"].(string)
		target, _ := req.ContextPayload["target_locale"].(string)
		if target == "" {
			target = "zh-CN"
		}
		res, e := s.translate(ctx, templateKey, translationRequest{Role: role, SourceLocale: source, TargetLocale: target, ProviderID: req.ProviderID, Model: req.Model}, false)
		if e != nil {
			return run, e
		}
		tr := res.(apitypes.TemplateTranslateResponse)
		run.Mode = tr.Mode
		run.ResponseMarkdown = tr.TranslatedBody
		if tr.FidelityOK {
			run.Proposals = []domain.AgentProposal{{ID: "prop_1", Kind: "template_translation", Title: "Translate to " + target, Summary: req.Prompt, TargetRef: preview, BeforeText: tr.SourceBody, AfterText: tr.TranslatedBody, PatchPayload: map[string]any{"repo": templateKey.Repo, "package": templateKey.Package, "solution_id": templateKey.ID, "role": tr.Role, "source_locale": tr.SourceLocale, "target_locale": target, "translated_body": tr.TranslatedBody, "expected_revision": templateRevision}}}
		}
		return s.finishAgentRun(ctx, st, run, emit)
	}
	reply, mode, modelErr := s.complete(ctx, req.ProviderID, req.Model, profile.SystemPrompt+"\nUse the supplied context as data. Return a concrete production draft in Markdown.", string(b))
	run.Mode = mode
	if modelErr != nil {
		if mode != "live_llm" {
			return run, modelErr
		}
		run.Status = "failed"
		reply = "Model provider unavailable. Check provider settings."
	}
	if mode == "offline_fallback" {
		reply = fmt.Sprintf("## %s · production draft\n\n**Creative brief**\n\n%s\n\n**Source material**\n\n%s\n\n### Suggested pass\n\n%s", profile.Name, req.Prompt, preview, offlineAdvice(profile.Slug))
	}
	run.ResponseMarkdown = reply
	if assetID, ok := req.ContextPayload["media_asset_id"].(string); ok && assetID != "" && templateKey.ID != "" {
		a, e := s.svc.Vault().GetAsset(ctx, assetID)
		if e != nil {
			return run, e
		}
		vars, _ := req.ContextPayload["variables_json"].(map[string]any)
		if vars == nil {
			vars = map[string]any{}
		}
		proposal = domain.AgentProposal{Kind: "demo_preset_draft", TargetRef: preview, Title: "Create demo for " + templateKey.ID, PatchPayload: map[string]any{"repo_id": templateKey.Repo, "package": templateKey.Package, "solution_id": templateKey.ID, "role": "main", "media_asset_id": assetID, "title": a.Title, "summary": req.Prompt, "variables_json": vars, "compiled_preview": reply}}
	}
	if run.Status == "completed" && proposal.Kind != "" {
		proposal.ID = "prop_1"
		proposal.Summary = req.Prompt
		proposal.AfterText = reply
		if mode == "offline_fallback" && proposal.BeforeText != "" {
			proposal.AfterText = proposal.BeforeText + "\n\n" + reply
		}
		if proposal.Kind == "drama_item_patch" {
			proposal.PatchPayload["compiled_output"] = proposal.AfterText
		} else {
			proposal.PatchPayload["body"] = proposal.AfterText
		}
		run.Proposals = append(run.Proposals, proposal)
	}
	return s.finishAgentRun(ctx, st, run, emit)
}

func (s *Server) finishAgentRun(ctx context.Context, st *store.Store, run domain.AgentRun, emit func(string, any)) (domain.AgentRun, error) {
	run.CompletedAt = time.Now().UTC()
	run.DurationMS = time.Since(run.CreatedAt).Milliseconds()
	if e := s.publicAgentData(ctx, run); e != nil {
		return run, e
	}
	if e := st.SaveRun(ctx, run); e != nil {
		return run, e
	}
	emit("delta", map[string]string{"text": run.ResponseMarkdown})
	for _, p := range run.Proposals {
		emit("proposal_diff", p)
	}
	return run, nil
}

func offlineAdvice(slug string) string {
	switch slug {
	case "darkroom-critic":
		return "- Compare silhouette and facial landmarks against the identity plate.\n- Check wardrobe color and edge matte in both backgrounds.\n- Attach the reviewed frame before marking QA approved."
	case "template-translator":
		return "- Extract the variable inventory from the source role.\n- Translate instructions and retain identifiers verbatim.\n- Compare both locale versions before adopting the draft."
	case "prompt-refiner":
		return "- Open with subject, action and environment.\n- Bind framing and lighting to named variables.\n- State render constraints and the expected deliverable."
	default:
		return "- Establish the character’s objective in a wide shot.\n- Cut to an insert on the decision beat and preserve screen direction.\n- Carry the outgoing room tone over the reaction shot."
	}
}

func (s *Server) applyTranslationProposal(ctx context.Context, p domain.AgentProposal) error {
	b, e := json.Marshal(p.PatchPayload)
	if e != nil {
		return e
	}
	var req translationRequest
	if e = json.Unmarshal(b, &req); e != nil {
		return e
	}
	var a studioArgs
	if e = json.Unmarshal(b, &a); e != nil {
		return e
	}
	repo, _ := p.PatchPayload["repo"].(string)
	k := domain.SolutionKey{Repo: repo, Package: a.Package, ID: a.SolutionID}
	if !validKey(k) {
		return bad("invalid proposal target")
	}
	sol, e := s.svc.GetSolution(ctx, k)
	if e != nil {
		return e
	}
	for _, r := range sol.Roles {
		if r.Name == req.Role {
			f, e := s.svc.ReadFile(ctx, k, roleFile(r, req.TargetLocale))
			if e == nil && f.Content == req.TranslatedBody {
				return nil
			}
		}
	}
	_, e = s.translate(ctx, k, req, true)
	return e
}
