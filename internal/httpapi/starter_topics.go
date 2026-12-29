package httpapi

import (
	"context"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/store"
)

type starterPlan struct {
	design, launch                           domain.Topic
	layout, typography, copy, brand, release domain.TopicModule
}

func (seed *starterWorkspace) addTopicsAndTasks(ctx context.Context) (int, int, int) {
	dueSoon := time.Now().UTC().AddDate(0, 0, 2).Format("2006-01-02")
	dueWeek := time.Now().UTC().AddDate(0, 0, 5).Format("2006-01-02")

	t1, err1 := seed.st.CreateTopic(ctx, domain.Topic{
		Slug:         "swiss-warm-paper-system",
		Name:         seed.pick("瑞士暖纸设计系统", "Swiss Warm Paper System"),
		Description:  seed.pick("版面怎么分、颜色怎么用、字清不清楚，都按这里定的来。", "How we divide a page, use colour and keep text clear."),
		Color:        "#D95D39",
		Icon:         "layout",
		Status:       domain.TopicActive,
		CoverAssetID: seed.grid,
		Tags:         []string{"design", "swiss", "design-system", "editorial"},
		SortOrder:    1,
	})
	t2, err2 := seed.st.CreateTopic(ctx, domain.Topic{
		Slug:         "pack-launch-cloud-deploy",
		Name:         seed.pick("作品包发布与云端上线", "Pack Launch & Cloud Deploy"),
		Description:  seed.pick("把中英文说明、封面和声音备齐，再放到网上。", "Get the text in both languages, the cover and the sound ready, then put it online."),
		Color:        "#2B6CB0",
		Icon:         "rocket",
		Status:       domain.TopicActive,
		CoverAssetID: seed.gradient,
		Tags:         []string{"commercial", "editorial", "design", "ai"},
		SortOrder:    2,
	})
	if err1 != nil || err2 != nil {
		return 0, 0, 0
	}
	plan := starterPlan{design: t1, launch: t2}
	seed.addModules(ctx, &plan)
	seed.linkChecklist(ctx, plan, dueSoon)
	seed.addTasks(ctx, plan, dueSoon, dueWeek)
	topics, _ := seed.st.ListTopics(ctx, "")
	tasks, _ := seed.st.ListTasks(ctx, store.TaskFilter{})
	modTotal := 0
	for _, tp := range topics {
		modTotal += len(tp.Modules)
	}
	return len(topics), modTotal, len(tasks)
}

