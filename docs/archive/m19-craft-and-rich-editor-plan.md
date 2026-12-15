# Weft M19 · 阅读优先编辑器、双向属性、生成式富媒体与缓存演进计划

> **状态**：待确认执行（已通过 `/grill-me` 对齐全部 6 项核心设计决策）
> **基线**：`main` @ `ca981b0`（M18 视觉打磨已合入）
> **执行节奏**：分两期推进 — **Wave 1**（阅读动效、所见即所得、左右栏重构、YAML 属性、Tags 美化与自动分类、CSS 修复）→ **Wave 2**（LaTeX、Agent SVG/生成式 UI、视频内嵌、前后端缓存架构）

---

## 1. 核心目标与设计共识

| 维度 | 达成共识 | 关键约束 |
|---|---|---|
| **推进节奏** | 分两期（Wave 1 先交付阅读/编辑/左右栏/属性/Tags/CSS；Wave 2 交付公式/生成式 UI/视频/缓存） | 每期独立合入 `main` 并经 `agent-browser` 实机视觉 QA |
| **编辑器路线** | 自研轻量 **混合原生 WYSIWYG 块编辑器**（非代码/非公式块用受控 Rich ContentEditable + 行内原子令牌，保留 `.weft-prose` CSS；点击链接直接跳转，`⌘+Click`/光标进入才局部编辑） | 零重型第三方编辑器依赖（不引入 ProseMirror/TipTap），100% 兼容现有 `markdownBlocks.ts`、`useProjectDocUndo` 与双语视图 |
| **阅读空间布局** | 三段式对称布局：Cover+Title 移入文档滚动流，下滑时封面视差缩放淡出、Title 平滑滑入顶部 `BuildHeader`；文章左侧放可折叠大纲与目录操作栏；右侧全局抽屉 `RightDrawerHost` 在 `/build` 路由下挂载「反向链接 + 文档属性」面板，移除正文底部占高 | 阅读区最大高度优先；移动端 `<768px` 保持单列干净流式体验 |
| **YAML 属性与 Tags** | 文档顶部可折叠 Notion 式属性表（文本/数字/日期/标签/开关/URL），双向实时写回 `---` YAML 头（保留 `icon`/`cover_y` 隐藏字段）；`/tags` 增强视觉层次并接入「AI 自动整理与语义分组」提案流（确认后应用并进撤销栈） | 不静默覆盖用户数据；所有批量改标/分组进入现有 `undoStore` |
| **生成式 UI / 媒体 / 缓存** | 严格遵循 `internal/webui/webui.go` `DefaultCSP`：离线本地打包 KaTeX；Agent 生成 SVG 经严格白名单消毒内联渲染（支持一键存入资产库）；生成式 UI 走隔离 `<iframe sandbox>`；视频内嵌走原生 `<video>` Range 流播；前后端双层缓存 | 禁止放宽主站 `script-src 'self'`；禁止外网 CDN 依赖 |
| **Claude 与 Herdr 调度** | 由 Claude (`sonnet` 施工，单实例限制) 主导前端 CSS/布局/WYSIWYG/Tags 美化，配合 `pi`（Go 后端/解析器/测试）与 `agy`（浏览器 Visual QA）在独立 Git worktree 中并行推进 | 遵循 `agent-launch` 模型分级与 `herdr-task-orchestrator` 防卡顿协议 |

---

## 2. CSS 与视觉工艺修复清单（Wave 1 · 零回归基线）

在正式展开大块重构前，优先清理实测发现的 CSS/排版细节问题，并保持 5 主题（`light`、`dark`、`sage`、`sand`、`midnight`）对比度合规：

1. **`.weft-doc` 与 `.weft-prose` 阅读排版打磨**（`studio/src/index.css`、`studio/src/features/build/docTypography.ts`）：
   - 统一块内元素间距、表格斑马纹与圆角溢出裁剪（`overflow-x-auto` 包裹宽表格，防手机/窄屏撑破测度容器）。
   - 修复块内链接 `[text](url)` 与行内 `weft://` 芯片在焦点态、悬停态下的基线对齐与 `focus-visible` 环截断问题。
2. **构建页 overflow 菜单与顶部标题态细节**（`BuildHeaderOverflowMenu.tsx`、`BuildHeader.tsx`）：
   - 修复移动端 `⋯` 弹出菜单右上角关闭按钮 `×` 与 `分屏` 按钮轻微重叠的问题（为模式网格顶部保留 `pr-7` 或将关闭按钮归入独立标题行）。
   - 为顶部标题吸顶切换预留平滑 CSS transition（尊重 `prefers-reduced-motion: reduce`）。
3. **Tags 页面卡片与标签云视觉打磨**（`TagCloud.tsx`、`TagGalleryCard.tsx`、`TagsToolbar.tsx`）：
   - 优化标签云字号梯度与行间距、画廊卡片 2x2 拼贴留白与色点对齐、分组颜色指示条与 hover 操作浮层的呼吸感。

