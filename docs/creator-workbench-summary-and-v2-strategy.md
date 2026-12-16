# Weft 创作者工作台：现阶段全景总结、2026 市场调研与 V2 体验演进蓝图

> **文档角色**：Weft 在完成 **MIT 开源化 + Export-only Sharing + Prototype Studio + Designer Playbook + 21 工具 MCP 与原生 Agent 协同**（基线提交 `f2225ee`）后的总复盘与下一阶段产品战略规格书。
>
> **配套规划**：分波次施工与派单计划见 [`.plans/creator-workbench-v2-roadmap.md`](../.plans/creator-workbench-v2-roadmap.md)；MIT 商业化与 90 天冷启动打法见 [`docs/open-ecosystem-and-commercial-strategy.md`](./open-ecosystem-and-commercial-strategy.md)；当前真实 CLI 与 21 工具 MCP 参考见 [`docs/cli-and-mcp.md`](./cli-and-mcp.md)。

---

## 1. 现阶段工作全景总结（As-Built Inventory @ `f2225ee`）

经过 M1–M24 及 Dogfood 批次打磨，Weft 已建成一套完整、高性能、单二进制本地优先（`CGO_ENABLED=0` + SQLite WAL + 内存 Bitset 索引 + 嵌入式 React/Preact Studio + MyGo 原生桌面壳）的创作者基础设施：

| 模块 | 当前已落地能力 | 核心代码与数据层 |
| :--- | :--- | :--- |
| **灵感与视觉资产库 (`/library`, `/tags`, `/search`)** | 多模态捕获（文件/URL/灵感文本/代码片段/Finder 拖拽）、亚毫秒 RAM Bitset + n-gram 检索（SOOTY 语法）、连续缩放瀑布流、空格 Quick Look 灯箱、相似图搜索（`phash` + 标签 Jaccard + 调色板）、智能文件夹、双栏全局跨实体搜索、标签画廊与合并 | `internal/vault/*`（Migration `001–014`）、`studio/src/features/{vault,tags,search}` |
| **空间规划与自动调研 (`/tasks`, `/topics`, `/insights`)** | 多画板无限空间画布（节点/连线/分组框/自动排版/画布导出项目与 Markdown）、紧凑清单视图、话题与模块管理、SSRF 防护定时自动调研雷达（60s 调度 + Diff 摘要）、创作洞察脉搏看板 | `internal/research/`、`studio/src/features/{tasks,topics,insights}` |
| **双语写作与可逆历史 (`/build`)** | Notion × Obsidian 混合 Live Markdown 编辑器（`/` 块菜单、`@[Title](weft://...)` 可读引用、Callout、公式、内联音频、回链）、保结构无损双语翻译（`[[WEFT_KEEP_N]]` + 术语锁定）、全局双向 Undo/Redo、30 天回收站、项目修订历史与恢复确认 | `internal/translate/`、`studio/src/features/build` |
| **原型工坊与品味沉淀 (`/prototypes`, `/playbook`)** | 5 套内置 `DESIGN.md` 设计系统 + 从资产库离线提取 WCAG 配色；5 类交互产物（`prototype` / `deck` / `decision_room` / `visual_kit` / `micro_tool`）；零外网零 `allow-same-origin` 隔离预览沙盒 + 0ms `postMessage` 桥；DOM 实时观察/5 轴体检/确定性 AutoFix/从项目合成原型/多变体晋升/工程 Handoff；模式卡、参数化 Prompt 配方、六维双语标签、私有 `TASTE.md`、审批先行 Distill Inbox | `internal/prototype/`、`internal/playbook/`（Migration `013`）、`studio/src/features/{prototypes,playbook}` |
| **可审计静态交付与分享 (`/share`, `/monetize`)** | `weft.pack.v3` 静态分享导出（`public` / `unlisted` / 客户端 AES-256-GCM 加密 `sealed`）、独立双语离线静态 Viewer（零服务端 API 依赖）、收件人访问码账本/吊销/QR/CSV、发布前隐私与完整性审计、干跑导入校验 | `internal/share/`（Migration `014`）、`studio/src/viewer/`、`scripts/share-e2e.sh` |
| **Agent、自动化、MCP 与 CLI (`/ai`, `/sync`, `cmd/weft`)** | 4 类 Agent 统一运行时（BYOK / ACP stdio / Headless CLI / 远程 `acp.remote.v1` + R0–R4 风险分级 + 14 条 RE2 脱敏 + `agy-acp` 本地锁定）；**21 个白名单 MCP 工具** + 只读 Resources/Prompts；事件驱动动态自动化引擎；26 个 CLI 顶层命令；LAN/Headless 增量同步与冲突解决；纯 Go Hi-Res 音频库 (`/music`)；MIT 100% 开源去付费墙 | `internal/acp/`、`internal/mcpserver/`、`internal/skills/`、`internal/engine/`、`cmd/weft/` |

