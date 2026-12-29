package skills

import (
	"cmp"
	"fmt"
	"slices"
	"strings"

	"github.com/yeisme/weft/internal/capture"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

// mostTags is how many tags one run proposes. The ones that fit the most assets come first.
const mostTags = 3

// withoutModel is what a skill can say and propose from the things alone. The proposals are the same when a model
// writes the text, so they have to stand by themselves.
func withoutModel(skill domain.AgentProfile, req apitypes.RunSkillRequest, assets []domain.Asset, proj *domain.CreatorProject, zh bool) (string, []domain.AgentProposal) {
	say := func(han, latin string) string {
		if zh {
			return han
		}
		return latin
	}
	count := func(n int) string {
		if zh {
			return fmt.Sprintf("%d 份素材", n)
		}
		if n == 1 {
			return "1 asset"
		}
		return fmt.Sprintf("%d assets", n)
	}
	gist := func(a domain.Asset) string { return capture.SummarizeLocal(a.Title, a.Note+" "+a.Excerpt) }
	ids := make([]string, 0, len(assets))
	for _, a := range assets {
		ids = append(ids, a.ID)
	}
	var md strings.Builder
	props := []domain.AgentProposal{}
	propose := func(p domain.AgentProposal) {
		p.ID = "prop_" + store.NewULID()
		props = append(props, p)
	}
	if len(assets) == 0 && (skill.Slug == "auto-tagger" || skill.Slug == "ai-session-digest" || skill.Slug == "distill-sparks") {
		return say("没有找到可以看的素材。先选几份，再跑一次。\n", "There is nothing to look at. Choose some assets and run it again.\n"), props
	}

	switch skill.Slug {
	case "auto-tagger":
		md.WriteString("## " + say("标签建议", "Suggested tags") + "\n\n")
		fits := map[string][]string{}
		for _, a := range assets {
			tags := capture.SuggestTagsLocal(a.Title, a.Note+" "+a.Excerpt, a.Language, a.SourceURL, a.Blob)
			if len(tags) == 0 {
				tags = []string{say("精选参考", "curated-spark")}
			}
			md.WriteString(fmt.Sprintf(say("- **%s**：#%s\n", "- **%s**: #%s\n"), a.Title, strings.Join(tags, say("、#", ", #"))))
			fits[tags[0]] = append(fits[tags[0]], a.ID)
		}
		tags := make([]string, 0, len(fits))
		for tag := range fits {
			tags = append(tags, tag)
		}
		slices.SortFunc(tags, func(a, b string) int {
			return cmp.Or(cmp.Compare(len(fits[b]), len(fits[a])), cmp.Compare(a, b))
		})
		for _, tag := range tags[:min(len(tags), mostTags)] {
			propose(domain.AgentProposal{
				Kind: "tag_batch", Title: fmt.Sprintf(say("给 %[1]s加上 #%[2]s", "Add #%[2]s to %[1]s"), count(len(fits[tag])), tag),
				TargetRef: count(len(fits[tag])), BeforeText: say("（未打标）", "(untagged)"), AfterText: "#" + tag,
				PatchPayload: map[string]any{"asset_ids": fits[tag], "add_tags": []string{tag}},
			})
		}
		name := say("收集箱里有标签的", "Sparks with tags")
		propose(domain.AgentProposal{
			Kind: "smart_folder_create", Title: fmt.Sprintf(say("新建智能文件夹「%s」", "Make a smart folder “%s”"), name),
			Summary:   say("收集箱里凡是有标签的，都会自动收进来。", "Everything in Spark that has a tag gathers there by itself."),
			TargetRef: name, AfterText: "stage:spark has:tag",
			PatchPayload: map[string]any{"name": name, "query_expr": "stage:spark has:tag"},
		})

	case "realize-blueprint":
		var plan strings.Builder
		plan.WriteString("## " + say("想做什么", "What it is about") + "\n\n" +
			firstNonEmpty(req.Prompt, say("把挑好的参考整理成一份能交付的作品。", "Turn the chosen references into something that can be handed over.")) + "\n")
		if len(assets) > 0 {
			plan.WriteString("\n## " + say("参考", "References") + "\n\n")
			for _, a := range assets {
				plan.WriteString(fmt.Sprintf("- %s\n", domain.FormatAssetRef(a.Title, a.ID)))
			}
		}
		plan.WriteString("\n## " + say("清单", "To do") + "\n\n" + say(
			"- [ ] 定下颜色、网格和字体\n- [ ] 做出原型和示例\n- [ ] 核对授权，准备交付\n",
			"- [ ] Settle colours, grid and type\n- [ ] Build the prototype and examples\n- [ ] Check the rights and get it ready to hand over\n"))
		p := domain.AgentProposal{Kind: "project_doc_patch"}
		if proj == nil {
			title := say("作品计划", "Plan")
			whole := "# " + title + "\n\n" + plan.String()
			p.Title, p.TargetRef = fmt.Sprintf(say("新建文档「%s」", "Make a new document “%s”"), title), "new_project"
			p.AfterText = whole
			p.PatchPayload = map[string]any{"project_id": "", "title": title, "markdown_doc": whole, "asset_ids": ids}
		} else if now := strings.TrimSpace(proj.MarkdownDoc); now == "" {
			whole := "# " + proj.Title + "\n\n" + plan.String()
			p.Title, p.TargetRef = fmt.Sprintf(say("写进「%s」", "Write it into “%s”"), proj.Title), proj.ID
			p.AfterText = whole
			p.PatchPayload = map[string]any{"project_id": proj.ID, "title": proj.Title, "markdown_doc": whole, "asset_ids": ids}
		} else {
			// What somebody has written stays. A plan made of headings never replaces it.
			p.Title, p.TargetRef = fmt.Sprintf(say("加到「%s」末尾", "Add it to the end of “%s”"), proj.Title), proj.ID
			p.BeforeText, p.AfterText = proj.MarkdownDoc, now+"\n\n"+plan.String()
			p.PatchPayload = map[string]any{"project_id": proj.ID, "title": proj.Title, "append_md": plan.String(), "asset_ids": ids}
		}
		propose(p)
		md.WriteString(plan.String())

	case "monetize-pack":
		if proj == nil {
			return say("先打开一篇要交付的文档，我再写它的简介和价格。\n", "Open the document you want to deliver, and I can write its summary and price.\n"), props
		}
		price := int64(2900)
		if len(proj.Assets) >= 8 {
			price = 4900
		}
		pitch := fmt.Sprintf(say("%s，里面有 %s，拿来就能用。", "%s, with %s that are ready to use."), proj.Title, count(len(proj.Assets)))
		if len(proj.Assets) == 0 {
			pitch = firstNonEmpty(proj.Summary, proj.Title)
		}
		md.WriteString(fmt.Sprintf("## "+say("「%s」怎么交付", "How to deliver “%s”")+"\n\n", proj.Title))
		md.WriteString(fmt.Sprintf(say("- 价格：$%.0f，付费版\n- 里面有：%s\n- 简介：%s\n", "- Price: $%.0f, paid\n- Inside: %s\n- Summary: %s\n"), float64(price)/100, count(len(proj.Assets)), pitch))
		propose(domain.AgentProposal{
			Kind: "pack_metadata", Title: fmt.Sprintf(say("给「%s」写上简介和价格", "Give “%s” a summary and a price"), proj.Title),
			TargetRef: proj.ID, BeforeText: proj.Summary, AfterText: pitch,
			PatchPayload: map[string]any{"project_id": proj.ID, "summary": pitch, "license_tier": "paid", "price_cents": float64(price)},
		})

	case "ai-session-digest":
		md.WriteString("## " + say("摘录", "In short") + "\n\n")
		for i, a := range assets {
			md.WriteString(fmt.Sprintf(say("%d. **%s**：%s\n", "%d. **%s**: %s\n"), i+1, a.Title, gist(a)))
		}
		first := assets[0]
		propose(domain.AgentProposal{
			Kind: "asset_summary", Title: fmt.Sprintf(say("把这段话写成「%s」的摘要", "Keep this as the summary of “%s”"), first.Title),
			TargetRef: first.ID, BeforeText: first.Summary, AfterText: gist(first),
			PatchPayload: map[string]any{"asset_id": first.ID, "summary": gist(first)},
		})

	default:
		heading := skill.Name
		if skill.Slug == "distill-sparks" {
			heading = say("提炼", "In short")
		}
		md.WriteString("## " + heading + "\n\n")
		for _, a := range assets {
			md.WriteString(fmt.Sprintf(say("- **%s**（%s）：%s\n", "- **%s** (%s): %s\n"), a.Title, stageName(a.Stage, zh), gist(a)))
		}
		if len(ids) > 0 {
			tag := say("已提炼", "distilled")
			propose(domain.AgentProposal{
				Kind: "tag_batch", Title: fmt.Sprintf(say("把 %s移到「%s」，加上 #%s", "Move %s to %s and add #%s"), count(len(ids)), stageName(domain.StageCurated, zh), tag),
				TargetRef: count(len(ids)), BeforeText: say("阶段：灵感", "stage:spark"), AfterText: stageName(domain.StageCurated, zh) + " · #" + tag,
				PatchPayload: map[string]any{"asset_ids": ids, "stage": "curated", "add_tags": []string{tag}},
			})
		}
	}
	return md.String(), props
}

// skillAsked stands for the question where somebody ran a skill without one.
func skillAsked(skill domain.AgentProfile, zh bool) string {
	if !zh {
		return skill.Description
	}
	switch skill.Slug {
	case "distill-sparks":
		return "把收集箱里的素材提炼一遍，给出标签"
	case "auto-tagger":
		return "看看还没有标签的素材，给出标签"
	case "realize-blueprint":
		return "把选中的素材写成一份计划"
	case "monetize-pack":
		return "给要交付的作品写简介、定价格"
	case "ai-session-digest":
		return "把对话记录提炼成几句话"
	default:
		return skill.Description
	}
}

// stageName is what the pages call a stage.
func stageName(st domain.AssetStage, zh bool) string {
	names := map[domain.AssetStage][2]string{
		domain.StageSpark: {"收集箱", "Spark"}, domain.StageCurated: {"已整理", "Curated"}, domain.StageBuilding: {"实现中", "Building"},
		domain.StageRealized: {"已定稿", "Ready"}, domain.StageMonetized: {"已交付", "Shipped"},
	}
	name, ok := names[st]
	switch {
	case !ok:
		return string(st)
	case zh:
		return name[0]
	default:
		return name[1]
	}
}
