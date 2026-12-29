package httpapi

import (
	"context"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/store"
)

func (seed *starterWorkspace) addResearchBoard(ctx context.Context) (int, int, int, int) {
	topics, _ := seed.st.ListTopics(ctx, "")
	tasks, _ := seed.st.ListTasks(ctx, store.TaskFilter{})
	var t1, t2 domain.Topic
	if len(topics) >= 1 {
		t1 = topics[0]
	}
	if len(topics) >= 2 {
		t2 = topics[1]
	}
	seededDigest, watchCount, digestCount := seed.addResearch(ctx, t1)
	seed.addBoard(ctx, t1, t2, tasks, seededDigest)
	nodes, edges, _ := seed.st.GetCanvasBoard(ctx, "default")
	return len(nodes), len(edges), watchCount, digestCount
}

func (seed *starterWorkspace) addResearch(ctx context.Context, t1 domain.Topic) (domain.ResearchDigest, int, int) {
	watchCount, digestCount := 0, 0
	var seededDigest domain.ResearchDigest
	if t1.ID != "" {
		now := time.Now().UTC()
		watch, wErr := seed.st.CreateResearchWatch(ctx, domain.ResearchWatch{
			TargetKind:  domain.ResearchTargetTopic,
			TargetID:    t1.ID,
			Name:        seed.pick("瑞士排版趋势监测", "Swiss Editorial Trends Watch"),
			URLs:        []string{starterWebURL(seed.isZH)},
			Keywords:    []string{seed.pick("瑞士", "swiss"), seed.pick("网格", "grid"), seed.pick("比例", "typography"), seed.pick("留白", "asymmetric")},
			Prompt:      seed.pick("这一页有变化时，说清楚改了什么，哪些能用到我的版面里。", "When this page changes, say what is different and what I can use in my own layouts."),
			Schedule:    domain.ResearchScheduleDaily,
			AgentID:     "weft-byok",
			Enabled:     true,
			LastRunAt:   now.Add(-2 * time.Hour).Format(time.RFC3339Nano),
			NextRunAt:   store.ComputeNextResearchRun(domain.ResearchScheduleDaily, now),
			LastStatus:  domain.ResearchStatusSucceeded,
			UnreadCount: 1,
		})
		if wErr == nil {
			watchCount = 1
			attIDs := []string{}
			for _, id := range []string{seed.web, seed.grid} {
				if id != "" {
					attIDs = append(attIDs, id)
				}
			}
			digest, dErr := seed.st.CreateResearchDigest(ctx, domain.ResearchDigest{
				WatchID:    watch.ID,
				TargetKind: string(domain.ResearchTargetTopic),
				TargetID:   t1.ID,
				Title:      seed.pick("瑞士排版趋势简报 · 第一次看", "Swiss Editorial Trends Digest · First look"),
				SummaryMD: seed.pick(
					"## 这一页在讲什么\n\n- **先有格子**：版面先分成固定的格子，再放图文，求的是比例、秩序和连续感。\n- **留白也算版面**：空出来的地方和内容一起规划，信息读起来更快。\n- **你库里相关的素材**："+domain.FormatAssetRef("国际主义平面风格——网格比例参考", seed.web)+"、"+domain.FormatAssetRef("瑞士暖纸十二栏版面网格", seed.grid)+"。\n",
					"## What this page is about\n\n- **A grid first**: layouts are asymmetric, and still everything sits on a grid.\n- **Type does the work**: sans-serif faces, flush left and ragged right, with the type itself as a main element of the design.\n- **Related in your library**: "+domain.FormatAssetRef("International Typographic Style — Grid Proportions", seed.web)+", "+domain.FormatAssetRef("Swiss Editorial Paper Grid", seed.grid)+".\n",
				),
				DiffHighlights: []string{
					seed.pick("第一次记录，下次起只说有变化的地方", "First look at this page. From the next one on, only what changed"),
					seed.pick("已把 2 件相关素材挂到「瑞士暖纸设计系统」话题", "2 related assets were attached to the topic Swiss Warm Paper System"),
				},
				Sources: []domain.ResearchSource{
					{
						URL:     starterWebURL(seed.isZH),
						Title:   seed.pick("栅格设计 - 维基百科，自由的百科全书", "International Typographic Style - Wikipedia"),
						Excerpt: seed.pick("运用固定的格子设计版面布局，其风格工整简洁。", "A systemic approach to graphic design that emphasizes simplicity, clarity, readability, and objectivity."),
						Status:  "ok",
					},
				},
				AttachedAssetIDs: attIDs,
				ProviderMode:     domain.ResearchDigestSample,
				DurationMS:       142,
			})
			if dErr == nil {
				digestCount = 1
				seededDigest = digest
			}
		}
	}
	return seededDigest, watchCount, digestCount
}