**一句话定性现状**：Weft 的底层工程厚度已经达到商业旗舰水准，但产品层正面临典型的**「工程能力领先于产品叙事与使用顺滑度」**拐点。

---

## 2. 2026 市场调研与品类破局定位

### 2.1 四大相邻赛道的真实空白带

| 赛道 | 代表竞品 | 2026 主流定价与模式 | 创作者核心痛点 |
| :--- | :--- | :--- | :--- |
| **视觉素材 DAM & 收集箱** | **Eagle**、MyMind、Cosmos、Fabric.so、Raindrop.io、Cubox | Eagle ~$29.95 买断；MyMind $5–$13/月；Cosmos $6–$8+/月；Raindrop $3.5/月 | **「存得爽、找不出、产不出」**。收集与产出完全割裂，长期囤积产生强烈「工具内疚感」，无法直接驱动原型与代码落地 |
| **空间思考 & 本地 PKM** | **Obsidian**、Heptabase、Milanote、Kosmik、Capacities、Flomo | Obsidian 免费 + Sync $4–$8/月 + Publish $8–$10/月；Heptabase $9–$54/月；Milanote $10–$15/月 | 偏重文本/PDF/静态情绪板；**缺乏大容量视觉资产管理速度、缺乏可交互组件原型沙盒、无法结构化导出 `DESIGN.md` 喂给编码 Agent** |
| **AI 原型 & Vibe Design** | **Google Stitch**、Magic Patterns、v0、Lovable、Subframe | 云端 SaaS + 算力订阅（$20+/月）；正快速演进为 **`DESIGN.md` + MCP 直连 IDE** | **「从空白提示词硬生」**。缺乏创作者长期积累的私有参考库与个人审美护栏（`TASTE.md`），强云锁定，缺少离线加密交付 |
| **AI 编码与通用 Agent** | **Claude Code**、Codex、Cursor、Antigravity、OpenCode | 2026 已收敛到 **Linux Foundation AAIF `SKILL.md` 开放标准 + MCP 2026（Tool Annotations / Elicitation / Sampling）** | 写代码极强但**缺少审美上下文与设计源头**：不知道创作者喜欢什么克制视觉、积累了哪些交互模式、当前项目的设计规范是什么 |

### 2.2 Weft 的唯一不可替代生态位（Category Wedge）

> **Weft 不是「另一个 Eagle」，也不是「另一个 Notion」；Weft 是本地优先、MIT 开源的「Design-to-Agent 创作者工作台」——把零散视觉灵感持续复利为个人品味（`TASTE.md`）与设计系统（`DESIGN.md`），就地生成可交互原型与双语作品，并通过标准 MCP + `SKILL.md` 无缝桥接 Claude / Codex / Cursor / Antigravity 完成工程与商业交付。**

**中文核心主张**：**「从灵感采集到品味沉淀、交互原型与工程交付的本地优先 AI 创作工作台」**——终结「收藏从未停止，产出从未开始」。

### 2.3 目标用户优先级（ICP 聚焦）

1. **P0 种子破冰人群：Design Engineer / 独立开发者 / AI 全栈创作者**
   - 同时重度使用 Eagle/Cubox/Obsidian 与 Claude Code/Cursor/Codex；反感云订阅锁定与数据黑盒；天然认同 CLI、MCP、`DESIGN.md`、`SKILL.md`；是 GitHub、Hacker News、X、即刻、V2EX、小红书最强自传播人群。
