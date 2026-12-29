// Package skills implements Weft's 5 built-in Creator Skills + custom Skills
// runner with BYOK LLM support, deterministic offline fallback, bilingual
// localization (zh-CN / en), and SOOTY Approve-Before-Apply Diff proposals
// backed by the undoable Change Log.
package skills

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"sort"
	"strings"
	"time"
	"unicode"

	"github.com/yeisme/weft/internal/agent"
	"github.com/yeisme/weft/internal/capture"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/index"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

// ProposalApplier handles domain-extended proposals (e.g. prototype_autofix, canvas_auto_layout,
// project_sync_checklist, task_create) using live daemon services.
type ProposalApplier func(ctx context.Context, prop domain.AgentProposal) (changeID string, message string, handled bool, err error)

type Engine struct {
	store           *store.Store
	index           *index.Engine
	creds           *agent.Credentials
	httpClient      *http.Client
	proposalApplier ProposalApplier
}

func NewEngine(st *store.Store, idx *index.Engine, creds *agent.Credentials, cli *http.Client) *Engine {
	return &Engine{store: st, index: idx, creds: creds, httpClient: cli}
}

func (e *Engine) SetProposalApplier(fn ProposalApplier) {
	if e != nil {
		e.proposalApplier = fn
	}
}

func isZHLocale(raw string) bool {
	return strings.HasPrefix(strings.ToLower(strings.TrimSpace(raw)), "zh")
}

func (e *Engine) Run(ctx context.Context, slugOrID string, req apitypes.RunSkillRequest) (domain.AgentRun, error) {
	started := time.Now()
	skill, err := e.resolveSkill(ctx, slugOrID)
	if err != nil {
		return domain.AgentRun{}, err
	}
	if !skill.Enabled {
		return domain.AgentRun{}, domain.NewError(domain.ErrInvalidArgument, "skill is disabled")
	}
	isZH := isZHLocale(req.Locale)
	var calls []domain.AgentToolCall
	assets := e.gatherAssets(req, skill.Slug, isZH, &calls)
	var proj *domain.CreatorProject
	if strings.TrimSpace(req.ProjectID) != "" {
		t0 := time.Now()
		if p, pErr := e.store.GetProject(ctx, req.ProjectID); pErr == nil {
			proj = &p
			preview := fmt.Sprintf("%s (%d assets)", p.Title, len(p.Assets))
			if isZH {
				preview = fmt.Sprintf("%s（%d 项素材）", p.Title, len(p.Assets))
			}
			calls = append(calls, domain.AgentToolCall{
				Tool: "weft_project_get", ArgsSummary: p.Slug, Status: "ok",
				DurationMS: time.Since(t0).Milliseconds(), ResultPreview: preview,
			})
		}
	}
	offlineMD, proposals := e.synthesizeOffline(skill, req, assets, proj, isZH)
	mode, responseMD := "offline_fallback", offlineMD
	pid, model := firstNonEmpty(req.ProviderID, skill.ProviderID), firstNonEmpty(req.Model, skill.Model)
	sysPrompt := skill.SystemPrompt
	if isZH {
		sysPrompt += "\n请严格使用自然、克制、专业的简体中文输出，避免空洞营销腔，不要混入英文提示语。"
	}
	if llmText, ok := e.tryCompleteLLM(ctx, pid, model, sysPrompt, buildLLMPrompt(skill, req, assets, proj, isZH)); ok && llmText != "" {
		mode, responseMD = "live_llm", llmText
	}
	run := domain.AgentRun{
		ID: "run_" + store.NewULID(), AgentID: skill.Slug, ContextKind: "creator_skill",
		ContextRef: firstNonEmpty(req.ProjectID, req.Query, "vault"), Prompt: firstNonEmpty(req.Prompt, localizedSkillPromptFallback(skill, isZH)),
		Mode: mode, Status: "ok", ResponseMarkdown: responseMD, ToolCalls: calls, Proposals: proposals,
		DurationMS: time.Since(started).Milliseconds(), CreatedAt: started.UTC(), CompletedAt: time.Now().UTC(),
	}
	if !e.store.ReadOnly() {
		_ = e.store.SaveRun(ctx, run)
		_ = e.store.RecordTelemetry(ctx, store.NewTelemetry("skill_run", skill.Slug, "ok", time.Since(started)))
		if e.index != nil {
			e.index.SyncTelemetry(ctx, e.store)
		}
	}
	return run, nil
}

func localizedSkillPromptFallback(skill domain.AgentProfile, isZH bool) string {
	if !isZH {
		return skill.Description
	}
	switch skill.Slug {
	case "distill-sparks":
		return "聚类并提炼原始灵感，建议标签并推进至精选"
	case "auto-tagger":
		return "检查待打标素材，建议规范标签与智能文件夹"
	case "realize-blueprint":
		return "将所选参考素材整理为结构化项目蓝图"
	case "monetize-pack":
		return "生成作品包定位、交付清单与定价建议"
	case "ai-session-digest":
		return "提炼对话与命令行记录中的要点与可复用提示词"
	default:
		return skill.Description
	}
}

func (e *Engine) ApplyProposal(ctx context.Context, runID, proposalID string) (domain.AgentRun, string, string, error) {
	runs, err := e.store.Runs(ctx, "", runID, 1)
	if err != nil {
		return domain.AgentRun{}, "", "", err
	}
	if len(runs) == 0 {
		return domain.AgentRun{}, "", "", domain.NewError(domain.ErrNotFound, "skill run not found")
	}
	run, propIdx := runs[0], -1
	for i, p := range run.Proposals {
		if p.ID == proposalID {
			propIdx = i
			break
		}
	}
	if propIdx < 0 {
		return domain.AgentRun{}, "", "", domain.NewError(domain.ErrNotFound, "proposal not found")
	}
	prop := run.Proposals[propIdx]
	if prop.Applied {
		return run, "", "Proposal already applied", nil
	}
	var changeID string
	msg := "Applied proposal"
	switch prop.Kind {
	case "tag_batch":
		addTags, removeTags, err := proposedTags(prop.PatchPayload)
		if err != nil {
			return domain.AgentRun{}, "", "", err
		}
		var stagePtr *domain.AssetStage
		if st, ok := prop.PatchPayload["stage"].(string); ok && st != "" {
			s := domain.AssetStage(st)
			stagePtr = &s
		}
		res, err := e.store.BatchMutateAssets(ctx, store.BatchMutationSpec{
			Actor: "skill:" + run.AgentID, Summary: prop.Title, AssetIDs: stringSlice(prop.PatchPayload["asset_ids"]), Stage: stagePtr, AddTags: addTags, RemoveTags: removeTags,
		})
		if err != nil {
			return domain.AgentRun{}, "", "", err
		}
		changeID = res.ChangeID
		for _, id := range res.UpdatedIDs {
			if e.index != nil {
				e.index.SyncAssetFromStore(ctx, e.store, id)
			}
		}
		msg = fmt.Sprintf("Applied tags/stage to %d assets (undoable)", len(res.UpdatedIDs))
	case "asset_summary":
		assetID, _ := prop.PatchPayload["asset_id"].(string)
		summary, _ := prop.PatchPayload["summary"].(string)
		if assetID == "" {
			return domain.AgentRun{}, "", "", domain.NewError(domain.ErrInvalidArgument, "missing asset_id")
		}
		upd, err := e.store.UpdateAsset(ctx, assetID, 0, kernel.UpdateAssetPatch{Summary: &summary})
		if err != nil {
			return domain.AgentRun{}, "", "", err
		}
		if e.index != nil {
			e.index.UpsertAsset(upd)
		}
		msg = "Updated asset summary"
	case "project_doc_patch":
		projID, _ := prop.PatchPayload["project_id"].(string)
		doc, _ := prop.PatchPayload["markdown_doc"].(string)
		if projID == "" {
			title, _ := prop.PatchPayload["title"].(string)
			if _, err := e.store.CreateProject(ctx, domain.CreatorProject{
				Title: firstNonEmpty(title, "Realization Blueprint"), Summary: prop.Summary, Stage: domain.ProjectBuilding, MarkdownDoc: doc,
			}, stringSlice(prop.PatchPayload["asset_ids"])); err != nil {
				return domain.AgentRun{}, "", "", err
			}
			msg = "Created Build project with realization blueprint"
		} else {
			cur, err := e.store.GetProject(ctx, projID)
			if err != nil {
				return domain.AgentRun{}, "", "", err
			}
			added, _ := prop.PatchPayload["append_md"].(string)
			if doc, err = proposedDoc(cur.MarkdownDoc, doc, added); err != nil {
				return domain.AgentRun{}, "", "", err
			}
			_, _ = e.store.SaveProjectRevision(ctx, cur.ID, cur.Title, cur.Summary, cur.MarkdownDoc, "agent", "proposal:"+prop.Title)
			if _, err := e.store.UpdateProject(ctx, projID, store.ProjectPatch{MarkdownDoc: &doc}); err != nil {
				return domain.AgentRun{}, "", "", err
			}
			msg = "Updated project realization blueprint"
		}
		if e.index != nil {
			e.index.SyncProjects(ctx, e.store)
		}
	case "smart_folder_create":
		name, _ := prop.PatchPayload["name"].(string)
		qExpr, _ := prop.PatchPayload["query_expr"].(string)
		if _, err := e.store.CreateCollection(ctx, domain.Collection{
			Kind: domain.CollectionSmart, Name: firstNonEmpty(name, "Smart Folder"), QueryExpr: qExpr, Icon: "sparkles", Color: "#2563EB",
		}); err != nil {
			return domain.AgentRun{}, "", "", err
		}
		if e.index != nil {
			e.index.SyncCollections(ctx, e.store)
		}
		msg = "Created live Smart Folder"
	case "pack_metadata":
		projID, _ := prop.PatchPayload["project_id"].(string)
		if projID == "" {
			return domain.AgentRun{}, "", "", domain.NewError(domain.ErrInvalidArgument, "missing project_id")
		}
		patch := store.ProjectPatch{}
		if sum, ok := prop.PatchPayload["summary"].(string); ok && sum != "" {
			patch.Summary = &sum
		}
		if tier, ok := prop.PatchPayload["license_tier"].(string); ok && tier != "" {
			t := domain.LicenseTier(tier)
			patch.LicenseTier = &t
		}
		if price, ok := prop.PatchPayload["price_cents"].(float64); ok {
			p := int64(price)
			patch.PriceCents = &p
		}
		if _, err := e.store.UpdateProject(ctx, projID, patch); err != nil {
			return domain.AgentRun{}, "", "", err
		}
		if e.index != nil {
			e.index.SyncProjects(ctx, e.store)
		}
		msg = "Updated pack positioning & pricing"
	default:
		if e.proposalApplier != nil {
			cid, customMsg, handled, cErr := e.proposalApplier(ctx, prop)
			if cErr != nil {
				return domain.AgentRun{}, "", "", cErr
			}
			if handled {
				changeID = cid
				if customMsg != "" {
					msg = customMsg
				}
				break
			}
		}
		return domain.AgentRun{}, "", "", domain.NewError(domain.ErrInvalidArgument, "unsupported proposal kind")
	}
	if err := e.store.MarkProposal(ctx, &run, propIdx); err != nil {
		return domain.AgentRun{}, "", "", err
	}
	_ = e.store.SyncAgentMessageProposalsByRun(ctx, run.ID, run.Proposals)
	if e.index != nil {
		e.index.SyncTelemetry(ctx, e.store)
	}
	return run, changeID, msg, nil
}