---

## 3. Wave 1 · 架构设计与模块拆分

### 3.1 阅读优先动效与三段式左右栏布局

```
┌─────────────────────────────────────────────────────────────────────────┐
│ BuildHeader (48px)                                                      │
│  [ProjectSwitcher ⇄ 吸顶滚动标题]  [Stage]  [Modes]  ...  [Saved] [⋯]    │
├──────────┬──────────────────────────────┬───────────────┬───────────────┤
│ LeftRail │  左大纲栏 (MarkdownOutlineRail) │  文档滚动流    │ RightDrawer   │
│ (全局导航) │  - 默认 16px 极简刻度/左挂卡片 │  ┌─────────┐  │ (/build 路由)  │
│          │  - 支持跳转/复制章节链接/折叠  │  │ Cover   │  │ Tab 1: 文档    │
│          │  - 放在文章左侧               │  │ (视差收起)│  │  - 反向链接   │
│          │                              │  │ Title   │  │  - YAML 属性  │
│          │                              │  └─────────┘  │ Tab 2: Agent  │
│          │                              │  YAML 属性折叠 │  - 对话/生成  │
│          │                              │  正文块渲染流  │               │
└──────────┴──────────────────────────────┴───────────────┴───────────────┘
```

- **Cover & Title 滚动收起动效**（`ProjectEditor.tsx`、`ProjectCoverBanner.tsx`、`BuildHeader.tsx`）：
  - 将 `ProjectCoverBanner` 移入 `LiveMarkdownEditor` / `ProjectDocumentBody` 的同一垂直滚动容器顶部。
  - 在滚动容器中通过 `requestAnimationFrame` 监听 `scrollTop` 计算收起进度 `progress = clamp01(scrollTop / 140)`（仅更新 CSS 变量 `--cover-progress` 与轻量布尔态 `scrolledPastTitle`，避免高频 React 重渲染）。
  - 封面图应用 `transform: translateY(...) scale(...)` 与 `opacity` 淡出；当正文标题滚出视口时，`BuildHeader` 左侧平滑切出文档图标 + 文档标题（点击可平滑回滚顶部并切换项目）。
  - `prefers-reduced-motion: reduce` 下直接切换显隐，不播放位移缩放动画。
- **左大纲栏 + 右侧栏反向链接**：
  - 改造 `studio/src/components/markdown/MarkdownOutlineRail.tsx` 支持 `side="left" | "right"`（`/build` 默认 `side="left"` 置于文章左侧），支持展开章节目录卡片、活跃章节高亮、章节跳转与「复制章节引用」等阅读快捷操作。
  - 扩展 `studio/src/app/RightDrawerHost.tsx`：当路由为 `/build` 时，右侧全局抽屉的详情 Tab 切换为 **`文档面板`（`BuildDocumentInspector`）**，承载：
    1. **反向链接**（复用并升级 `MarkdownBacklinksBar` 逻辑：按项目/任务/话题/画布分组显示 + 点击跳转）；
    2. **YAML 文档属性摘要与快捷编辑**；
    3. **关联资产列表**。
  - 从 `ProjectDocumentBody.tsx` 底部移除常驻的 `MarkdownBacklinksBar` 占高条。

### 3.2 Obsidian / Notion 混合原生 WYSIWYG 块编辑器

- **核心问题**：当前 `LiveBlockEditor.tsx` 在点击任意块（包括点击超链接、引用或标题）时直接将整块替换为纯文本 `<textarea>`，破坏阅读连续性。
- **解决方案**（`studio/src/components/markdown/`）：
  1. **交互点击与编辑分离**：
     - 普通点击 rendered 块中的 `<a href>`、任务复选框、`weft://` 资产芯片、标签芯片时**直接触发导航/打开/勾选**，不切入源码态。
     - 点击文本正文（非交互链接）或通过键盘方向键/`Enter` 进入**行内 WYSIWYG 块编辑态**（`LiveRichBlock.tsx`）。
  2. **行内带 CSS 渲染的富编辑（Live Preview）**：
     - 对段落、标题（H1–H4）、列表项、引用块使用受控 `contentEditable` + **`.weft-prose` CSS 原生排版**（保留粗体/斜体/行内代码/可点击链接/彩色标签与 `weft://` 徽章的样式，不再退化为裸 `font-mono` 纯文本）。
     - 光标落入某段文本或按下 `⌘+Click` 链接文字时，才局部展开该链接/行内语法的编辑浮泡（或行内显示 `[label](url)` 编辑弹层），离开焦点或按 `Enter`/`Esc` 立刻序列化回规范 Markdown 并同步 `useProjectDocUndo` 撤销栈。
     - 代码块、Callout、YAML 属性表、嵌入媒体卡保持各自专用结构化块编辑器，与富文本块无缝切换。
     - 保留完整 `/` 斜杠命令菜单与 `@` 实体引用浮层（通过 Selection Range 坐标定位）。