2. **P1 规模扩展人群：产品设计师 / 品牌与独立视觉创作者**
   - 刚需是极速视觉收集 + 情绪板空间编排 + 可点原型提案 + 加密交付给客户（Sealed `.weftpack` / 静态站）；对「一键安装」「浏览器插件」「界面克制高级感」「Eagle 一键无损迁移」极其敏感。
3. **明确不抢的核心红海**：重学术纯文本 Zettelkasten（Obsidian/Heptabase 已垄断心智）、专业 Hi-Fi 音频播放器市场（`/music` 作为可选专注伴侣即可，不再抢主叙事）。

---

## 3. 现网体验与源码级深度诊断

结合真实桌面端运行截图与核心代码审计，当前制约口碑与留存的 **5 类硬伤** 已精确定位：

### 3.1 信息架构与桌面外壳体验
1. **核心差异化被埋在左栏底部**：`studio/src/app/LeftRailGroups.tsx` 把最能打动用户的「原型工坊 (`/prototypes`)」「沉淀库 (`/playbook`)」放在底部折叠区，而「音乐」排在「收集箱」之前，造成新用户第一眼认知分裂。
2. **左下角用户与同步胶囊窄栏截断**：`studio/src/app/UserSyncFooter.tsx` 在 ~220px 宽左栏中把头像 + 昵称/副标题 + 状态胶囊 + `?` 按钮排成单行，导致出现 `本... 同...` 截断。
3. **搜索入口重叠**：进入 `/search` 时，顶栏 `TopQueryBar` 搜索框与 `SearchPage` 主搜索框上下叠放，焦点分散；且前台直接露出 `SOOTY 条件...`、`AI 与 MCP` 等内部工程术语。
4. **左栏导航过载**：顶部 4 磁贴 + 工作台 5 行 + 智能文件夹 + 文件夹 + 创作流 5 行 + 媒体类型 5 行（23+ 项），需要围绕创作主闭环做减法。

### 3.2 采集入口与迁移门槛（最大市场化缺口）
1. **缺少官方浏览器剪藏插件**：当前仓库没有任何浏览器扩展代码。缺少右键收图（保留源 URL/提色/打标）、区域截图、整页 Clean Markdown 与网页样式提取，创作者无法把日常浏览自然流入 Weft。
2. **缺少主流工具无损迁移器**：尚不支持从 **Eagle `.library`**、**Obsidian Vault**、**Raindrop / 浏览器书签** 一键导入，导致已有上千张素材的创作者迁移成本过高。
3. **源码编译门槛阻挡 95% 目标用户**：当前安装流程依赖 Go + Bun 源码构建，缺少 `brew install`、一键 `install.sh` 与 GitHub Releases 签名 DMG/AppImage/MSI 分发。

### 3.3 内置 Agent 运行时短板（`internal/acp/` & `internal/httpapi/agent_synergy.go`）
1. **工具循环非真流式**：`internal/acp/tool_loop.go` 与 `provider_tools.go` 的 OpenAI / Anthropic / Gemini Tool-Loop 均为阻塞式 `client.Do`（未开启 SSE `stream: true`），多步工具调用时前端等待 10–30 秒才一次性输出全文。
2. **视觉失明（无多模态 Vision 输入）**：`buildRichContextPrompt` 仅拼接文本元数据摘要，未向多模态 API 传递选中图片/原型的图像块，无法真正看图拆解风格、构图与对比度。
3. **安全护栏绕过隐患**：`internal/httpapi/agent_synergy.go` 中 `mcpToolBridge.CallTool` 硬编码 `newMCPServer(true)`，导致 BYOK 模型在 Tool-Loop 中调用写工具（改文档、删任务、改标签）时直接落库，未拦截为 Approve-Before-Apply 确认卡片。
4. **未自动挂载个人品味与设计系统**：内置 Agent 系统提示词未自动注入工作区 `TASTE.md` 与活跃 `DESIGN.md`。
5. **交互不透明**：模型下拉只显示 `Weft BYOK Agent`（无法就地切换具体模型/Ollama/外部 CLI）；空态 Starter 不随当前路由变化；对话中 `/skill` 仅做字符串拼接而非加载技能规范。