// proposedTags is what a proposal puts on its assets and what it takes off them. Another name for a tag is both, on
// these assets only: that is what was looked at and accepted. A tag that cannot be read must not be left out in silence.
func proposedTags(payload map[string]any) (add, remove []domain.AssetTag, err error) {
	one := func(key string) []string {
		raw, _ := payload[key].(string)
		if raw = strings.TrimSpace(raw); raw == "" {
			return nil
		}
		return []string{raw}
	}
	parse := func(raw ...string) (tags []domain.AssetTag, err error) {
		for _, each := range raw {
			tag, err := domain.ParseTag(each)
			if err != nil {
				return nil, err
			}
			tags = append(tags, tag)
		}
		return tags, nil
	}
	from, to := one("rename_from"), one("rename_to")
	if len(from) != len(to) {
		from, to = nil, nil
	}
	if add, err = parse(append(stringSlice(payload["add_tags"]), to...)...); err != nil {
		return nil, nil, err
	}
	remove, err = parse(append(stringSlice(payload["remove_tags"]), from...)...)
	return add, remove, err
}

// proposedDoc is a document after a proposal was accepted: rewritten, or as it is with something added at its end.
// A proposal that brings neither must not leave an empty document behind.
func proposedDoc(now, rewritten, added string) (string, error) {
	rewritten, added = strings.TrimRight(rewritten, " \t\r\n"), strings.TrimSpace(added)
	if rewritten == "" && added == "" {
		return "", domain.NewError(domain.ErrInvalidArgument, "the proposal has no text for the document")
	}
	doc := strings.TrimRight(now, " \t\r\n")
	if rewritten != "" {
		doc = rewritten
	}
	switch {
	case added == "":
		return doc + "\n", nil
	case doc == "":
		return added + "\n", nil
	}
	return doc + "\n\n" + added + "\n", nil
}

func (e *Engine) resolveSkill(ctx context.Context, slugOrID string) (domain.AgentProfile, error) {
	list, err := e.store.Profiles(ctx)
	if err != nil {
		return domain.AgentProfile{}, err
	}
	key := strings.TrimSpace(slugOrID)
	for _, p := range list {
		if p.Slug == key || p.ID == key {
			return p, nil
		}
	}
	return domain.AgentProfile{}, domain.NewError(domain.ErrNotFound, "creator skill not found")
}

func (e *Engine) gatherAssets(req apitypes.RunSkillRequest, slug string, isZH bool, calls *[]domain.AgentToolCall) []domain.Asset {
	if e.index == nil {
		return nil
	}
	if len(req.AssetIDs) > 0 {
		out := make([]domain.Asset, 0, len(req.AssetIDs))
		for _, id := range req.AssetIDs {
			if a, ok := e.index.GetAsset(id); ok {
				out = append(out, a)
			}
		}
		return out
	}
	q := strings.TrimSpace(req.Query)
	if q == "" {
		defaults := map[string]string{
			"auto-tagger": "-has:tag", "distill-sparks": "stage:spark",
			"ai-session-digest": "source:ai_chat OR source:cli OR source:mcp", "realize-blueprint": "stage:curated OR rating:>=4",
		}
		q = defaults[slug]
	}
	t0 := time.Now()
	res := e.index.Search(index.SearchRequest{Query: q, Limit: 12, IncludeUserPrivate: true})
	preview := fmt.Sprintf("%d matched (%d sampled)", res.Total, len(res.Items))
	if isZH {
		preview = fmt.Sprintf("命中 %d 项（采样 %d 项）", res.Total, len(res.Items))
	}
	*calls = append(*calls, domain.AgentToolCall{
		Tool: "weft_find", ArgsSummary: firstNonEmpty(q, "*"), Status: "ok",
		DurationMS: time.Since(t0).Milliseconds(), ResultPreview: preview,
	})
	return res.Items
}

func stageLabelZH(st domain.AssetStage) string {
	switch st {
	case domain.StageSpark:
		return "灵感"
	case domain.StageCurated:
		return "精选"
	case domain.StageBuilding:
		return "构筑中"
	case domain.StageRealized:
		return "已落地"
	case domain.StageMonetized:
		return "已上架"
	default:
		return string(st)
	}
}

