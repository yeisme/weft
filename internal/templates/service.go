package templates

import (
	"encoding/json"
	"fmt"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/plugins"
)

func board(cols int, labels ...string) domain.TemplatePayload {
	var p domain.TemplatePayload
	for i, label := range labels {
		id := fmt.Sprint(i)
		title, body, _ := strings.Cut(label, "｜")
		p.Nodes = append(p.Nodes, domain.CanvasNode{ID: id, Title: title, BodyMD: body, X: float64(i%cols) * 320, Y: float64(i/cols) * 220, W: 268, H: 168})
		if i > 0 && cols == 3 {
			p.Edges = append(p.Edges, domain.CanvasEdge{SourceNodeID: fmt.Sprint(i - 1), TargetNodeID: id})
		}
	}
	return p
}

func Library(packs []plugins.PackTemplate) []domain.WorkspaceTemplate {
	var out []domain.WorkspaceTemplate
	add := func(id string, kind domain.TemplateKind, title, summary string, p domain.TemplatePayload) {
		out = append(out, domain.WorkspaceTemplate{ID: id, Slug: id, Kind: kind, Title: title, Summary: summary, Locale: "zh-CN", Payload: p, Source: "builtin"})
	}
	add("prd", "document", "单页产品 PRD", "从用户问题到验收清单，保留决策依据。", domain.TemplatePayload{Markdown: "# {{title}}\n\n## 谁遇到了什么问题\n\n## 本次目标与非目标\n\n## 核心路径\n1. 入口\n2. 操作\n3. 反馈\n\n## 验收\n- [ ] 正常路径可完成\n- [ ] 空状态和失败可恢复\n\n## 参考与反链\n"})
	add("comparison", "board", "竞品拆解对照板", "并排比较两条路径，记下关键差异。", board(2, "产品 A · 入口｜第一眼看到了什么？", "产品 B · 入口｜第一眼看到了什么？", "产品 A · 完成｜记录步骤与阻力", "产品 B · 完成｜记录步骤与阻力", "关键差异｜值得验证的一个假设"))
	add("storyboard", "board", "短片分镜节奏板", "按镜头标出动作、声音和转场。", board(3, "01 · 建立｜环境与视线", "02 · 转折｜动作与节奏", "03 · 落点｜留白与声音"))
	add("decision", "board", "产品探索决策板", "把核心循环和这次不做的事放在一起。", board(3, "触发｜用户为什么来？", "核心循环｜完成与反馈", "Cut List｜删掉什么仍可成立？"))
	add("updates", "research", "竞品更新周报", "每周核对官网和变更日志。", domain.TemplatePayload{Schedule: "weekly", URLs: []string{"https://github.blog/changelog/"}, Prompt: "仅列本周新增、变更与下线功能。给出原始链接、日期、影响人群及一条值得验证的假设。"})
	add("patterns", "research", "设计系统与交互采样", "对照组件状态、键盘路径和无障碍说明。", domain.TemplatePayload{Schedule: "weekly", URLs: []string{"https://www.w3.org/WAI/ARIA/apg/patterns/"}, Prompt: "按触发、状态、反馈、键盘操作提炼交互模式，标记来源与反例。"})
	add("mood", "inspiration", "视觉参考情绪墙", "按光线、构图和质感整理参考。", domain.TemplatePayload{Folders: []string{"光线", "构图", "质感"}})
	add("brand", "inspiration", "品牌字体与色板档案", "归档字样、配色与使用场景。", domain.TemplatePayload{Folders: []string{"字体", "色板", "应用案例"}})
	for _, pack := range packs {
		raw, _ := json.Marshal(pack.Payload)
		var t domain.WorkspaceTemplate
		if json.Unmarshal(raw, &t) != nil {
			continue
		}
		if pack.Payload["payload"] == nil && json.Unmarshal(raw, &t.Payload) != nil {
			continue
		}
		switch t.Kind {
		case "document", "board", "research", "inspiration":
		default:
			continue
		}
		t.Source = "pack:" + pack.PackSlug
		t.ID = t.Source + ":" + pack.Slug
		t.Slug = pack.Slug
		t.Title = pack.Name
		t.Summary = pack.Description
		t.Tags = pack.Tags
		out = append(out, t)
	}
	return out
}
