# Weft M18 · 50 项细节施工蓝图（Frontend UI & Feature Engineering Blueprint）

> **定位**：M18 Wave 0 / Wave 1 / Wave 2 的施工依据。每一项都给出：市场对标、现状事实（含文件与行号）、视觉解剖（主要页面附 ASCII 线框）、状态与持久化、消费的 Token、无障碍与手机适配、验收与测试 ID、落点文件与泳道。
> **配套**：[视觉设计系统](m18-visual-design-system.md)（Token、字体、动效、组件状态矩阵）· [产品审视](m18-product-critique-and-polish.md) · [OpenSpec 任务清单](../openspec/changes/m18-visual-craft-overhaul/tasks.md)
> **硬约束**：零 Go 改动（`schema_version` 保持 11）、零新增 npm 依赖、非测试 `.tsx` ≤ 400 行（M18 触及文件目标 ≤ 360）、284 个 Vitest 用例常绿（仅 3 处有意更新，见 §4.5）。

---

## 0. 总览

### 0.1 交付拓扑

```mermaid
flowchart LR
    W0["Wave 0 · 契约种子（单人顺序）<br/>五主题 Token · 纸纹 · 动效/圆角/层级令牌<br/>Skeleton · Tooltip · EmptyState · DynamicPill<br/>TopBarSlot · useDockStack · useSwipeDismiss<br/>zenMode · midnight · 对比度门禁测试"]
    W0 --> L1["Wave 1 · 泳道 1 壳层与手机<br/>#01–#08 #43 #44 #46–#48"]
    W0 --> L2["Wave 1 · 泳道 2 画廊与灯箱<br/>#09–#16 #22 #45"]
    W0 --> L3["Wave 1 · 泳道 3 音乐<br/>#17–#21 #23 #24（+#44 播放页手势）"]
    W0 --> L4["Wave 1 · 泳道 4 文档与 Markdown<br/>#25–#32"]
    L1 & L2 & L3 & L4 --> M1["Wave 1 合流 · 双视口五主题 QA · 预览"]
    M1 --> L5["Wave 2 · 泳道 5 画布/话题/标签/洞察/搜索<br/>#33–#38"]
    M1 --> L6["Wave 2 · 泳道 6 Agent/空态/快捷键/门禁<br/>#39–#42 #49 #50"]
    L5 & L6 --> M2["Wave 2 合流 · 全量 QA · v1.8.0"]
```

Wave 1 = 38 项（#01–#32、#43–#48），Wave 2 = 12 项（#33–#42、#49、#50），与已锁定的 38/12 节奏一致。

### 0.2 种子方案的事实校准

只读审计发现种子方案中有几处与仓库现实不符，本蓝图以实测为准：

| 种子方案写法 | 仓库现实 | 本蓝图处理 |
|---|---|---|
| `/build` 顶部 3 层横栏、18 个带框按钮、128px | 3 层（shell 48px + 行一 ≈52px + 行二 ≈43px + 1px）≈ **144px**；Build 两行共 **24 个**交互控件（加 shell 共 32 个），**11 个**带框按钮 | 用实测值作基线 |
| `features/vault/ShortcutsModal.tsx` | 实际是 `components/ui/ShortcutsModal.tsx`（45 行） | 按实际路径 |
| `components/ui/ToastViewport.tsx` | `ToastViewport` 组件位于 `components/ui/Toast.tsx`（65 行），挂载在 `app/providers.tsx` | 按实际路径 |
| `features/tasks/SpatialCanvasBoard.tsx` | 实际是 `features/tasks/SpatialCanvas.tsx`（**393 行**，已贴近上限） | 必须先拆分再加功能 |
| `features/tasks/SpatialCanvasNodeCard.tsx` | 实际是 `features/tasks/CanvasNodeCard.tsx`（302 行） | 按实际路径 |
| `⌘K` 命令面板 | 现状 `⌘K` 聚焦顶栏搜索、`⌘P` 打开命令面板 | `⌘K` 与 `⌘P` 都打开新面板，`/` 聚焦查询框（见 #05） |
| 365 天 / 季度创作热力图 | 洞察接口只返回 **30 天** `daily_velocity`（Go 处理器补零 30 天） | M18 做 30 天热力图；365 天需新增后端字段，列入 M19 |
| `#22` 音频卡属音乐泳道 | 文件 `features/vault/AudioCardPreview.tsx` 属画廊卡片族 | 归泳道 2，保证零文件重叠 |
| `#45` 手机资产详情属移动泳道 | 需改 `AssetInspector`（396 行，画廊泳道文件） | 归泳道 2，新建 `MobileAssetSheet.tsx` |
| `#42`、`#49` 在 Wave 1 | 已锁定 Wave 2 = 12 项 | `#42` 空态清扫与 `#49` 快捷键面板在 Wave 2；`EmptyState` 组件在 Wave 0 先行种下供各泳道使用 |
| 频谱接入全局音频引擎 | 把 `<audio>` 接入 Web Audio 会影响 iOS 锁屏与后台播放 | 仅桌面、仅用户手势后创建 `AnalyserNode`；手机用 `waveform_peaks` 合成（见 #19） |

### 0.3 Wave 0 共享契约（所有泳道只消费、不修改）

| 产物 | 位置 | 契约 |
|---|---|---|
| 五主题 Token | `studio/src/index.css` | 设计系统 §2.3 的完整表；删除 15 个零引用别名；`--mobile-nav-h: 4rem` |
| 全局令牌与工具类 | `studio/src/index.css` | `--dur-*`、`--ease-sheet`、`--radius-*`、层级表；`.weft-paper`、`.weft-skeleton`、`.weft-kbd`、`.weft-dynamic-pill`；不透明 `:focus-visible` |
| UI store 扩展 | `studio/src/state/ui.ts` | `StudioTheme` 增加 `'midnight'`；`zenMode` + `setZenMode`；无存储值时 `rightDrawerMode` 默认 `'collapsed'`；`topBarSlotMounted` |
| `Skeleton` | `components/ui/Skeleton.tsx` | `<Skeleton shape="line\|block\|circle" w h radius lines />`，容器 `aria-busy` |
| `Tooltip` | `components/ui/Tooltip.tsx` | `<Tooltip label keys={['⌘','K']} side="top">{trigger}</Tooltip>`，500ms/暖启动/键盘即显 |
| `EmptyState` | `components/ui/EmptyState.tsx` | `<EmptyState icon title body action shortcut variant="region\|inline" />` |
| `DynamicPill` | `components/ui/DynamicPill.tsx` | 胶囊外壳：`<DynamicPill as="div" state="idle\|engaged\|island" className>` |
| `TopBarSlot` | `components/ui/TopBarSlot.tsx` | `TopBarSlotHost`（泳道 1 放进顶栏）+ `TopBarSlot`（泳道 4 使用）；无 Host 时内联渲染 |
| `useDockStack` | `components/ui/useDockStack.ts` | 读取 store 返回 Agent/批量 Dock/迷你播放器/Toast 的 class 与偏移；保留测试锁定的类名 |
| `useSwipeDismiss` | `components/ui/useSwipeDismiss.ts` | 90px 或 0.5px/ms 关闭；0.2× 阻尼；返回 `{handlers, style, dragging}` |
| 共享文案 | `studio/src/i18n/m18CraftCopy.ts` | 空态、加载、Tooltip、主题名之外的通用词；zh/en 100% 对齐测试 |
| 对比度门禁 | `studio/src/design/themeContrast.test.ts` | 解析 `index.css` 五主题块，执行设计系统附录 A 的算法与全部门槛 |
| 共享身份色 | `studio/src/design/swatches.ts` | 设计系统 §2.7 的 12 枚纸感色（中英文名 + Hex）；话题、智能文件夹、标签组、搜索色卡、欢迎画布与标签色板（#36）全部引用它 |
| 共享阶段色 | `studio/src/design/stageColors.ts` | 资产阶段与项目阶段共用一张表（`spark`/`idea` → `var(--ink-3)`，其余见设计系统 §2.7）；替换 `AssetCardPreview.tsx` 中写死的阶段十六进制 |
| 拖拽载荷契约 | 文档约定（无文件） | 单项 `application/x-weft-asset-id`（沿用）+ 多项 `application/x-weft-asset-ids`（JSON 字符串数组，M18 新增）；L2 负责写入，L1 的左栏落点负责读取 |
| `musicTint` 夹具 | `features/music/musicTint.test.ts` | `THEMES` 同步新值并加入 `midnight`（有意更新 3/3） |

---

## 1. 逐项规格

> 格式：**对标** · **现状**（审计事实）· **设计** · **状态/持久化** · **Token** · **无障碍与手机** · **验收** · **落点**（泳道 / 文件，`[NEW]` 为新建）。

### A. 空间壳层、材质与全局导航（#01–#08 · 泳道 1）

#### #01 五级表面阶梯与极淡纸纹 · Surface ladder & paper grain

- **对标**：macOS Tahoe 层级明度、Craft 纸面、Linear 克制描边。
- **现状**：`--bg-elevated` 是 `--bg-rail` 的别名（`index.css:57`），浮层反而比卡片暗；无纸纹；`--specular-top` 只在 `.weft-glass*` 内使用。
- **设计**：按设计系统 §4.1 五级阶梯；`.weft-paper` 只挂在 `PageFrame` 根、`LibraryPage` 画布、`MusicPage` 根、Build 文档画布、`SpatialCanvas` 舞台、LeftRail 六处；所有漂浮层带 1px 顶部高光。
- **状态/持久化**：无。
- **Token**：`--bg-*` 五级、`--grain-url`、`--specular-top`。
- **无障碍与手机**：纸纹最坏情况下三级墨色 ≥ 4.58:1；打印与 `forced-colors` 关闭纸纹；手机外壳全出血不变（`.weft-stage` 手机下无描边规则保留）。
- **验收**：`themeContrast.test.ts` 断言五级亮度顺序；`weft-shell` 类名逐字不变（`MusicWorkspace.test.tsx:1418`）。
- **落点**：W0 `index.css`；L1 在 shell 侧挂载；各泳道在自有页面根挂 `.weft-paper`。

#### #02 Zen 单行顶栏 + 显示选项浮窗 · Zen top bar & Display popover

- **对标**：Linear 视图选项、Arc、Things 3。
- **现状**：`TopQueryBar.tsx`（376 行）桌面 48px；`/library` 右侧依次是过滤（描边）、缩放槽（描边）、三段视图切换（描边）、撤销组（描边）、主题（描边）、采集（实心）、Agent（描边），加左侧标题与查询毫秒数、居中搜索胶囊：共 **11 组、7 个带框元素**。
- **设计**：

```
┌─ 48px ───────────────────────────────────────────────────────────────────────────────────┐
│ 全部资产              ╭ ⌕ 搜索资产、标签、颜色…                     ⌘K ╮   ⚲₂  ─●── ☰ │ ↶ ↷ ⋯  ◐  [＋ 采集]  ✦ │
│ ↑ 情境区（标题/面包屑） ╰──────────────── 居中搜索 ≤ 480px ─────────────╯   ↑ 库工具       ↑ 全局动作          │
└──────────────────────────────────────────────────────────────────────────────────────────┘
                                                                  ☰ 显示 ▾
                                                      ╭──────────────────────────────╮
                                                      │ 视图   ▦ 拼贴   ▤ 网格   ☰ 列表 │  SegmentedPill（滑块）
                                                      │ 密度   紧凑 · 标准 · 画廊       │  148 / 236 / 340px
                                                      │ ──────────────────────────── │
                                                      │ 本次查询 0.42 ms               │  原 2xl 才显示的毫秒数
                                                      ╰──────────────────────────────╯
```

  三区：情境（路由标题，或 `TopBarSlot` 注入的内容）· 搜索 · 动作。库工具（过滤图标 + 计数徽章、72px 无边缩放滑杆、显示按钮）与全局动作之间用 1px `--line` 竖线分隔。除搜索胶囊外**所有图标按钮无描边**，悬停才出现 `--bg-hover`。只读状态从顶栏下方的整条横幅改为顶栏内胶囊 `top-readonly-pill`。
- **状态/持久化**：视图沿用 `weft-library-view`，尺寸沿用 `weft-tile-size-px`；不新增键。
- **Token**：`--bg-glass`、`--line`、`--signal`（过滤计数徽章改为 `--signal` 底 + `--signal-fg` 字）。
- **无障碍与手机**：显示按钮 `aria-haspopup="dialog"`、`Esc` 关闭、方向键在选项间移动；每个图标按钮带 `Tooltip`（`⌘K`、`⌘Z`、`⇧⌘Z`）。手机顶栏保持 56px：菜单、搜索、撤销、采集、AI（`theme-switcher-btn` 在手机顶栏中必须不存在）。
- **验收**：`top-display-btn` 打开 `top-display-popover`（不透明、`z-[80]`）；`toggle-filter-strip`、`library-zoom-slider`、`theme-switcher-btn`、`top-capture-btn`、`sooty-query-input`、`query-token-*` 与名为 `Agent` 的按钮仍直接位于 `top-query-bar` 内。
- **落点**：L1 · `app/TopQueryBar.tsx`（376 → ≤ 220）、`app/TopLibraryControls.tsx`（257 → ≤ 170）、`app/TopSearchCapsule.tsx` [NEW]、`app/ShellGlobalActions.tsx` [NEW]、`app/TopDisplayPopover.tsx` [NEW]。

#### #03 左栏 2×2 固定空间磁贴 · Pinned Spaces grid

- **对标**：Arc 收藏格、Apple 提醒事项智能列表、Craft 空间。
- **现状**：`LeftRail.tsx`（348 行）固定行：工作区 5（全部、搜索、灵感、最近、标签）+ 创作 7（任务、话题、构建、变现、洞察、AI、音乐）+ 类型 5 + 5 个分组标题 = **22 个固定行**，另加全部智能文件夹与文件夹；全部同字号同灰度。
- **设计**：

```
╭ LeftRail 220px ─────────────────╮
│ ◼ Weft            中   ◐   ⇤    │  48px 头部：语言 · 主题 · 固定（测试锁定恰好 3 个按钮）
│ ╭────────────╮ ╭────────────╮   │
│ │ ▦          │ │ ♫          │   │  磁贴 98×64px，圆角 14px
│ │ 1,284      │ │ 36         │   │  计数 18px 等宽数字（--ink）
│ │ 全部资产   │ │ 音乐       │   │  标签 11px（--ink-2），复用 nav.all / music 文案
│ ╰────────────╯ ╰────────────╯   │  底色 color-mix(--chart-N 12%, --bg-surface)
│ ╭────────────╮ ╭────────────╮   │
│ │ ✎       6  │ │ ◫       4  │   │
│ │ 落地实现   │ │ 任务中心   │   │  复用 nav.build / nav.tasks 文案
│ ╰────────────╯ ╰────────────╯   │
│ 工作区 ▾                         │
│   ⌕ 搜索  ✧ 灵感 12  ◷ 最近  # 标签 48 │
│ 智能文件夹 ▾  （多于 6 项时默认折叠）   │
│ 文件夹 ▸                         │
│ 创作 ▾   话题 3 · 变现 1 · 洞察 · AI   │
│ 类型 ▸   （默认折叠）              │
│ ─────────────────────────────── │
│ ◉ 林桥 · 本机 · 1,284 项 · 已同步  │  UserSyncFooter（不变）
╰─────────────────────────────────╯
```

  四枚磁贴全部复用现有文案键：全部资产（`nav.all`）→ `/library`（`facets.total`）、音乐 → `/music`（`facets.by_media_kind.audio`）、落地实现（`nav.build`）→ `/build`（项目数）、任务中心（`nav.tasks`）→ `/tasks`（未完成任务数）。磁贴图标色 `--chart-1..4`，选中态 1.5px `--ink` 内描边 + `--shadow-card`。创作分组去掉已升级为磁贴的三行，固定行 **22 → 13**。头部主题按钮 `theme-toggle-btn` 改为打开与顶栏相同的五主题浮窗（不再盲目轮换五个主题）。
