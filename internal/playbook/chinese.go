package playbook

import "github.com/yeisme/weft/internal/domain"

var chinesePatterns = map[string]domain.PatternCard{
	"pricing-cadence-matrix": {
		Title:   "月付与年付切换，三档套餐对比",
		Summary: "三张细边卡片并排，只突出推荐套餐。切换计费周期时，三档价格一起更新。",
		UserFlow: []string{
			"在月付和年付之间切换，直接看到能省多少钱。",
			"对齐三档价格，用等宽数字和简短的权益清单方便横向比较。",
			"选定套餐后，主按钮直接进入新手引导或套餐确认页。",
		},
		StatesMatrix: map[string]string{
			"default": "默认选中年付，中间一档用 1px 的 var(--ds-accent) 描边。",
			"empty":   "当地没有公开价格时，只留一张卡，引导用户联系销售。",
			"loading": "价格位置用浅色骨架占位，卡片高度不变。",
			"error":   "在原位置说明原因并提供重试，保留已选的计费周期。",
		},
		LayoutNotesMD: "卡片等高，用 1px 的 `var(--ds-line)` 描边。所有价格都设为 `font-variant-numeric: tabular-nums`。",
		Acceptance: []string{
			"键盘切换后，所有价格在 16ms 内更新。",
			"主按钮和次要文字的对比度都达到 WCAG AA（至少 4.5:1）。",
			"手机宽度为 390px 时，页面没有横向溢出。",
		},
	},
	"calm-command-palette": {
		Title:   "双栏命令面板（⌘K）",
		Summary: "左边分组列出搜索结果，右边实时预览。双手留在键盘上就能找到并使用内容。",
		UserFlow: []string{
			"光标在输入框外时，按 ⌘K 或 / 打开面板。",
			"用 ↑ 和 ↓ 在素材、模式卡、提示词和原型的匹配结果间移动。",
			"按 Enter 跳转或直接插入，接着做手上的事。",
		},
		StatesMatrix: map[string]string{
			"default": "还没输入时，先列出最近使用的内容和常用操作。",
			"empty":   "没有匹配结果时，给出快速新建的快捷键。",
			"loading": "在搜索框里显示小号进度指示，原有结果留在原位。",
			"error":   "搜索失败时，仍可使用本地缓存的导航项。",
		},
		LayoutNotesMD: "面板最宽 640px，窄屏两侧留出页边距，外框用清晰的 1px 细线。",
		Acceptance: []string{
			"方向键可首尾循环，按 Esc 后焦点回到原处。",
			"输入法选词时，按 Enter 不会提前提交。",
		},
	},
}

var chinesePrompts = map[string]domain.PromptRecipe{
	"saas-multi-screen-flow": {
		Title:        "SaaS 工作台与套餐升级",
		Summary:      "沿用 DESIGN.md 的设计规范，把桌面工作台和升级流程串成一套原型。",
		TemplateBody: "请设计一个{{product_type}}工作台，让{{target_persona}}能专心完成{{core_job}}。界面要克制，细节要经得起推敲。信息密度设为{{density}}，总览页和定价页之间可以点击跳转。",
		Variables: []domain.PromptVariable{
			{Name: "product_type", Label: "产品类型", Default: "B2B SaaS"},
			{Name: "target_persona", Label: "目标用户", Default: "产品设计师"},
			{Name: "core_job", Label: "核心任务", Default: "整理视觉调研资料和原型"},
			{Name: "density", Label: "信息密度", Default: "适中", Options: []string{"紧凑", "适中", "宽松"}},
		},
		NegativeConstraints: "不用常见的霓虹紫渐变和 Lorem Ipsum 占位文案，卡片不要层层套框。",
	},
	"editorial-pitch-deck": {
		Title:        "杂志式提案演示",
		Summary:      "把调研发现和数据编排成一份简洁的 16:9 交互演示稿。",
		TemplateBody: "围绕「{{topic}}」，为{{audience}}做一份 16:9 提案演示稿。借鉴杂志的版面节奏，用克制的瑞士风格排版突出关键数据「{{headline_metric}}」。",
		Variables: []domain.PromptVariable{
			{Name: "topic", Label: "提案主题", Default: "第三季度产品原型计划"},
			{Name: "audience", Label: "听众", Default: "产品负责人"},
			{Name: "headline_metric", Label: "关键数据", Default: "验证速度提升至原来的 4.8 倍"},
		},
		NegativeConstraints: "每页最多 45 个词。不要用剪贴画，也别让要点列表挤满整页。",
	},
	"ux-pattern-teardown": {
		Title:        "拆解竞品的交互细节",
		Summary:      "从参考界面还原操作路径，梳理边界情况和验收标准。",
		TemplateBody: "请拆解{{domain_name}}中「{{feature_name}}」的使用体验。逐步写出用户操作，说明默认、加载、空白和出错时界面如何响应，再分析布局层级，最后列出开发验收清单。",
		Variables: []domain.PromptVariable{
			{Name: "feature_name", Label: "功能", Default: "定价与套餐切换"},
			{Name: "domain_name", Label: "领域", Default: "面向开发者的 SaaS"},
		},
		NegativeConstraints: "避免空泛评价。每个判断都要有具体的交互状态和限制条件作依据。",
	},
}
var chineseTaste = map[string]domain.TasteRule{
	"No Generic AI Purple Glow":         {Title: "去掉套路化的紫色光晕", RuleText: "不用霓虹紫或洋红色的发光阴影、漂浮的渐变色团，也不给卡片加彩色装饰条。", Rationale: "让原型和演示稿都保持瑞士平面设计的克制与耐看。"},
	"Tabular Numerals & Hairline Cards": {Title: "数字等宽，卡片用细线收边", RuleText: "关键指标和价格统一使用 font-variant-numeric: tabular-nums。卡片用 1px 的 var(--ds-line) 描边，内部不再套框。", Rationale: "数字更新时位置稳定，版面也更清爽。"},
}
