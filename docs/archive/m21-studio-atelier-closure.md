# Weft M21 · Studio Atelier closure

> **定位**：M18 视觉体系与 M19/M20 编辑器工作之后的收口交付。M21 不引入新的视觉方向、令牌或后端接口，只把已经写进设计文档但尚未被代码与测试锁定的契约落实为可执行的门禁，并补齐工作流页面遗留的破坏性操作与本地颜色字面量。
> **基线**：M20 合入后的工作树，Vitest 69 个文件、728 个测试。
> **配套**：[M18 视觉设计系统](m18-visual-design-system.md)（设计权威）· [OpenSpec 变更](../openspec/changes/m21-studio-atelier-closure/proposal.md) · [架构](architecture.md)

---

## 1. 为什么是收口而不是重做

到 M20 为止，Studio 的六个工作区各自已经可用，但三件事仍停留在文档里：

1. **壳层的布局契约没有测试。** 顶栏三区结构、48px/56px 高度、只读胶囊和默认收起的 Inspector 都已实现，却只靠人工审查保证不回退。
2. **动效策略只有描述。** 四档时长与 `prefers-reduced-motion` 回退写在设计系统里，没有任何测试在代码偏离时失败。
3. **工作流页面仍有“快而不安全”的操作。** 画布连线单击即删、没有 `Delete` 键、拖拽出窗可能卡死；标签合并没有确认；图表和便签还带着本地硬编码颜色。

M21 的原则是：**凡是写进设计文档的契约，必须有一个会在偏离时失败的测试。**

## 2. 交付内容

### 2.1 被执行化的契约

| 契约 | 位置 | 失败条件 |
|---|---|---|
| 三区顶栏、48px/56px、只读胶囊、默认收起 Inspector | `studio/src/app/AtelierShell.test.tsx` | 任一高度、分区或胶囊位置改变 |
| 底部 Dock 互不重叠 | 同上 + `components/ui/useDockStack.test.ts` | 桌面、紧凑桌面与手机三条泳道的偏移或层级改变 |
| 四档时长、缓动令牌、减弱动态回退 | `studio/src/design/motionPolicy.test.ts` | 缺少任一 `--dur-*`、`--ease-*`、任一共享动效面缺少回退、共享面出现裸毫秒字面量、或在 Toast 层之上出现未命名的 `z-[N]` |
| 令牌契约 | `studio/src/design/tokenContract.test.ts` | 九级字号、行高、动效、圆角、层级任一缺失，或源码引用了 `index.css` 未定义的 `--text-*` / `--leading-*` |

五主题对比度门禁（`themeContrast.test.ts`）与 400 行结构守卫（`m18VisualCraft.test.ts`）沿用 M18，本次未改动其阈值。

### 2.1.1 只读评审发现的真实缺陷

收口阶段的只读评审指出了几处**测试全绿但真实存在**的问题，它们共同说明了一件事：jsdom 不解析层叠，所以 CSS 令牌层面的错误无法被组件测试发现。

| 缺陷 | 事实 | 修复 |
|---|---|---|
| **字号令牌被引用但从未定义** | `/music` 三个标题使用 `var(--text-display)`、`--text-hero`、`--text-emph`，而 `index.css` 没有任何 `--text-*`。`font-size: var(--undefined)` 在计算值阶段失效，声明被丢弃并静默回落到继承字号 | 新增九级字号与配对行高令牌（设计系统 §3.2）；`tokenContract.test.ts` 禁止引用未定义令牌 |
| **两个未命名层级高于最高命名层** | `CustomSelect` 用 `z-[95]`、`BuildExportModal` 用 `z-[90]`，均高于 `--z-toast`（85）。前者会让下拉菜单盖住错误提示 | 新增命名层 `--z-nested-popover: 90`（供弹层内的下拉使用）；导出弹窗归位到 `--z-modal` |
| **共享动效面偏离四档** | `.weft-card-interactive` 悬停 220ms、`.music-sheet-enter` 280ms，均不在 120/180/260/320 之内 | 分别归位到 `--dur-popover` 与 `--dur-sheet` + `--ease-sheet`；`motionPolicy.test.ts` 禁止裸毫秒 |

每个新门禁都做过**反向验证**：临时重新引入未定义令牌、`z-[95]` 与 220ms，三个门禁均按预期失败，恢复修复后回到全绿。

**未采纳的一条建议**：评审提出缺少间距令牌。实际上 Tailwind 4 的 `--spacing` 默认就是 `0.25rem`（4px），`gap-1`/`p-3`/`p-6` 已经精确对应设计系统的 `4/12/24` 尺度，组件已经在消费这条规则。再加一层 `--space-*` 只会增加抽象和大规模改动，不产生新约束。

### 2.2 空间画布