- **状态/持久化**：`weft-left-rail-sections:v1` = `{v:1, open:{workspace:true, smart:true, folders:true, creator:true, types:false}}`；多于 6 项的分组首次默认折叠并显示“显示全部 N 项”。
- **Token**：`--chart-1..4`、`--bg-surface`、`--ink`、`--ink-2`。
- **无障碍与手机**：磁贴是链接，当前路由 `aria-current="page"`；分组标题是 `button` + `aria-expanded`。手机抽屉（`sheet` 模式）同样显示磁贴，磁贴高 ≥ 64px。
- **验收**：`within(left-rail).getByText('All')` 与 `getByText('Music')` 仍各只命中一个元素；`left-rail-smart-*`、`left-rail-folder-*`、`left-rail-context-menu`、`left-rail-collapse-btn`、`left-drawer-pin-btn`、`theme-toggle-btn` 保留；头部恰好 3 个按钮。
- **落点**：L1 · `app/LeftRail.tsx`（348 → ≤ 240）、`app/PinnedSpacesGrid.tsx` [NEW]、`app/LeftRailGroups.tsx` [NEW]、`app/useLeftRailSections.ts` [NEW]。

#### #04 检视栏默认收起 + 资产库全景概览 · Collapsed inspector & Vault overview

- **对标**：Eagle 文件夹概览、Apple 照片信息面板、Figma 无选择时的页面属性。
- **现状**：`weft-right-drawer-mode` 默认 `pinned`（`ui.ts:97`），未选中时 320px 只显示一句 `inspector.empty`（`RightDrawerHost.tsx:187`），同样的空态在 `AssetInspector.tsx:109` 重复一份。
- **设计**：没有存储偏好的新用户默认 `collapsed`，画廊占满舞台；已有偏好原样尊重。手动打开且无选中时显示概览：

```
╭ right-inspector 320px ─────────────╮
│ 当前视图 · 1,284 项                 │
│ ▇▇▆▅▅▃▃▂▂▁▁▁   色谱（点击 = color:）│  来自 top_colors，按 12 色相分桶
│ ◔  图片 62% · 文档 21% · 音频 9% …  │  96px 环形图（--chart-1..5）
│ 热门标签  #瑞士  #暖纸  #m12  …     │  点击 = tag: 谓词
│ ┌ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ┐     │  拖放区（拖放目标允许虚线）
│   把文件拖到这里导入 · ⌘N           │
│ └ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ┘     │
╰────────────────────────────────────╯
```

- **状态/持久化**：仅改变 `weft-right-drawer-mode` 的默认值；数据全部来自现有 `getVaultFacets`。
- **Token**：`--chart-1..5`、`--bg-surface`、`--line-control`（环图分隔）。
- **无障碍与手机**：环形图带文字图例（不只靠颜色）；手机不显示右栏（沿用 M17 行为）。
- **验收**：`vault-overview-panel` 出现在 `right-inspector` 中；有选中时显示原检视内容；`LibraryWorkspace.test.tsx` 夹具增加 `rightDrawerMode: 'pinned'`（有意更新 2/3）。
- **落点**：W0 `ui.ts` 默认值；L1 · `app/RightDrawerHost.tsx`（332 → ≤ 280）、`app/VaultOverviewPanel.tsx` [NEW]。

#### #05 双栏预览命令面板 · Command palette with preview

- **对标**：Raycast、Linear `⌘K`。
- **现状**：`CommandPalette.tsx`（324 行）是 `max-w-lg` 单列列表，分区为资产、项目、智能文件夹、标签、命令，无预览、无音乐曲目。
- **设计**：

```
╭ 640px · --radius-overlay · weft-glass-float ─────────────────────────╮
│ ⌕  雨夜                                                         esc │
├────────────────────────────────┬─────────────────────────────────────┤
│ 资产                           │  ╭───────────────────────────────╮  │
│ ▸ ♫ 雨夜漫步 · 音频        ●   │  │          封面 280×280          │  │
│   ▦ 雨夜海报 · 图片             │  ╰───────────────────────────────╯  │
│ 项目                           │  雨夜漫步 · 林桥 · 3:42              │
│   ✎ 雨夜短片脚本               │  ▁▂▅▇▅▃▂▁▂▅▇▅▃▂（48 点波形）         │
│ 命令                           │  #雨 #城市 · 24-bit / 96 kHz         │
│   ◐ 切换到 午夜石青             │                                     │
├────────────────────────────────┴─────────────────────────────────────┤
│ ↵ 打开    ⌘↵ 播放/主要动作    ⌥C 复制引用    ↑↓ 选择                  │
╰──────────────────────────────────────────────────────────────────────╯
```

  新增“曲目”分区（复用 `GET /api/v1/audio/library` 缓存）；预览按类型渲染图片、波形、代码前 12 行或 Markdown 摘要；`⌘↵` 对曲目播放、对资产打开 Quick Look、对项目打开文档。
- **状态/持久化**：无。
- **Token**：`--bg-glass-strong`、`--code-stage`（代码预览）、`--signal-bg`（激活行）。
- **无障碍与手机**：输入框 `role="combobox"` + `aria-activedescendant`；焦点始终留在输入框；手机下预览区隐藏，列表全宽。
- **验收**：`command-palette`、`command-palette-input`、`palette-item-*` 保留；新增 `command-palette-preview`；`⌘K` 与 `⌘P` 都打开面板，`/` 聚焦 `sooty-query-input`。
- **落点**：L1 · `app/CommandPalette.tsx`（324 → ≤ 240）、`app/commandPaletteItems.ts` [NEW]、`app/CommandPalettePreview.tsx` [NEW]、`app/useGlobalUndoRedo.ts`（键位）。

#### #06 统一动态胶囊 Dock · Dynamic pill dock

- **对标**：Apple Dynamic Island、Figma 底部工具条。
- **现状**：三个底部浮件各算各的偏移：Agent 栏 `bottom-3.5 z-[60]`；批量 Dock `bottom-[68px]`/`bottom-4`、`z-[45]`，不知道迷你播放器和手机端；迷你播放器 `md:bottom-[5.5rem]`/`md:bottom-4`、`z-[55]`，会盖住批量 Dock。三者圆角、材质各不相同。
- **设计**：

```
桌面，舞台 ≥ 1180px                                   舞台 < 1180px 且批量 Dock 可见
┌────────────────────────────────────────────────┐   ┌────────────────────────────────┐
│                                      ╭───────╮ │   │                            ◉   │ ← 迷你播放器收为 52px 封面岛
│          ╭ 批量 Dock 40px ╮          │ ♫ 迷你 │ │   │     ╭ 批量 Dock ╮               │
│          ╰────────────────╯ 8px      │ 播放器 │ │   │     ╰───────────╯               │
│      ╭───── Agent 胶囊 44px ─────╮    ╰───────╯ │   │   ╭── Agent 胶囊 ──╮            │
└──────╰───────────────────────────╯─────────────┘   └───╰────────────────╯────────────┘
```

  桌面：Agent 底边 14px；批量 Dock 在其上 8px（保留 `bottom-[68px]`）；迷你播放器占右列（保留 `md:bottom-[5.5rem]` / `md:bottom-4`），舞台窄于 1180px 且批量 Dock 可见时收为封面岛。手机：无 Agent 栏；迷你播放器 `bottom-3`；批量 Dock 在播放器之上 8px。Toast 锚点由同一 hook 给出。
- **状态/持久化**：读取 `useUIStore`（选择数、AI 抽屉可见性）、`useAudioPlayerStore`（是否有曲目、`sheetOpen`）、`useIsMobile`、舞台宽度（`ResizeObserver`）。
- **Token**：`.weft-dynamic-pill`、`--shadow-float`、`--dur-drawer`。
- **无障碍与手机**：封面岛保留“打开正在播放”的可访问名；岛形态 ≥ 44px。
- **验收**：三者包围盒互不相交；`floating-mini-player` 仍含 `bottom-3`、`bottom-[4.5rem]`、`md:bottom-[5.5rem]` 中测试锁定的类名；`library-batch-dock` 的 `data-offset` 增加 `above-player` 取值。
- **落点**：W0 `useDockStack.ts`、`DynamicPill.tsx`；L1 `AppShell.tsx`（Agent 挂载处）；L2 `LibraryBatchDock.tsx`；L3 `FloatingMiniPlayer.tsx`。

#### #07 边缘呼吸拉手 · Edge-peek pill

- **对标**：Arc 侧栏边缘、macOS 台前调度。
- **现状**：左侧感应区 `w-[6px]`、拉手 `h-[64px] w-[20px]`（测试锁定）；右侧感应区 `w-[8px]`、拉手 `h-[68px] w-[18px]`，不对称。
- **设计**：两侧统一 6px 感应区 + 20×64px 拉手，共用 `EdgePeekHandle`。指针进入距边缘 24px 范围时（单个 `pointermove` 监听 + `requestAnimationFrame` 节流，仅在抽屉收起时挂载），拉手加宽到 24px，描边提到 `--line-control`，**不扩大命中区域**；悬停 400ms 显示 `Tooltip`（左 `⌘B`，右 `⌘.`）。
- **状态/持久化**：无。
- **Token**：`--bg-surface`、`--line-control`、`--shadow-float`、`--dur-micro`。
- **无障碍与手机**：左拉手 `aria-label` 保持“悬停或点击展开左侧导航”；手机不渲染拉手（沿用）。
- **验收**：`left-edge-zone`/`right-edge-zone` 都含 `w-[6px]`，两侧拉手都含 `w-[20px]`、`h-[64px]`；悬停 120ms 打开、离开 260ms 收起、输入或流式时保持打开的既有测试全部通过。
- **落点**：L1 · `app/EdgePeekHandle.tsx` [NEW]、`app/LeftDrawerHost.tsx`（177 → ≤ 150）、`app/RightDrawerHost.tsx`。

#### #08 触觉微动效与叠层 Toast · Micro-motion & stacked toasts

- **对标**：Sonner、Linear、Apple HIG。
- **现状**：`SegmentedPill` 每个选项各自切换底色，无滑块；卡片悬浮 220ms；`ToastViewport` 是 `bottom-4 right-4` 竖排列表（手机上盖住标签栏），全部 `aria-live="polite"`（错误也是），关闭按钮硬编码英文 `aria-label`。
- **设计**：分段滑块按设计系统 §4.5；卡片悬浮上移 2px（180ms）+ 媒体 `scale(1.03)`（在裁切内）；Toast 叠层按 §4.6（最多 3 张可见、悬停展开、错误 `role="alert"` 8 秒、手机锚在标签栏之上）。
- **状态/持久化**：Toast 仍用 `useUIStore.toasts`（上限 5）；计时器在展开或页面隐藏时暂停。
- **Token**：`--dur-popover`、`--dur-drawer`、`--ease-spring`。
- **无障碍与手机**：reduced motion 下滑块跳位、叠层直接展开；Toast 关闭按钮手机 44px。
- **验收**：`SegmentedPill` 选中项 `aria-pressed="true"` 不变；三条 Toast 时悬停展开且不自动消失；手机 Toast 底边高于 `mobile-bottom-nav` 顶边。
- **落点**：L1 · `components/ui/SegmentedPill.tsx`（74 → ≤ 150）、`components/ui/Toast.tsx`（65 → ≤ 180）、`components/ui/useToastDeck.ts` [NEW]。

### B. 资产画廊与卡片（#09–#16、#22、#45 · 泳道 2）

#### #09 去框中框：无边编辑风卡片 · Frameless editorial cards

- **对标**：MyMind、Cosmos.so、Read.cv。
- **现状**：卡片根 `weft-card-interactive`（1px `--line`）内，文本/网页卡再套 `rounded-[10px] border border-[var(--line)]` 正文井（`AssetCardDocPreviews.tsx`），音频卡再套波形井，交互卡再套伪标题栏；顶部来源胶囊、底部标签胶囊都带描边；媒体内框 12px 与卡片 14px 圆角不一致。
- **设计**：

```
现状：2 层描边 + 描边胶囊                       M18：1 层描边，靠底色与字重分层
╭──────────────────────────────╮              ╭──────────────────────────────╮
│ ╭ Markdown ╮   ★4   ●         │              │ 暖纸设计套件                   │ 14px / 600 / --ink
│ ╰──────────╯                  │              │ 一套以瑞士网格为基础的暖纸排版   │ 12px / --ink-2，最多 6 行
│ 暖纸设计套件                   │              │ 系统，强调纸面质感与编辑节奏……   │
│ ╭──────────────────────────╮ │              │                                │
│ │ 一套以瑞士网格为基础的……   │ │              │                          ◢     │ 折角（#11）
│ ╰──────────────────────────╯ │              │ （悬停）#排版 #暖纸 · 1,204 字   │ 静止时隐藏
│ 1,204 chars  #排版  #暖纸     │              ╰──────────────────────────────╯
╰──────────────────────────────╯
```

  卡内只允许一种分隔：底色（`--bg-well`）或间距；徽章无描边（`--bg-well` 底、11px）；媒体圆角等于卡片圆角。
- **状态/持久化**：无。
- **Token**：`--bg-surface`、`--bg-well`、`--line`、`--radius-card`。
- **无障碍与手机**：恢复卡片焦点环——现状可点击层 `focus:outline-none` 吞掉了焦点（`AssetTile.tsx:104-118`）；手机两列卡片高度不变。
- **验收**：组件测试断言卡片根之外无描边后代；`asset-tile-*`、`asset-context-menu` 保留。
- **落点**：L2 · `features/vault/AssetTile.tsx`、`AssetCardPreview.tsx`、`AssetCardDocPreviews.tsx`（拆分见 #11–#13）。

#### #10 图片/视频全出血卡 · Full-bleed media cards

- **对标**：Cosmos.so、Eagle、Apple 照片。
- **现状**：标准与 Hero 档位下标题条常驻遮挡图片（`border-t border-white/12 bg-black/52`），只有紧凑档悬停才出现；星标用硬编码 `text-[#f5b942]`。
- **设计**：媒体铺满卡片；静止时零文字；悬停或键盘聚焦 120ms 淡入底部渐变（`linear-gradient(to top, rgba(10,10,9,.72), transparent 60%)`），显示标题、最多 5 个调色板圆点、评分星（`--star` 在暗底上用浅金 `#e2b24f`，即 dark 主题 `--star`）。
- **状态/持久化**：无。
- **Token**：`--radius-card`、`--star`（暗底取 dark 主题值）、`--dur-micro`。
- **无障碍与手机**：`image-caption-<id>` 始终在 DOM 中（`aria-hidden` 不设）；触屏无悬停，手机卡片标题固定显示在图片下方一行（非遮挡）。
- **验收**：`image-caption-ast_img_1` 存在（`LibraryWorkspace.test.tsx:390`）；悬停/聚焦时可见。
- **落点**：L2 · `AssetCardPreview.tsx`（262 → ≤ 220）、`AssetMediaCaption.tsx` [NEW]。

#### #11 纸感书摘卡 · Paper note cards

- **对标**：MyMind、Bear、Craft。
- **现状**：想法与 Markdown 卡与网页卡共用一套带描边正文井的模板。
- **设计**：底色 `color-mix(in srgb, var(--star) 5%, var(--bg-surface))`（各主题自动成暖纸）；标题用 `--font-serif` 15px/600；正文最多 6 行；右上角 14px 折角（`linear-gradient(225deg, var(--bg-canvas) 50%, var(--line-strong) 50%)`）；标签与字数只在悬停/聚焦时出现。
- **状态/持久化**：无。
- **Token**：`--star`、`--bg-surface`、`--font-serif`、`--ink-2`。
- **无障碍与手机**：`--ink-2` 落在 5% 暖纸上仍 ≥ 6.5:1；手机两列下最多 4 行。
- **验收**：静止快照无标签；悬停后出现。
- **落点**：L2 · `AssetCardNote.tsx` [NEW]。