func (seed *starterWorkspace) addBoard(ctx context.Context, t1, t2 domain.Topic, tasks []domain.CreatorTask, seededDigest domain.ResearchDigest) {
	_, _ = seed.st.CreateCanvasNode(ctx, domain.CanvasNode{
		BoardID: "default", Kind: domain.CanvasNodeFrame, RefID: t1.ID,
		Title: seed.pick("瑞士暖纸设计系统", "Swiss Warm Paper System"),
		X:     40, Y: 40, W: 720, H: 472, Color: "#D95D39", ZIndex: 0,
		Meta: map[string]any{"topic_slug": t1.Slug},
	})
	_, _ = seed.st.CreateCanvasNode(ctx, domain.CanvasNode{
		BoardID: "default", Kind: domain.CanvasNodeFrame, RefID: t2.ID,
		Title: seed.pick("作品包发布与云端上线", "Pack Launch & Cloud Deploy"),
		X:     868, Y: 40, W: 720, H: 472, Color: "#2B6CB0", ZIndex: 0,
		Meta: map[string]any{"topic_slug": t2.Slug},
	})
	taskNode1, taskNode2, taskNode3 := seed.addBoardTasks(ctx, tasks)
	assetNode1, _ := seed.st.CreateCanvasNode(ctx, domain.CanvasNode{
		BoardID: "default", Kind: domain.CanvasNodeAsset, RefID: seed.grid,
		Title: seed.pick("瑞士暖纸十二栏版面网格", "Swiss Editorial Paper Grid"),
		X:     452, Y: 108, W: 276, H: 196, ZIndex: 3,
	})
	assetNode2, _ := seed.st.CreateCanvasNode(ctx, domain.CanvasNode{
		BoardID: "default", Kind: domain.CanvasNodeAsset, RefID: seed.gradient,
		Title: seed.pick("黑曜石暖琥珀地平线渐变", "Obsidian Horizon Gradient"),
		X:     1280, Y: 108, W: 276, H: 196, ZIndex: 3,
	})
	assetNode3, _ := seed.st.CreateCanvasNode(ctx, domain.CanvasNode{
		BoardID: "default", Kind: domain.CanvasNodeAsset, RefID: seed.mark,
		Title: seed.pick("包豪斯几何模数印记", "Bauhaus Precision Mark"),
		X:     1280, Y: 328, W: 276, H: 152, ZIndex: 3,
	})
	noteNode, _ := seed.st.CreateCanvasNode(ctx, domain.CanvasNode{
		BoardID: "default", Kind: domain.CanvasNodeNote,
		Title:  seed.pick("画布怎么用", "How the board works"),
		BodyMD: seed.pick("从卡片边上的圆点拖到另一张，就连上了。按 `Alt+N` 新建任务、话题或文档。", "Drag from the dot at the edge of a card to another one to join them. `Alt+N` makes a new task, topic or document."),
		X:      896, Y: 316, W: 276, H: 152, Color: "#F5EAD6", ZIndex: 3,
	})

	var digestNode domain.CanvasNode
	if seededDigest.ID != "" {
		digestNode, _ = seed.st.CreateCanvasNode(ctx, domain.CanvasNode{
			BoardID: "default", Kind: domain.CanvasNodeDigest, RefID: seededDigest.ID,
			Title:  seededDigest.Title,
			BodyMD: strings.Join(seededDigest.DiffHighlights, "\n- "),
			X:      452, Y: 328, W: 276, H: 156, Color: "#2F855A", ZIndex: 4,
			Meta: map[string]any{"watch_id": seededDigest.WatchID, "provider_mode": seededDigest.ProviderMode},
		})
	}

	connect := func(src, dst domain.CanvasNode, label string, style domain.CanvasEdgeStyle) {
		if src.ID == "" || dst.ID == "" {
			return
		}
		_, _ = seed.st.CreateCanvasEdge(ctx, domain.CanvasEdge{
			BoardID: "default", SourceNodeID: src.ID, TargetNodeID: dst.ID, Label: label, Style: style,
		})
	}
	connect(assetNode1, taskNode1, seed.pick("参考", "reference"), domain.CanvasEdgeSolid)
	connect(digestNode, taskNode2, seed.pick("依据", "based on"), domain.CanvasEdgeDashed)
	connect(taskNode2, taskNode3, seed.pick("接着做", "next"), domain.CanvasEdgeSolid)
	connect(taskNode3, assetNode2, seed.pick("封面", "cover"), domain.CanvasEdgeSolid)
	connect(noteNode, assetNode3, seed.pick("标志", "mark"), domain.CanvasEdgeDashed)
}

func (seed *starterWorkspace) addBoardTasks(ctx context.Context, tasks []domain.CreatorTask) (domain.CanvasNode, domain.CanvasNode, domain.CanvasNode) {
	var taskNode1, taskNode2, taskNode3 domain.CanvasNode
	for i, tsk := range tasks {
		if i == 0 {
			taskNode1, _ = seed.st.CreateCanvasNode(ctx, domain.CanvasNode{
				BoardID: "default", Kind: domain.CanvasNodeTask, RefID: tsk.ID,
				Title: tsk.Title, BodyMD: tsk.DescriptionMD,
				X: 68, Y: 108, W: 276, H: 156, ZIndex: 2,
				Meta: map[string]any{"status": string(tsk.Status), "priority": string(tsk.Priority)},
			})
		} else if i == 2 {
			taskNode2, _ = seed.st.CreateCanvasNode(ctx, domain.CanvasNode{
				BoardID: "default", Kind: domain.CanvasNodeTask, RefID: tsk.ID,
				Title: tsk.Title, BodyMD: tsk.DescriptionMD,
				X: 68, Y: 300, W: 276, H: 164, ZIndex: 2,
				Meta: map[string]any{"status": string(tsk.Status), "priority": string(tsk.Priority)},
			})
		} else if i == 3 {
			taskNode3, _ = seed.st.CreateCanvasNode(ctx, domain.CanvasNode{
				BoardID: "default", Kind: domain.CanvasNodeTask, RefID: tsk.ID,
				Title: tsk.Title, BodyMD: tsk.DescriptionMD,
				X: 896, Y: 108, W: 276, H: 168, ZIndex: 2,
				Meta: map[string]any{"status": string(tsk.Status), "priority": string(tsk.Priority), "assignee_kind": string(tsk.AssigneeKind)},
			})
		}
	}
	return taskNode1, taskNode2, taskNode3
}