### 3.3 双向同步 YAML Frontmatter 属性区

- **解析与序列化**（`studio/src/components/markdown/markdownBlocks.ts` + 新建 `yamlFrontmatter.ts`）：
  - 保留已有隐藏键（`icon`、`cover_y`）及未知自定义键原样透传，不丢失第三方或手工编写的 YAML 字段。
  - 支持结构化类型推断与显式定义：`text`、`number`、`date`、`tags`（数组）、`checkbox`（布尔）、`url`。
- **交互组件**（`studio/src/components/markdown/DocumentPropertiesPanel.tsx`）：
  - 置于文档标题下方、正文上方（支持折叠收起，默认有属性时展开为紧凑 Notion 式双列属性网格，无属性时收起为安静的 `+ 添加属性` 微按钮）。
  - 任何字段变更实时双向写回 Markdown 文本头的 `--- ... ---` YAML 块，并记入统一撤销栈。

### 3.4 Tags 页面美化与 Agent 自动分类管理

- **视觉打磨**（`studio/src/features/tags/`）：
  - 升级 `TagCloud.tsx` 权重排版与标签分组筛选条；优化 `TagGalleryCard.tsx` 封面拼贴质感、色点与操作密度。
- **自动分类与 Agent 管理能力**（前端 `TagAutoClassifyDrawer.tsx` + 后端 `internal/skills/skills.go`、`internal/httpapi/tags.go` 扩展）：
  - 复用后端已有 `auto-tagger` Skill 提案机制，新增面向 `/tags` 的 **「智能分类与分组整理」** 能力：
    1. **未打标/混乱标签诊断**：一键扫描无标签资产（`-has:tag`）与低频/同义碎片标签（如 `ui` / `ui-design`）。
    2. **Agent 语义聚类建组**：调用配置好的 Agent（或本地启发式规则兜底）提出分组方案（如「视觉与排版」「音频与氛围」「工程与代码」），预览 **标签组创建 / 批量改名 / 合并 / 分配组色** 提案列表。
    3. **确认后应用**：用户逐项勾选确认后执行，全部写入 `undoStore` 支持一键撤销。

---

## 4. Wave 2 · 高级富媒体、生成式 UI 与双层缓存架构

### 4.1 离线 LaTeX 数学公式渲染
- 引入本地打包的 `katex`（纯静态 CSS + 字体资源随 `studio/dist` 打入 Go `//go:embed`，零外网 CDN 请求，完全满足 `DefaultCSP`）。
- 扩展 `markdownBlocks.ts` 与 `WeftMarkdownInline.tsx`：支持块级 `$$...$$` 与行内 `$...$` 解析渲染；语法出错时优雅降级显示源码与简洁错误提示，不崩溃文档。

### 4.2 Agent 生成 SVG 与生成式 UI 内嵌可视化
- **SVG 内联块**（`MarkdownSvgBlock.tsx`）：
  - 识别 Markdown 中的 ```` ```svg ```` 或 ```` ```weft-svg ```` 块（及 Agent 产出的矢量响应）。
  - 经严格 SVG 白名单消毒（剥离 `<script>`、`foreignObject`、`on*` 事件属性、`javascript:` URI），支持主题自适应描边/填充、点击放大灯箱、一键导出/存入本地资产库（`POST /api/v1/vault/assets`）。
- **生成式 UI / 交互图表卡**（`MarkdownGenerativeUiBlock.tsx`）：
  - 支持 ```` ```weft-ui ````（声明式 JSON Schema 图表/对比卡/交互控件，主文档内纯 React 原生组件安全渲染，跟随 5 主题令牌）以及 ```` ```html-preview ```` / `weft://asset/<interactive_id>`（通过 `<iframe sandbox="allow-scripts" srcDoc=...>` 严格沙箱隔离渲染，零主站 `script-src` 放宽）。
  - 在 `AgentThreadView.tsx` / `AiDockPanel` 补充斜杠/快捷能力：让 Agent 直接输出可一键「插入到当前文档」的 SVG 图解或声明式可视化卡片。