#### #12 墨台代码卡 · Ink-stage code cards

- **对标**：Ray.so、Raycast Snippets。
- **现状**：代码卡 = 伪标题栏 + 灰白代码井 + 底部条，2 条分隔线 + 描边语言胶囊。
- **设计**：整卡 `--code-stage` 墨台，`--code-syn-*` 高亮，左上 8px 语言色点 + 语言名（`--code-ink` 60% 不透明）；悬停右上角复制按钮，点击后变为 `--ok` 对勾 1.2 秒；复制的是完整源码（从资产内容取，而非可见片段）。
- **状态/持久化**：无。
- **Token**：`--code-stage`、`--code-ink`、`--code-syn-*`、`--ok`。
- **无障碍与手机**：复制按钮 `aria-label`“复制源码”，复制后 `aria-live` 播报“已复制”；手机复制按钮常驻、44px。
- **验收**：点击后剪贴板内容等于完整源码；1.2 秒后图标复原。
- **落点**：L2 · `AssetCardCode.tsx` [NEW]。

#### #13 杂志风网页书签卡 · Magazine bookmark cards

- **对标**：Raindrop.io、Arc、MyMind。
- **现状**：网页卡与文本卡同模板，只有地球图标 + 等宽域名胶囊区分。
- **设计**：顶部 3px 域色光带（`palette[0]` 经 `clampAccent` 收敛）；左上 20px 圆角徽章（favicon 缺失时用域名首字母）；标题 14px/600 两行；摘要 12px 三行；悬停右上“打开原网页”（新标签页，`rel="noopener noreferrer"`）。
- **状态/持久化**：无。
- **Token**：`clampAccent()`（复用 `features/music/musicTint.ts`）、`--ink`、`--ink-2`。
- **无障碍与手机**：外链按钮可访问名含域名；手机常驻。
- **验收**：打开外链不改变库内选中项。
- **落点**：L2 · `AssetCardBookmark.tsx` [NEW]。

#### #14 色谱吸管筛选条与色值复制 · Colour spectrum ribbon & colour copy

- **对标**：Eagle 颜色筛选、Coolors。
- **现状**：服务端已支持 `color:#hex`（调色板 RGB 距离 ≤ 72）与 `color:warm|cool|mono`；facets 已返回 `top_colors`；检视栏色卡点击是“按此色筛选”，无复制、无 `aria-label`。
- **设计**：

```
╭ library-color-ribbon（可折叠，默认收起）───────────────────────────────────╮
│  ●  ●  ●  ●  ●  ●  ●  ●  ●  ●  ●  ●   │  暖  冷  单色   │  ✕ 清除        │
│ 0°  30° 60° …                    330°   色调谓词                          │
╰──────────────────────────────────────────────────────────────────────────╯
```

  12 个色相桶由 `top_colors` 实时聚类（桶代表色就是真实资产颜色，无硬编码色值；空桶不显示）；单击切换唯一的 `color:` 谓词。检视栏色卡：单击复制（格式 HEX / RGB / OKLCH 可切换），次级按钮“按此色筛选”。
- **状态/持久化**：`weft-color-ribbon:v1` = `{v:1, open:false}`；`weft-color-format:v1` = `{v:1, format:"hex"}`。
- **Token**：`--line-control`（色点外环 ≥ 3:1）、`--signal`（选中外环）。
- **无障碍与手机**：每个色点 `aria-label`“色相 30°，约 124 项”；复制后 Toast；手机色带横向滚动、色点 44px 命中区。
- **验收**：点击色相后查询只含一个 `color:` 谓词（`toggleQueryPredicate` 单值规则）。
- **落点**：L2 · `LibraryColorRibbon.tsx` [NEW]、`AssetInspectorHeader.tsx`（176 → ≤ 220）、`ColorSwatchCopy.tsx` [NEW]。

#### #15 悬停滑动快评与叠层拖拽幽灵 · Hover star scrub & drag stack ghost

- **对标**：Apple 照片、Eagle。
- **现状**：悬停条有评分弹出（悬停预览、点击设置）；拖拽为原生 HTML5，无 `setDragImage`，载荷只有单个 id，落点只有左栏文件夹。
- **设计**：评分改为在星标按钮上横向滑动选 1–5 星（松手即存、写入撤销栈）；拖拽多选时生成叠层幽灵（最多 3 张缩略图依次旋转 −4°、0°、+4°，右上角数量徽章），载荷新增 `application/x-weft-asset-ids`（JSON 数组），旧的单 id 类型保留。
- **状态/持久化**：撤销条目 `{label:'评分', undo, redo}`。
- **Token**：`--star`、`--shadow-float`。
- **无障碍与手机**：键盘 `0–5` 评分保留；手机不支持拖拽（无变化）。
- **验收**：`hover-rate-*`、`hover-rate-star-*` 保留；拖 3 张到文件夹后 3 项全部加入。
- **落点**：L2 · `AssetCardHoverBar.tsx`（225 → ≤ 260）、`DragStackGhost.tsx` [NEW]、`AssetTile.tsx`（写入多项载荷）；L1 · `app/LeftRail.tsx`（随 #03 读取 `application/x-weft-asset-ids`，逐项调用现有 `addCollectionItem`，一次 Toast 汇总）。两条泳道只通过 §0.3 的拖拽载荷契约耦合，不共享文件。

#### #16 暗房沉浸灯箱 2.0 · Darkroom lightbox 2.0

- **对标**：Apple 照片、Eagle。
- **现状**：`AssetLightbox.tsx`（371 行）`fixed inset-0 z-50`，被迷你播放器（55）与 Agent 栏（60）盖住；无胶片条、无计数；`0` 键同时触发“清除评分”与“重置缩放”；手机上 296px 检视栏只给舞台留约 94px；硬编码英文 `aria-label`。
- **设计**：

```
╭──────────────────────────────────────────────────────────────────────────╮
│ ◂ 12 / 86   暖纸海报.png                                   ⓘ  ✕          │ 顶部玻璃条
│                                                                          │
│              ░░  背景：调色板主色 blur(80px) 环境光 + 60% 暗场  ░░          │
│                     ╭──────────────────────────╮                         │
│                     │        资产舞台           │        ┊ 对比分割线（可选）│
│                     ╰──────────────────────────╯                         │
│                    ╭ 适配 · 100% ╮   ★★★★☆   QA ◉ ○ ○                     │ 底部缩放胶囊 + 评分
│ ▢ ▢ ▢ ▣ ▢ ▢ ▢ ▢ ▢ ▢   ← 胶片条 56px 缩略图，当前项居中                       │
╰──────────────────────────────────────────────────────────────────────────╯
```

  层级提到 65；`0` 键归“清除评分”，重置缩放改为点击缩放胶囊或 `⌘0`；胶片条显示前后各 6 项；对比分割线在选中两项时可用（复用 `image-compare-*`）。
- **状态/持久化**：无。
- **Token**：调色板 `clampAccent`、`--bg-glass`、`--dur-popover`。
- **无障碍与手机**：所有按钮本地化 `aria-label`；`←/→`、`i`、`Esc` 不变；手机检视栏变为底部 Sheet（复用 `MobileBottomSheet`）。
- **验收**：`asset-lightbox`、`lightbox-inspector-rail`、`image-zoom-readout`、`image-compare-slider`、`image-compare-toggle` 保留；新增 `lightbox-filmstrip`、`lightbox-zoom-pill`；播放音乐时灯箱位于迷你播放器之上。
- **落点**：L2 · `AssetLightbox.tsx`（371 → ≤ 260）、`useLightboxShortcuts.ts` [NEW]、`LightboxChrome.tsx` [NEW]、`LightboxFilmstrip.tsx` [NEW]、`LightboxAmbient.tsx` [NEW]、`media/ImageStage.tsx`。

### C. 音乐空间（#17–#24 · 泳道 3，#22 由泳道 2 实施）

#### #17 「现在收听」Bento 舞台 · Listen Now stage

- **对标**：Apple Music 现在收听、Tidal、Sosu。
- **现状**：`MusicPage.tsx`（307 行）首屏是标题 + 洗牌/新建歌单 + 四个页签 + 曲目列表；只有 3 首歌时约 350px 内容，其余是空白；默认没有任何封面；`last_played_at`、`play_count`、`palette` 等字段从未被界面使用。
- **设计**：

```
╭ /music ───────────────────────────────────────────────────────────────────────────╮
│ Weft Audio                                                                        │
│ 音乐                                                   [⤮ 随机播放]  [＋ 歌单]       │
│ ╭──────────────────────────────────────╮ ╭──────────────────────────────────────╮ │
│ │ ░ 封面主色渐变（12% 色调 + 流体光斑）  │ │ 最近播放                              │ │
│ │ ╭────────╮  继续收听                  │ │ ╭────╮ ╭────╮ ╭────╮ ╭────╮          │ │
│ │ │ 封面   │  夜色渐深                  │ │ │    │ │    │ │    │ │    │  → 横滑   │ │
│ │ │ 168px  │  林桥 · 2024 · Hi-Res      │ │ ╰────╯ ╰────╯ ╰────╯ ╰────╯          │ │
│ │ ╰────────╯  [ ▶ 播放 ]  3:42 / 4:10   │ │ 歌单                                   │ │
│ ╰──────────────────────────────────────╯ │ ╭────╮ ╭────╮ ╭────╮                   │ │
│                                          ╰──────────────────────────────────────╯ │
│ [ 歌曲 36 | 专辑 8 | 艺人 5 | 歌单 3 ]   Hi-Res ◉                                    │
│ 曲目列表（#18）……                                                                   │
╰───────────────────────────────────────────────────────────────────────────────────╯
```

  左卡：按 `last_played_at` 取最近专辑，无历史时取最新专辑；右卡：最近专辑/歌单横向封面架（按 `last_played_at`，再按 `play_count`）。手机：两卡上下堆叠，右卡横滑。
- **状态/持久化**：无新键；数据全部来自 `GET /api/v1/audio/library`。
- **Token**：`.music-tonal-hero`（保留类名）、`--radius-art`、`--text-display`（展示标题上限 44px）。
- **无障碍与手机**：封面架是 `list`，每项 `button` 名称含专辑与艺人；播放按钮 ≥ 44px。
- **验收**：新增 `music-listen-now`；`music-shuffle`、`music-new-playlist`、`music-tab-*`、`music-hires-toggle` 保留；Hero 播放按钮仍含 `rounded-full`、`h-14`；卡片网格仍含 `grid-cols-2`、`lg:grid-cols-4`、`.music-cover` `rounded-[20px]`。
- **落点**：L3 · `MusicPage.tsx`（307 → ≤ 220）、`MusicListenNow.tsx` [NEW]、`useMusicPageState.ts` [NEW]、`MusicLibraryHeader.tsx` [NEW]。

#### #18 封面曲目行 · Artwork track rows

- **对标**：Spotify、Apple Music。
- **现状**：曲目行无封面，悬停把序号换成播放三角（触屏无悬停）；专辑拼在副标题里；Hi-Res 徽章用 `--signal` 蓝色胶囊。
- **设计**：

```
│ ╭──╮ 夜色渐深                         林桥 · 夜航             24-bit / 96 kHz   4:10  ⋯ │
│ │▶ │ 林桥                              （≥1024px 独立专辑列）    （仅 Hi-Res）            │
│ ╰──╯ 44×44 圆角 8px；悬停/聚焦暗化 + ▶；播放中显示三柱均衡器                              │
```

  规格标签改为安静文字（`--ink-3`、11px 等宽），不再用彩色胶囊。
- **状态/持久化**：无。
- **Token**：`--radius-control-sm`、`.music-equalizer`、`--ink-3`。
- **无障碍与手机**：行 `min-h-16` 不变；封面按钮名称“播放 夜色渐深”；手机保留“⋯”底部 Sheet。
- **验收**：`track-row-*`（含 `data-active`）、`track-action-*`、`track-actions-sheet`、`sync-indicator` 保留。
- **落点**：L3 · `MusicTrackList.tsx`（227 → ≤ 140）、`MusicTrackRow.tsx` [NEW]、`TrackActionsSheet.tsx` [NEW]。

#### #19 实时频谱可视化 · Real-time spectrum

- **对标**：Teenage Engineering、Apple Music。
- **现状**：音乐模块没有任何 Web Audio；`<audio>` 由 `GlobalAudioEngine` 持有，未设 `crossOrigin`（音频同源，无需设置）。
- **设计**：全屏播放器“频谱 / 示波”切换。桌面且用户点过播放后，惰性创建唯一 `AudioContext` → `MediaElementAudioSourceNode` → `AnalyserNode`（`fftSize` 1024、`smoothingTimeConstant` 0.78）→ `destination`；24 根对数分布频段（40 Hz–16 kHz），只在可见时以 `requestAnimationFrame` 绘制（`IntersectionObserver` + `visibilityState`），暂停后 300ms 柔和归零。手机与无 Web Audio 环境：用 `waveform_peaks` 按播放进度合成柱形（绝不创建 `AudioContext`，避免 iOS 锁屏/后台静音）。
- **状态/持久化**：`weft-music-visualizer:v1` = `{v:1, mode:"bars"}`。
- **Token**：`--ink`（柱色，透明度 0.85）、`--music-accent`（峰值点）。
- **无障碍与手机**：画布 `aria-hidden`，旁边保留文字时间；reduced motion 显示静止峰值轮廓。
- **验收**：手机视口打开频谱时 `AudioContext` 构造次数为 0；桌面只创建一次。
- **落点**：L3 · `useAudioAnalyser.ts` [NEW]、`AudioSpectrumCanvas.tsx` [NEW]、`GlobalAudioEngine.tsx`（暴露元素引用）、`NowPlayingPlayerView.tsx`。

#### #20 黑胶唱片模式 · Vinyl turntable view

- **对标**：Vinyls（macOS）、网易云黑胶。
- **现状**：`NowPlayingSheet` 三个页签：播放器、歌词、队列（`sheet-tab-*`）。
- **设计**：页签改为 封面 / 黑胶 / 歌词 / 队列（“封面”沿用 `player` 键）。黑胶：`repeating-radial-gradient` 同心细纹（每 3px 一条 6% 白线）、静止的 `conic-gradient` 高光、中心 38% 直径的封面贴标；播放时 1.8 秒/圈匀速旋转；暂停时读取当前角度，600ms ease-out 再转 40° 后停驻。
- **状态/持久化**：`sheetTab` 增加 `'vinyl'`（会话状态）。
- **Token**：`--shadow-float`、`--radius-pill`。
- **无障碍与手机**：黑胶 `role="img"` + 曲名；reduced motion 静止。
- **验收**：`sheet-tab-lyrics`、`sheet-tab-queue`、`now-playing-sheet`、`edit-lyrics-btn`、`now-playing-close-pill`、`now-playing-artwork` 保留；新增 `sheet-tab-vinyl`。
- **落点**：L3 · `VinylDiscArtwork.tsx` [NEW]、`NowPlayingSheet.tsx`、`musicCraft.css` [NEW]。

#### #21 封面调色板流体背景 · Fluid palette backdrop