func (e *Engine) synthesizeOffline(skill domain.AgentProfile, req apitypes.RunSkillRequest, assets []domain.Asset, proj *domain.CreatorProject, isZH bool) (string, []domain.AgentProposal) {
	if isZH {
		return e.synthesizeOfflineZH(skill, req, assets, proj)
	}
	var md strings.Builder
	props := []domain.AgentProposal{}
	switch skill.Slug {
	case "auto-tagger":
		md.WriteString(fmt.Sprintf("## Auto-Tagger Review (%d items inspected)\n\n", len(assets)))
		buckets := map[string][]string{}
		for _, a := range assets {
			sug := capture.SuggestTagsLocal(a.Title, a.Note+" "+a.Excerpt, a.Language, a.SourceURL, a.Blob)
			if len(sug) == 0 {
				sug = []string{"curated-spark"}
			}
			md.WriteString(fmt.Sprintf("- **%s**: `%s`\n", a.Title, strings.Join(sug, "`, `")))
			buckets[sug[0]] = append(buckets[sug[0]], a.ID)
		}
		for tag, ids := range buckets {
			props = append(props, domain.AgentProposal{
				ID: "prop_" + store.NewULID(), Kind: "tag_batch", Title: fmt.Sprintf("Tag %d assets with #%s", len(ids), tag),
				Summary: fmt.Sprintf("Apply #%s to %d untagged items", tag, len(ids)), TargetRef: fmt.Sprintf("%d assets", len(ids)),
				BeforeText: "(untagged)", AfterText: "#" + tag, PatchPayload: map[string]any{"asset_ids": ids, "add_tags": []string{tag}},
			})
			if len(props) >= 3 {
				break
			}
		}
		if len(assets) > 0 {
			props = append(props, domain.AgentProposal{
				ID: "prop_" + store.NewULID(), Kind: "smart_folder_create", Title: "Create 'Tagged Sparks' Smart Folder",
				Summary: "Track freshly auto-tagged sparks", TargetRef: "collections", AfterText: "stage:spark has:tag",
				PatchPayload: map[string]any{"name": "Tagged Sparks", "query_expr": "stage:spark has:tag"},
			})
		}
	case "realize-blueprint":
		title, projID, beforeDoc := "Realization Blueprint", "", ""
		if proj != nil {
			title, projID, beforeDoc = proj.Title, proj.ID, proj.MarkdownDoc
		}
		var doc strings.Builder
		doc.WriteString("# " + title + "\n\n## Core Concept\n" + firstNonEmpty(req.Prompt, "Distill curated sparks into a shippable deliverable.") + "\n\n## Linked Inspirations\n")
		var ids []string
		for _, a := range assets {
			ids = append(ids, a.ID)
			doc.WriteString(fmt.Sprintf("- weft://asset/%s — **%s** (%s)\n", a.ID, a.Title, a.Stage))
		}
		doc.WriteString("\n## Execution Checklist\n- [ ] Lock visual tokens & typography\n- [ ] Build interactive prototype\n- [ ] Package deliverables for Monetize\n")
		md.WriteString(doc.String())
		props = append(props, domain.AgentProposal{
			ID: "prop_" + store.NewULID(), Kind: "project_doc_patch", Title: "Apply Realization Blueprint to Build Project",
			Summary: fmt.Sprintf("Embeds %d linked weft://asset references", len(ids)), TargetRef: firstNonEmpty(projID, "new_project"),
			BeforeText: beforeDoc, AfterText: doc.String(), PatchPayload: map[string]any{"project_id": projID, "title": title, "markdown_doc": doc.String(), "asset_ids": ids},
		})
	case "monetize-pack":
		if proj == nil {
			md.WriteString("## Monetize Pack Advisor\nSelect a Realized Build Project to generate commercial positioning and `.weftpack` pricing.")
		} else {
			sum, price := fmt.Sprintf("%s — curated creator pack with %d production assets ready for reuse.", proj.Title, len(proj.Assets)), int64(2900)
			if len(proj.Assets) >= 8 {
				price = 4900
			}
			md.WriteString(fmt.Sprintf("## Commercial Positioning: %s\n\n- **Recommended Tier**: `paid` ($%.2f USD)\n- **Deliverables**: %d assets\n- **Pitch**: %s\n", proj.Title, float64(price)/100.0, len(proj.Assets), sum))
			props = append(props, domain.AgentProposal{
				ID: "prop_" + store.NewULID(), Kind: "pack_metadata", Title: fmt.Sprintf("Update Pack Pitch & Pricing ($%.0f)", float64(price)/100.0),
				Summary: "Sets commercial summary, paid tier, and suggested price", TargetRef: proj.ID, BeforeText: proj.Summary, AfterText: sum,
				PatchPayload: map[string]any{"project_id": proj.ID, "summary": sum, "license_tier": "paid", "price_cents": float64(price)},
			})
		}
	case "ai-session-digest":
		md.WriteString(fmt.Sprintf("## AI Session Digest (%d captured sessions)\n\n", len(assets)))
		for i, a := range assets {
			sum := capture.SummarizeLocal(a.Title, a.Note+" "+a.Excerpt)
			md.WriteString(fmt.Sprintf("%d. **%s**: %s\n", i+1, a.Title, sum))
			if i == 0 {
				props = append(props, domain.AgentProposal{
					ID: "prop_" + store.NewULID(), Kind: "asset_summary", Title: "Save distilled summary to " + a.Title,
					Summary: "Persists concise session takeaway", TargetRef: a.ID, BeforeText: a.Summary, AfterText: sum,
					PatchPayload: map[string]any{"asset_id": a.ID, "summary": sum},
				})
			}
		}
	default:
		md.WriteString(fmt.Sprintf("## %s (%d items)\n\n", skill.Name, len(assets)))
		var ids []string
		for _, a := range assets {
			ids = append(ids, a.ID)
			md.WriteString(fmt.Sprintf("- **%s** (`%s`): %s\n", a.Title, a.Stage, capture.SummarizeLocal(a.Title, a.Note+" "+a.Excerpt)))
		}
		if len(ids) > 0 {
			props = append(props, domain.AgentProposal{
				ID: "prop_" + store.NewULID(), Kind: "tag_batch", Title: fmt.Sprintf("Promote %d sparks to Curated", len(ids)),
				Summary: "Promotes distilled sparks and adds #distilled tag", TargetRef: fmt.Sprintf("%d assets", len(ids)),
				BeforeText: "stage:spark", AfterText: "stage:curated #distilled",
				PatchPayload: map[string]any{"asset_ids": ids, "stage": "curated", "add_tags": []string{"distilled"}},
			})
		}
	}
	return md.String(), props
}