- **一个坐标源**：点阵、吸附与参考线共用一个间距常量，24px 点阵与 16px 吸附不再错位。
- **指针安全**：节点与视口拖拽使用 pointer capture 并处理 `pointercancel`，在窗口外松手不会卡在拖拽态。
- **可撤销删除**：`Delete`/`Backspace` 删除选中节点或连线并进入撤销栈，在标题或便签编辑中不触发。
- **连线需确认**：选中连线不再即时删除。
- **框带走内容**：移动或整理 frame 时携带内部节点。
- **视口记忆**：按画板持久化 `weft-canvas-viewport:v1:<board>`。
- **便签身份色**：使用 `PAPER_SWATCHES`，不再借用 `--ok`/`--signal`/`--danger`。
- **唯一下一步**：工具栏只保留一个填充的 Canvas -> Build 导出动作。

### 2.3 Topics、Search、Insights、Tags

- 话题卡使用关联资产拼贴封面，并以“圆点 + 文字”显示研究监控状态，不单靠颜色。
- 搜索只在提交时写入最近记录，方向键与 `Esc` 完整可用，空态分型。
- Insights 按 Pulse、KPI、30 天趋势、关系图排序，图表颜色全部来自 `--chart-1..5`。
- 标签与分组颜色只提供十二枚共享色板；合并需确认；自动分类提案逐项确认后经撤销栈应用。

### 2.4 Build、Library 与 Music

- Build 在 `realized`/`monetized` 阶段只显示一个指向 `/monetize` 的发布动作，且不在 `⋯` 菜单中重复。
- 恢复修订需确认，并在替换前保存当前草稿。
- 资产卡只保留一层结构描边，图片全出血，评分使用 `--star`，缩放重置有独立控件。
- `/music` 有曲目时首屏为 Listen Now；音量控件首次接入 store；频谱仅桌面且用户手势后才创建分析器。

## 3. 状态与存储边界

M21 没有改变 M18 确立的状态归属，这里重申并补一条：

- **TanStack Query** 持有服务器事实；**`state/ui.ts`** 只持有跨路由瞬时 UI；**`undoStore`** 是所有可逆动作的唯一客户端入口。
- **身份色与语义色是两套系统。** 便签、话题、标签、分组的颜色来自 `design/swatches.ts`；`--ok`、`--signal`、`--star`、`--danger` 只表达含义。阶段色统一走 `design/stageColors.ts`。
- 唯一新增的持久化键是 `weft-canvas-viewport:v1:<board>`，可安全删除。

## 4. 并行施工纪律（本次的教训）

M21 的页面泳道通过文件租约隔离并行推进。过程中出现两类真实问题，记录为后续约束：

1. **带超时的并行任务在超时后仍会在后台继续写入。** 首次分派的三个泳道在 180 秒超时后被判定失败，但 worker 实际仍在运行并继续产出。
2. **在 worker 运行期间编辑其租约内的文件会直接冲突。** 主代理在构建泳道写入 `BuildHeader.tsx` 的同时修改了同一文件，一度造成 39 个测试失败与类型错误，需由泳道自行协调修复。

约束：**worker 运行期间，主代理不得写入其租约内的任何文件；应等待 worker 结束后再做独立复验。** 后续泳道改用无超时的后台子代理。

## 5. 真实浏览器验收与保留风险

M21 在隔离的一次性 vault（`WEFT_DATA=/tmp/...`，`weft up --no-browser --dev-ui`）上用 `agent-browser` 做了一轮真实 Chromium 验收。**这一步找到了一个 jsdom 找不到的真实缺陷**：顶栏的通知中心按钮在手机上是 28×28px，低于 44px 热区规范。jsdom 不做布局，所以 800 个测试全部通过也没有发现它。修复为 `h-11 w-11 md:h-7 md:w-7` 后复测为 0 个不足热区，桌面端仍为 28px。

实测结果（退出码与数值均为真实执行所得）：

| 检查 | 结果 |
|---|---|
| 五主题令牌（`--focus-ring`、`--signal-fg`、`--bg-elevated`、`--dur-micro`） | 五个主题全部解析为不透明实色与预期时长 |
| 顶栏高度 | 桌面 48px，手机 56px |
| 水平溢出（`scrollWidth > clientWidth`） | 五主题桌面与 390px 手机均为 `false` |
| 手机 44px 热区 | 修复后 10/10 达标 |
| 手机底栏 | 使用 `safe-area-inset-bottom`，不压正文 |
| 新用户 Inspector | `weft-right-drawer-mode` 为 `null`，默认收起 |
| `⌘K` 命令面板 | 面板、输入框与预览栏均挂载 |
| 控制台错误 | 整个会话 0 个 |

**仍未覆盖**：只验收了 Library 空态与外壳。`/music`、`/build`、`/tasks` 等有数据页面的真实浏览器截图尚未逐页核对，应在下一个交付中补齐。

其它保留风险：

- **`bun run build` 的主包体积提示**（单 chunk 超过 500 kB）为既有状态，M21 未加剧也未处理。
- **富文本 contentEditable** 的深度格式化能力仍按 M19 的保留风险处理，源码模式继续作为回退路径。
- **`spatial-canvas` 主规格**在 `openspec validate --strict` 下失败（3 条需求超过 500 字符），这是 HEAD 上就存在的问题，17 个主规格中有 11 个同样如此。M21 只写入了自己的增量规格并通过严格校验，没有拆分这些历史需求。