- **对标**：Apple Music iOS、Sosu。
- **现状**：背景是单色 `music-tonal-sheet`（12% 色调平铺）。
- **设计**：在 `music-tonal-sheet` 之上叠 3–5 个大半径径向光场（颜色 = `palette[i]` 经 `clampAccent` 后以 **12%** 混入 `--bg-canvas`），`filter: blur(64px)`，24 秒缓慢漂移（`transform`）。**色调天花板规则**：任何放置 `--ink-2` 文字的区域，色调不得超过 12%（`musicTint` 已证明 12% 下 `--ink`、`--ink-2` 均 ≥ 4.5:1）。
- **状态/持久化**：无。
- **Token**：`--music-accent`、`--music-tint-soft`、`--bg-canvas`。
- **无障碍与手机**：reduced motion 下光斑静止；`@supports not (color-mix)` 回退为纯 `--bg-canvas`。
- **验收**：`now-playing-sheet` 仍含 `music-tonal-sheet` 与 `inset-0`；无 `palette` 时不渲染光场。
- **落点**：L3 · `FluidPaletteBackdrop.tsx` [NEW]、`NowPlayingSheet.tsx`（146 → ≤ 190）。

#### #22 资产库音频卡：封面取色唱片波形磁贴 · Tinted audio cards（泳道 2）

- **对标**：MyMind、Teenage Engineering。
- **现状**：音频卡 = 带描边波形井 + 描边播放钮 + 描边“Audio”徽章（640px 以下隐藏）。
- **设计**：左侧 56px 圆角封面；卡片底色 `color-mix(in srgb, var(--music-accent) 8%, var(--bg-surface))`；无内框 48 点波形（已播放段 `--ink`、未播放段 `--ink-3`）；悬停“全屏播放”打开 `NowPlayingSheet`。
- **状态/持久化**：无。
- **Token**：`tonalStyle()`、`--ink`、`--ink-3`。
- **无障碍与手机**：波形是 `slider`（`aria-valuenow` 为秒数）；手机播放钮 44px。
- **验收**：`audio-play-toggle-*`、`audio-tile-wave-*` 保留；`audio-progress-trk_1` 的 `style.width` 在 0%/50% 断言下不变。
- **落点**：L2 · `AudioCardPreview.tsx`（203 → ≤ 230）。

#### #23 迷你播放器音量、睡眠定时与单行歌词 · Mini-player volume, sleep timer & mini lyrics

- **对标**：Spotify、Castro、Apple Music。
- **现状**：store 已有 `volume`（`weft-audio-volume`）与 `setVolume`，但**全应用没有任何音量控件**；无睡眠定时；无单行歌词。
- **设计**：桌面迷你播放器新增：悬停音量（竖向 120px 弹出滑杆）、月亮图标睡眠定时（15/30/60 分钟/播完本首，图标外圈显示剩余进度）、“歌词”开关打开播放器上方 36px 高的单行歌词胶囊（行切换 180ms 淡入）。
- **状态/持久化**：睡眠定时为会话状态（不持久化），在 `stopAndClear`、队列清空、手动暂停超过定时剩余时清除；`weft-mini-lyrics:v1` = `{v:1, enabled:false}`。
- **Token**：`.weft-dynamic-pill`、`--dur-popover`。
- **无障碍与手机**：音量滑杆 `aria-valuetext`“音量 85%”；手机不显示（系统音量）。
- **验收**：`floating-mini-player`、`mini-player-ring` 保留；偏移类名不变（见 #06）。
- **落点**：L3 · `FloatingMiniPlayer.tsx`（146 → ≤ 200）、`MiniPlayerVolume.tsx` [NEW]、`SleepTimerMenu.tsx` [NEW]、`MiniLyricsPill.tsx` [NEW]、`state/audioPlayerStore.ts`（299 行，拆出 `features/music/lrc.ts` [NEW] 后加定时器）。

#### #24 歌词海报导出 · Lyric poster export

- **对标**：Apple Music、Sosu 分享卡。
- **现状**：歌词行只能点击跳转播放位置，无选择。
- **设计**：歌词视图新增“选择歌词”模式（选择模式外点击仍跳转）；选 1–4 行后打开海报：

```
╭ 1080 × 1350（4:5）──────────────╮
│ ░ 调色板渐变                     │
│   “夜色渐深                      │  --font-serif，48–64px，按行数自适应
│    城市在雨里慢慢安静下来”         │
│                                 │
│ ╭────╮  夜色渐深                 │
│ │封面│  林桥 · 夜航               │
│ ╰────╯                 Weft ◼   │
╰─────────────────────────────────╯
```

  SVG 预览（540×675）→ 以 2× 光栅化为 PNG；封面先取回为 data URL 再嵌入，避免画布污染；可下载或通过现有文件采集接口存入资产库。
- **状态/持久化**：无。
- **Token**：`--font-serif`、`clampAccent`、`--ink`。
- **无障碍与手机**：选择模式下每行是复选框；手机海报预览全宽。
- **验收**：`synced-lyrics`、`plain-lyrics`、`synced-lyrics-empty` 保留；歌词行类名（`font-bold`、`text-[var(--ink-2)]`、`opacity-40`、`blur-[1.2px]`）保持；新增 `lyric-poster-modal`。
- **落点**：L3 · `SyncedLyricsView.tsx`（107 → ≤ 180）、`LyricPosterModal.tsx` [NEW]、`lyricPoster.ts` [NEW]。

### D. 出版级文档体验（#25–#32 · 泳道 4）

#### #25 单行头部、封面横幅与页面图标 · Single-row header, cover & page icon

- **对标**：Notion、Craft.do。
- **现状**：shell 顶栏 48px + `build-header-row-1`（切换器、标题输入、阶段、保存徽章、同步任务、导出、保存、新建、更多）+ `build-header-row-2`（语言、AI 翻译、术语、历史、资产、模式、格式）≈ 144px；`cover_asset_id` 只能在资产弹层里用星标设置，编辑器里看不到封面。
- **设计**：

```
┌ 顶栏 48px（TopBarSlot 注入，替换情境区与搜索区）─────────────────────────────────────────────────┐
│ ▤ 暖纸设计套件 ▾ ● 实现中 │ ◧ 实时 ◫ 分屏 ⌨ 源码 ◉ 预览 │      已保存 ✓ │ 文A▾ Aa 🖇3 ⟲ ⇅ ⇩ ▭ │ ⋯ │ ↶ ↷ ◐ ＋ ✦ │
└────────────────────────────────────────────────────────────────────────────────────────────────┘
╭ 封面横幅 200px（可选；cover_y 控制焦点）─────────────────────────────────────────────────────────╮
│                                   [ 封面图片 ]                           更换封面 · 调整位置      │
╰────────────────────────────────────────────────────────────────────────────────────────────────╯
   🎛   ← 页面图标 56px（压住横幅下沿 28px）
   暖纸设计套件                                ← 标题输入移入页面（28px，build.projectTitlePlaceholder）
   一套以瑞士网格为基础的暖纸排版系统……        ← 摘要（可折叠）
```

  优先级折叠：P0 常驻（切换器 + 阶段、模式、保存状态、历史、⋯、全局动作）；P1 ≥ 1280px 内联（语言、Aa、资产）；P2 ≥ 1536px 内联（同步任务、导出、格式栏开关）。P1/P2 按钮在窄屏用 `hidden` 类隐藏但**仍挂载**，并在 ⋯ 菜单中镜像。
- **状态/持久化**：封面写 `cover_asset_id`（现有 `PATCH /api/v1/projects/{id}`）；页面图标与封面焦点写 Markdown frontmatter `icon:`、`cover_y:`（0–100），徽章栏隐藏这两个键；翻译流程已保护 frontmatter 键。
- **Token**：`--text-hero`、`--radius-stage`、`--bg-glass`。
- **无障碍与手机**：封面“调整位置”支持方向键 ±5%；手机头部保留切换器、模式、保存、⋯。
- **验收**：BuildPage 独立渲染时 `build-header-row-1` 内联出现；`build-project-switcher-trigger`、`build-save-status[data-state]`、`build-sync-tasks`、`build-export-md`、`build-format-bar-toggle`、`build-mode-*`、`build-history-btn`、`build-linked-assets-trigger` 可直接点击；`build-header-row-2` 断言改为不存在（有意更新 1/3）；页面内无 `<aside>`。
- **落点**：L4 · `ProjectEditorHeader.tsx`（323 → ≤ 240）、`BuildHeaderOverflowMenu.tsx` [NEW]、`ProjectCoverBanner.tsx` [NEW]、`BuildPage.tsx`、`components/markdown/markdownBlocks.ts`（隐藏键）。

#### #26 排版外观浮窗 · Typography popover

- **对标**：Notion、Bear、iA Writer。
- **现状**：无任何排版偏好；Live 版心 820px，Source/Preview 全宽；正文 13.5px。
- **设计**：

```
╭ Aa 外观 ─────────────────────────╮
│ 字体   ⟨Ag 无衬线⟩  Ag 衬线  Ag 等宽 │  预览字样用对应字体栈渲染
│ 字号   紧凑  ⟨舒适⟩  宽松          │  14 / 16 / 18px
│ 版心   ⟨窄 680⟩  宽 820  满宽      │
│ ─────────────────────────────── │
│ ☐ 段落聚焦（Zen 模式下生效）       │  写入 weft-zen-focus:v1
╰──────────────────────────────────╯
```

- **状态/持久化**：`weft-doc-typography:v1` = `{v:1, family:"sans", size:"comfortable", measure:820}`；解析失败回落默认并在下次修改时重写。
- **Token**：`--font-sans|serif|mono`、设计系统 §3.3 阅读档位。
- **无障碍与手机**：三组 `radiogroup`；手机版心固定满宽，只提供字体与字号。
- **验收**：选择衬线 + 680 后刷新仍生效。
- **落点**：L4 · `DocumentTypographyPopover.tsx` [NEW]、`buildCraft.css` [NEW]。

#### #27 右侧刻度大纲导轨 · Floating outline rail

- **对标**：Notion 目录、Linear Docs。
- **现状**：只有 Preview/Split 元信息条里的“大纲”芯片（`weft-md-toc`），Live 与 Source 无大纲。
- **设计**：编辑区右缘 12px 宽导轨，每个 H1–H3 一根刻度（H1 16px、H2 12px、H3 8px，`--line-strong`），当前视口所在章节刻度变 `--ink`；悬停或聚焦展开 240px 玻璃目录卡，点击平滑滚动。
- **状态/持久化**：无。
- **Token**：`--line-strong`、`--ink`、`--bg-glass-strong`。
- **无障碍与手机**：`<nav aria-label="文档大纲">`（**不得**用 `<aside>`，测试断言页面内无 `aside`）；`< 1024px` 隐藏。
- **验收**：新增 `md-outline-rail`；点击第三项后滚动到第三个标题。
- **落点**：L4 · `MarkdownOutlineRail.tsx` [NEW]。

#### #28 禅模式与段落聚焦 · Zen mode & paragraph focus

- **对标**：iA Writer、Bear、Obsidian。
- **现状**：不存在。
- **设计**：`⇧⌘F` 切换 `zenMode`：shell 隐藏左右抽屉、顶栏与底部胶囊（条件渲染，**不改 `weft-shell` 类名**），文档版心居中；可选段落聚焦：非当前块不透明度 35%（`--dur-popover` 过渡）；`Esc` 退出，右上角保留 24px 半透明“退出禅模式”按钮。
- **状态/持久化**：`zenMode` 为会话状态；`weft-zen-focus:v1` = `{v:1, paragraphFocus:false}`。
- **Token**：`--dur-drawer`。
- **无障碍与手机**：进入/退出 `aria-live` 播报；手机不提供。
- **验收**：进入后 `left-rail`、`top-query-bar`、`floating-agent-bar` 不在 DOM；退出后恢复；`weft-shell` 类名逐字不变。
- **落点**：W0 `ui.ts`（`zenMode`）；L1 `AppShell.tsx` 响应；L4 `useZenMode.ts` [NEW]、`LiveMarkdownEditor.tsx`（段落聚焦类）。

#### #29 温润内联芯片与延迟预览 · Warm reference chips

- **对标**：Craft.do、Obsidian 悬停预览。
- **现状**：`AssetRefChip` 是 `--signal` 描边 + `--signal-bg` 底 + `--signal` 字（浅色主题下即默认蓝胶囊），14px 缩略图；Quick Look 悬停 0ms 弹出、仅鼠标可用。
- **设计**：芯片 `--bg-well` 底、1px `--line`、`--ink` 字、16×16 圆角 3px 缩略图；悬停 200ms 或键盘聚焦后弹出预览卡（看大图、读摘要、播音频、查标签），`Esc`/失焦关闭；与 wikilink 共用 `useHoverPreview`。
- **状态/持久化**：无。
- **Token**：`--bg-well`、`--line`、`--ink`、`--radius-chip`。
- **无障碍与手机**：芯片可聚焦（`tabIndex=0`），预览卡 `role="dialog"`；手机长按打开预览。
- **验收**：`weft-asset-chip-*`、`weft-asset-card-*`、`weft-wikilink-*`、`weft-wikilink-preview` 保留。
- **落点**：L4 · `AssetRefChip.tsx`（242 → ≤ 220）、`WeftMarkdownInline.tsx`（334 → ≤ 260）、`WikilinkChip.tsx` [NEW]、`useHoverPreview.ts` [NEW]。

#### #30 书签块与 Callout 2.0 · Bookmark block & Callout 2.0

- **对标**：Notion 书签、Craft 卡片。
- **现状**：无书签块；`:::note|tip|warn` 不可折叠；`> [!kind]` 用原生 `<details>`，只有箭头旋转、无高度动画；两套 callout 样式各自实现。
- **设计**：`/bookmark` 打开资产选择器（仅网页剪藏），插入独立的 `@[标题](weft://asset/<id>)` 行，渲染为双栏书签卡（左：域色光带 + 标题 + 摘要 + URL；右：首图）；粘贴的裸 URL 提示“先把它剪藏为网页资产”（M18 不新增链接解析接口）。两种 callout 共用 `CalloutShell`：`--{kind}-bg` 柔和底晕 + 彩色标签行 + 可折叠时 `grid-template-rows: 0fr → 1fr` 高度动画（260ms）。
- **状态/持久化**：无。
- **Token**：`--signal-bg`、`--ok-bg`、`--star-bg`、`--danger-bg`、`--dur-drawer`。
- **无障碍与手机**：折叠头 `button` + `aria-expanded`；reduced motion 无高度动画。
- **验收**：`weft-callout-*`、`weft-alert-*`、`weft-md-details` 保留；`slash-option-*` 新增 `slash-option-bookmark`。
- **落点**：L4 · `WeftMarkdownBlocks.tsx`（358 → ≤ 280）、`CalloutShell.tsx` [NEW]、`BookmarkBlock.tsx` [NEW]、`MarkdownSlashMenu.tsx`（382 → ≤ 260）、`slashCatalog.ts` [NEW]。

#### #31 文档底角状态微条 · Document status micro-bar

- **对标**：Bear、Ulysses。
- **现状**：字数/阅读时长只在 Preview/Split 的元信息条，Live 模式没有。
- **设计**：Live 模式编辑区右下角 11px 等宽数字：`1,204 字 · 约 4 分钟 · 2 条回链 · 已保存`；点击“回链”展开 `md-backlinks-bar`，点击“字数”展开大纲；Agent 胶囊可见时自动上移 56px。
- **状态/持久化**：无。
- **Token**：`--text-meta`、`--ink-3`、`tabular-nums`。
- **无障碍与手机**：每段是按钮；手机隐藏阅读时长。
- **验收**：新增 `md-status-bar`；`md-backlinks-*` 保留。
- **落点**：L4 · `DocumentStatusBar.tsx` [NEW]。

#### #32 修订抽屉「渲染 / 逐行 Diff」· Visual revision diff

- **对标**：GitHub、Notion 页面历史。
- **现状**：`ProjectRevisionsDrawer.tsx`（394 行）只有“+a −r 行”的多重集合摘要，没有逐行视图；恢复**无确认**。
- **设计**：