### 3.4 Skills 引擎短板（`internal/skills/` & `internal/engine/loader.go`）
1. **私有格式与 2026 标准脱节**：仅支持 `${WEFT_DATA}/engine/skills/*.{json,yaml}`（手写 `parseSimpleYAML`），未兼容已成为行业标准的 **AAIF `SKILL.md` 目录规范**。
2. **LLM 未产出真实结构化提案**：`internal/skills/skills.go` 中 `tryCompleteLLM` 仅做无工具单轮补全，而 `proposals` 始终来自前面硬编码的 `synthesizeOffline` 静态启发式结果。
3. **内置技能覆盖陈旧**：仅 5 个早期技能，未覆盖原型生成、模式提炼、反推 Prompt、调研简报与分享发布审计；且缺少分发给 Claude Code / Codex / Cursor / Antigravity 的官方 `weft-workbench/SKILL.md` 桥接技能包。

### 3.5 MCP 与 CLI 短板（`internal/mcpserver/` & `cmd/weft/`）
1. **MCP 上下文税与协议滞后**：21 个全量工具（部分单工具含 20 个 action）同时加载易占用 6k–10k tokens；未输出标准 **MCP Tool Annotations**（`readOnlyHint` / `destructiveHint` / `idempotentHint`）；未返回多模态 **`ImageContent`**；未接入 **MCP Elicitation**（把审批先行延伸到外部客户端）；缺 **Resource Templates** 与 `weft_research_manage` / `weft_share_manage`；缺一键写入客户端配置的 `--install`。
2. **缺少反向 MCP Client/Host 能力**：外部 Agent 可调 Weft，但 Weft 内置 Agent 还不能挂载外部 MCP（Figma、Google Stitch、Eikona、Firecrawl、GitHub）。
3. **CLI 关键缺口**：缺 `weft init` / `weft onboard`、`weft clip`、`weft open <id>`、`weft project` 顶层命令、`weft task add/done/dispatch`、`weft skill new/install/validate/export-bridge`、`weft import eagle/obsidian/bookmarks`、`weft ask/chat`、`weft completion`、`weft doctor --fix`。

---

## 4. V2 目标体验设计（五大支柱）

### 4.1 支柱一：外壳与信息架构收敛（围绕「四步闭环」做减法）

```mermaid
flowchart LR
  S1["1. 灵感库 /library<br/>Clipper + 截图 + Eagle导入"] --> S2["2. 沉淀库 /playbook<br/>Pattern / Prompt / TASTE.md / DESIGN.md"]
  S2 --> S3["3. 创作与原型<br/>/prototypes + /build + /tasks(画布)"]
  S3 --> S4["4. 交付与分享 /share<br/>.weftpack / Sealed 静态站 / Handoff"]
  AG["内置 Agent 2.0 + SKILL.md + MCP 2.5"] -. 全程协同 .-> S1
  AG -. 全程协同 .-> S2
  AG -. 全程协同 .-> S3
  AG -. 全程协同 .-> S4
```

- **顶部 4 枚主空间 Bento 磁贴**收敛为主闭环：`灵感库` (`/library`)、`原型工坊` (`/prototypes`)、`画布与任务` (`/tasks`)、`交付与分享` (`/share`)。
- **主工作区导航精简至 5 行**：`收集箱`、`项目文档` (`/build`)、`沉淀库` (`/playbook`)、`话题与雷达` (`/topics`)、`标签管理` (`/tags`)。移除左栏重复的「全局搜索」行；将 `/music` 收拢为可选「专注音频伴侣」扩展开关（默认折叠或置于底栏迷你入口，完整保留所有功能但不喧宾夺主）。
- **单焦点搜索**：进入 `/search` 自动隐藏顶栏搜索框，主画布搜索框唯一聚焦；去除 `SOOTY` 等黑话，改为创作者可读语法提示（`输入关键词，或用 tag: / color: / stage: 筛选`）。
- **底部身份栏重构**：将同步状态收拢为头像角标圆点 + Tooltip，释放水平空间彻底消除 `本... 同...` 截断。
- **创作模式 / 开发者高级模式切换**：普通视觉创作者默认看到干净创作语言（`连接与自动化`）；开发者开启高级视图后直接展开 `MCP 控制台`、`Remote ACP 安全实验室` 与 `YAML/SKILL.md 引擎热重载`。