### 4.3 视频内嵌播放器
- **Markdown 视频块**（`MarkdownVideoEmbed.tsx`）：
  - 扩展 `WeftMarkdownBlocks.tsx`：当 `weft://asset/<id>` 指向 `media_kind === 'video'` 或 ```` @[title](weft://asset/...) ```` 为视频时，渲染原生质感视频播放器（`<video controls playsInline preload="metadata" poster="...thumb">`），支持倍速切换、画中画与点击进入灯箱预览。
  - 确认 Go 后端 `/api/v1/vault/assets/{id}/content` 的 `http.ServeContent` 对视频文件完整响应 `Accept-Ranges: bytes` 与 `206 Partial Content`。

### 4.4 前后端双层缓存架构
- **前端缓存层**（`studio/src/state/queryClient.ts` + `studio/src/api/mediaCache.ts`）：
  - TanStack Query 引入 IndexedDB / `localStorage` 选择性持久化（缓存常用列表摘要、项目元数据、Tag facets，冷启动秒开并在后台静默 `stale-while-revalidate`）。
  - 针对 `thumb256`、`preview1024` 与常用媒体元信息增加浏览器 Cache API（`caches.open('weft-media-v1')`）按 `ETag` / `asset_id` 缓存与容量上限淘汰（LRU 清理）。
- **后端缓存层**（`internal/httpapi/media.go`、`internal/vault/ingest/`、`internal/vault/store/`）：
  - 缩略图与静态派生变体保持 `Cache-Control: public, max-age=31536000, immutable` + 强 `ETag` / `304 Not Modified` 短路。
  - SQLite 热查询（`facets`、标签统计、反向链接计数）增加轻量内存 TTL 缓存（写入/变更时按域精确失效），避免频繁切换文档/抽屉重复扫库。

---

## 5. Claude 与 Herdr 并行执行泳道（获准后启动）

严格按 `agent-launch` 规范与隔离 Git Worktree 纪律排布：

| 阶段 | 泳道 / Agent | 模型档位 | Worktree & 独占文件租约 | 核心交付 |
|---|---|---|---|---|
| **Plan Check (可选)** | `claude-m19-reviewer` | `claude opus --permission-mode plan`（单机 ≤1，只读） | 主仓只读 | 对本计划与 CSS/编辑器改动做一次只读架构与风险校验 |
| **Wave 1 · Lane A** | `claude-w1-reading` (`claude`) | `sonnet` | `worktrees/m19-w1-reading`：`ProjectCoverBanner.tsx`, `BuildHeader.tsx`, `BuildHeaderOverflowMenu.tsx`, `MarkdownOutlineRail.tsx`, `RightDrawerHost.tsx`, `BuildDocumentInspector.tsx`, `index.css` | CSS 修复、Cover/Title 滚动收起动效、左大纲栏、右侧栏反向链接 |
| **Wave 1 · Lane B** | `claude-w1-editor-yaml` (`claude`) | `sonnet` | `worktrees/m19-w1-editor`：`LiveMarkdownEditor.tsx`, `LiveBlockEditor.tsx`, `LiveRichBlock.tsx`, `markdownBlocks.ts`, `yamlFrontmatter.ts`, `DocumentPropertiesPanel.tsx` | Obsidian/Notion 混合 WYSIWYG 块编辑 + 双向 YAML 属性表 |
| **Wave 1 · Lane C** | `pi-w1-tags` (`pi`) | `zai/glm-5.4 --thinking max` (或 `pi/auto:low`) | `worktrees/m19-w1-tags`：`studio/src/features/tags/*`, `internal/skills/*`, `internal/httpapi/tags.go` | Tags 页面美化 + AI 自动分类/分组提案接口与前端工作台 |
| **Wave 1 · QA** | `agy-w1-qa` (`agy`) | `gemini-4-hydrogen-medium` | 只读 + `agent-browser` | 5 主题 + Desktop `1440x900` + Mobile `390x844` 全流程真实浏览器动效与回归验收 |
| **Wave 2 · Lanes** | `claude-w2-embeds` + `pi-w2-cache` | `sonnet` / `zai/glm-5.4 --thinking max` | 各自独立 worktree（`WeftMarkdownBlocks` 媒体插件 + 前后端缓存） | KaTeX、SVG/生成式 UI、视频内嵌与双层缓存 |

> 说明：遵循 `agent-launch` 约束，同一时间全机仅运行 ≤ 1 个 `claude` 实例，因此 Wave 1 Lane A 与 Lane B **串行切换或只开 1 个 `claude` 面板**（例如先跑 Lane A + Lane C `pi` 并行，合入后由 `claude` 接 Lane B），绝不同时并发多个 `claude` 实例。

---

## 6. 验收门禁（每期合入前必过）

1. **静态与单测**：`cd studio && npm run typecheck && npm run lint && npm run test && npm run build` 100% 通过；Go 侧 `go vet ./... && go test ./...` 100% 通过。
2. **安全门禁**：`internal/webui/webui_test.go` `DefaultCSP` 测试继续通过；SVG 消毒与生成式 UI `<iframe sandbox>` 单测覆盖 XSS/脚本注入用例。
3. **真实浏览器视觉 QA**：`agent-browser` 在 5 主题与桌面/手机双视口验证零 `console.error`、零 `pageerror`、零 `HTTP >= 400`、零水平溢出与元素遮挡，并逐张审视截图。