```
╭ 修订历史 440px ────────────────────────────────╮
│ 今天 14:20 · 自动保存 · 1,204 字               │
│ [ 渲染 | ⟨差异⟩ ]                              │
│   12   ## 版式原则                              │
│ − 13   网格使用 12 栏。                         │  --danger-bg 底 + 删除线
│ + 13   网格使用 8 栏，留白更大。                 │  --ok-bg 底
│   14                                           │
│ [ 恢复此版本 ]                                  │
│   ╭ 确认恢复？将新增 3 行、删除 1 行；当前草稿会先存为一个修订。 [取消] [恢复] ╮ │
╰────────────────────────────────────────────────╯
```

  逐行 LCS（Myers）在客户端计算，单侧 2,000 行以内；超出时回落摘要并提示。
- **状态/持久化**：无。
- **Token**：`--ok-bg`、`--danger-bg`、`--font-mono`。
- **无障碍与手机**：增删行带“新增”“删除”屏幕阅读器前缀（不只靠颜色）；手机抽屉全宽。
- **验收**：`revisions-drawer`、`revision-item-*`、`revision-diff-*`、`revision-preview-*`、`revision-restore-*`、`revisions-close`、`revisions-empty` 保留；恢复需二次确认。
- **落点**：L4 · `ProjectRevisionsDrawer.tsx`（394 → ≤ 260）、`useProjectDocUndo.ts` [NEW]、`revisionDiff.ts` [NEW]、`RevisionCard.tsx` [NEW]、`RevisionDiffView.tsx` [NEW]。

### E. 画布、话题、标签、洞察与搜索（#33–#38 · Wave 2 泳道 5）

#### #33 动态点阵、磁吸参考线与缩放岛 · Density grid, smart guides & zoom island

- **对标**：FigJam、Heptabase、Apple 地图。
- **现状**：点阵间距 `max(12, 24·zoom)` 与 16px 吸附网格**不对齐**；无对齐参考线；缩放按钮在底部工具条，小地图在左下；无 `pointercancel`/指针捕获（拖出窗口会卡住拖拽状态）。
- **设计**：点阵落在 16px 吸附格上：屏幕间距 = 16 × zoom × m，m 取 1/2/4 中使屏幕间距 ≥ 12px 的最小值；每 4 格一个 1.5px 主点。拖拽时与视口内其它节点的左/中/右、上/中/下边在 6px（屏幕像素）内对齐即显示 1px `--signal` 参考线并吸附。缩放 −/百分比/+、适配、小地图并入右下角玻璃缩放岛。

```
                                             ╭ 小地图 152×98 ╮
                                             ╰───────────────╯
            ╭ ＋任务 ＋便签 ＋框 ＋资产 │ 吸附 整理 搜索 │ ↶ ↷ │ 导出 ╮   ╭ − 100% + │ ⤢ │ ▣ ╮
            ╰───────────────────────────────────────────────────────╯   ╰──────────────────╯
```

- **状态/持久化**：无。
- **Token**：`--line-strong`（点阵）、`--signal`（参考线）、`--bg-glass-strong`。
- **无障碍与手机**：缩放岛按钮 ≥ 44px（手机）；拖拽使用指针捕获并处理 `pointercancel`。
- **验收**：`canvas-toolbar`、`canvas-minimap`、`canvas-zoom-in|out|pct`、`canvas-fit-btn` 保留（位置移入缩放岛）；对齐测试见规格。
- **落点**：L5 · `SpatialCanvas.tsx`（393 → ≤ 300）、`canvasGridStyle.ts` [NEW]、`smartGuides.ts` [NEW]、`CanvasSmartGuides.tsx` [NEW]、`CanvasZoomIsland.tsx` [NEW]、`CanvasToolbar.tsx`（341 → ≤ 240）、`useSpatialCanvasInteractions.ts`。

#### #34 画布节点家族 · Canvas node family

- **对标**：FigJam 便利贴、Milanote、Heptabase。
- **现状**：节点颜色循环 `'', 'blue', 'sage', 'amber', 'rose'` 映射到 `--signal/--ok/--star/--danger`——在 sage/sand 主题里“蓝色”便签变成绿色或棕色；框（frame）不包含子节点；无音频节点；无 `Delete` 键。
- **设计**：四种纸感便签色作为独立令牌（不再借用语义色），旧值兼容映射：`blue→mist`、`amber→cream`、`rose→clay`、`sage→sage`（只在渲染时映射，不改数据）。连线不再“悬停变红、单击即删”：单击选中连线，`Delete` 删除并进入撤销栈，Toast 提供“撤销”。

| 便签 | light | sage | sand | dark | midnight |
|---|---|---|---|---|---|
| `--note-cream` | `#f6edd6` | `#f4eed9` | `#f7ecd3` | `#3a3426` | `#3a3627` |
| `--note-sage` | `#e2ebdc` | `#dde9dc` | `#e1e8d6` | `#283328` | `#253429` |
| `--note-mist` | `#dfe7ef` | `#dde6ec` | `#dde4ea` | `#26303b` | `#243246` |
| `--note-clay` | `#f1ddd3` | `#efded5` | `#f1dccf` | `#3b2b27` | `#3a2a30` |

  实算：`--ink` 在全部 20 个组合上 ≥ 10.03:1，`--ink-2` ≥ 5.19:1。框：拖动时带走中心点位于框内的节点（一次撤销恢复全部位置）；音频资产节点显示 48 点波形 + 播放钮（交给全局播放器）；`Delete`/`Backspace` 删除选中（输入时不触发）并可撤销。
- **状态/持久化**：节点 `color` 字段沿用现有字符串，写入新值 `cream|sage|mist|clay`。
- **Token**：`--note-*`（泳道 5 样式文件内定义）、`--line`。
- **无障碍与手机**：颜色选择器每个色块带名称；删除后 Toast 带“撤销”。
- **验收**：`canvas-node-*`（含 frame）、`canvas-note-textarea-*`、`canvas-node-run-agent-*`、`canvas-context-menu` 保留；节点位置样式断言（`left/top`）不变。
- **落点**：L5 · `CanvasNodeCard.tsx`（302 → ≤ 260）、`CanvasConnectPorts.tsx` [NEW]、`CanvasNodeBody.tsx`、`CanvasEdgesLayer.tsx`、`canvasHelpers.ts`、`spacesCraft.css` [NEW]。

#### #35 话题情绪板拼贴封面 · Moodboard topic cards

- **对标**：Cosmos.so、Milanote。
- **现状**：话题卡只有可选的 `h-28` 封面条；资产缩略图只出现在模块卡；话题卡看不到研究监控状态（`TopicDTO` 无此字段，但 `ResearchWatchDTO` 有 `target_kind`/`target_id`/`last_status`）。
- **设计**：卡片顶部 2×2 无缝拼贴（取各模块 `asset_ids` 的前 4 个缩略图，不足时用封面或纸色块补位，2px `--bg-surface` 缝）；左下角状态点：存在 `target_kind=topic` 且 `last_status=running` 的监控时 `--ok` 呼吸点（2.4s），`failed` 时 `--danger` 实心点。
- **状态/持久化**：额外一次 `listResearchWatches` 查询（现有接口）。
- **Token**：`--radius-card`、`--ok`、`--danger`。
- **无障碍与手机**：状态点 `aria-label`“研究监控运行中”；reduced motion 静止。
- **验收**：`topic-card-*`、`topic-open-btn-*`、`topics-page`、`topic-context-menu` 保留；`topics-page-body` 仍含 `pb-24`。
- **落点**：L5 · `TopicBentoCard.tsx`（203 → ≤ 230）、`TopicMoodboardCover.tsx` [NEW]、`TopicsPage.tsx`（332 → ≤ 290）、`useTopicsPageData.ts` [NEW]。

#### #36 标签热度云与纸感色板 · Tag cloud & paper palette

- **对标**：Bear、Eagle。
- **现状**：画廊/表格两种视图；标签组颜色来自硬编码 `GROUP_DOTS`（含 `#2563eb`）；`TagItemDTO.color` 与 `updateTagMeta({color})` 存在但没有任何卡片读取；拖拽合并无确认。
- **设计**：`/tags` 顶部可折叠标签云：按使用次数五分位映射到 12/13/14/16/20px；12 色纸感色板（直接引用 Wave 0 的 `design/swatches.ts`，五主题 15 个表面上均 ≥ 3:1，见设计系统 §2.7）写入现有 `color` 字段；拖拽时目标卡出现 2px `--signal` 外环；松手弹出确认，合并后保留撤销横幅。
- **状态/持久化**：标签颜色写服务端现有字段；云折叠状态会话内。
- **Token**：`--signal`、`--text-*` 阶梯。
- **无障碍与手机**：标签云是链接列表（读屏读出“#瑞士，48 项”）；手机云最多 24 个标签。
- **验收**：`tags-page`、`tags-gallery-grid`、`tags-view-table`、`tags-tab-orphans` 保留；`tags-page-body` 含 `pb-24`。
- **落点**：L5 · `TagsPage.tsx`（382 → ≤ 290）、`useTagActions.ts` [NEW]、`TagCloud.tsx` [NEW]、`TagPalettePicker.tsx` [NEW]、`TagsToolbar.tsx`（`GROUP_DOTS` 改为引用共享身份色）。

#### #37 洞察 Bento 与 30 天活跃热力图 · Insights Bento & activity heatmap

- **对标**：Apple 健身、Linear Insights、GitHub 贡献图。
- **现状**：KPI 卡字符串重复约 10 次；唯一的日序列是 `distribution.daily_velocity`（**30 天**）；没有时间热力图。
- **设计**：4 张等宽 KPI 卡，各带 7 日迷你折线（取 `daily_velocity` 末 7 天）；30 天热力图为 5×7 日历格（周一起），5 级强度 = `color-mix(--chart-1 {0,18,36,58,82}%, --bg-canvas)`，今天格 1px `--ink` 外环；媒体分布改为单色系堆叠条。
- **状态/持久化**：无；365 天范围列入 M19（需要后端新增字段，M18 不伪造数据）。
- **Token**：`--chart-1..5`、`--bg-canvas`、`--line-control`。
- **无障碍与手机**：每格 `aria-label`“12 月 3 日，新增 5 项”；色阶旁附文字图例；手机热力图横向滚动。
- **验收**：新增 `insights-activity-heatmap`（30 个带日期的格）；`insights-page`、`insights-source-mix-*`、`studio-pulse-section`、`pulse-card-*`、`insights-velocity-*`、`velocity-mode-*` 保留。
- **落点**：L5 · `InsightsPage.tsx`（386 → ≤ 290）、`InsightsKpiRow.tsx` [NEW]、`ActivityHeatmap.tsx` [NEW]、`insightsFormat.ts` [NEW]。

#### #38 双栏 Spotlight 搜索 · Dual-pane search

- **对标**：Raycast、Alfred、Linear 搜索。
- **现状**：`/search` 单列 `max-w-4xl` 卡片列表，无分组、无方向键、无预览；每次按键都写入最近搜索（部分前缀也会进入“最近”）。
- **设计**：

```
╭ /search ─────────────────────────────────────────────────────────────────╮
│ ⌕ 瑞士                                    ⚲ 过滤    [全部|资产|任务|话题…] │
├──────────────────────────────────┬───────────────────────────────────────┤
│ 资产 · 3                          │  ╭─────────────────────────────────╮  │
│ ▸ ▦ 瑞士海报（「瑞士」高亮）       │  │          大图 / 波形 / 代码       │  │
│   ♫ 瑞士夜行                      │  ╰─────────────────────────────────╯  │
│ 任务 · 1                          │  瑞士海报 · 图片 · 2,400×3,000        │
│   ☐ 校对瑞士版式                  │  #瑞士 #海报 · 3 天前                  │
│ 摘要 · 1                          │  [ ↵ 打开 ]                           │
╰──────────────────────────────────┴───────────────────────────────────────╯
```

  `↑↓` 移动、`↵` 打开、`⌘↵` 新窗口语义（播放/Quick Look）；只有提交（`↵` 或点击结果）才写入 `weft-recent-searches`。
- **状态/持久化**：沿用 `weft-recent-searches`。
- **Token**：`--signal-bg`（激活行）、`--bg-surface`。
- **无障碍与手机**：结果列表 `role="listbox"`；`< 1024px` 隐藏预览栏。
- **验收**：`search-page`、`search-scope-*`、`search-result-card-*`、`search-recent-pill-*`、`search-save-smart-folder`、`search-filter-*` 保留；新增 `search-preview-pane`。
- **落点**：L5 · `SearchPage.tsx`（341 → ≤ 260）、`useGlobalSearch.ts` [NEW]、`useSearchKeyboard.ts` [NEW]、`SearchResultGroups.tsx` [NEW]、`SearchPreviewPane.tsx` [NEW]。

### F. AI Agent 与空态（#39–#42 · Wave 2 泳道 6）

#### #39 编辑排版对话与步骤时间线 · Editorial thread & step timeline

- **对标**：Claude.ai、ChatGPT、Cursor。
- **现状**：助手气泡是带描边卡片（`rounded-[12px] border`）；用户气泡缩进 `ml-6` 也带描边；工具调用是带描边的 `<details>`；取消与错误是无样式的 `<p>`。
- **设计**：

```
                                     ╭──────────────────────────────╮
                                     │ 帮我把这三张海报整理成情绪板    │  用户：右对齐，--bg-well，无描边
                                     ╰──────────────────────────────╯
 Weft · 本地模型 · 2.4 s                                               元信息：11px --ink-3
 ● 读取 3 个资产 ✓                                                     步骤时间线：进行中脉冲点、完成对勾
 ● 生成布局 ✓
 我把三张海报按色温排列成横向情绪板：左侧暖纸、中间……                  正文：无边框编辑排版（.weft-prose）
 [ 存到画布 ]  [ 复制 ]                                                动作：悬停出现
```

- **状态/持久化**：无。
- **Token**：`--bg-well`、`--ok`、`--danger-bg`（错误条）。
- **无障碍与手机**：时间线是有序列表；流式区域 `aria-live="polite"`；错误使用共享 `role="alert"` 样式。
- **验收**：`agent-streaming-bubble`、`thread-copy-*`、`thread-save-canvas-*`、`drawer-thread-input` 保留。
- **落点**：L6 · `AgentThreadBubble.tsx`、`AgentThreadView.tsx`、`AgentStreamTimeline.tsx`（30 → ≤ 120，改名导出 `AgentStepTimeline`）。

#### #40 Agent 胶囊 2.0 · Agent capsule 2.0

- **对标**：Cursor、Raycast AI、Notion AI。
- **现状**：已有选中资产的 `floating-context-pill` 与技能芯片；`buildContextualIntents`、`FloatingCollapsedIsland` 已写好但**没有任何地方引用**。
- **设计**：静止 `opacity-65` 不变；聚焦后在胶囊内挂 1 枚可关闭的路由上下文芯片（选中资产 / 当前项目 / 正在播放的曲目）+ 最多 2 枚快捷动作（来自 `buildContextualIntents`），点击只预填不发送。
- **状态/持久化**：无。
- **Token**：`.weft-dynamic-pill`、`--bg-surface`（engaged）。
- **无障碍与手机**：芯片关闭按钮可访问名“移除上下文：夜色渐深”；手机不显示 Agent 胶囊（沿用）。
- **验收**：`floating-agent-bar`（`opacity-65` / `opacity-100` + `bg-[var(--bg-surface)]`）、`floating-agent-input`、`floating-selected-skill`、`floating-context-pill` 保留。
- **落点**：L6 · `FloatingAgentBar.tsx`（362 → ≤ 290）、`useFloatingDraft.ts` [NEW]、`FloatingContextChip.tsx` [NEW]。