func (e *Engine) synthesizeOfflineZH(skill domain.AgentProfile, req apitypes.RunSkillRequest, assets []domain.Asset, proj *domain.CreatorProject) (string, []domain.AgentProposal) {
	var md strings.Builder
	props := []domain.AgentProposal{}
	switch skill.Slug {
	case "auto-tagger":
		md.WriteString(fmt.Sprintf("## 标签建议审阅（已检查 %d 项素材）\n\n", len(assets)))
		buckets := map[string][]string{}
		for _, a := range assets {
			sug := capture.SuggestTagsLocal(a.Title, a.Note+" "+a.Excerpt, a.Language, a.SourceURL, a.Blob)
			if len(sug) == 0 {
				sug = []string{"精选参考"}
			}
			md.WriteString(fmt.Sprintf("- **%s**：`%s`\n", a.Title, strings.Join(sug, "`、`")))
			buckets[sug[0]] = append(buckets[sug[0]], a.ID)
		}
		for tag, ids := range buckets {
			props = append(props, domain.AgentProposal{
				ID: "prop_" + store.NewULID(), Kind: "tag_batch", Title: fmt.Sprintf("为 %d 项素材添加 #%s", len(ids), tag),
				Summary: fmt.Sprintf("确认后为 %d 项待打标素材批量应用 #%s", len(ids), tag), TargetRef: fmt.Sprintf("%d 项素材", len(ids)),
				BeforeText: "（未打标）", AfterText: "#" + tag, PatchPayload: map[string]any{"asset_ids": ids, "add_tags": []string{tag}},
			})
			if len(props) >= 3 {
				break
			}
		}
		if len(assets) > 0 {
			props = append(props, domain.AgentProposal{
				ID: "prop_" + store.NewULID(), Kind: "smart_folder_create", Title: "新建「已打标灵感」智能文件夹",
				Summary: "自动追踪已完成标签整理的灵感素材", TargetRef: "智能文件夹", AfterText: "stage:spark has:tag",
				PatchPayload: map[string]any{"name": "已打标灵感", "query_expr": "stage:spark has:tag"},
			})
		}
	case "realize-blueprint":
		title, projID, beforeDoc := "创作实现蓝图", "", ""
		if proj != nil {
			title, projID, beforeDoc = proj.Title, proj.ID, proj.MarkdownDoc
		}
		var doc strings.Builder
		doc.WriteString("# " + title + "\n\n## 核心构想\n" + firstNonEmpty(req.Prompt, "将已筛选的高价值参考素材整理为可交付的作品方案。") + "\n\n## 关联参考素材\n")
		var ids []string
		for _, a := range assets {
			ids = append(ids, a.ID)
			doc.WriteString(fmt.Sprintf("- weft://asset/%s — **%s**（%s）\n", a.ID, a.Title, stageLabelZH(a.Stage)))
		}
		doc.WriteString("\n## 推进检查清单\n- [ ] 确定色彩、网格与字体规范\n- [ ] 完成核心原型与示例文件\n- [ ] 核对授权范围并准备打包交付\n")
		md.WriteString(doc.String())
		props = append(props, domain.AgentProposal{
			ID: "prop_" + store.NewULID(), Kind: "project_doc_patch", Title: "写入创作蓝图到构筑项目",
			Summary: fmt.Sprintf("自动关联 %d 项素材引用", len(ids)), TargetRef: firstNonEmpty(projID, "新建构筑项目"),
			BeforeText: beforeDoc, AfterText: doc.String(), PatchPayload: map[string]any{"project_id": projID, "title": title, "markdown_doc": doc.String(), "asset_ids": ids},
		})
	case "monetize-pack":
		if proj == nil {
			md.WriteString("## 打包上架建议\n请先选择一个已落地的项目，再生成简介、授权档位与定价方案。")
		} else {
			sum, price := fmt.Sprintf("%s — 包含 %d 项可复用交付素材的精选作品包，开箱即用。", proj.Title, len(proj.Assets)), int64(2900)
			if len(proj.Assets) >= 8 {
				price = 4900
			}
			md.WriteString(fmt.Sprintf("## 作品包定位与定价：%s\n\n- **建议授权**：个人付费版（$%.2f）\n- **交付清单**：共 %d 项素材\n- **展示简介**：%s\n", proj.Title, float64(price)/100.0, len(proj.Assets), sum))
			props = append(props, domain.AgentProposal{
				ID: "prop_" + store.NewULID(), Kind: "pack_metadata", Title: fmt.Sprintf("更新作品包简介与定价（$%.0f）", float64(price)/100.0),
				Summary: "写入建议简介、付费授权档位与基准定价", TargetRef: proj.ID, BeforeText: proj.Summary, AfterText: sum,
				PatchPayload: map[string]any{"project_id": proj.ID, "summary": sum, "license_tier": "paid", "price_cents": float64(price)},
			})
		}
	case "ai-session-digest":
		md.WriteString(fmt.Sprintf("## 对话与记录摘录（共 %d 项）\n\n", len(assets)))
		for i, a := range assets {
			sum := capture.SummarizeLocal(a.Title, a.Note+" "+a.Excerpt)
			md.WriteString(fmt.Sprintf("%d. **%s**：%s\n", i+1, a.Title, sum))
			if i == 0 {
				props = append(props, domain.AgentProposal{
					ID: "prop_" + store.NewULID(), Kind: "asset_summary", Title: "保存摘录摘要到「" + a.Title + "」",
					Summary: "将提炼后的要点写回素材摘要字段", TargetRef: a.ID, BeforeText: a.Summary, AfterText: sum,
					PatchPayload: map[string]any{"asset_id": a.ID, "summary": sum},
				})
			}
		}
	default:
		heading := skill.Name
		if skill.Slug == "distill-sparks" {
			heading = "灵感提炼汇总"
		}
		md.WriteString(fmt.Sprintf("## %s（共 %d 项）\n\n", heading, len(assets)))
		var ids []string
		for _, a := range assets {
			ids = append(ids, a.ID)
			md.WriteString(fmt.Sprintf("- **%s**（%s）：%s\n", a.Title, stageLabelZH(a.Stage), capture.SummarizeLocal(a.Title, a.Note+" "+a.Excerpt)))
		}
		if len(ids) > 0 {
			props = append(props, domain.AgentProposal{
				ID: "prop_" + store.NewULID(), Kind: "tag_batch", Title: fmt.Sprintf("将 %d 条灵感推进至「精选」", len(ids)),
				Summary: "批量推进阶段并添加 #已提炼 标签", TargetRef: fmt.Sprintf("%d 项素材", len(ids)),
				BeforeText: "阶段：灵感", AfterText: "阶段：精选 · #已提炼",
				PatchPayload: map[string]any{"asset_ids": ids, "stage": "curated", "add_tags": []string{"已提炼"}},
			})
		}
	}
	return md.String(), props
}

func (e *Engine) tryCompleteLLM(ctx context.Context, providerID, model, system, prompt string) (string, bool) {
	if e.store == nil || e.creds == nil {
		return "", false
	}
	ps, err := e.store.Providers(ctx)
	if err != nil {
		return "", false
	}
	sort.SliceStable(ps, func(i, j int) bool { return ps[i].IsDefault && !ps[j].IsDefault })
	for _, p := range ps {
		if providerID != "" && p.ID != providerID {
			continue
		}
		key, err := e.creds.GetToken(p.CredentialRef)
		if err != nil {
			continue
		}
		if key == "" && p.Kind != "openai_compatible" {
			continue
		}
		if reply, err := (agent.Runner{Client: e.httpClient}).Complete(ctx, p.AgentProvider, key, model, system, prompt); err == nil && reply != "" {
			return reply, true
		}
	}
	return "", false
}

func buildLLMPrompt(skill domain.AgentProfile, req apitypes.RunSkillRequest, assets []domain.Asset, proj *domain.CreatorProject, isZH bool) string {
	var b strings.Builder
	if isZH {
		b.WriteString("技能：" + skill.Name + "\n")
		if req.Prompt != "" {
			b.WriteString("用户要求：" + req.Prompt + "\n")
		}
		if proj != nil {
			b.WriteString(fmt.Sprintf("当前项目：%s（阶段=%s，关联素材=%d）\n", proj.Title, proj.Stage, len(proj.Assets)))
		}
		b.WriteString(fmt.Sprintf("上下文素材（共 %d 项）：\n", len(assets)))
		for _, a := range assets {
			b.WriteString(fmt.Sprintf("- [%s] %s（阶段=%s，来源=%s）：%s\n", a.ID, a.Title, stageLabelZH(a.Stage), a.SourceType, firstNonEmpty(a.Summary, a.Excerpt, a.Note)))
		}
		return b.String()
	}
	b.WriteString("Skill: " + skill.Name + "\n")
	if req.Prompt != "" {
		b.WriteString("User instruction: " + req.Prompt + "\n")
	}
	if proj != nil {
		b.WriteString(fmt.Sprintf("Project: %s (stage=%s, assets=%d)\n", proj.Title, proj.Stage, len(proj.Assets)))
	}
	b.WriteString(fmt.Sprintf("Context assets (%d):\n", len(assets)))
	for _, a := range assets {
		b.WriteString(fmt.Sprintf("- [%s] %s (stage=%s, source=%s): %s\n", a.ID, a.Title, a.Stage, a.SourceType, firstNonEmpty(a.Summary, a.Excerpt, a.Note)))
	}
	return b.String()
}

func firstNonEmpty(vals ...string) string {
	for _, v := range vals {
		if t := strings.TrimSpace(v); t != "" {
			return t
		}
	}
	return ""
}

func stringSlice(v any) []string {
	switch x := v.(type) {
	case []string:
		return x
	case []any:
		out := make([]string, 0, len(x))
		for _, it := range x {
			if s, ok := it.(string); ok && s != "" {
				out = append(out, s)
			}
		}
		return out
	default:
		return nil
	}
}

// --- M19 Wave 1 Lane C: semantic tag auto-classification -----------------------
//
// ClassifyTags inspects the live tag graph (usage counts, groups, tag meta) together
// with untagged assets and produces a deterministic, bilingual proposal set:
//
//   1. ProposedGroups    — creator-domain clusters (Visual/Design, Audio/Music,
//                         Code/Engineering, Workflow/Editorial) with Weft paper
//                         swatch colours, reusing an existing group when one matches.
//   2. ProposedMerges    — near-duplicate tags (case / plural / separator /
//                         prefix-synonym variants such as `ui` vs `ui-design`).
//   3. ProposedAssetTags — tags for untagged assets, preferring tags that already
//                         exist in the vault to avoid fragmentation.
//
// Everything runs offline with zero failures. When a default AI provider is
// configured and answers with strict JSON, its groups / asset tags are merged in
// on top (Mode="live_llm"); any provider or parse error silently falls back to
// the local heuristic result.

// TagClassifyRequest controls what ClassifyTags inspects.
type TagClassifyRequest struct {
	Locale        string // "zh-CN" prefixes switch group names to Chinese
	ProviderID    string // optional provider override; empty = first configured
	Model         string // optional model override
	MaxUntagged   int    // sample size for untagged assets (default 40, cap 120)
	IncludeTagged bool   // also sample tagged assets so the LLM sees co-occurrence context
	SkipAssetTags bool   // skip tag proposals for untagged assets (default: propose)
	SkipLLM       bool   // force offline even when a provider is configured
}