func (seed *starterWorkspace) addModules(ctx context.Context, plan *starterPlan) {
	plan.layout, _ = seed.st.CreateModule(ctx, domain.TopicModule{
		TopicID: plan.design.ID, ProjectID: seed.brandProject,
		Name:    seed.pick("版面和颜色", "Layout and colour"),
		Summary: seed.pick("十二栏的网格，一个浅的底和一个深的底。", "Twelve columns, one light ground and one dark."),
		Kind:    domain.ModuleDesign, Status: domain.ModuleDone, SortOrder: 1,
		AssetIDs: []string{seed.grid, seed.gradient, seed.mark},
		Tags:     []string{"design", "swiss", "color"},
	})
	plan.typography, _ = seed.st.CreateModule(ctx, domain.TopicModule{
		TopicID: plan.design.ID, ProjectID: seed.brandProject,
		Name:    seed.pick("字清不清楚", "Clear text"),
		Summary: seed.pick("算对比度的代码，和一页能点的颜色。", "Code that measures contrast, and a page of colours to click."),
		Kind:    domain.ModuleCode, Status: domain.ModuleActive, SortOrder: 2,
		AssetIDs: []string{seed.code, seed.specimen},
		Tags:     []string{"code", "color", "design-system"},
	})
	_, _ = seed.st.CreateModule(ctx, domain.TopicModule{
		TopicID: plan.design.ID, ProjectID: seed.brandProject,
		Name:    seed.pick("瑞士风格的资料", "Reading on the Swiss style"),
		Summary: seed.pick("网上看到的笔记，和我们自己定的四条。", "Notes from the web, and our own four rules."),
		Kind:    domain.ModuleResearch, Status: domain.ModuleDone, SortOrder: 3,
		AssetIDs: []string{seed.web, seed.note},
		Tags:     []string{"swiss", "editorial", "reference"},
	})
	plan.copy, _ = seed.st.CreateModule(ctx, domain.TopicModule{
		TopicID: plan.launch.ID, ProjectID: seed.kitProject,
		Name:    seed.pick("中英文说明", "Text in both languages"),
		Summary: seed.pick("两种语言说的是一回事，同一个词不换说法。", "Both say the same, and a word stays the same word."),
		Kind:    domain.ModuleContent, Status: domain.ModuleActive, SortOrder: 1,
		AssetIDs: []string{seed.note, seed.specimen, seed.prompt},
		Tags:     []string{"editorial", "ai", "design"},
	})
	plan.brand, _ = seed.st.CreateModule(ctx, domain.TopicModule{
		TopicID: plan.launch.ID, ProjectID: seed.kitProject,
		Name:    seed.pick("标志和声音", "Mark and sound"),
		Summary: seed.pick("封面上的标志，和试听时先响起来的那段和弦。", "The mark on the cover, and the chord people hear first."),
		Kind:    domain.ModuleDesign, Status: domain.ModuleActive, SortOrder: 2,
		AssetIDs: []string{seed.mark, seed.chord, seed.grid},
		Tags:     []string{"design", "brand", "audio"},
	})
	plan.release, _ = seed.st.CreateModule(ctx, domain.TopicModule{
		TopicID: plan.launch.ID, ProjectID: seed.kitProject,
		Name:    seed.pick("放到网上", "Going online"),
		Summary: seed.pick("把作品页发到 Vercel 或 Cloudflare，再自己打开看一遍。", "Publish the page to Vercel or Cloudflare, then open it once yourself."),
		Kind:    domain.ModuleRelease, Status: domain.ModuleTodo, SortOrder: 3,
		AssetIDs: []string{seed.grid, seed.specimen},
		Tags:     []string{"commercial", "editorial", "design-kit"},
	})
}

func (seed *starterWorkspace) linkChecklist(ctx context.Context, plan starterPlan, dueSoon string) {
	// Sync Project 1 checklist items into first-class tasks (creates 2 tasks), then link to topic/modules.
	if seed.brandProject != "" {
		if syncRes, sErr := seed.st.SyncProjectChecklistTasks(ctx, seed.brandProject, false); sErr == nil {
			for i, tsk := range syncRes.Items {
				modID := plan.layout.ID
				prio := domain.PriorityP2
				if i == 1 {
					modID = plan.typography.ID
					prio = domain.PriorityP1
				}
				tid := plan.design.ID
				tags := []string{"design", "swiss", "color"}
				_, _ = seed.st.UpdateTask(ctx, tsk.ID, store.TaskPatch{
					TopicID:  &tid,
					ModuleID: &modID,
					Priority: &prio,
					DueAt:    &dueSoon,
					Tags:     &tags,
				})
			}
		}
	}
}