#### #41 Before → After 差异卡与逐项勾选 · Before/After suggestion cards

- **对标**：Cursor diff、Notion AI。
- **现状**：两行 `- / +` 等宽差异，在 `AgentThreadBubble.tsx:121-160` 与 `AiDockPanel.tsx:302-342` 各实现一次；只有整体“批准并应用”。
- **设计**：`ProposalDiffCard`：标题行（字段名 + 复选框），Before/After 两栏（宽屏）或上下（窄屏），词级高亮（删除 `--danger-bg` + 删除线，新增 `--ok-bg`）；底部“应用所选（2/3）”只应用勾选项，并登记**一条**批量撤销。
- **状态/持久化**：勾选为组件状态。
- **Token**：`--ok-bg`、`--danger-bg`、`--radius-card`。
- **无障碍与手机**：差异带“删除/新增”读屏前缀；复选框 44px（手机）。
- **验收**：应用 2/3 后恰好 2 处变化，一次 `⌘Z` 全部还原。
- **落点**：L6 · `ProposalDiffCard.tsx` [NEW]、`wordDiff.ts` [NEW]、`AiDockPanel.tsx`（356 → ≤ 290）、`AiDockJobsTab.tsx` [NEW]。

#### #42 全站统一空态 · Unified EmptyState sweep

- **对标**：Linear、Things 3。
- **现状**：`border-dashed` 共 25 处 / 21 个文件；其中拖放目标 3 个（`LibraryDropOverlay`、`TagGalleryCard` 合并覆盖层、`QuickCaptureModal` 文件区）合法保留。
- **设计**：Wave 1 各泳道在自有文件内换用 `EmptyState`（泳道 3：`MusicPage`、`MusicPlaylistModal`、`MusicStates`、`MusicTrackList`；泳道 4：`LiveMarkdownEditor`、`MarkdownBacklinksBar`、`MarkdownMentionList`、`MarkdownSlashMenu`、`BuildProjectSwitcher`、`MarkdownFormatBar`、`ProjectAssetStrip`、`ProjectRevisionsDrawer`）；Wave 2 泳道 5 处理 `SearchPage`、`ResearchWatchPanel`、`TopicModuleCard`、`CanvasNodeCard`（框改为实线淡底）；泳道 6 清扫剩余的 `TrashRestoreTab`、`RemoteAcpPanel` 并加回归守卫。
- **状态/持久化**：无。
- **Token**：见设计系统 §5.5。
- **无障碍与手机**：空态标题是区域内第一个标题级文本。
- **验收**：非测试 `.tsx` 中 `border-dashed` 只出现在拖放目标；`markdown-slash-empty`、`md-backlinks-empty`、`revisions-empty`、`synced-lyrics-empty`、`music-not-found` 等空态 ID 保留。
- **落点**：W0 `EmptyState.tsx`；各泳道自有文件；L6 收尾。

### G. 手机 PWA（#43–#46）

#### #43 悬浮毛玻璃胶囊导航岛 · Floating glass tab bar（泳道 1）

- **对标**：iOS 26 标签栏、Sosu、Things 3。
- **现状**：`MobileBottomNav` 贴边白条（`fixed inset-x-0 bottom-0 border-t`），`--mobile-nav-h: 3.5rem`；首页/音乐/创建/我的四个位置。
- **设计**：见设计系统 §5.9：左右内缩 16px、离安全区 8px、高 56px 的 `DynamicPill` 胶囊；激活项底片滑动；`--mobile-nav-h` 改为 `4rem`；软键盘弹出时隐藏。
- **状态/持久化**：无。
- **Token**：`.weft-dynamic-pill`、`--mobile-nav-h`。
- **无障碍与手机**：`aria-current="page"`；每项 ≥ 44×44px。
- **验收**：`mobile-bottom-nav` 类名仍含 `md:hidden` 与 `safe-area-inset-bottom`；`mobile-create` 保留；外壳类名仍含 `h-dvh`、`pb-[calc(var(--mobile-nav-h)+env(safe-area-inset-bottom))]`、`pt-[env(safe-area-inset-top)]`。
- **落点**：L1 · `app/MobileBottomNav.tsx`（91 → ≤ 140）。

#### #44 物理阻尼下拉手势 Sheet · Physical swipe sheets（泳道 1 + 泳道 3）

- **对标**：iOS Sheet、Apple Music。
- **现状**：`MobileBottomSheet` 已有抓手与 96px 拖拽关闭，但回弹无过渡、无退出动画；`NowPlayingSheet` 无抓手、无手势。
- **设计**：两者共用 Wave 0 的 `useSwipeDismiss`（设计系统 §4.7）。
- **状态/持久化**：无。
- **Token**：`--ease-sheet`、`--dur-sheet`。
- **无障碍与手机**：`Esc`、关闭按钮仍可用；reduced motion 下无位移。
- **验收**：`sheet-grabber`、`track-actions-sheet`、`now-playing-sheet` 保留；关闭时 `document.body.style.overflow` 恢复为空串。
- **落点**：W0 `useSwipeDismiss.ts`；L1 `components/ui/MobileBottomSheet.tsx`（128 → ≤ 120）；L3 `NowPlayingSheet.tsx`。

#### #45 手机资产详情全屏卡片流 · Mobile asset sheet（泳道 2）

- **对标**：Apple 照片、MyMind iOS。
- **现状**：手机上右侧检视栏只在 AI 页签时以覆盖层出现，**资产详情在手机上实际不可达**；检视组件无任何响应式类。
- **设计**：

```
╭ 390 × 844 ───────────────╮
│ ▬（抓手）                 │
│ ╭──────────────────────╮ │  媒体置顶，宽 100%，最大高 50dvh
│ │       图片 / 封面      │ │
│ ╰──────────────────────╯ │
│ 暖纸海报.png              │  18px / 600
│ ● ● ● ● ●  → 横滑色卡     │  点击复制
│ #海报  #暖纸  ＋ 添加      │  44px 标签芯片
│ ★★★★☆   阶段：实现中 ▾    │
│ [ ▶ 在迷你播放器中播放 ]   │  仅音频
╰──────────────────────────╯
```

- **状态/持久化**：复用选中状态；不新增键。
- **Token**：`--radius-sheet`、`--bg-surface`。
- **无障碍与手机**：Sheet 打开时焦点进入、关闭回到卡片。
- **验收**：新增 `mobile-asset-sheet`；标签芯片高度 ≥ 44px；桌面不渲染。
- **落点**：L2 · `MobileAssetSheet.tsx` [NEW]（由 `LibraryPage.tsx` 挂载）。

#### #46 高精 PWA PNG 图标 · PNG web app icons（泳道 1）

- **对标**：原生级 iOS/Android PWA。
- **现状**：`manifest.webmanifest` 只有一个 SVG data URI 图标；`index.html` 无 `apple-touch-icon`。
- **设计**：由 Weft 印记（圆角方块 + 井字线）确定性生成：`icon-192.png`、`icon-512.png`（透明底圆角）、`icon-512-maskable.png`（满底 `#161513`，印记缩放到 80% 安全区）、`apple-touch-icon.png`（180×180 满底，无透明）；放在 `studio/public/icons/`；生成方式为不入库的标准库光栅化脚本（4× 超采样），产物 SHA-256 记入交付证据。
- **状态/持久化**：无。
- **验收**：manifest `icons` 列出 192/512/512-maskable/SVG；`index.html` 有 `<link rel="apple-touch-icon">`；仍无 Service Worker。
- **落点**：L1 · `studio/public/icons/*.png` [NEW]、`studio/public/manifest.webmanifest`、`studio/index.html`。

### H. 原子组件、主题与门禁（#47–#50）

#### #47 五主题与实时预览卡 · Five themes with live previews（泳道 1）

- **现状**：`ThemeSwitcher` 四个 14px 斜分色点，主题色值硬编码在组件常量里。
- **设计**：

```
╭ 外观主题 ──────────────────────────────────────╮
│ ╭──────╮ ╭──────╮ ╭──────╮ ╭──────╮ ╭──────╮   │  每张 56×40px 迷你预览：
│ │▤ ▬▬ ●│ │▤ ▬▬ ●│ │▤ ▬▬ ●│ │▤ ▬▬ ●│ │▤ ▬▬ ●│   │  canvas 底 + surface 卡 + 两条墨线 + signal 点
│ ╰──────╯ ╰──────╯ ╰──────╯ ╰──────╯ ╰──────╯   │
│ 瑞士暖纸  黑曜暗房  鼠尾草纸  暖砂档案  午夜石青 ✓ │
╰────────────────────────────────────────────────╯
```

  预览卡用 `[data-theme="x"]` 局部作用域直接读取真实令牌（不再硬编码色值）。
- **无障碍与手机**：`menuitemradio` + `aria-checked`；方向键移动、`↵` 应用后焦点回到触发器。
- **验收**：`theme-switcher-btn`、`theme-switcher-popover`、`theme-option-light|dark|sage|sand` 保留，新增 `theme-option-midnight`。
- **落点**：L1 · `app/ThemeSwitcher.tsx`（120 → ≤ 170）、`app/ThemePreviewCard.tsx` [NEW]。

#### #48 原子组件焕新 · Atomic primitives rollout（泳道 1 主责，各泳道按租约采用）

- **现状**：195 处原生 `title=`、14 个文件纯文字加载态、45 处转圈；`Button` 无 44px 尺寸；`Modal` 无焦点陷阱、无 `aria-labelledby`。
- **设计**：Wave 0 交付 `Skeleton`、`Tooltip`、`EmptyState`、`DynamicPill`；泳道 1 交付 `SegmentedPill` 滑块、`Button` touch 尺寸、`Modal` 焦点管理（`useFocusTrap.ts` [NEW]）；其余泳道只在自己的文件里替换。
- **验收**：Wave 1 结束时 shell、画廊、音乐、Build 四个面无整块“加载中…”文字。
- **落点**：L1 · `components/ui/Button.tsx`（54 → ≤ 80）、`Modal.tsx`（64 → ≤ 120）、`useFocusTrap.ts` [NEW]。

#### #49 分区立体键帽快捷键面板 · Visual keyboard overlay（Wave 2 泳道 6）

- **现状**：`ShortcutsModal` 一列 11 行，不含 ⌥N、`⌘.`、`⇧⌘Z`、缩放、灯箱键等已绑定快捷键。
- **设计**：单一数据源 `shortcutCatalog.ts`，按 全局 / 资产库 / 音乐 / 文档 / 画布 分区，键帽 `.weft-kbd`（`--bg-surface` 底、1px `--line-strong`、底部 2px 阴影 `0 2px 0 var(--line-strong)`），顶部搜索框实时过滤。

| 分区 | 快捷键 |
|---|---|
| 全局 | `⌘K`/`⌘P` 命令面板 · `/` 查询框 · `⌘N` 采集 · `⌥N` 快速创建 · `⌥⇧T/P/U/B` 直接创建 · `⌘B` 左栏 · `⌘.` 右栏 · `I` 检视栏 · `⌘J` Agent · `⌘Z`/`⇧⌘Z` 撤销/重做 · `?` 本面板 |
| 资产库 | 方向键移动 · `Space` Quick Look · `0–5` 评分 · `⌘+`/`⌘−` 与 `⌘`/`Ctrl`+滚轮 缩放 |
| 灯箱 | `←/→` 切换 · `i` 信息栏 · `0–5` 评分 · `⌘0` 重置缩放 · `Esc` 关闭 |
| 文档 | `⌘S` 保存 · `⌘↵` 完成块 · `/` 插入块 · `@` 引用 · `⇧⌘F` 禅模式 |
| 画布 | `⌘F` 搜索节点 · `Space`+拖拽 平移 · `Shift`+拖拽 框选 · 双击 便签 · `Delete` 删除 |

- **验收**：目录中每一项都有对应绑定的单测（防止“列了但没绑”）。
- **落点**：L6 · `components/ui/ShortcutsModal.tsx`（45 → ≤ 170）、`components/ui/shortcutCatalog.ts` [NEW]。

#### #50 视觉工艺与无障碍回归门禁 · Visual craft regression contract（Wave 2 泳道 6）

- **设计**：`studio/src/design/m18VisualCraft.test.ts` [NEW]（与 Wave 0 的 `themeContrast.test.ts` 共用解析器）断言：五主题 WCAG 门槛；非测试 `.ts/.tsx` 无 `#2563eb` 系字面量；`border-dashed` 只在拖放目标；无 `.weft-paper` 嵌套；`Tooltip` 之外的新图标按钮都有可访问名；手机外壳热区 ≥ 44px（组件级断言）。`scripts/release-verify.sh` 第 1 段结构守卫追加同等 grep 检查。
- **验收**：故意把 `midnight` 的 `--ink-3` 调暗或加一个虚线空框，`npm test` 或 `release-verify` 必须失败并指出主题/文件。
- **落点**：L6 · `studio/src/design/m18VisualCraft.test.ts` [NEW]、`scripts/release-verify.sh`。

---

## 2. 状态与存储契约（汇总）

| 键 / 状态 | 类型 | 默认 | 所有者 | 说明 |
|---|---|---|---|---|
| `weft-studio-theme` | string | `light` | W0 | 新增合法值 `midnight` |
| `weft-right-drawer-mode` | `pinned\|collapsed` | 无存储值时 `collapsed` | W0 | 已存值原样尊重 |
| `weft-left-rail-sections:v1` | JSON | `{v:1, open:{workspace:true, smart:true, folders:true, creator:true, types:false}}` | L1 | 多于 6 项的分组首次折叠 |
| `weft-color-ribbon:v1` | JSON | `{v:1, open:false}` | L2 | |
| `weft-color-format:v1` | JSON | `{v:1, format:"hex"}` | L2 | `hex\|rgb\|oklch` |
| `weft-music-visualizer:v1` | JSON | `{v:1, mode:"bars"}` | L3 | `bars\|scope` |
| `weft-mini-lyrics:v1` | JSON | `{v:1, enabled:false}` | L3 | |
| `weft-doc-typography:v1` | JSON | `{v:1, family:"sans", size:"comfortable", measure:820}` | L4 | |
| `weft-zen-focus:v1` | JSON | `{v:1, paragraphFocus:false}` | L4 | |
| frontmatter `icon` / `cover_y` | Markdown | 无 | L4 | 徽章栏隐藏；随文档同步 |
| `useUIStore.zenMode` | boolean | `false` | W0 | 会话状态 |
| `useUIStore.topBarSlotMounted` | boolean | `false` | W0 | `TopBarSlot` 判断是否内联 |
| 睡眠定时 | 会话状态 | 无 | L3 | 永不持久化 |

通用规则：键名 `weft-` 前缀 + `:v1` 后缀；JSON 含 `v`；解析失败或版本未知时回落默认并在下次修改时重写；绝不保存资产内容、令牌或凭据。

---

## 3. 文件体量预算与零重叠泳道

### 3.1 规则

1. 非测试 `.tsx` 硬上限 400 行（`release-verify` 守卫）；M18 触及或新建的文件目标 ≤ 360 行，已 ≥ 360 行的文件**先拆分、后加功能**。
2. 一个文件只属于一个泳道（租约）；Wave 0 合流后，共享文件（`index.css`、`ui.ts`、`zh-CN.ts`、`en.ts`、`components/ui/*` 种子）只读，需要改动走合流窗口。
3. 泳道私有样式放在自有目录的一个 CSS 文件（`components` 层），由泳道入口组件导入。
4. 泳道私有文案放在自有文案模块：`i18n/m18ShellCopy.ts`（L1）、`m18GalleryCopy.ts`（L2）、`m18MusicCopy.ts`（L3）、`m18DocsCopy.ts`（L4）、`m18SpacesCopy.ts`（L5）、`m18AgentCopy.ts`（L6），各带 zh/en 对齐测试。