// TagGroupSuggestion proposes a semantic tag group.
type TagGroupSuggestion struct {
	ID              string   `json:"id"`
	Name            string   `json:"name"`
	NameZH          string   `json:"name_zh"`
	Color           string   `json:"color"`
	TagKeys         []string `json:"tag_keys"`
	ExistingGroupID string   `json:"existing_group_id,omitempty"`
	ExistingName    string   `json:"existing_name,omitempty"`
	Reason          string   `json:"reason,omitempty"`
	TagCount        int      `json:"tag_count"`
	AssetCount      int      `json:"asset_count"`
	Source          string   `json:"source,omitempty"` // "heuristic" | "llm"
}

// TagMergeSuggestion proposes collapsing near-duplicate tags into one canonical target.
type TagMergeSuggestion struct {
	ID       string   `json:"id"`
	Target   string   `json:"target"`
	Sources  []string `json:"sources"`
	Kind     string   `json:"kind"` // case | plural | separator | prefix | synonym
	Reason   string   `json:"reason"`
	Affected int      `json:"affected"` // sum of usage counts across sources + target
}

// AssetTagSuggestion proposes tags for one currently untagged asset.
type AssetTagSuggestion struct {
	ID      string   `json:"id"`
	AssetID string   `json:"asset_id"`
	Title   string   `json:"title"`
	Tags    []string `json:"tags"`
	Reason  string   `json:"reason,omitempty"`
	Source  string   `json:"source,omitempty"` // "heuristic" | "llm"
}

// TagClassifySummary is a compact roll-up the UI shows next to "Apply".
type TagClassifySummary struct {
	TotalTags          int      `json:"total_tags"`
	TotalGroups        int      `json:"total_groups"`
	GroupedTags        int      `json:"grouped_tags"`
	UngroupedTags      int      `json:"ungrouped_tags"`
	TaggedAssets       int      `json:"tagged_assets"`
	UntaggedAssets     int      `json:"untagged_assets"`
	AnalyzedAssets     int      `json:"analyzed_assets"`
	MergeCandidates    int      `json:"merge_candidates"`
	ProposedGroups     int      `json:"proposed_groups"`
	ProposedMerges     int      `json:"proposed_merges"`
	ProposedAssetTags  int      `json:"proposed_asset_tags"`
	ProposedTagEntries int      `json:"proposed_tag_entries"`
	Locale             string   `json:"locale"`
	Mode               string   `json:"mode"` // offline_fallback | live_llm
	Provider           string   `json:"provider,omitempty"`
	DurationMS         int64    `json:"duration_ms"`
	Notes              []string `json:"notes,omitempty"`
}

// TagClassifyResult is the wire shape returned by POST /api/v1/tags:auto-classify.
type TagClassifyResult struct {
	ProposedGroups    []TagGroupSuggestion `json:"proposed_groups"`
	ProposedMerges    []TagMergeSuggestion `json:"proposed_merges"`
	ProposedAssetTags []AssetTagSuggestion `json:"proposed_asset_tags"`
	Summary           TagClassifySummary   `json:"summary"`
}

// creatorDomain is a built-in semantic cluster with its Weft paper swatch.
type creatorDomain struct {
	key, name, nameZH, color string
	keywords                 []string
}

// Weft paper swatches (design system §2.7) mapped onto creator domains.
const (
	DomainColorVisual   = "#997bc4" // Wisteria
	DomainColorAudio    = "#9a5b91" // Plum
	DomainColorCode     = "#098395" // Lake
	DomainColorWorkflow = "#819648" // Moss
)

var creatorDomains = []creatorDomain{
	{"visual", "Visual & Design", "视觉与设计", DomainColorVisual, []string{
		"design", "ui", "ux", "typography", "typeface", "font", "layout", "grid", "color", "colour", "palette", "icon", "illustration", "photo", "image", "picture", "brand", "logo", "visual", "style", "aesthetic", "mockup", "wireframe", "prototype", "figma", "render", "3d", "shader", "gradient", "poster", "motion", "animation", "设计", "排版", "字体", "配色", "视觉", "插画", "图标", "海报", "动效", "界面",
	}},
	{"audio", "Audio & Music", "音频与氛围", DomainColorAudio, []string{
		"audio", "music", "sound", "sfx", "voice", "voiceover", "podcast", "ambient", "beat", "melody", "synth", "mix", "master", "track", "song", "loop", "sample", "instrument", "音效", "音乐", "声音", "配乐", "播客", "旋律", "氛围音",
	}},
	{"code", "Code & Engineering", "工程与代码", DomainColorCode, []string{
		"code", "dev", "programming", "api", "frontend", "backend", "golang", "go", "rust", "python", "typescript", "javascript", "react", "css", "html", "sql", "database", "cli", "tool", "script", "debug", "test", "ci", "deploy", "infra", "kernel", "sdk", "mcp", "prompt", "llm", "agent", "算法", "代码", "工程", "开发", "编程", "前端", "后端", "提示词",
	}},
	{"workflow", "Workflow & Editorial", "流程与编辑", DomainColorWorkflow, []string{
		"workflow", "process", "pipeline", "editorial", "writing", "draft", "note", "doc", "docs", "documentation", "meeting", "plan", "roadmap", "review", "checklist", "todo", "task", "research", "idea", "spark", "inspiration", "brief", "copy", "content", "blog", "article", "newsletter", "编辑", "写作", "流程", "工作流", "文档", "笔记", "灵感", "选题", "策划", "草稿", "文章",
	}},
}

// structuralTags are capture-metadata tags that describe *shape* rather than
// creator intent; they never seed a semantic group.
var structuralTags = map[string]bool{
	"wide": true, "portrait": true, "square": true, "tall": true, "document": true, "image": true, "audio": true, "video": true, "interactive": true,
	"curated-spark": true, "distilled": true, "spark": true, "curated": true,
}

// synonymPairs lists known same-meaning tag pairs (either direction) that the
// generic plural/prefix detectors would miss. Lower-case canonical keys only.
var synonymPairs = [][2]string{
	{"ui", "ui-design"}, {"ux", "ux-design"}, {"typography", "type"}, {"colour", "color"}, {"js", "javascript"}, {"ts", "typescript"},
	{"golang", "go"}, {"py", "python"}, {"ai", "artificial-intelligence"}, {"llm", "large-language-model"}, {"sfx", "sound-effect"}, {"podcast", "podcasts"},
}

// domainForTag returns the creator domain whose keyword list matches the tag.
// Matching is token-based so `ui-design`, `design-system` and `设计规范` all land
// in Visual & Design, while unknown tags return nil.
func domainForTag(key string, counts map[string]int) *creatorDomain {
	tokens := tokenizeTagKey(key)
	if len(tokens) == 0 {
		return nil
	}
	var best *creatorDomain
	bestScore := 0
	for i := range creatorDomains {
		d := &creatorDomains[i]
		score := 0
		for _, kw := range d.keywords {
			if kw == key {
				score += 3
				continue
			}
			for _, tok := range tokens {
				if tok == kw {
					score += 2
				} else if len(kw) >= 3 && strings.Contains(tok, kw) {
					score += 1
				}
			}
		}
		if score > bestScore {
			best, bestScore = d, score
		}
	}
	return best
}

// tokenizeTagKey splits a canonical tag key into lowercase word tokens. CJK
// runs are kept whole (they are already words) while latin words are split on
// separators and digit boundaries.
func tokenizeTagKey(key string) []string {
	ns, val := "tag", key
	if p, rest, ok := strings.Cut(key, ":"); ok {
		ns, val = p, rest
	}
	_ = ns
	var out []string
	var cur strings.Builder
	flush := func() {
		if cur.Len() > 0 {
			out = append(out, strings.ToLower(cur.String()))
			cur.Reset()
		}
	}
	for _, r := range val {
		switch {
		case r == '-' || r == '_' || r == '.' || r == '/' || r == ' ':
			flush()
		case unicode.Is(unicode.Han, r):
			flush()
			out = append(out, string(r))
		default:
			cur.WriteRune(r)
		}
	}
	flush()
	return out
}