func (seed *starterWorkspace) addTasks(ctx context.Context, plan starterPlan, dueSoon, dueWeek string) {
	// Add 4 additional rich tasks across topics/modules (total 6 tasks, including Agent-assigned task).
	_, _ = seed.st.CreateTask(ctx, domain.CreatorTask{
		Title:         seed.pick("量一遍深色主题里的字够不够清楚", "Measure how clear the text is in the dark theme"),
		DescriptionMD: seed.pick("用 "+domain.FormatAssetRef("WCAG 对比度校验工具函数", seed.code)+" 算 "+domain.FormatAssetRef("黑曜石暖琥珀地平线渐变", seed.gradient)+" 上面的字，正文要到 4.5。", "Use "+domain.FormatAssetRef("WCAG Contrast Ratio Helper", seed.code)+" for text on "+domain.FormatAssetRef("Obsidian Horizon Gradient", seed.gradient)+". Body text needs 4.5."),
		Status:        domain.TaskInProgress,
		Priority:      domain.PriorityP1,
		DueAt:         dueSoon,
		TopicID:       plan.design.ID,
		ModuleID:      plan.typography.ID,
		ProjectID:     seed.brandProject,
		AssetIDs:      []string{seed.code, seed.gradient},
		Tags:          []string{"code", "color", "design-system"},
		AssigneeKind:  domain.AssigneeUser,
		SortOrder:     3,
	})
	_, _ = seed.st.CreateTask(ctx, domain.CreatorTask{
		Title:           seed.pick("让 Agent 对一遍中英文说明", "Let the Agent compare the text in both languages"),
		DescriptionMD:   seed.pick("按 "+domain.FormatAssetRef("艺术指导版面评审提示词", seed.prompt)+" 和 "+domain.FormatAssetRef("创作工作台工艺准则", seed.note)+" 来看：两种语言说的是不是一回事，同一个词有没有换说法。", "Go by "+domain.FormatAssetRef("Editorial Art Director Critique Prompt", seed.prompt)+" and "+domain.FormatAssetRef("Creator Workbench Manifesto", seed.note)+": do both say the same, and does a word stay the same word?"),
		Status:          domain.TaskTodo,
		Priority:        domain.PriorityP0,
		DueAt:           dueSoon,
		TopicID:         plan.launch.ID,
		ModuleID:        plan.copy.ID,
		ProjectID:       seed.kitProject,
		AssetIDs:        []string{seed.prompt, seed.note, seed.specimen},
		Tags:            []string{"ai", "editorial", "design"},
		AssigneeKind:    domain.AssigneeAgent,
		AssigneeAgentID: "weft-byok",
		SortOrder:       4,
	})
	_, _ = seed.st.CreateTask(ctx, domain.CreatorTask{
		Title:         seed.pick("听听标志和开场的声音配不配", "Hear whether the mark and the opening sound go together"),
		DescriptionMD: seed.pick("把 "+domain.FormatAssetRef("包豪斯几何模数印记", seed.mark)+" 和 "+domain.FormatAssetRef("温暖电钢和弦铺底音色", seed.chord)+" 放在一起，看是不是一个感觉。", "Put "+domain.FormatAssetRef("Bauhaus Precision Mark", seed.mark)+" beside "+domain.FormatAssetRef("Warm Rhodes Chord Bed", seed.chord)+" and see whether they feel alike."),
		Status:        domain.TaskReview,
		Priority:      domain.PriorityP2,
		DueAt:         dueWeek,
		TopicID:       plan.launch.ID,
		ModuleID:      plan.brand.ID,
		ProjectID:     seed.kitProject,
		AssetIDs:      []string{seed.mark, seed.chord},
		Tags:          []string{"design", "brand", "audio"},
		AssigneeKind:  domain.AssigneeUser,
		SortOrder:     5,
	})
	_, _ = seed.st.CreateTask(ctx, domain.CreatorTask{
		Title:         seed.pick("把作品页放到网上", "Put the page of the work online"),
		DescriptionMD: seed.pick("在「交付 → 发布到网站」里发到 Vercel 或 Cloudflare，封面用 "+domain.FormatAssetRef("瑞士暖纸十二栏版面网格", seed.grid)+"。", "Under Deliver → Publish, send it to Vercel or Cloudflare. The cover is "+domain.FormatAssetRef("Swiss Editorial Paper Grid", seed.grid)+"."),
		Status:        domain.TaskTodo,
		Priority:      domain.PriorityP1,
		DueAt:         dueWeek,
		TopicID:       plan.launch.ID,
		ModuleID:      plan.release.ID,
		ProjectID:     seed.kitProject,
		AssetIDs:      []string{seed.grid, seed.specimen},
		Tags:          []string{"commercial", "editorial", "design-kit"},
		AssigneeKind:  domain.AssigneeUser,
		SortOrder:     6,
	})
}