### 4.2 支柱二：内置 Agent 2.0（看得见、真流式、懂品味、受护栏保护）

1. **真流式多轮 Tool-Loop**：OpenAI / Anthropic / Gemini 全部改为 SSE 流式解析，实时吐出思考/步骤进度胶囊（如 `查阅 3 张参考图 → 读取 TASTE.md → 体检原型对比度`）与增量正文。
2. **原生多模态 Vision**：选中图片资产、当前原型截图或粘贴/拖入对话框的图片自动编码为受控尺寸（≤1280px）图像块送入视觉模型，并在上下文条显式提示 `已附带 N 张画面`。
3. **三档信任闸门（修复静默写入）**：
   - `审阅模式（默认）`：读/查/体检直接执行；任何写库/改文档/改原型/删任务均由运行时拦截并生成**行内可逐项勾选的 Diff 审批卡**（Approve-Before-Apply）；
   - `流畅协作`：允许对当前聚焦草稿/原型直接微调（自动落 Revision + Toast 一键撤销），批量改库与删除仍拦截确认；
   - `只读顾问`：禁止全部写工具，专注分析与审稿。
4. **自动品味与设计系统挂载**：对话顶栏提供可视化**上下文胶囊条**（`[焦点: 当前页]` `[TASTE.md ✓]` `[DESIGN.md ✓]` `[2 张图]`），默认自动注入且支持一键剥离。
5. **就地模型路由 + 场景自适应 Starter + 多目标落地**：下拉直选 `离线原生工具` / `Ollama` / 具体 BYOK 模型（含 `视觉`/`快速`/`深度` 徽章）/ 已授权本地 CLI（Claude/Codex/AGY）/ Remote ACP；空态推荐词按路由动态变化；每条回复配齐 **`插入文档`** / **`存为原型`** / **`钉到画布`** / **`沉淀进 Playbook`** 快捷落地栏。

### 4.3 支柱三：Skills 2.0（全面兼容 AAIF `SKILL.md` 开放标准）

1. **目录与格式标准**：支持 `${WEFT_DATA}/skills/<slug>/SKILL.md`（及可选只读发现 `~/.agents/skills/`），YAML Frontmatter 声明 `name`、`description` 与 `weft` 扩展字段（`category`、`triggers`、`inputs`、`allowed_tools`、`approval_mode`），兼容历史 `engine/skills/*.{json,yaml}`。
2. **渐进式披露 + 真实工具闭环**：Agent 启动仅加载每条 Skill 的元数据（~30 tokens/条）；命中或键入 `/slug` 后加载完整 `SKILL.md` 与 `references/`，在受限 Tool-Loop 中执行并由 LLM 产出真实结构化 Proposal（离线无 Key 时平滑退化确定性规则）。
3. **10 大内置创作者剧本**：
   - *采集整理*：`auto-tagger`（六维 + 视觉打标）、`distill-sparks`、`ai-session-digest`
   - *品味沉淀*：`distill-playbook`、`reverse-prompt`
   - *设计实现*：`extract-design-system`、`visual-to-prototype`、`realize-blueprint`
   - *调研交付*：`research-briefing`、`publish-readiness`
4. **双向生态输出**：随仓库发布官方外部 Agent 技能包 **`skills/weft-workbench/SKILL.md`**，通过 `weft skill export-bridge` 一键安装到 Claude Code / Codex / Cursor / Antigravity；支持将纯声明式 `SKILL.md` 随 `.weftpack` 安全分发。

### 4.4 支柱四：MCP 2.5（低税额、看得见图、可审批、兼做 MCP Host）