// ClassifyTags runs the full offline (+ optional LLM) semantic classification.
func (e *Engine) ClassifyTags(ctx context.Context, req TagClassifyRequest) (TagClassifyResult, error) {
	if e == nil || e.store == nil {
		return TagClassifyResult{}, domain.NewError(domain.ErrDaemonRequired, "vault store unavailable")
	}
	started := time.Now()
	isZH := isZHLocale(req.Locale)
	if req.MaxUntagged <= 0 {
		req.MaxUntagged = 40
	}
	if req.MaxUntagged > 120 {
		req.MaxUntagged = 120
	}

	counts, untagged := map[string]int{}, 0
	totalActive := 0
	if e.index != nil {
		counts, untagged = e.index.TagCounts()
		totalActive, _, _ = e.index.Stats()
	}
	groups, _ := e.store.ListTagGroups(ctx)
	meta, _ := e.store.TagMetaMap(ctx)

	keys := make([]string, 0, len(counts))
	for k, c := range counts {
		if c > 0 {
			keys = append(keys, k)
		}
	}
	sort.Slice(keys, func(i, j int) bool {
		if counts[keys[i]] != counts[keys[j]] {
			return counts[keys[i]] > counts[keys[j]]
		}
		return keys[i] < keys[j]
	})

	untaggedAssets := e.sampleAssets(ctx, "-has:tag", req.MaxUntagged)
	var contextAssets []domain.Asset
	if req.IncludeTagged {
		contextAssets = e.sampleAssets(ctx, "has:tag", 40)
	}

	res := TagClassifyResult{
		ProposedMerges: BuildMergeSuggestions(keys, counts),
	}
	// Tags slated to be merged away are excluded from group membership so the UI
	// never proposes assigning a group to a key that is about to disappear.
	mergeSources := map[string]bool{}
	for _, m := range res.ProposedMerges {
		for _, s := range m.Sources {
			mergeSources[s] = true
		}
	}
	res.ProposedGroups = buildGroupSuggestions(keys, counts, groups, meta, mergeSources, isZH)
	res.ProposedAssetTags = []AssetTagSuggestion{}
	if !req.SkipAssetTags {
		res.ProposedAssetTags = buildAssetTagSuggestions(untaggedAssets, counts)
	}

	res.Summary = TagClassifySummary{
		TotalTags:         len(keys),
		TotalGroups:       len(groups),
		TaggedAssets:      max(0, totalActive-untagged),
		UntaggedAssets:    untagged,
		AnalyzedAssets:    len(untaggedAssets),
		MergeCandidates:   len(res.ProposedMerges),
		ProposedGroups:    len(res.ProposedGroups),
		ProposedMerges:    len(res.ProposedMerges),
		ProposedAssetTags: len(res.ProposedAssetTags),
		Locale:            "en",
		Mode:              "offline_fallback",
	}
	if isZH {
		res.Summary.Locale = "zh-CN"
	}
	for _, k := range keys {
		if m := meta[k]; m.GroupID != "" {
			res.Summary.GroupedTags++
		}
	}
	res.Summary.UngroupedTags = len(keys) - res.Summary.GroupedTags

	// Optional LLM enrichment: any failure keeps the offline result untouched.
	if !req.SkipLLM {
		llm, ok := e.tryClassifyLLM(ctx, firstNonEmpty(req.ProviderID), firstNonEmpty(req.Model), keys, counts, groups, untaggedAssets, contextAssets, isZH)
		if ok {
			mergeLLMResult(&res, llm, keys, counts, untaggedAssets)
			res.Summary.Mode = "live_llm"
			if p, _ := e.defaultProviderName(ctx, req.ProviderID); p != "" {
				res.Summary.Provider = p
			}
		}
	}

	res.Summary.ProposedGroups = len(res.ProposedGroups)
	res.Summary.ProposedMerges = len(res.ProposedMerges)
	res.Summary.ProposedAssetTags = len(res.ProposedAssetTags)
	for _, a := range res.ProposedAssetTags {
		res.Summary.ProposedTagEntries += len(a.Tags)
	}
	res.Summary.DurationMS = time.Since(started).Milliseconds()
	return res, nil
}

// sampleAssets mirrors gatherAssets: classification sees restricted + private items too.

func (e *Engine) sampleAssets(ctx context.Context, query string, limit int) []domain.Asset {
	if e.index == nil || limit <= 0 {
		return nil
	}
	res := e.index.Search(index.SearchRequest{Query: query, Limit: limit, IncludeRestricted: true, IncludeUserPrivate: true})
	return res.Items
}

func (e *Engine) defaultProviderName(ctx context.Context, providerID string) (string, error) {
	ps, err := e.store.Providers(ctx)
	if err != nil {
		return "", err
	}
	sort.SliceStable(ps, func(i, j int) bool { return ps[i].IsDefault && !ps[j].IsDefault })
	for _, p := range ps {
		if providerID == "" || p.ID == providerID {
			return p.Name, nil
		}
	}
	return "", nil
}

// buildGroupSuggestions clusters flat tags into creator domains. Tags already in
// a group, and tags about to be merged away, are left alone; an existing group
// whose name matches the domain is reused instead of proposing a duplicate.
func buildGroupSuggestions(keys []string, counts map[string]int, groups []domain.TagGroup, meta map[string]domain.TagMeta, mergeSources map[string]bool, isZH bool) []TagGroupSuggestion {
	buckets := make(map[string][]string, len(creatorDomains))
	assetSets := make(map[string]map[string]int, len(creatorDomains))
	for _, k := range keys {
		if strings.Contains(k, ":") { // namespaced (site:*, lang:*, …) tags describe provenance, not intent
			continue
		}
		if structuralTags[k] || meta[k].GroupID != "" || mergeSources[k] {
			continue
		}
		if d := domainForTag(k, counts); d != nil {
			buckets[d.key] = append(buckets[d.key], k)
			if assetSets[d.key] == nil {
				assetSets[d.key] = map[string]int{}
			}
			assetSets[d.key][k] = counts[k]
		}
	}
	out := []TagGroupSuggestion{}
	for _, d := range creatorDomains {
		members := buckets[d.key]
		if len(members) == 0 {
			continue
		}
		sort.Slice(members, func(i, j int) bool {
			if counts[members[i]] != counts[members[j]] {
				return counts[members[i]] > counts[members[j]]
			}
			return members[i] < members[j]
		})
		name := d.name
		if isZH {
			name = d.nameZH
		}
		sg := TagGroupSuggestion{
			ID: "grp_" + d.key, Name: name, NameZH: d.nameZH, Color: d.color, TagKeys: members,
			TagCount: len(members), Source: "heuristic",
		}
		for _, c := range assetSets[d.key] {
			sg.AssetCount += c
		}
		for _, g := range groups {
			if strings.EqualFold(strings.TrimSpace(g.Name), d.name) || strings.EqualFold(strings.TrimSpace(g.Name), d.nameZH) {
				sg.ExistingGroupID, sg.ExistingName, sg.Color = g.ID, g.Name, g.Color
				break
			}
		}
		out = append(out, sg)
	}
	return out
}