### 3.2 现有文件预算（行数为 `f0cf708` 实测）

| 泳道 | 文件 | 现状 | 目标 | 拆分 |
|---|---|---:|---:|---|
| L1 | `app/TopQueryBar.tsx` | 376 | ≤ 220 | `TopSearchCapsule`、`ShellGlobalActions` |
| L1 | `app/TopLibraryControls.tsx` | 257 | ≤ 170 | `TopDisplayPopover` |
| L1 | `app/LeftRail.tsx` | 348 | ≤ 240 | `PinnedSpacesGrid`、`LeftRailGroups`、`useLeftRailSections` |
| L1 | `app/RightDrawerHost.tsx` | 332 | ≤ 280 | `EdgePeekHandle`、`VaultOverviewPanel` |
| L1 | `app/LeftDrawerHost.tsx` | 177 | ≤ 150 | `EdgePeekHandle` |
| L1 | `app/CommandPalette.tsx` | 324 | ≤ 240 | `commandPaletteItems`、`CommandPalettePreview` |
| L1 | `app/AppShell.tsx` | 265 | ≤ 250 | `AuthUnlockModal` |
| L1 | `app/MobileBottomNav.tsx` · `ThemeSwitcher.tsx` | 91 · 120 | ≤ 140 · ≤ 170 | `ThemePreviewCard` |
| L1 | `components/ui/SegmentedPill.tsx` · `Toast.tsx` · `Modal.tsx` · `Button.tsx` · `MobileBottomSheet.tsx` | 74 · 65 · 64 · 54 · 128 | ≤ 150 · 180 · 120 · 80 · 120 | `useToastDeck`、`useFocusTrap` |
| L2 | `features/vault/LibraryPage.tsx` | 368 | ≤ 290 | `useLibraryAssetList`、`LibraryBodyState` |
| L2 | `features/vault/VirtualAssetGrid.tsx` | 372 | ≤ 290 | `gridMetrics.ts`、`AssetListView` |
| L2 | `features/vault/AssetInspector.tsx` | 396 | ≤ 290 | `useAssetInspectorDraft`、`InspectorNotesSection` |
| L2 | `features/vault/AssetLightbox.tsx` | 371 | ≤ 260 | `useLightboxShortcuts`、`LightboxChrome`、`LightboxFilmstrip`、`LightboxAmbient` |
| L2 | `features/vault/LibraryBatchDock.tsx` | 311 | ≤ 270 | `useSendAssetsToCanvas` |
| L2 | `features/vault/AssetCardDocPreviews.tsx` | 232 | ≤ 90 | `AssetCardNote`、`AssetCardCode`、`AssetCardBookmark` |
| L2 | `AssetCardPreview.tsx` · `AssetCardHoverBar.tsx` · `AudioCardPreview.tsx` · `AssetTile.tsx` · `AssetInspectorHeader.tsx` · `media/ImageStage.tsx` | 262 · 225 · 203 · 123 · 176 · 241 | ≤ 220 · 260 · 230 · 160 · 220 · 260 | `AssetMediaCaption`、`DragStackGhost`、`ColorSwatchCopy` |
| L3 | `features/music/MusicPage.tsx` | 307 | ≤ 220 | `useMusicPageState`、`MusicLibraryHeader`、`MusicListenNow` |
| L3 | `features/music/MusicTrackList.tsx` | 227 | ≤ 140 | `MusicTrackRow`、`TrackActionsSheet` |
| L3 | `FloatingMiniPlayer.tsx` · `NowPlayingSheet.tsx` · `NowPlayingPlayerView.tsx` · `SyncedLyricsView.tsx` · `GlobalAudioEngine.tsx` | 146 · 146 · 190 · 107 · 167 | ≤ 200 · 190 · 220 · 180 · 180 | `MiniPlayerVolume`、`SleepTimerMenu`、`MiniLyricsPill`、`VinylDiscArtwork`、`FluidPaletteBackdrop`、`AudioSpectrumCanvas` |
| L3 | `state/audioPlayerStore.ts`（.ts） | 299 | ≤ 300 | 先拆 `features/music/lrc.ts` 再加定时器 |
| L4 | `features/build/ProjectEditor.tsx` | 398 | ≤ 280 | `useProjectDraft`、`useProjectActions`、`ProjectDocumentBody` |
| L4 | `features/build/ProjectRevisionsDrawer.tsx` | 394 | ≤ 260 | `useProjectDocUndo`、`revisionDiff.ts`、`RevisionCard`、`RevisionDiffView` |
| L4 | `components/markdown/LiveMarkdownEditor.tsx` | 385 | ≤ 320 | `useLiveEditSession` |
| L4 | `components/markdown/MarkdownSlashMenu.tsx` | 382 | ≤ 260 | `slashCatalog.ts` |
| L4 | `components/markdown/WeftMarkdownBlocks.tsx` | 358 | ≤ 280 | `CalloutShell`、`BookmarkBlock` |
| L4 | `components/markdown/WeftMarkdownInline.tsx` | 334 | ≤ 260 | `WikilinkChip`、`useHoverPreview` |
| L4 | `features/build/ProjectEditorHeader.tsx` | 323 | ≤ 240 | `BuildHeaderOverflowMenu`、`SaveStatusBadge` |
| L4 | `AssetRefChip.tsx` · `BuildPage.tsx` · `MarkdownBacklinksBar.tsx` | 242 · 169 · 166 | ≤ 220 · 190 · 180 | |
| L5 | `features/tasks/SpatialCanvas.tsx` | 393 | ≤ 300 | `canvasGridStyle.ts`、`CanvasWorldLayer`、`useCanvasNodeCreators` |
| L5 | `features/tasks/CanvasToolbar.tsx` | 341 | ≤ 240 | `CanvasZoomIsland`、`CanvasAddMenu` |
| L5 | `features/tasks/CanvasNodeCard.tsx` | 302 | ≤ 260 | `CanvasConnectPorts` |
| L5 | `features/insights/InsightsPage.tsx` | 386 | ≤ 290 | `InsightsKpiRow`、`ActivityHeatmap`、`insightsFormat.ts` |
| L5 | `features/tags/TagsPage.tsx` | 382 | ≤ 290 | `useTagActions`、`TagCloud`、`TagPalettePicker` |
| L5 | `features/search/SearchPage.tsx` | 341 | ≤ 260 | `useGlobalSearch`、`useSearchKeyboard`、`SearchResultGroups`、`SearchPreviewPane` |
| L5 | `features/topics/TopicsPage.tsx` · `TopicBentoCard.tsx` | 332 · 203 | ≤ 290 · 230 | `useTopicsPageData`、`TopicMoodboardCover` |
| L6 | `features/ai/FloatingAgentBar.tsx` | 362 | ≤ 290 | `useFloatingDraft`、`FloatingContextChip` |
| L6 | `features/ai/AiDockPanel.tsx` | 356 | ≤ 290 | `ProposalDiffCard`、`AiDockJobsTab` |
| L6 | `AgentThreadBubble.tsx` · `AgentThreadView.tsx` · `AgentStreamTimeline.tsx` · `components/ui/ShortcutsModal.tsx` | 163 · 270 · 30 · 45 | ≤ 180 · 290 · 120 · 170 | `shortcutCatalog.ts` |

所有 `[NEW]` 文件目标 ≤ 220 行；超过即再拆。

### 3.3 泳道租约（互斥）

| 泳道 | 独占目录 / 文件 | 只读依赖 |
|---|---|---|
| W0 | `studio/src/index.css`、`state/ui.ts`、`i18n/zh-CN.ts`、`i18n/en.ts`、`i18n/m18CraftCopy.ts`、`components/ui/{Skeleton,Tooltip,EmptyState,DynamicPill,TopBarSlot}.tsx`、`components/ui/{useDockStack,useSwipeDismiss}.ts`、`design/themeContrast.test.ts`、`design/swatches.ts`、`design/stageColors.ts`、`features/music/musicTint.test.ts` | — |
| L1 | `app/*`（除 `AppRoutes.tsx`、`router.ts`）、`components/ui/{SegmentedPill,Button,Modal,Toast,MobileBottomSheet,UndoHistoryPopover}.tsx`、新增的 `useToastDeck.ts`、`useFocusTrap.ts`、`studio/public/**`、`studio/index.html`、`i18n/m18ShellCopy.ts` | W0 全部 |
| L2 | `features/vault/**`、`i18n/m18GalleryCopy.ts` | W0、L1 的 `MobileBottomSheet` 公开接口（不改文件） |
| L3 | `features/music/**`（除 `musicTint.test.ts`）、`state/audioPlayerStore.ts`、`i18n/m18MusicCopy.ts` | W0 |
| L4 | `features/build/**`、`components/markdown/**`、`i18n/m18DocsCopy.ts` | W0 的 `TopBarSlot`、`zenMode` |
| L5 | `features/tasks/**`、`features/topics/**`、`features/tags/**`、`features/insights/**`、`features/search/**`（除 `SpotlightPreviewPopover.tsx` 归 L1）、`i18n/m18SpacesCopy.ts` | W0 |
| L6 | `features/ai/**`、`components/ui/{ShortcutsModal,TrashRestoreTab}.tsx`、`components/ui/shortcutCatalog.ts`、`design/m18VisualCraft.test.ts`、`scripts/release-verify.sh`、`i18n/m18AgentCopy.ts` | W0、Wave 1 全部 |

交叉点处理：`#28` 禅模式由 W0 种下 `zenMode`，L1 只在 `AppShell` 读取、L4 只负责触发；`#06` 由 W0 的 `useDockStack` 统一计算，L1/L2/L3 各自在自己的文件里接入；`#44` 手势由 W0 的 `useSwipeDismiss` 统一，L1/L3 各自接入；`#15` 拖拽只通过 §0.3 的载荷契约耦合（L2 写、L1 读）。

**硬编码色清零的分工**（`#2563eb` 共 16 处 / 11 个文件，另含两处相关的写死色：`ThemeSwitcher` 预览色、`AssetCardPreview` 阶段色；全部改为引用 W0 的 `design/swatches.ts`、`design/stageColors.ts` 或真实令牌）：L1 · `app/QuickCreateModal.tsx`（`TOPIC_COLORS`）、`app/ThemeSwitcher.tsx`（改为实时预览卡后不再写死色值）；L2 · `features/vault/SmartFolderModal.tsx`、`LibraryWelcomeCanvas.tsx`、`AssetCardPreview.tsx`（阶段色）；L5 · `features/topics/topicHelpers.ts`、`features/tags/TagsToolbar.tsx`、`features/search/SearchFilterPopover.tsx`，以及 `features/insights/{InsightsPage,VelocityChart,TagCooccurrenceMatrix,SvgCharts,AdvancedCharts}.tsx` 中与真实令牌不一致的 `var(--chart-N, #hex)` 回退值（直接删除回退）。L6 的 #50 门禁在最后确认计数为 0。

### 3.4 合流顺序

Wave 1：L1 → L2 → L3 → L4（L1 先合入顶栏 `TopBarSlotHost`，L4 的单行头部在 shell 中才能注入顶栏；L4 在独立渲染时始终内联，测试不依赖合流顺序）。每次合流后跑全量 Studio 门禁；Wave 1 全部合流后做双视口五主题 QA，再开 Wave 2（L5、L6 可并行，L6 最后合入以收尾门禁）。

---

## 4. 测试选择器与契约兼容矩阵

### 4.1 基线

- 36 个 Vitest 文件（24 `.tsx` + 12 `.ts`），**284 个用例全部通过**（`npx vitest run`，退出码 0）。
- 测试中共有 **612** 个不同的 test id 查询（含少量测试夹具自带的 ID 与正则匹配），其中 **294** 个按定义文件去重后落在 M18 会触及的文件里（下表按泳道列出）。
- 类名/行内样式断言共 **77** 条，分布在 13 个文件（MusicWorkspace 38、RightDrawerHost 8、SpatialCanvasM14 8、PageFrame 6、LibraryWorkspace 5 等）。

### 4.2 各泳道必须保留的 `data-testid`

- **W0**：不拥有带测试 ID 的组件文件；它新增 `midnight` 后，`theme-option-midnight` 由 L1 在 `ThemeSwitcher.tsx` 中补上，主题相关 ID 统一列在 L1。各泳道计数：L1 49、L2 33、L3 44、L4 111、L5 48、L6 9，合计 294。
- **L1**：`weft-shell`、`weft-center-stage`、`mobile-right-drawer`；`top-query-bar`、`sooty-query-input`、`top-capture-btn`、`query-token-tag`；`toggle-filter-strip`、`library-zoom-slider`；`left-rail`、`left-rail-collapse-btn`、`left-drawer-pin-btn`、`left-rail-context-menu`、`left-rail-folder-*`、`left-rail-smart-*`、`theme-toggle-btn`；`left-drawer-peek`、`left-edge-handle`、`left-edge-zone`；`right-inspector`、`right-inspector-peek`、`right-edge-handle`、`right-edge-zone`、`right-drawer-pin-btn`、`right-drawer-collapse-btn`、`inspector-tab-ai`；`mobile-bottom-nav`、`mobile-create`、`mobile-menu-btn`、`mobile-nav-drawer`；`undo-history-trigger`、`undo-history-popover`、`undo-past-item-*`、`undo-scope-canvas`、`undo-scope-markdown`、`undo-tab-ops`、`undo-tab-trash`；`quick-create-modal`、`quick-create-action-*`、`quick-create-submit`、`quick-create-task-title`、`quick-create-url-input`、`quick-create-url-watch-toggle`；`theme-switcher-btn`、`theme-switcher-popover`、`theme-option-*`。
- **L2**：`asset-context-menu`、`library-virtual-canvas`、`asset-tile-*`、`image-caption-*`、`hover-advance-*`、`hover-agent-*`、`hover-copy-ref-*`、`hover-rate-*`、`hover-rate-star-*`；`audio-play-toggle-*`、`audio-progress-*`、`audio-tile-wave-*`；`asset-lightbox`、`lightbox-inspector-rail`、`asset-inspector-note-textarea`；`library-batch-dock`、`batch-dock-count`、`batch-dock-canvas-btn`、`batch-dock-delete-btn`、`batch-dock-stage-btn`、`batch-dock-stage-building`、`batch-dock-tag-btn`、`batch-dock-tag-input`、`batch-dock-tag-popover`、`batch-dock-tag-apply`；`library-filter-popover`；`image-compare-slider`、`image-compare-toggle`、`image-zoom-readout`。
- **L3**：`music-tab-songs|albums|artists|playlists`、`music-shuffle`、`music-new-playlist`、`music-hires-toggle`、`music-not-found`、`confirm-delete-playlist`；`track-row-*`、`track-action-next`、`track-action-playlist`、`track-actions-sheet`、`sync-indicator`；`music-hero`、`music-detail`、`music-back`、`music-more-menu`、`hero-more`、`disc-group-*`；`music-card-grid`、`music-card-*`；`floating-mini-player`、`mini-player-ring`；`now-playing-sheet`、`sheet-tab-lyrics`、`sheet-tab-queue`、`edit-lyrics-btn`、`now-playing-close-pill`；`now-playing-artwork`、`ab-loop-bar`、`ab-loop-toggle`、`speed-*`；`queue-list`；`synced-lyrics`、`plain-lyrics`、`synced-lyrics-empty`；`global-audio-engine`；`scrubber-wave`、`scrubber-thumb`、`scrubber-loop-band`。
- **L4**：`build-page`、`build-blueprint-textarea`；`build-header-row-1`、`build-save-status`、`build-history-btn`、`build-sync-tasks`、`build-export-md`、`build-format-bar-toggle`、`build-mode-split|edit|preview`；`build-linked-assets-trigger`、`build-linked-assets-popover`；`build-project-switcher-trigger|popover`、`build-stage-filter-realized`、`build-switcher-*`；`markdown-format-bar`、`md-btn-*`、`md-asset-*`；`revisions-drawer`、`revisions-close`、`revisions-empty`、`revision-item-*`、`revision-diff-*`、`revision-preview-*`、`revision-preview-btn-*`、`revision-restore-*`；`weft-asset-chip-*`、`weft-asset-card-*`、`weft-task-chip-*`、`weft-topic-chip-*`、`weft-module-chip-*`、`weft-tag-chip-*`；`weft-md-meta-strip`、`weft-md-rendered`、`weft-md-source`、`weft-md-toc`、`weft-md-toc-toggle`、`weft-md-mode-*`；`weft-highlight`、`weft-var-pill-*`、`weft-wikilink-*`、`weft-wikilink-preview`；`weft-alert-*`、`weft-callout-*`、`weft-md-details`、`weft-md-frontmatter`、`weft-task-checkbox-*`；`markdown-slash-menu`、`markdown-slash-empty`、`slash-option-*`、`mention-option-*`；`live-markdown-editor`、`live-md-block-*`、`live-md-rendered-*`、`live-md-block-textarea`、`live-md-add-block`、`live-md-active-new`、`md-drop-indicator`；`md-backlinks-bar`、`md-backlinks-toggle`、`md-backlinks-count`、`md-backlinks-empty`、`md-backlinks-group-*`、`md-backlink-*`。（`build-header-row-2` 为有意退役，见 §4.5。）
- **L5**：`spatial-canvas`、`canvas-context-menu`、`canvas-node-*`、`canvas-node-run-agent-*`、`canvas-note-textarea-*`、`canvas-minimap`、`canvas-toolbar`、`canvas-auto-layout-btn`、`canvas-search-btn`、`canvas-undo-btn`；`topics-page`、`topic-context-menu`、`topic-card-*`、`topic-open-btn-*`；`tags-page`、`tags-gallery-grid`、`tags-view-table`、`tags-tab-orphans`；`insights-page`、`insights-source-mix-bar`、`insights-source-mix-legend`、`studio-pulse-section`、`pulse-card-*`、`pulse-research-unread-badge`、`insights-velocity-card`、`insights-velocity-svg`、`velocity-mode-30d`、`velocity-mode-cumulative`；`search-scope-*`、`search-recent-pill-*`、`search-save-smart-folder`、`search-result-card-*`。
- **L6**：`drawer-thread-input`；`agent-streaming-bubble`、`thread-copy-*`、`thread-save-canvas-*`；`floating-agent-bar`、`floating-agent-input`、`floating-selected-skill`。