1. **工具集分层（控制上下文税）**：`weft mcp --toolset core|creator|full`（`core` 仅暴露 8 个确定性排序的高频核心工具 + `weft_tool_discover` 按需展开，首轮 Schema 预算控制在 <2,500 tokens，同时严格保持排序确定性以保护 Prompt Caching）。
2. **对齐 MCP 2025/2026 协议特性**：
   - 全量工具补齐标准 **Tool Annotations**（`readOnlyHint`、`destructiveHint`、`idempotentHint`、`openWorldHint`）与 `outputSchema`；
   - `weft_asset_get` / `weft_prototype_manage(observe)` 支持返回 **`ImageContent`**（缩放图 base64），让外部编码 Agent 直接「看到」视觉参考与原型渲染态；
   - 支持 **MCP Elicitation**（`--allow-write=confirm`），高影响写操作经客户端弹窗/表单确认；
   - 补齐 **Resource Templates**（`weft://asset/{id}/thumbnail`、`weft://prototype/{id}/handoff`、`weft://design-system/{id}/design-md`）与 `weft_research_manage`、`weft_share_manage`、`weft_find_similar`；
   - 升级 `serverInstructions` 引导外部 Agent 优先读取 `TASTE.md` 与 `DESIGN.md`。
3. **零摩擦配置与可视化审计**：`weft mcp setup --client <claude|claude-code|cursor|codex|agy|windsurf|zed> --install` 自动备份合并配置文件并做冒烟验活；Studio `McpPanel` 升级为「一键安装 + 在线状态灯 + 实时调用审计与撤销流」。
4. **Weft 作为轻量 MCP Client/Host**：在 `/ai → 外部工具连接` 安全接入外部 stdio / Streamable HTTP MCP（预设一键卡片：**Figma、Google Stitch、Eikona、Sonora、Firecrawl、GitHub**），统一纳入现有 `sandbox_mode` + `env_allowlist` + R0–R4 审批体系，实现跨工具链端到端创作编排。

### 4.5 支柱五：CLI 2.0、浏览器插件与零阻力分发

1. **官方浏览器插件 `Weft Clipper`（MV3）**：右键收图（保源 URL + 自动提色 + 打标）、区域截图、整页 Clean Markdown 剪藏、**一键抓取网页配色/排版生成草稿 `DESIGN.md`**、`Alt+S` 静默直连本地 Daemon。
2. **桌面端全局采集增强**：升级 MyGo Capsule，支持系统区域截图入库与剪贴板图片/链接/代码智能识别捕获。
3. **无损迁移导入器**：`weft import eagle <path.library>`、`weft import obsidian <dir>`、`weft import bookmarks <html-file>`、`weft import dir <dir> --recursive`（全部支持 `--dry-run` 与去重报告）。
4. **CLI 体验闭环**：补齐 `weft init`、`weft clip`、`weft open <id>`、`weft project <ls|show|create|edit|promote|export>`、`weft task <ls|add|done|dispatch>`、`weft skill <ls|run|new|install|validate|export-bridge>`、`weft ask` / `weft chat`、`weft completion <zsh|bash|fish>`、`weft doctor --fix`。
5. **一键分发**：Homebrew Tap (`brew install yeisme/tap/weft` + Cask)、`curl -fsSL ... | sh`、GitHub Releases 签名 DMG/AppImage/MSI、`npx -y @weft/mcp` 轻入口。

---

## 5. 战略克制：明确「不做什么」

- **不做重型在线多人实时协作（OT/多人光标）**：保持单二进制、离线优先、零运维心智优势；团队协作走版本化 `.weftpack` / Git 规范库 + 批注交付。
- **不将 `/music` 独立扩张为重型发烧音乐软件**：维持当前高完成度并退居可选专注伴侣，不抢占首屏品类定位。
- **不在创作者主前台泄露内部架构代号**：`SOOTY`、`ACP`、`OpLog`、`CAS` 留在文档与开发者高级模式，前台一律使用自然创作者语言。
- **不做封闭私有 Skill 锁定**：全面兼容开放 `SKILL.md` 与标准 MCP，成为所有主流编码 Agent 最顺手的创意上游。