// BuildMergeSuggestions detects near-duplicate tags. Target selection prefers
// the more-used tag, then the shorter (singular / canonical) key.
func BuildMergeSuggestions(keys []string, counts map[string]int) []TagMergeSuggestion {
	type cand struct {
		target, kind, reason string
		sources              []string
	}
	byKey := make(map[string]bool, len(keys))
	for _, k := range keys {
		byKey[k] = true
	}
	// canonical form → members (case-insensitive, separator-insensitive, singular)
	clusters := map[string][]string{}
	order := []string{}
	for _, k := range keys {
		c := canonicalTagForm(k)
		if _, ok := clusters[c]; !ok {
			order = append(order, c)
		}
		clusters[c] = append(clusters[c], k)
	}
	seen := map[string]bool{}
	out := []TagMergeSuggestion{}
	add := func(target string, sources []string, kind, reason string) {
		sources = dedupeKeys(sources, target)
		if len(sources) == 0 {
			return
		}
		sort.Strings(sources)
		id := "merge:" + target + "<-" + strings.Join(sources, "+")
		if seen[id] {
			return
		}
		seen[id] = true
		aff := counts[target]
		for _, s := range sources {
			aff += counts[s]
		}
		out = append(out, TagMergeSuggestion{ID: id, Target: target, Sources: sources, Kind: kind, Reason: reason, Affected: aff})
	}
	for _, c := range order {
		members := clusters[c]
		if len(members) < 2 {
			continue
		}
		target, rest := pickMergeTarget(members, counts)
		for _, s := range rest {
			add(target, []string{s}, classifyVariant(target, s), variantReason(target, s))
		}
	}
	// Cross-cluster prefix relations: `design` ⊂ `design_system`, `prompt` ⊂ `prompt-engineering`.
	// Only compound keys whose LEADING token equals another standalone key qualify
	// (so `ui-design` is NOT treated as a narrower `design`), the shorter key must
	// be ≥ 3 chars, and the more-used key wins as target.
	// Map each canonical form to its cluster target (most-used member) so a
	// mixed-case stray like `Design` never masquerades as the standalone `design`.
	byCanonical := make(map[string]string, len(clusters))
	for c, members := range clusters {
		if len(members) > 0 && !strings.Contains(members[0], ":") {
			byCanonical[c], _ = pickMergeTarget(members, counts)
		}
	}
	for _, long := range keys {
		if strings.Contains(long, ":") || !strings.ContainsAny(long, "-_. ") {
			continue
		}
		toks := tokenizeTagKey(long)
		if len(toks) < 2 || len(toks[0]) < 3 {
			continue
		}
		short, ok := byCanonical[toks[0]]
		if !ok || short == long || len(tokenizeTagKey(short)) != 1 {
			continue
		}
		target, rest := pickMergeTarget([]string{short, long}, counts)
		add(target, rest, "prefix", fmt.Sprintf("#%s is a narrower spelling of #%s", long, short))
	}
	for _, pair := range synonymPairs {
		a, b := pair[0], pair[1]
		if !byKey[a] || !byKey[b] {
			continue
		}
		// For true synonyms the more descriptive key wins on a usage tie (ui-design > ui),
		// unlike plural / separator variants where the shorter canonical form is cleaner.
		target, rest := pickMergeTargetTie([]string{a, b}, counts, preferLonger)
		add(target, rest, "synonym", fmt.Sprintf("#%s and #%s mean the same thing", a, b))
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Affected != out[j].Affected {
			return out[i].Affected > out[j].Affected
		}
		return out[i].ID < out[j].ID
	})
	if len(out) > 24 {
		out = out[:24]
	}
	return out
}

func dedupeKeys(keys []string, exclude string) []string {
	seen := map[string]bool{exclude: true}
	out := []string{}
	for _, k := range keys {
		if k == "" || seen[k] {
			continue
		}
		seen[k] = true
		out = append(out, k)
	}
	return out
}

// canonicalTagForm lowercases, unifies separators and strips a trailing english
// plural "s"/"es" so `Designs`, `ui_design` and `UI-DESIGN` collapse together.
func canonicalTagForm(key string) string {
	ns, val := "", key
	if p, rest, ok := strings.Cut(key, ":"); ok {
		ns, val = p, rest
	}
	v := strings.ToLower(strings.TrimSpace(val))
	v = strings.NewReplacer("_", "-", " ", "-", ".", "-").Replace(v)
	for strings.Contains(v, "--") {
		v = strings.ReplaceAll(v, "--", "-")
	}
	v = strings.Trim(v, "-")
	if lastHyphen := strings.LastIndex(v, "-"); lastHyphen >= 0 {
		head, last := v[:lastHyphen], v[lastHyphen+1:]
		v = head + "-" + singularizeWord(last)
	} else {
		v = singularizeWord(v)
	}
	if ns != "" {
		return ns + ":" + v
	}
	return v
}

func singularizeWord(w string) string {
	switch {
	case len(w) > 4 && strings.HasSuffix(w, "ies"):
		return strings.TrimSuffix(w, "ies") + "y"
	case len(w) > 4 && strings.HasSuffix(w, "sses"):
		return strings.TrimSuffix(w, "es")
	case len(w) > 3 && strings.HasSuffix(w, "es") && !strings.HasSuffix(w, "ses"):
		return strings.TrimSuffix(w, "es")
	case len(w) > 3 && strings.HasSuffix(w, "s") && !strings.HasSuffix(w, "ss") && !strings.HasSuffix(w, "us"):
		return strings.TrimSuffix(w, "s")
	default:
		return w
	}
}

func pickMergeTarget(members []string, counts map[string]int) (string, []string) {
	return pickMergeTargetTie(members, counts, preferShorter)
}

type tiePreference int

const (
	preferShorter tiePreference = iota
	preferLonger
)

// pickMergeTargetTie chooses the canonical target: most-used first, then the
// shorter (or, for synonyms, longer / more descriptive) key, then alphabetical.
func pickMergeTargetTie(members []string, counts map[string]int, tie tiePreference) (string, []string) {
	sorted := append([]string(nil), members...)
	sort.Slice(sorted, func(i, j int) bool {
		ci, cj := counts[sorted[i]], counts[sorted[j]]
		if ci != cj {
			return ci > cj
		}
		if len(sorted[i]) != len(sorted[j]) {
			if tie == preferLonger {
				return len(sorted[i]) > len(sorted[j])
			}
			return len(sorted[i]) < len(sorted[j])
		}
		return sorted[i] < sorted[j]
	})
	return sorted[0], sorted[1:]
}

func classifyVariant(target, src string) string {
	if strings.EqualFold(target, src) && target != src {
		return "case"
	}
	if normalizeSeparators(src) == normalizeSeparators(target) {
		return "separator"
	}
	// A plain plural (`designs` → `design`) is not a "narrower spelling": check it
	// before the prefix rule so the UI label stays honest.
	if singularizeWord(normalizeSeparators(src)) == normalizeSeparators(target) ||
		singularizeWord(strings.ReplaceAll(normalizeSeparators(src), "-", "")) == normalizeSeparators(target) {
		return "plural"
	}
	if strings.HasPrefix(target, src+"-") || strings.HasPrefix(src, target+"-") || strings.HasPrefix(target, src) || strings.HasPrefix(src, target) {
		return "prefix"
	}
	return "plural"
}

func normalizeSeparators(s string) string {
	return strings.NewReplacer("_", "-", " ", "-", ".", "-").Replace(strings.ToLower(s))
}

func variantReason(target, src string) string {
	switch classifyVariant(target, src) {
	case "case":
		return fmt.Sprintf("#%s differs from #%s only by letter case", src, target)
	case "separator":
		return fmt.Sprintf("#%s is #%s written with a different separator", src, target)
	case "prefix":
		return fmt.Sprintf("#%s is a narrower spelling of #%s", src, target)
	default:
		return fmt.Sprintf("#%s looks like the plural of #%s", src, target)
	}
}

// buildAssetTagSuggestions proposes up to 3 tags per untagged asset using the same
// local auto-tagger heuristic, preferring tags that already exist in the vault.
func buildAssetTagSuggestions(assets []domain.Asset, counts map[string]int) []AssetTagSuggestion {
	out := make([]AssetTagSuggestion, 0, len(assets))
	for _, a := range assets {
		if len(a.Tags) > 0 {
			continue
		}
		sug := capture.SuggestTagsLocal(a.Title, a.Note+" "+a.Excerpt+" "+a.Summary, a.Language, a.SourceURL, a.Blob)
		var existing, fresh []string
		seen := map[string]bool{}
		for _, raw := range sug {
			t, err := domain.ParseTag(raw)
			if err != nil || seen[t.Key()] || structuralTags[t.Key()] || isProvenanceTag(t) {
				// Provenance tags (lang:*, site:*, source:*, kind:*, model:*, tool:*) are
				// stamped automatically by capture; re-proposing them is noise. Only
				// creator-intent tags belong in an "add tags" proposal.
				continue
			}
			seen[t.Key()] = true
			if counts[t.Key()] > 0 {
				existing = append(existing, t.Key())
			} else {
				fresh = append(fresh, t.Key())
			}
		}
		tags := append(existing, fresh...)
		if len(tags) == 0 {
			continue
		}
		if len(tags) > 3 {
			tags = tags[:3]
		}
		reason := "matched existing vault tags"
		if len(existing) == 0 {
			reason = "derived from title & content keywords"
		}
		out = append(out, AssetTagSuggestion{ID: "asset:" + a.ID, AssetID: a.ID, Title: a.Title, Tags: tags, Reason: reason, Source: "heuristic"})
	}
	return out
}

// isProvenanceTag reports tags whose namespace marks them as machine-stamped
// capture metadata rather than creator intent.
func isProvenanceTag(t domain.AssetTag) bool {
	return t.NS != "tag"
}

