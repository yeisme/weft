// Package skills implements Weft's 5 built-in Creator Skills + custom Skills
// runner with BYOK LLM support, deterministic offline fallback, bilingual
// localization (zh-CN / en), and SOOTY Approve-Before-Apply Diff proposals
// backed by the undoable Change Log.
package skills

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/agent"
	"github.com/yeisme/weft/internal/capture"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/index"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

type Engine struct {
	store      *store.Store
	index      *index.Engine
	creds      *agent.Credentials
	httpClient *http.Client
}

func NewEngine(st *store.Store, idx *index.Engine, creds *agent.Credentials, cli *http.Client) *Engine {
	return &Engine{store: st, index: idx, creds: creds, httpClient: cli}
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
		var addTags []domain.AssetTag
		for _, raw := range stringSlice(prop.PatchPayload["add_tags"]) {
			if t, err := domain.ParseTag(raw); err == nil {
				addTags = append(addTags, t)
			}
		}
		var stagePtr *domain.AssetStage
		if st, ok := prop.PatchPayload["stage"].(string); ok && st != "" {
			s := domain.AssetStage(st)
			stagePtr = &s
		}
		res, err := e.store.BatchMutateAssets(ctx, store.BatchMutationSpec{
			Actor: "skill:" + run.AgentID, Summary: prop.Title, AssetIDs: stringSlice(prop.PatchPayload["asset_ids"]), Stage: stagePtr, AddTags: addTags,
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
	for _, p := range ps {
		if providerID != "" && p.ID != providerID {
			continue
		}
		key, err := e.creds.GetToken(p.CredentialRef)
		if err != nil {
			return "", false
		}
		if key == "" && p.Kind != "openai_compatible" {
			if providerID != "" || p.IsDefault {
				return "", false
			}
			continue
		}
		if reply, err := (agent.Runner{Client: e.httpClient}).Complete(ctx, p.AgentProvider, key, model, system, prompt); err == nil {
			return reply, true
		}
		return "", false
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