### 4.3 必须保留的类名与样式断言（与 M18 相关的部分）

| 断言 | 来源 | 影响项 |
|---|---|---|
| 桌面 `weft-shell` 类名逐字等于 `flex h-screen w-screen gap-2.5 overflow-hidden bg-[var(--bg-shell)] p-2.5 text-[var(--ink)]` | `MusicWorkspace.test.tsx:1418` | #01、#28（禅模式只能条件渲染，不能改类名） |
| 手机外壳含 `h-dvh`、`pb-[calc(var(--mobile-nav-h)+env(safe-area-inset-bottom))]`、`pt-[env(safe-area-inset-top)]`，不含 `p-2.5` | `MusicWorkspace.test.tsx:1299-1302` | #43 |
| `mobile-bottom-nav` 含 `md:hidden`、`safe-area-inset-bottom` | `:1256-1257` | #43 |
| `floating-mini-player` 含 `bottom-[4.5rem]`、`bottom-3`、`md:bottom-[5.5rem]` | `:395`、`:398`、`:1396` | #06、#23 |
| `now-playing-sheet` 含 `inset-0`、`music-tonal-sheet`；打开时 `body.style.overflow = 'hidden'` | `:447-454` | #20、#21、#44 |
| Hero 含 `music-tonal-hero`；播放钮 `rounded-full`、`h-14`；卡片网格 `grid-cols-2`、`lg:grid-cols-4`；`.music-cover` `rounded-[20px]` | `:110-145` | #17 |
| 歌词行 `font-bold`；近行 `text-[var(--ink-2)]` 无 `blur`；远行 `opacity-40`、`blur-[1.2px]` | `:1010-1021` | #24 |
| 擦洗条 `touch-none`；拇指 `rounded-full`、`w-1.5`、`style.left`；循环带 `style.left/width` | `:912-994` | #19、#20 |
| `audio-progress-trk_1` 的 `style.width` 为 `0%`/`50%` | `:1542-1565` | #22 |
| 左拉手 `w-[20px]`、`h-[64px]`，感应区 `w-[6px]`；peek `bg-[var(--bg-surface)]`、`w-[232px]`、`rounded-[18px]` | `RightDrawerHost.test.tsx:91-187` | #07 |
| `floating-agent-bar` 静止 `opacity-65`，聚焦 `opacity-100` + `bg-[var(--bg-surface)]` | `FloatingAgentBar.test.tsx:61-67` | #40 |
| 过滤弹层 `bg-[var(--bg-surface)]` + `z-[80]`；右键菜单与标签弹层 `bg-[var(--bg-surface)]` | `LibraryWorkspace.test.tsx:189-588` | #02、#14 |
| `library-virtual-canvas` 含 `pb-24`，带 `data-tile-density`、`data-tile-size`、`data-card-scale` | `LibraryWorkspace.test.tsx:391-402` | #09、#10 |
| `PageFrame` 正文 `pb-24`、`overflow-y-auto`、`px-6`（无内边距模式相反） | `PageFrame.test.tsx:60-81` | #01（`.weft-paper` 挂根节点，不动正文类） |
| `tags-page-body`、`tasks-page-body`、`topics-page-body` 含 `pb-24` | 各工作区测试 | #35、#36 |
| 画布弹层/菜单 `z-[82]`、搜索覆盖层 `z-[80]`，均为 `bg-[var(--bg-surface)]`；节点 `left/top` 行内样式 | `SpatialCanvasM14.test.tsx:343-575` | #33、#34 |
| `module-card-mod_code` 选中含 `ring-2` | `TopicsWorkspace.test.tsx:386` | #35 |
| `trash-retention-*` 含 `danger` | `BuildWorkspace.test.tsx:902` | #42 |

### 4.4 ARIA、文本与路由契约

- 左拉手 `aria-label` = `悬停或点击展开左侧导航`；左栏头部恰好 3 个按钮（语言、主题、固定）；头部无名为“关闭”的按钮。
- 顶栏中名为 `Agent` 的按钮存在；桌面 `/music` 顶栏含文本 `Music` 与 `theme-switcher-btn`；手机顶栏无 `theme-switcher-btn`，名为 `Capture` 的按钮文本为空。
- `/sync` 页标题“账号与同步”、顶栏文本“账号与同步”；`/topics` 顶栏文本“话题与模块”。
- 左栏内 `getByText('All')`、`getByText('Music')` 各命中唯一元素（#03 磁贴复用同名文案、删除重复行）。
- `⌘B` 切换左栏、`⌘.` 切换右栏、`⌥N` 打开快速创建（死键安全）、`⌘Z`/`⇧⌘Z` 撤销重做、`⌘F` 画布搜索、`⌘S` 保存、`⌘↵` 完成块——绑定不变。
- `Space`、`←/→`、`0–5` 的灯箱行为不变（`0` 只清除评分）。
- 路由表不变：`/library`、`/search`、`/tags`、`/tasks`、`/topics`、`/build`、`/build/:id`、`/monetize`、`/insights`、`/ai`、`/sync`、`/music`，未知路径重定向 `/library`。
- `release-verify.sh`：第 1 段结构守卫（0 宿主路径与遗留引用、`desktop/main.go` ≤ 150 行、0 原生 `<select>`、0 `allow-same-origin`、0 `net/http` 于 `internal/mcpserver`、非测试 `.tsx` ≤ 400 行）全部继续生效并由 #50 追加；第 2–3 段 Go 门禁与 10 个 MCP 工具不受影响；第 4 段 `4a`–`4z` 在线检查全部针对后端接口，M18 不改任何接口，因此逐项保持。

### 4.5 有意更新的 3 处测试

| # | 文件 | 现状断言 | M18 更新 | 原因 |
|---|---|---|---|---|
| 1 | `features/build/BuildWorkspace.test.tsx` | `getByTestId('build-header-row-2')` 存在 | 改为 `queryByTestId('build-header-row-2')` 为 null | #25 单行头部退役第二行 |
| 2 | `features/vault/LibraryWorkspace.test.tsx` | `beforeEach` 依赖 `rightDrawerMode` 默认 `pinned` | 在 `useUIStore.setState` 夹具中加入 `rightDrawerMode: 'pinned'` | #04 新默认 `collapsed` |
| 3 | `features/music/musicTint.test.ts` | `THEMES` 镜像四主题旧值 | 同步 M18 值并加入 `midnight`；护栏最差值 3.65 < 4.5 仍成立 | #47 新令牌 |

**实测证据（更新 2/3）**：不改任何仓库文件，只用一个放在临时目录的 Vitest 配置，在每个测试文件加载前写入 `weft-right-drawer-mode = collapsed`（与“无存储值时默认收起”等效），再跑完整套件：**284 个用例中 282 个通过**，失败的 2 个都在 `LibraryWorkspace.test.tsx`（`right-inspector` 与检视栏里的 `asset-similar-section` 找不到），原因都是检视栏未钉住——正是更新 2 那一行夹具所覆盖的情况。其余 34 个测试文件不受新默认值影响。

除此之外，任何泳道导致的测试失败都视为回归，必须修代码而不是改测试。

---

## 5. 双语文案与术语规范（zh-CN / en）

### 5.1 原则

1. **说人话**：写“把文件拖到这里导入”，不写“请执行文件拖放导入操作”；英文写 “Drop files to import”，不写 “Please perform a drag-and-drop import operation”。
2. **零枚举泄漏**：界面永不出现 `live_llm`、`acp_stdio`、`read_only`、`visual_phash`、`monetized` 等内部值；全部经过文案映射。
3. **动词开头的按钮**：“导入音频 / Import audio”“清除条件 / Clear filters”；危险操作写明对象与数量：“删除 3 项 / Delete 3 items”。
4. **不用 emoji 充当图标**：新文案不以 emoji 开头（M17 锁定的 `✏️ 编辑歌词 / 笔记` 与 `× 关闭歌词` 逐字保留，不在 M18 改动）。
5. **英文 Sentence case**：“Show all 12 folders”，不是 “Show All 12 Folders”。
6. **数字与单位**：中文与阿拉伯数字、拉丁词之间保留一个半角空格（`共 36 首`、`约 4 分钟`、`同步于 DESKTOP`），与现有 zh-CN 文案（如“无头服务 · 9 项”）一致；英文复数正确（`1 track` / `2 tracks`），一律用占位符而不是拼接字符串。
7. **两种语言同时验收**：每个泳道的文案模块带 zh/en 键对齐、占位符一致、英文无 CJK 三项测试（沿用 `m17MusicMobileCopy.test.ts` 模式）。

### 5.2 术语表

| 概念 | zh-CN | en | 不要写 |
|---|---|---|---|
| Library | 资产库 | Library | 仓库、Vault（界面上） |
| Asset | 资产 | Asset | 素材文件、Item |
| Inspector | 检视栏 | Inspector | 属性面板、详情侧边栏 |
| Quick Look | 快速查看 | Quick Look | 预览模式 |
| Display options | 显示选项 | Display | 视图设置项 |
| Pinned spaces | 常用空间 | Pinned spaces | 置顶磁贴 |
| Vault overview | 资产库概览 | Library overview | 全景模式 |
| Colour spectrum | 色谱 | Colour spectrum | 彩虹筛选条 |
| Listen Now | 现在收听 | Listen Now | 正在聆听 |
| Sleep timer | 睡眠定时 | Sleep timer | 定时关闭器 |
| Lyric poster | 歌词海报 | Lyric poster | 歌词卡片图 |
| Zen mode | 禅模式 | Zen mode | 专注全屏模式 |
| Paragraph focus | 段落聚焦 | Paragraph focus | 打字机高亮 |
| Outline | 大纲 | Outline | 目录树 |
| Revision | 修订 | Revision | 历史快照 |
| Diff | 差异 | Changes | Diff 对比（中文界面） |
| Canvas | 画布 | Canvas | 白板 |
| Frame | 分组框 | Frame | 区域容器 |
| Sticky note | 便签 | Sticky note | 便利贴卡片 |
| Smart guides | 对齐参考线 | Smart guides | 磁吸辅助线 |
| Research watch | 研究监控 | Research watch | 定时爬取 |
| Proposal | 修改建议 | Suggestion | Proposal（中文界面） |
| Empty state | 空状态（内部用语，界面不出现） | — | — |
| Midnight Slate | 午夜石青 | Midnight Slate | 深空石墨蓝主题 |

### 5.3 新界面文案样例

| 位置 | zh-CN | en |
|---|---|---|
| 显示选项标题 | 显示 | Display |
| 显示选项 · 密度 | 紧凑 · 标准 · 画廊 | Compact · Standard · Gallery |
| 只读胶囊 | 只读 | Read-only |
| 资产库概览 · 拖放区 | 把文件拖到这里导入 | Drop files here to import |
| 色谱 · 色点 | 色相 {deg}°，约 {count} 项 | Hue {deg}°, about {count} items |
| 色值已复制 | 已复制 {value} | Copied {value} |
| 现在收听 · 继续 | 继续收听 | Continue listening |
| 现在收听 · 无历史 | 新加入的专辑 | Newly added |
| 睡眠定时 · 选项 | 15 分钟 · 30 分钟 · 1 小时 · 播完本首 | 15 min · 30 min · 1 hr · End of track |
| 睡眠定时 · 剩余 | 还剩 {minutes} 分钟 | {minutes} min left |
| 歌词海报 · 选择 | 选择歌词（最多 4 行） | Select lines (up to 4) |
| 歌词海报 · 保存 | 存入资产库 | Save to Library |
| 封面横幅 | 更换封面 · 调整位置 | Change cover · Reposition |
| 排版浮窗 · 字号 | 紧凑 · 舒适 · 宽松 | Compact · Comfortable · Generous |
| 禅模式提示 | 已进入禅模式，按 Esc 退出 | Zen mode on. Press Esc to exit |
| 修订 · 恢复确认 | 将新增 {added} 行、删除 {removed} 行，当前草稿会先存为一个修订。 | Adds {added} lines and removes {removed}. Your current draft is saved as a revision first. |
| 书签 · 裸链接提示 | 先把这个链接剪藏为网页资产，就能生成书签卡。 | Capture this link as a web clip to turn it into a bookmark card. |
| 画布删除 | 已删除 {count} 个节点 · 撤销 | Deleted {count} nodes · Undo |
| 标签合并确认 | 把 #{from} 合并到 #{to}？{count} 项会改用 #{to}。 | Merge #{from} into #{to}? {count} items will use #{to}. |
| 热力图格 | {date}，新增 {count} 项 | {date}: {count} added |
| 搜索空结果 | 没有找到「{query}」，试试更短的词或去掉过滤条件。 | No results for “{query}”. Try a shorter word or clear filters. |
| 建议卡 · 应用 | 应用所选（{n}/{total}） | Apply selected ({n}/{total}) |
| 快捷键面板 · 搜索 | 搜索快捷键 | Search shortcuts |
| 空态 · 音乐 | 还没有收藏任何声音 / 把音频拖进资产库，这里就会出现封面与歌词。 | No audio yet / Add audio to your Library and it shows up here with covers and lyrics. |