// llmClassifyPayload is the strict JSON contract we ask the model for.
type llmClassifyPayload struct {
	Groups []struct {
		Name string   `json:"name"`
		Tags []string `json:"tags"`
	} `json:"groups"`
	AssetTags []struct {
		AssetID string   `json:"asset_id"`
		Tags    []string `json:"tags"`
	} `json:"asset_tags"`
}

func (e *Engine) tryClassifyLLM(ctx context.Context, providerID, model string, keys []string, counts map[string]int, groups []domain.TagGroup, untagged, contextAssets []domain.Asset, isZH bool) (llmClassifyPayload, bool) {
	if len(keys) == 0 && len(untagged) == 0 {
		return llmClassifyPayload{}, false
	}
	system := "You are Weft's tag librarian. Reply ONLY with minified JSON matching {\"groups\":[{\"name\":\"...\",\"tags\":[\"...\"]}],\"asset_tags\":[{\"asset_id\":\"...\",\"tags\":[\"...\"]}]}. Use only tag keys that exist in the provided list for groups, and only the provided asset ids for asset_tags. Never invent tags for assets you cannot infer. 3-6 groups maximum, at most 3 tags per asset."
	if isZH {
		system += " Group names must be concise Simplified Chinese."
	}
	prompt := buildClassifyPrompt(keys, counts, groups, untagged, contextAssets, isZH)
	text, ok := e.tryCompleteLLM(ctx, providerID, model, system, prompt)
	if !ok || strings.TrimSpace(text) == "" {
		return llmClassifyPayload{}, false
	}
	parsed, err := parseLLMClassify(text)
	if err != nil {
		return llmClassifyPayload{}, false
	}
	return parsed, true
}

// parseLLMClassify tolerates markdown code fences and leading prose.
func parseLLMClassify(text string) (llmClassifyPayload, error) {
	clean := strings.TrimSpace(text)
	if i := strings.Index(clean, "{"); i > 0 {
		clean = clean[i:]
	}
	if j := strings.LastIndex(clean, "}"); j >= 0 {
		clean = clean[:j+1]
	}
	var out llmClassifyPayload
	if err := json.Unmarshal([]byte(clean), &out); err != nil {
		return llmClassifyPayload{}, err
	}
	return out, nil
}

func buildClassifyPrompt(keys []string, counts map[string]int, groups []domain.TagGroup, untagged, contextAssets []domain.Asset, isZH bool) string {
	var b strings.Builder
	if isZH {
		b.WriteString("现有标签（key × 使用次数）：\n")
	} else {
		b.WriteString("Existing tags (key × usage):\n")
	}
	for i, k := range keys {
		if i >= 150 {
			break
		}
		b.WriteString(fmt.Sprintf("- %s × %d\n", k, counts[k]))
	}
	if len(groups) > 0 {
		b.WriteString("\nExisting groups: ")
		for i, g := range groups {
			if i > 0 {
				b.WriteString(", ")
			}
			b.WriteString(g.Name)
		}
		b.WriteString("\n")
	}
	if isZH {
		b.WriteString(fmt.Sprintf("\n未打标素材（%d 项，仅可为这些 id 提议标签）：\n", len(untagged)))
	} else {
		b.WriteString(fmt.Sprintf("\nUntagged assets (%d, propose tags only for these ids):\n", len(untagged)))
	}
	for _, a := range untagged {
		b.WriteString(fmt.Sprintf("- [%s] %s：%.120s\n", a.ID, a.Title, firstNonEmpty(a.Summary, a.Note, a.Excerpt)))
	}
	if len(contextAssets) > 0 {
		b.WriteString("\nTagged assets for context (do NOT propose tags for these):\n")
		for _, a := range contextAssets {
			keys := make([]string, 0, len(a.Tags))
			for _, t := range a.Tags {
				keys = append(keys, t.Key())
			}
			b.WriteString(fmt.Sprintf("- [%s] %s (%s)\n", a.ID, a.Title, strings.Join(keys, ", ")))
		}
	}
	return b.String()
}

// mergeLLMResult folds a successful model reply into the offline proposal set.
// Unknown tag keys and unknown / already-tagged assets are dropped so the model
// can never widen the blast radius beyond what the vault already contains.
func mergeLLMResult(res *TagClassifyResult, llm llmClassifyPayload, keys []string, counts map[string]int, untagged []domain.Asset) {
	known := make(map[string]bool, len(keys))
	for _, k := range keys {
		known[k] = true
	}
	untaggedByID := make(map[string]domain.Asset, len(untagged))
	for _, a := range untagged {
		untaggedByID[a.ID] = a
	}
	for i := range res.ProposedGroups {
		res.ProposedGroups[i].TagKeys = dedupeKeys(res.ProposedGroups[i].TagKeys, "")
	}
	for _, g := range llm.Groups {
		name := strings.TrimSpace(g.Name)
		if name == "" {
			continue
		}
		members := []string{}
		for _, raw := range g.Tags {
			t, err := domain.ParseTag(raw)
			if err != nil || !known[t.Key()] {
				continue
			}
			members = append(members, t.Key())
		}
		members = dedupeKeys(members, "")
		if len(members) == 0 {
			continue
		}
		merged := false
		for i := range res.ProposedGroups {
			pg := &res.ProposedGroups[i]
			if strings.EqualFold(pg.Name, name) || strings.EqualFold(pg.NameZH, name) || overlapRatio(pg.TagKeys, members) >= 0.5 {
				pg.TagKeys = dedupeKeys(append(pg.TagKeys, members...), "")
				pg.TagCount = len(pg.TagKeys)
				pg.AssetCount = 0
				for _, k := range pg.TagKeys {
					pg.AssetCount += counts[k]
				}
				merged = true
				break
			}
		}
		if !merged {
			assetCount := 0
			for _, k := range members {
				assetCount += counts[k]
			}
			res.ProposedGroups = append(res.ProposedGroups, TagGroupSuggestion{
				ID: "grp_llm_" + store.NewULID(), Name: name, NameZH: name, Color: nextLLMColor(len(res.ProposedGroups)),
				TagKeys: members, TagCount: len(members), AssetCount: assetCount, Source: "llm",
			})
		}
	}
	if res.ProposedAssetTags == nil {
		res.ProposedAssetTags = []AssetTagSuggestion{}
	}
	existing := map[string]bool{}
	for _, a := range res.ProposedAssetTags {
		existing[a.AssetID] = true
	}
	for _, at := range llm.AssetTags {
		if _, ok := untaggedByID[at.AssetID]; !ok {
			continue
		}
		tags := []string{}
		for _, raw := range at.Tags {
			t, err := domain.ParseTag(raw)
			if err != nil || isProvenanceTag(t) {
				continue
			}
			tags = append(tags, t.Key())
		}
		tags = dedupeKeys(tags, "")
		if len(tags) == 0 {
			continue
		}
		if len(tags) > 3 {
			tags = tags[:3]
		}
		if existing[at.AssetID] {
			// Model tags lead (they are the smarter pick); heuristic extras fill the
			// remaining slots up to the 3-tag cap.
			for i := range res.ProposedAssetTags {
				if res.ProposedAssetTags[i].AssetID == at.AssetID {
					merged := dedupeKeys(append(tags, res.ProposedAssetTags[i].Tags...), "")
					if len(merged) > 3 {
						merged = merged[:3]
					}
					res.ProposedAssetTags[i].Tags = merged
					res.ProposedAssetTags[i].Source = "llm"
				}
			}
			continue
		}
		title := untaggedByID[at.AssetID].Title
		res.ProposedAssetTags = append(res.ProposedAssetTags, AssetTagSuggestion{ID: "asset:" + at.AssetID, AssetID: at.AssetID, Title: title, Tags: tags, Reason: "suggested by AI provider", Source: "llm"})
	}
}

func overlapRatio(a, b []string) float64 {
	if len(a) == 0 || len(b) == 0 {
		return 0
	}
	set := make(map[string]bool, len(a))
	for _, x := range a {
		set[x] = true
	}
	hits := 0
	for _, y := range b {
		if set[y] {
			hits++
		}
	}
	return float64(hits) / float64(min(len(a), len(b)))
}

func nextLLMColor(i int) string {
	palette := []string{"#bc7c40", "#8c7210", "#3a8753", "#1c9f8f", "#4894c9", "#c36e87", "#ab5a4a"}
	return palette[i%len(palette)]
}
