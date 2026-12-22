# Weft M18 视觉设计系统 · Editorial Atelier

> **状态**：设计定稿稿（Design Spec），供 M18 Wave 0 种子与 Wave 1/2 泳道直接施工。本文只定义视觉与交互契约，不含实现代码。
> **基线**：提交 `f0cf708`（M17 收尾）。所有“现状”数字均来自对仓库的只读审计；所有对比度数字均由 Python（WCAG 2.1 公式，仅标准库）实算，可用附录 A 复现。
> **配套文档**：[主规格 · Visual Craft System](../openspec/specs/visual-craft-system/spec.md) · [主规格 · Studio Craft & Themes](../openspec/specs/studio-craft-and-themes/spec.md) · [M18 施工蓝图（归档）](archive/m18-50-details-blueprint.md) · [M21 收口记录（归档）](archive/m21-studio-atelier-closure.md)

---

## 0. 这份文档解决什么

M17 之后 Weft 的功能已经完整，但界面读起来像“工程师拼出来的工具”：顶栏控件堆叠、卡片框中框、默认 Tailwind 蓝、字号与圆角各自为政。M18 用一套**可度量、可测试**的设计系统把它收敛成一间“编辑工作室（Editorial Atelier）”：

- **纸（Paper）**：温润纸面与极淡纸纹，内容是主角，界面退后。
- **排版（Editorial）**：像精装刊物一样的字号阶梯、版心与中文排印。
- **玻璃（Glass）**：只给“漂浮”的东西用玻璃（抽屉、胶囊、浮层），滚动内容永远不糊。

三条硬约束贯穿全文：**零 Go 改动**、**每个非测试 `.tsx` ≤ 400 行（M18 触及的文件目标 ≤ 360）**、**284 个现有 Vitest 用例保持绿色（仅 3 处有意更新）**。

---

## 1. 视觉哲学与反 AI Slop 定律

### 1.1 设计信条

1. **内容先于框（Content over chrome）**：用户收藏的图、写下的字、听的歌是画面主体；控件只在需要时出现。
2. **一处焦点（One focal point）**：每屏只有一个用 `--signal` 强调的焦点，其余靠层级与留白说话。
3. **材质有逻辑（Honest materials）**：纸面承载内容，玻璃承载漂浮，墨台承载代码；不混用、不堆叠。
4. **动效有目的（Purposeful motion）**：每段动画都在回答“它从哪来、到哪去”，并且有减少动态的等价物。
5. **数字会说话（Measured craft）**：每条审美规则都有阈值、基线和自动化校验方式。

### 1.2 十二条可量化定律

| # | 定律（中文 · English） | 量化阈值 | 现状基线（审计实测） | 校验方式 |
|---|---|---|---|---|
| L1 | 反框中框 · Anti-Box-in-Box | 每张卡片 **≤ 1 层结构描边**（卡片外沿）；内部只用底色、间距、字重分层；卡内徽章 **0 描边** | 文本/网页/音频/交互卡 = **2 层结构描边 + 1–2 个描边徽章**；代码卡 1 层 + 2 条分隔线 | 组件测试：卡片根节点之外无 `border` ≥ 1px 的后代（焦点环除外） |
| L2 | 顶栏预算 · Chrome Budget | 桌面顶部 chrome **≤ 52px**（目标 48px，单行）；`/build` **1 行**；手机顶栏 56px | `/build` = **3 行 ≈ 144px**（shell 48 + 行一 ≈52 + 行二 ≈43 + 1），打开格式栏 ≈181px，最坏 ≈273px | Playwright 量 `top-query-bar` 与首行正文的 `getBoundingClientRect()` |
| L3 | 强调色纪律 · Accent Discipline | 每屏 **≤ 1 个** `--signal` 填充焦点（文字链接、焦点环除外）；信号色填充面积 ≤ 视口 2%；非测试 TSX 中 **0 个** `#2563eb` 系字面量 | `#2563eb` 字面量 **16 处 / 11 个文件**；浅色主题 `--signal`、`--focus-ring`、`--chart-1` 全是 Tailwind 蓝 | `release-verify` 结构守卫 + 截图审阅 |
| L4 | 留白比 · Negative Space Ratio | 顶部 chrome / 视口高 ≤ **6%**（48/900 = 5.3%）；页面边距桌面 24px、手机 16px；卡内边距 12px（标准）/16px（Hero）；`/library` 首屏留白（非 chrome、非内容块面积）≥ 30% | `/build` chrome / 视口 = 144/900 = **16%** | 1440×900 截图像素统计 |
| L5 | 圆角纪律 · Radius Discipline | **10 个**语义圆角令牌（见 §4.3） | **25 种** `rounded-*` 写法（`[3px]`…`[28px]`），卡片 14px 与内部媒体 12px 不一致 | 视觉回归测试统计 class |
| L6 | 字号纪律 · Type Discipline | UI **9 级**字号 + 文档 3 档阅读字号；UI 最小 11px（10px 仅限大写微标签与数字徽章） | **22 种**字号写法，含 `9px`、`9.5px`、`10.5px`、`11.5px`、`12.5px`、`13.5px` | 视觉回归测试统计 class |
| L7 | 层级纪律 · Layer Discipline | 全部浮层使用 §4.3 的**命名层级**；全屏浏览必须高于底部胶囊 | **18 种** z 值；Quick Look 灯箱 `z-50` 被迷你播放器 `z-[55]` 与 Agent 栏 `z-[60]` 盖住（真实缺陷） | 组件测试 + 双视口截图 |
| L8 | 动效分级 · Motion Tiers | 4 档时长（120/180/260/320ms），退出 = 进入 × 70%；每段动画都有 reduced-motion 回退 | 时长散落在 150/200/220/260/280/300ms；底部 Sheet 无退出动画 | `prefers-reduced-motion` 模拟截图 + 代码审查 |
| L9 | 可读标签 · Labels | 每个纯图标按钮都有可访问名 + `Tooltip`（有快捷键则带 `<kbd>`）；新代码不允许只靠原生 `title=` | **195 处**原生 `title=`；Toast、灯箱存在硬编码英文 `aria-label` | 单测 + axe 抽查 |
| L10 | 诚实加载 · Loading Honesty | 高度 ≥ 64px 的内容区用 `Skeleton`；转圈只允许在按钮内；禁止整块“Loading…”文字 | **14 个文件**用纯文字加载态；**45 处** `animate-spin` | 结构守卫（grep）+ 组件测试 |
| L11 | 人话文案 · Human Copy | 0 原始枚举、0 机翻腔、新文案不以 emoji 充当图标；英文句首大写（Sentence case） | 已有 zh/en 100% 键对齐测试；`✏️`、`×` 前缀被 M17 测试逐字锁定（保留） | i18n 测试 + 人工评审 |
| L12 | 触控热区 · Touch Targets | `<768px` 时所有可点目标 **≥ 44×44px**，相邻目标间距 ≥ 8px | M17 已修主要热区；`SegmentedPill` 28px、倍速胶囊 24px、Hi-Res 开关 32px 仍不足 | 手机视口自动量测 |

> **反 Slop 的负面清单**：不用紫色/霓虹渐变、不用卡片左侧彩色竖条、不用默认蓝胶囊、不用 emoji 充当图标、不用“✨ AI 魔法”式文案、不用无意义的毛玻璃叠毛玻璃、不用阴影 + 描边 + 底色三重强调同一个元素。

---

## 2. 五主题 Token 体系

### 2.1 主题性格

| 主题 | 中文名 · English | 性格 | 主按钮（`--accent`） | 焦点信号（`--signal`） |
|---|---|---|---|---|
| `light`（默认） | 瑞士暖纸 · Warm Paper | 瑞士网格 + 暖白纸面，墨石黑压字 | 墨石黑 `#161513` | 克制陶土红 `#a8482a` |
| `dark` | 黑曜暗房 · Obsidian Dark | 摄影暗房，安全灯暖光 | 纸白 `#edece8` | 安全灯珊瑚 `#e8916c` |
| `sage` | 鼠尾草纸 · Sage Paper | 植物标本纸，森林绿 | 森林绿 `#1f6f5c` | 同主按钮 |
| `sand` | 暖砂档案 · Warm Sand | 档案馆牛皮纸，赭褐 | 赭褐 `#9a5b25` | 同主按钮 |
| `midnight`（新增） | 午夜石青 · Midnight Slate | 深空石墨蓝，夜间长时创作；“石青”取自青绿山水颜料 | 淡石青 `#c3d0f4` | 静谧钴蓝 `#8fa9f2` |

### 2.2 Token 语义与使用规则

- **五级表面阶梯**：`--bg-shell`（桌面底，浮动卡片之间的缝）→ `--bg-rail`（侧栏、表头）→ `--bg-canvas`（页面）→ `--bg-surface`（卡片、输入）→ `--bg-elevated`（弹层、菜单、Tooltip 之外的浮层）。浅色主题亮度依次递增（elevated 最亮），深色主题依次递增但 rail 介于 canvas 与 surface 之间。**`--bg-elevated` 从 `--bg-rail` 的别名升级为真实令牌**——旧别名让“更高的层”反而更暗，这是层级错乱的根源。
- **`--accent` 与 `--signal` 分工**：`--accent` 是“主行动”填充（采集、保存、播放）；`--signal` 只用于选中、链接、焦点与数据强调。两者在 sage/sand 中同色，在 light/dark/midnight 中刻意不同，让“我要做的事”和“我正在看的东西”分开。
- **`--signal-fg`（新增）**：放在 `--signal` 填充上的文字色。修复深色主题过滤计数徽章 `text-white` 落在 `#60a5fa` 上只有 **2.54:1** 的缺陷。
- **`--focus-ring`（改为不透明）+ `--focus-halo`（新增）**：焦点环 2px 实色描边（≥ 3:1）外加 4px 半透明光晕。现状半透明焦点环合成后只有 **1.62–2.15:1**，键盘用户几乎看不见。
- **`--line` / `--line-strong`** 只用于装饰性分隔线（WCAG 豁免，不计入对比度门禁）；需要“靠边界识别控件”的地方（复选框、单选、滑杆轨道、独立输入框）改用 **`--line-control`（新增，≥ 3:1）**。
- **语义色作文字**：`--star`、`--ok`、`--danger`、`--signal` 在 canvas/surface/elevated 上作为文字必须 ≥ 4.5:1，在自身 10% 底色胶囊上也必须 ≥ 4.5:1。现状浅色主题 `--star` **3.30:1**、`--ok` **3.54:1** 不达标，且 `.weft-prose` 行内代码用 `--star` 着色（3.25:1）。M18 行内代码改为 `--ink` 落在 `--bg-well`。
- **语义色可区分**：同一主题内 signal/ok/star/danger 两两 OKLab 距离 ≥ 0.08。现状 sage 的 signal 与 ok 距离仅 **0.038**（几乎同色），sand 的 signal 与 star 仅 **0.022**——“选中”和“成功”“评分”分不清。
- **墨台（Code Stage）**：代码资产卡整卡使用 `--code-stage` + `--code-syn-*`（浅色主题里是暖墨深底），正文中的代码块仍用 `--bg-surface` + `--syn-*`。
- **图表色**：`--chart-1..5` 与各主题同源，五色两两 OKLab 距离 ≥ 0.08，作为图形对象 ≥ 3:1。删除代码里与真实令牌不一致的 `var(--chart-N, #hex)` 回退值（例如 `--chart-4` 回退 `#0f766e` 而真实值是 `#475569`）。
- **废弃别名**：`--bg-panel`、`--border-hairline`、`--border-strong`、`--text-primary/secondary/muted`、`--emerald*`、`--amber*`、`--info*` 共 **15 个**别名在全部源码中 **0 处使用**，Wave 0 删除。

### 2.3 完整 Token 表

> 所有值都经过 §2.4 的门禁。浅色主题 `-bg` 透明度 0.10、`-border` 0.26；深色主题 0.13 / 0.30。

| Token | `light` 瑞士暖纸 | `dark` 黑曜暗房 | `sage` 鼠尾草纸 | `sand` 暖砂档案 | `midnight` 午夜石青 |
|---|---|---|---|---|---|
| `--bg-shell` | `#eceae4` | `#0b0b0a` | `#e3eae4` | `#e9e1d3` | `#090c11` |
| `--bg-rail` | `#f3f2ed` | `#141413` | `#ecf1ec` | `#f1eadf` | `#10141b` |
| `--bg-canvas` | `#f8f7f3` | `#121211` | `#f5f8f5` | `#faf7f0` | `#0f131a` |
| `--bg-surface` | `#fffefb` | `#1a1a18` | `#fcfdfb` | `#fffdf9` | `#161b24` |
| `--bg-elevated` | `#ffffff` | `#22221f` | `#ffffff` | `#ffffff` | `#1d2330` |
| `--bg-glass` | `rgba(255, 254, 251, 0.84)` | `rgba(28, 28, 26, 0.86)` | `rgba(251, 253, 250, 0.84)` | `rgba(253, 250, 244, 0.84)` | `rgba(22, 27, 36, 0.86)` |
| `--bg-glass-strong` | `rgba(255, 254, 251, 0.94)` | `rgba(30, 30, 28, 0.94)` | `rgba(251, 253, 250, 0.94)` | `rgba(253, 250, 244, 0.94)` | `rgba(24, 30, 40, 0.94)` |
| `--bg-hover` | `rgba(22, 21, 19, 0.045)` | `rgba(237, 236, 232, 0.055)` | `rgba(23, 33, 27, 0.045)` | `rgba(36, 30, 24, 0.045)` | `rgba(226, 232, 244, 0.055)` |
| `--bg-active` | `rgba(22, 21, 19, 0.08)` | `rgba(237, 236, 232, 0.10)` | `rgba(23, 33, 27, 0.085)` | `rgba(36, 30, 24, 0.085)` | `rgba(226, 232, 244, 0.10)` |
| `--bg-well` | `rgba(22, 21, 19, 0.04)` | `rgba(237, 236, 232, 0.045)` | `rgba(23, 33, 27, 0.04)` | `rgba(36, 30, 24, 0.04)` | `rgba(226, 232, 244, 0.045)` |
| `--line` | `rgba(22, 21, 19, 0.085)` | `rgba(237, 236, 232, 0.095)` | `rgba(23, 33, 27, 0.09)` | `rgba(36, 30, 24, 0.095)` | `rgba(226, 232, 244, 0.095)` |
| `--line-strong` | `rgba(22, 21, 19, 0.16)` | `rgba(237, 236, 232, 0.18)` | `rgba(23, 33, 27, 0.17)` | `rgba(36, 30, 24, 0.18)` | `rgba(226, 232, 244, 0.18)` |
| `--line-control` | `#8c877e` | `#75736d` | `#7f8d83` | `#918472` | `#6c7689` |
| `--ink` | `#161513` | `#edece8` | `#17211b` | `#241e18` | `#e6eaf2` |
| `--ink-2` | `#57534c` | `#aaa8a1` | `#4b5d52` | `#5d5144` | `#a7b0c2` |
| `--ink-3` | `#6b665e` | `#96948d` | `#5a6b60` | `#6e6050` | `#8b95a8` |
| `--accent` | `#161513` | `#edece8` | `#1f6f5c` | `#9a5b25` | `#c3d0f4` |
| `--accent-fg` | `#fffefb` | `#141413` | `#fbfdfb` | `#fffdf9` | `#0e1422` |
| `--signal` | `#a8482a` | `#e8916c` | `#1f6f5c` | `#9a5b25` | `#8fa9f2` |
| `--signal-fg` | `#fffefb` | `#1c120d` | `#fbfdfb` | `#fffdf9` | `#0b1020` |
| `--star` | `#7a6510` | `#e2b24f` | `#875c0e` | `#6f6a00` | `#e6c26c` |
| `--ok` | `#2e6b45` | `#6fc99c` | `#2f7a1f` | `#2b6e4c` | `#73cfa6` |
| `--danger` | `#a91f48` | `#f2788a` | `#b23a30` | `#ad2f3b` | `#f3828e` |
| `--focus-ring` | `#a8482a` | `#e8916c` | `#1f6f5c` | `#9a5b25` | `#8fa9f2` |
| `--focus-halo` | `rgba(168, 72, 42, 0.22)` | `rgba(232, 145, 108, 0.28)` | `rgba(31, 111, 92, 0.22)` | `rgba(154, 91, 37, 0.22)` | `rgba(143, 169, 242, 0.28)` |
| `--signal-bg` | `rgba(168, 72, 42, 0.1)` | `rgba(232, 145, 108, 0.13)` | `rgba(31, 111, 92, 0.1)` | `rgba(154, 91, 37, 0.1)` | `rgba(143, 169, 242, 0.13)` |
| `--signal-border` | `rgba(168, 72, 42, 0.26)` | `rgba(232, 145, 108, 0.3)` | `rgba(31, 111, 92, 0.26)` | `rgba(154, 91, 37, 0.26)` | `rgba(143, 169, 242, 0.3)` |
| `--star-bg` | `rgba(122, 101, 16, 0.1)` | `rgba(226, 178, 79, 0.13)` | `rgba(135, 92, 14, 0.1)` | `rgba(111, 106, 0, 0.1)` | `rgba(230, 194, 108, 0.13)` |
| `--star-border` | `rgba(122, 101, 16, 0.26)` | `rgba(226, 178, 79, 0.3)` | `rgba(135, 92, 14, 0.26)` | `rgba(111, 106, 0, 0.26)` | `rgba(230, 194, 108, 0.3)` |
| `--ok-bg` | `rgba(46, 107, 69, 0.1)` | `rgba(111, 201, 156, 0.13)` | `rgba(47, 122, 31, 0.1)` | `rgba(43, 110, 76, 0.1)` | `rgba(115, 207, 166, 0.13)` |
| `--ok-border` | `rgba(46, 107, 69, 0.26)` | `rgba(111, 201, 156, 0.3)` | `rgba(47, 122, 31, 0.26)` | `rgba(43, 110, 76, 0.26)` | `rgba(115, 207, 166, 0.3)` |
| `--danger-bg` | `rgba(169, 31, 72, 0.1)` | `rgba(242, 120, 138, 0.13)` | `rgba(178, 58, 48, 0.1)` | `rgba(173, 47, 59, 0.1)` | `rgba(243, 130, 142, 0.13)` |
| `--danger-border` | `rgba(169, 31, 72, 0.26)` | `rgba(242, 120, 138, 0.3)` | `rgba(178, 58, 48, 0.26)` | `rgba(173, 47, 59, 0.26)` | `rgba(243, 130, 142, 0.3)` |
| `--specular-top` | `inset 0 1px 0 rgba(255, 255, 255, 0.85)` | `inset 0 1px 0 rgba(255, 255, 255, 0.06)` | `inset 0 1px 0 rgba(255, 255, 255, 0.85)` | `inset 0 1px 0 rgba(255, 255, 255, 0.85)` | `inset 0 1px 0 rgba(200, 215, 255, 0.07)` |
| `--shadow-card` | `0 1px 2px rgba(22, 21, 19, 0.04)` | `0 1px 2px rgba(0, 0, 0, 0.30)` | `0 1px 2px rgba(23, 33, 27, 0.04)` | `0 1px 2px rgba(36, 30, 24, 0.04)` | `0 1px 2px rgba(2, 5, 12, 0.30)` |
| `--shadow-card-hover` | `0 8px 22px rgba(22, 21, 19, 0.08), 0 2px 5px rgba(22, 21, 19, 0.04)` | `0 10px 26px rgba(0, 0, 0, 0.44), 0 2px 6px rgba(0, 0, 0, 0.30)` | `0 8px 22px rgba(23, 33, 27, 0.08), 0 2px 5px rgba(23, 33, 27, 0.04)` | `0 8px 22px rgba(36, 30, 24, 0.08), 0 2px 5px rgba(36, 30, 24, 0.04)` | `0 10px 26px rgba(2, 5, 12, 0.44), 0 2px 6px rgba(2, 5, 12, 0.30)` |
| `--shadow-stage` | `0 1px 2px rgba(22, 21, 19, 0.04), 0 8px 28px rgba(22, 21, 19, 0.05)` | `0 2px 6px rgba(0, 0, 0, 0.45), 0 14px 36px rgba(0, 0, 0, 0.40)` | `0 1px 2px rgba(23, 33, 27, 0.04), 0 8px 28px rgba(23, 33, 27, 0.05)` | `0 1px 2px rgba(36, 30, 24, 0.04), 0 8px 28px rgba(36, 30, 24, 0.05)` | `0 2px 6px rgba(2, 5, 12, 0.45), 0 14px 36px rgba(2, 5, 12, 0.40)` |
| `--shadow-float` | `0 12px 36px rgba(22, 21, 19, 0.12), 0 2px 6px rgba(22, 21, 19, 0.06)` | `0 18px 48px rgba(0, 0, 0, 0.58), 0 2px 8px rgba(0, 0, 0, 0.40)` | `0 12px 36px rgba(23, 33, 27, 0.12), 0 2px 6px rgba(23, 33, 27, 0.06)` | `0 12px 36px rgba(36, 30, 24, 0.12), 0 2px 6px rgba(36, 30, 24, 0.06)` | `0 18px 48px rgba(2, 5, 12, 0.58), 0 2px 8px rgba(2, 5, 12, 0.40)` |
| `--shadow-popover` | `0 10px 28px rgba(22, 21, 19, 0.10), 0 0 0 1px var(--line)` | `0 14px 36px rgba(0, 0, 0, 0.50), 0 0 0 1px var(--line-strong)` | `0 10px 28px rgba(23, 33, 27, 0.10), 0 0 0 1px var(--line)` | `0 10px 28px rgba(36, 30, 24, 0.10), 0 0 0 1px var(--line)` | `0 14px 36px rgba(2, 5, 12, 0.50), 0 0 0 1px var(--line-strong)` |
| `--grain-opacity` | `0.028` | `0.04` | `0.026` | `0.032` | `0.045` |
| `--chart-1` | `#a8482a` | `#e8916c` | `#1f6f5c` | `#9a5b25` | `#8fa9f2` |
| `--chart-2` | `#2f6e73` | `#5fc3b4` | `#2f6496` | `#2a6f68` | `#62c6bd` |
| `--chart-3` | `#a37812` | `#dcb45a` | `#93650d` | `#2b5b84` | `#e1bd66` |
| `--chart-4` | `#8b8071` | `#9aa7b8` | `#7a6f8e` | `#857563` | `#c4a88f` |
| `--chart-5` | `#7d4a68` | `#d68fb0` | `#a5503f` | `#6e7a26` | `#e092b4` |
| `--syn-keyword` | `#9a3d1f` | `#f0a27a` | `#1f6f5c` | `#9a5b25` | `#9fb6f5` |
| `--syn-string` | `#2f6b3f` | `#9fd39a` | `#3b6a2c` | `#2d6a4f` | `#9fd8b0` |
| `--syn-number` | `#7f5600` | `#e8c37c` | `#8a5a12` | `#7a5200` | `#e8c37c` |
| `--syn-comment` | `#6b665e` | `#96948d` | `#5a6b60` | `#6e6050` | `#8b95a8` |
| `--syn-fn` | `#2b5d84` | `#93c2e6` | `#245d86` | `#26597a` | `#7fd0e2` |
| `--code-stage` | `#1d1b18` | `#0e0e0d` | `#16211b` | `#221c16` | `#0b0f15` |
| `--code-ink` | `#ece8df` | `#e6e4de` | `#e4ece6` | `#efe7da` | `#e1e7f1` |
| `--code-syn-keyword` | `#f0a27a` | `#f0a27a` | `#8fd3bd` | `#ecac78` | `#9fb6f5` |
| `--code-syn-string` | `#a9d5a0` | `#9fd39a` | `#b8d99a` | `#acd3a2` | `#9fd8b0` |
| `--code-syn-number` | `#e8c37c` | `#e8c37c` | `#e8c37c` | `#e6c57e` | `#e8c37c` |
| `--code-syn-comment` | `#9a948a` | `#96948d` | `#8fa096` | `#a19582` | `#8b95a8` |
| `--code-syn-fn` | `#9fc5e8` | `#93c2e6` | `#a3c8e6` | `#a0c4e2` | `#7fd0e2` |

**主题无关的全局令牌**：`--ease-spring: cubic-bezier(0.16, 1, 0.3, 1)`、动效、圆角、层级、字号令牌见 §3、§4。`--mobile-nav-h` 由 `3.5rem` 改为 **`4rem`**（56px 胶囊 + 8px 悬浮间隙，见 §5.9）。

### 2.4 WCAG 2.1 对比度矩阵（Python 实算）

公式：相对亮度采用 WCAG 2.1 定义（sRGB 线性化阈值 0.03928，与 `musicTint.test.ts` 完全一致）；对比度 = (L1 + 0.05) / (L2 + 0.05)。半透明色先按浏览器方式合成到真实背景上再计算。

**门禁结果：540 项门禁（文本 385 项，非文本与结构 155 项），失败 0 项。** 校验脚本直接从本文 §2.3 表格解析五个主题的令牌，再逐格复算下表全部 95 个数值，结果与发布值一致。装饰性分隔线（`--line`、`--line-strong`）只记录、不门禁。

| 前景 / 背景 | light | dark | sage | sand | midnight | 门槛 |
|---|---:|---:|---:|---:|---:|---|
| `--ink` / `--bg-canvas` | 17.02 | 15.86 | 15.46 | 15.41 | 15.43 | ≥ 4.5 |
| `--ink` / `--bg-surface` | 18.09 | 14.74 | 16.21 | 16.23 | 14.32 | ≥ 4.5 |
| `--ink` / `--bg-elevated` | 18.25 | 13.49 | 16.54 | 16.48 | 13.04 | ≥ 4.5 |
| `--ink-2` / `--bg-canvas` | 7.13 | 7.88 | 6.57 | 7.20 | 8.54 | ≥ 4.5 |
| `--ink-2` / `--bg-surface` | 7.58 | 7.32 | 6.89 | 7.58 | 7.92 | ≥ 4.5 |
| `--ink-2` / `--bg-elevated` | 7.64 | 6.70 | 7.03 | 7.70 | 7.21 | ≥ 4.5 |
| `--ink-3` / `--bg-canvas` | 5.31 | 6.17 | 5.30 | 5.69 | 6.17 | ≥ 4.5 |
| `--ink-3` / `--bg-surface` | 5.65 | 5.74 | 5.55 | 5.99 | 5.72 | ≥ 4.5 |
| `--ink-3` / `--bg-elevated` | 5.70 | 5.25 | 5.67 | 6.08 | 5.21 | ≥ 4.5 |
| `--accent-fg` / `--accent` | 18.09 | 15.59 | 5.89 | 5.30 | 11.95 | ≥ 4.5 |
| `--signal-fg` / `--signal` | 5.74 | 7.62 | 5.89 | 5.30 | 8.23 | ≥ 4.5 |
| `--signal` / min(canvas, surface, elevated) | 5.40 | 6.61 | 5.63 | 5.04 | 6.83 | ≥ 4.5 |
| `--star` / min(canvas, surface, elevated) | 5.30 | 8.14 | 5.50 | 5.25 | 9.21 | ≥ 4.5 |
| `--ok` / min(canvas, surface, elevated) | 5.93 | 7.98 | 5.00 | 5.71 | 8.39 | ≥ 4.5 |
| `--danger` / min(canvas, surface, elevated) | 6.58 | 5.95 | 5.54 | 6.05 | 6.29 | ≥ 4.5 |
| `--focus-ring` / min(canvas, surface, elevated) | 5.40 | 6.61 | 5.63 | 5.04 | 6.83 | ≥ 3.0 |
| `--line-control` / min(canvas, surface, elevated) | 3.33 | 3.36 | 3.25 | 3.41 | 3.44 | ≥ 3.0 |
| `--chart-1..5` / min(canvas, surface, elevated) | 3.61 | 6.39 | 4.37 | 4.16 | 6.70 | ≥ 3.0 |
| `--syn-*` / min(surface, rail) | 5.08 | 5.74 | 4.95 | 4.51 | 5.72 | ≥ 4.5 |
| `--code-syn-*` / `--code-stage` | 5.71 | 6.36 | 6.03 | 5.73 | 6.37 | ≥ 4.5 |
| `--code-ink` / `--code-stage` | 14.05 | 15.19 | 13.76 | 13.74 | 15.46 | ≥ 7.0 |
| 三级墨色 / `--bg-glass-strong` 叠在 canvas、纯黑、纯白之上（最差） | 4.94 | 4.64 | 4.85 | 5.11 | 4.69 | ≥ 4.5 |
| 三级墨色 / 全部表面 + 纸纹最坏情况 | 4.78 | 4.69 | 4.68 | 4.75 | 4.58 | ≥ 4.5 |
| `--ink-2` / 12% 音乐色调（871 种封面色最差值） | 5.57 | 5.30 | 5.19 | 5.68 | 5.93 | ≥ 4.5 |
| `--ink` / 28% Hero 色调（最差） | 9.17 | 6.93 | 8.59 | 8.56 | 7.29 | ≥ 4.5 |
| 图表五色两两最小 ΔOKLab | 0.093 | 0.097 | 0.084 | 0.084 | 0.096 | ≥ 0.08 |
| 语义色（signal/ok/star/danger）两两最小 ΔOKLab | 0.091 | 0.081 | 0.092 | 0.092 | 0.177 | ≥ 0.08 |

补充说明：

- **语义色作文字落在自身 10% 胶囊上**（例如 `--ok` 在 `--ok-bg` 上）全部 ≥ 4.5:1，最低为 sage `--ok` 4.59:1。
- **玻璃最坏情况**：浮层下方可能是任意图片，因此同时用纯黑、纯白作背景合成验证；深色主题因此把玻璃不透明度定为 0.86/0.94（0.80/0.92 时 `--ink-2` 落在纯白上方只有 3.77:1，已被门禁拦下并修正）。
- **`musicTint` 护栏仍成立**：现有测试要求“28% 强色调上 `--ink-2` 并非处处达标”（最差值必须 < 4.5），五主题最差值为 **3.65**，因此 Hero 文案只能用 `--ink` 的规则继续有效。
- **light 的 signal 与 danger** 同属红色系，ΔOKLab 0.091 是红色系能取得的上限附近；规定危险操作**永远同时带图标与动词**（如“删除”），不单靠颜色区分。

### 2.5 现状缺陷 → M18 修复对照

| 缺陷 | 现状（实算） | M18 | 涉及位置 |
|---|---|---|---|
| 焦点环几乎不可见 | 合成后 1.62–2.15:1（四主题） | 5.04–6.83:1 实色环 + 光晕 | `index.css` `:focus-visible`、`Button`、`SegmentedPill` |
| 浅色评分/成功文字不达标 | `--star` 3.30:1、`--ok` 3.54:1 | 5.30:1、5.93:1 | 评分 `★n`、收入数字、成功提示 |
| 行内代码不达标 | `--star` 落在 `--bg-well`：3.25:1 | `--ink` / `--bg-well` ≥ 16:1 | `.weft-prose code` |
| 深色过滤计数徽章 | 白字在 `#60a5fa`：2.54:1 | `--signal-fg` / `--signal` 7.62:1 | `TopLibraryControls.tsx:140` |
| sage 选中≈成功 | ΔOKLab 0.038 | 0.092 | sage `--ok` |
| sand 选中≈评分 | ΔOKLab 0.022 | 0.092 | sand `--star` |
| Tailwind 默认蓝 | 16 处字面量 / 11 个文件 + 3 个令牌 | 0 | 主题色板常量、图表回退值、欢迎画布色点 |
| `--bg-elevated` 层级颠倒 | 别名到 `--bg-rail`（比 surface 暗） | 真实令牌（比 surface 亮或等亮） | 全部弹层 |

### 2.6 Wave 0 迁移说明

1. 用附录 B 的 CSS 块整体替换 `studio/src/index.css` 中四个主题块，追加 `midnight`；保留 M17 音乐层（`.music-*`）与 `@supports not (color-mix…)` 回退。
2. `studio/src/state/ui.ts`：`StudioTheme` 增加 `'midnight'`，`STUDIO_THEMES` 顺序为 `light, dark, sage, sand, midnight`，`loadInitialTheme()` 接受 `'midnight'`（`darkroom` 仍映射到 `dark`，未知值回落 `light`）。
3. 主题名文案：`theme.midnight` = `午夜石青` / `Midnight Slate`；其余四个名称不变。
4. `musicTint.test.ts` 的 `THEMES` 夹具同步为上表值并加入 `midnight`（属于 3 处有意测试更新之一）。
5. 新增 `studio/src/design/themeContrast.test.ts`：直接解析 `index.css` 五个主题块，复用附录 A 的算法做门禁。

### 2.7 共享色板与阶段色（Wave 0 种子）

审计发现，用户可选的“身份色”（话题、智能文件夹、标签组、搜索色卡、欢迎画布色点）和资产阶段色点散落在 7 个文件的局部常量里——这正是 `#2563eb` 字面量的主要来源，并且它们不随主题变化。M18 把两者收为 Wave 0 的两个共享模块，各泳道只引用、不再自定义。

**`studio/src/design/swatches.ts`：12 枚纸感身份色**（主题无关；作为非文本 UI 在五个主题共 15 个 canvas/surface/elevated 表面上均 ≥ 3:1；两两 ΔOKLab ≥ 0.090；相邻色相交替两档明度，避免 30° 邻色难以分辨）

| # | 名称 · Name | Hex | OKLCH（L C h） | 15 个表面上的最低对比度 |
|---|---|---|---|---:|
| 1 | 陶土 · Terracotta | `#ab5a4a` | 0.560 0.110 32° | 3.21 |
| 2 | 赭石 · Ochre | `#bc7c40` | 0.640 0.110 62° | 3.21 |
| 3 | 芥黄 · Mustard | `#8c7210` | 0.560 0.110 92° | 3.39 |
| 4 | 苔绿 · Moss | `#819648` | 0.640 0.108 122° | 3.07 |
| 5 | 鼠尾草 · Sage | `#3a8753` | 0.560 0.110 152° | 3.57 |
| 6 | 松石 · Teal | `#1c9f8f` | 0.634 0.108 182° | 3.06 |
| 7 | 湖蓝 · Lake | `#098395` | 0.560 0.096 212° | 3.51 |
| 8 | 雾蓝 · Mist | `#4894c9` | 0.640 0.110 242° | 3.08 |
| 9 | 石青 · Azurite | `#5e6fb5` | 0.560 0.110 272° | 3.31 |
| 10 | 藤紫 · Wisteria | `#997bc4` | 0.640 0.110 302° | 3.27 |
| 11 | 梅灰 · Plum | `#9a5b91` | 0.560 0.110 332° | 3.20 |
| 12 | 胭脂 · Rouge | `#c36e87` | 0.640 0.110 2° | 3.32 |

使用规则：色点直径 ≥ 8px，选中态加 2px `--focus-ring` 外环；色点永远配名称（`aria-label` 使用上表中英文名）；作为大面积底色时只能以 ≤ 12% 混入 `--bg-surface`。已存储的旧颜色值（例如用户以前选的 `#2563eb`）照常显示，M18 只替换“可选项”。

**`studio/src/design/stageColors.ts`：资产与项目共用的阶段色**（资产阶段 spark → monetized 与项目阶段 idea → monetized 共用一张表；五个主题实测最低 3.21:1、阶段两两 ΔOKLab ≥ 0.098）

| 阶段（沿用现有文案键 `stage.*`） | 资产 / 项目 | 颜色 | 说明 |
|---|---|---|---|
| 收集箱 · Spark / 构想 · Idea | spark / idea | `var(--ink-3)` | 未加工，随主题的中性色 |
| 已整理 · Curated | curated | 石青 `#5e6fb5` | 冷静的“已挑选” |
| 实现中 · Building | building | 陶土 `#ab5a4a` | 温暖的“进行中” |
| 已落地 · Realized | realized | 鼠尾草 `#3a8753` | 完成 |
| 已变现 · Monetized | monetized | 赭石 `#bc7c40` | 价值 |

阶段色只用于圆点、细条与图例，旁边总有阶段名称；它取代 `AssetCardPreview.tsx` 里写死的五个十六进制值（含近似默认蓝的 `#2D6AE6`）。

---

## 3. 字体、版心与编辑阅读系统

### 3.1 字体栈（零网络字体，Local-first）

Weft 是本地优先应用，**不下载任何网络字体**（离线可用、零隐私外泄、零首屏闪烁）。三套字体栈全部依赖系统字体，拉丁字形优先命中前段字体，中文字形自然回落到后段中文字体：

| 令牌 | 字体栈 | 用途 |
|---|---|---|
| `--font-sans` | `-apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", "PingFang SC", "Hiragino Sans GB", "Noto Sans SC", "Microsoft YaHei", sans-serif` | 全部 UI、默认正文 |
| `--font-serif` | `ui-serif, "New York", "Iowan Old Style", "Charter", Georgia, "Songti SC", "Noto Serif SC", "Source Han Serif SC", "STSong", serif` | 杂志衬线阅读模式、封面标题、歌词海报 |
| `--font-mono` | `ui-monospace, "SF Mono", SFMono-Regular, "JetBrains Mono", Menlo, Monaco, Consolas, "Noto Sans Mono CJK SC", monospace` | 代码、键帽、数字徽章、手稿等宽模式 |

中英配对原则：衬线模式下拉丁用 New York / Iowan / Charter（编辑气质、x 高度适中），中文用宋体系（Songti SC / 思源宋体）；两者笔画粗细接近，混排不“跳”。无衬线模式拉丁用 SF Pro，中文用苹方。

### 3.2 UI 字号阶梯（9 级，替代现有 22 种写法）

| 令牌 | 字号 / 行高 | 字重与字距 | 用途 | 合并的旧写法 |
|---|---|---|---|---|
| `--text-micro` | 10 / 14px | 600，大写，`+0.06em`（仅拉丁） | 分组小标题、数字徽章 | `9px`、`9.5px`、`10px` |
| `--text-meta` | 11 / 16px | 450 | 元信息、时间、键帽 | `10.5px`、`11px` |
| `--text-ui` | 12 / 18px | 450–500 | 紧凑 UI、按钮 xs/sm | `11.5px`、`text-xs`、`12px` |
| `--text-body` | 13 / 20px | 400 | UI 正文、列表行 | `12.5px`、`13px`、`13.5px`（UI 场景） |
| `--text-emph` | 14 / 21px | 500–600 | 卡片标题、行标题 | `text-sm`、`14px` |
| `--text-title` | 16 / 24px | 600 | 卡片标题、弹窗标题（衬线 `.at-title`） | `15px`、`text-base`、`16px` |
| `--text-section` | 20 / 28px | 600，`-0.01em` | 页面标题（`PageFrame` h1，衬线 `.at-section`）、分区标题 | `text-lg`、`text-xl` |
| `--text-hero` | 28 / 34px | 650，`-0.02em` | 专辑 Hero、文档 H1 | `text-2xl`、`24px` |
| `--text-display` | 44 / 48px | 700，`-0.035em` | Listen Now 展示标题、封面标题 | `text-4xl`…`text-7xl`（M18 上限 44px） |

规则：负字距只作用于拉丁（`:lang(en)` 或纯拉丁标题）；中文标题字距 0，避免挤压。数字一律 `tabular-nums`（计数、时长、时间戳、页码）。

### 3.3 文档阅读排版（仅作用于 `/build` 文档画布 `.weft-doc`）

`.weft-prose` 在 AI 气泡、灯箱、检视栏等处继续使用紧凑尺寸；只有 Build 文档画布读取用户的排版偏好（`weft-doc-typography:v1`）。

| 档位 | 正文 | 行高 | 段距 | H1 / H2 / H3 |
|---|---|---|---|---|
| 紧凑 Compact | 14px | 1.65 | 0.75em | 1.75 / 1.375 / 1.125em |
| 舒适 Comfortable（默认） | 16px | 1.72 | 0.8em | 同上 |
| 宽松 Generous | 18px | 1.75 | 0.85em | 同上 |

| 版心 Measure | 宽度 | 16px 时中文每行 | 说明 |
|---|---|---|---|
| 窄 Narrow | 680px | ≈ 42 字 | 最佳中文长文阅读（35–45 字/行） |
| 宽 Wide（默认，等于现状 Live 版心） | 820px | ≈ 51 字 | 兼顾表格与图片 |
| 满 Full | 100%（两侧 48px） | — | 宽表格、画布导出 |

字体族：Sans（现代无衬线）、Serif（杂志衬线）、Mono（手稿等宽）。默认 **Sans · 舒适 · 820px**，与现状版心一致，仅正文从 13.5px 提升到 16px。

### 3.4 中文排印细则

- `line-break: strict`：避免行首出现闭合标点；`overflow-wrap: anywhere` 只用于 URL 与长代码。
- 渐进增强：`text-autospace: normal`（中英文自动间距）、`text-spacing-trim: normal`（全角标点挤压）、Safari 下 `hanging-punctuation: allow-end`；不支持的浏览器保持原样，**绝不**通过插入空格字符模拟。
- 中文正文不加负字距、不使用斜体（衬线模式的强调改为加粗或下划点 `text-emphasis`）。
- 引号与破折号随语言：中文 `“”`、`——`；英文 `“”`、`—`。

### 3.5 数字与等宽

计数、时长（`3:42`）、文件大小、采样率（`24-bit / 96 kHz`）、热力图日期统一 `tabular-nums`；等宽字体只用于代码、键帽、查询语法、哈希与路径，不用于普通数字。

---

## 4. 表面物理、纸纹与动效契约

### 4.1 表面阶梯与玻璃配方

| 层 | 令牌 | 材质 | 典型元素 |
|---|---|---|---|
| 0 桌面 | `--bg-shell` | 纸（可选纸纹） | 浮动卡片之间的缝隙 |
| 1 侧栏 | `--bg-rail` / `weft-glass` | 玻璃（`blur(18px) saturate(1.15)`） | LeftRail、表头 |
| 2 页面 | `--bg-canvas` + `.weft-paper` | 纸 + 纸纹 | 页面背景、画布 |
| 3 卡片 | `--bg-surface` | 纸 | 资产卡、输入框 |
| 4 浮层 | `--bg-elevated` / `weft-glass-float` | 实色或强玻璃（`blur(24px) saturate(1.5)`） | 菜单、弹层、胶囊、抽屉 |

玻璃只给**漂浮**元素：顶栏、侧栏、底部胶囊、悬停抽屉、Tooltip 之外的浮层。滚动内容区、卡片网格内部**禁止** `backdrop-filter`（防止滚动时 GPU 重算模糊）。所有玻璃都带 `--specular-top` 1px 顶部高光。

### 4.2 纸纹配方（零资源、零脚本、零滚动卡顿）

每个主题在自身块内定义 `--grain-url`，SVG 内联、不透明度烘焙进图块（CSS 变量无法进入 data URI，因此每主题一份）：

```css
/* light：opacity 0.028；dark 0.04；sage 0.026；sand 0.032；midnight 0.045 */
[data-theme="light"] {
  --grain-url: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='g'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0.333 0.333 0.333 0 0 0.333 0.333 0.333 0 0 0.333 0.333 0.333 0 0 0 0 0 0 1'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23g)' opacity='0.028'/%3E%3C/svg%3E");
}

@layer components {
  .weft-paper {
    background-image: var(--grain-url);
    background-size: 160px 160px;
    background-repeat: repeat;
    /* 不使用 background-attachment: fixed —— fixed 会让滚动时整屏重绘 */
  }
}

@media print, (forced-colors: active) {
  .weft-paper { background-image: none; }
}
```

- `feColorMatrix` 把噪声压成**不透明灰度**（alpha 固定为 1），强度完全由 `opacity` 决定，对比度模型可精确推导：浅色纸面最坏变暗 α、深色纸面最坏变亮 α，§2.4 已按此最坏情况验算。
- 静态背景图只栅格化一次并被缓存：无动画、无 `fixed`、不拦截指针事件、不新增 DOM、不创建层叠上下文。
- **只允许显式挂载**：`PageFrame` 根、`LibraryPage` 画布、`MusicPage` 根、Build 文档画布、`SpatialCanvas` 舞台、LeftRail。禁止嵌套（`.weft-paper .weft-paper` 会叠加两层错位噪声），由 M18 回归测试检查。
- `--grain-opacity` 数值令牌同时保留，供文档与测试读取。

### 4.3 圆角、层级与间距尺度

**圆角（10 个语义令牌，替代 25 种写法）**

| 令牌 | 值 | 用途 |
|---|---|---|
| `--radius-micro` | 4px | 键帽、复选框、行内代码 |
| `--radius-chip` | 6px | 行内引用芯片、标签、菜单项 |
| `--radius-control-sm` | 8px | xs 按钮、分段滑块 |
| `--radius-control` | 10px | sm/md 按钮、输入框、分段轨道 |
| `--radius-card` | 14px | 资产卡（媒体同半径全出血）、普通卡片、弹层、Toast |
| `--radius-stage` | 16px | 外壳浮动舞台（中央舞台、侧栏、检视栏） |
| `--radius-overlay` | 18px | 模态框、悬停抽屉、命令面板 |
| `--radius-art` | 20px | 网格中的专辑封面（测试锁定） |
| `--radius-sheet` | 28px | 底部 Sheet 顶角、全屏播放器封面（测试锁定） |
| `--radius-pill` | 9999px | 胶囊、底部 Dock、头像 |

**层级（命名层，测试锁定的值全部保留）**

| 层 | z | 元素 |
|---|---|---|
| 卡内浮层 | 10 | 卡片悬停条、复选框 |
| 页面头 | 20 | `<header>`（`relative z-20`） |
| 画布工具 | 25 | 画布底部工具条 |
| 边缘感应 | 30 | 边缘感应区与拉手、小地图 |
| 悬停抽屉 | 40 | 左右 peek 抽屉 |
| 批量 Dock | 45 | `LibraryBatchDock` |
| 手机标签栏 | 50 | `MobileBottomNav` |
| 迷你播放器 | 55 | `FloatingMiniPlayer` |
| Quick Look 桌面（嵌入舞台） | 58 | `AssetLightbox` 桌面态，令牌 `--z-lightbox-stage`：在 `<main>` 内 `absolute inset-0`，位于迷你播放器之上、Agent 胶囊之下，与全局右侧栏并排而不覆盖它 |
| Agent 胶囊 | 60 | `FloatingAgentBar` |
| **Quick Look 手机（全屏）** | **65** | `AssetLightbox` 手机态（`fixed inset-0`，检视栏为底部 Sheet；修复被 Dock 盖住） |
| 手机抽屉 / 斜杠菜单 | 70 | 手机右侧 AI 抽屉、`MarkdownSlashMenu` |
| Sheet | 72 | `NowPlayingSheet`、`MobileBottomSheet`、手机导航抽屉 |
| 模态 | 75 | `Modal`、修订抽屉 |
| 弹层 | 80–82 | 过滤弹层（80）、画布菜单与弹层（82） |
| 通知与右键菜单 | 85 | `ToastViewport`、`ContextMenu` |

**间距**：4px 基线，常用 `4 / 8 / 12 / 16 / 24 / 32 / 48`；页面边距桌面 24px、手机 16px；分区节奏 32px（现有 28px 允许保留到所在文件被改动时）；卡内边距 12px（标准）/ 16px（Hero）。

### 4.4 动效分级

| 档位 | 进入 | 退出（×0.7） | 曲线 | 适用 |
|---|---|---|---|---|
| 微 Micro | 120ms | 84ms | `--ease-spring` | 悬停、按压（主按钮 `scale(0.97)`，次按钮 `scale(0.98)`）、开关、芯片、复选框、Tooltip 淡入 |
| 浮层 Popover | 180ms | 126ms | `--ease-spring` | 菜单、弹层、命令面板、分段滑块、卡片悬浮上移 2px |
| 抽屉 Drawer | 260ms | 182ms | `--ease-spring` | 侧边抽屉、检视栏、Dock 位移、Toast 展开 |
| 页签 Sheet | 320ms | 224ms | `--ease-sheet` | 底部 Sheet、全屏播放器、手机资产详情 |

环境动画（非交互）：流体光斑 24s 漂移、黑胶 1.8s/圈、均衡器（沿用）、骨架屏流光 1.4s——全部在 reduced-motion 下静止。

```css
:root {
  --dur-micro: 120ms; --dur-popover: 180ms; --dur-drawer: 260ms; --dur-sheet: 320ms;
  --ease-spring: cubic-bezier(0.16, 1, 0.3, 1);
  --ease-sheet: var(--ease-spring);
}
```

#### Studio 外壳与指针反馈

- 外壳和画布使用当前主题的静态纸纹与低饱和径向光。顶栏和侧栏叠加 1px 渐变受光边。强制色模式保留系统焦点和当前项标记。
- 导航用 `useRailIndicator` 读取滚动容器内的偏移，侧栏光条和手机底栏底片在 260ms 内平移到当前项。筛选条件重叠时，当前可见文件夹优先，其次是内置查询、智能文件夹、最近排序。
- `weft-reveal` 与 `weft-reveal-body` 在标题和内容挂载时上移 8px，淡入并从 4px 模糊恢复清晰。内容晚 40ms 开始。不要给路由出口、输入框或虚拟列表增加动画用的 key。
- 将 `Spotlight` 放在 `weft-card-interactive` 卡片的直接子层，图标或角标可加 `weft-depth`。鼠标移入时，表面与 1px 内缘分别平移光斑，高光只扫过一次。卡片每轴最多倾斜 2°，角标位移不超过 2px。
- 主操作用 `MagneticFace` 包裹按钮内容，外层按钮保持原点击范围。横向跟随最多 2.5px，纵向最多 1.5px。普通列表用 `weft-entry`，箭头加 `weft-entry-arrow`。
- `usePointerMotion` 全局只保留一个待执行帧。每帧读取一次当前目标尺寸，更新局部 CSS 变量。滚动、拖动、失焦和离开目标时清理。尺寸直接更新，动画仅使用变换、透明度和滤镜。
- 系统或应用任一减弱动效选项生效时，取消入场、倾角、追光、磁吸和扫光。触屏不追踪指针，键盘仍可操作预览和卡内控件。

Tooltip 时序：指针悬停 500ms 后出现；800ms 内移到下一个触发器时 0ms 出现（暖启动）；键盘聚焦立即出现。

### 4.5 SegmentedPill 滑动指示器几何

```
┌────────────────────────────────────────────┐  轨道：高 28px（sm）/ 24px（xs），内边距 2px
│ ╭──────────╮                                │       半径 --radius-control，底 --bg-well，1px --line
│ │  ◉ 网格  │   ☰ 列表        ▦ 拼贴          │  滑块：绝对定位 top 2px，高 = 轨道内高
│ ╰──────────╯                                │       left = 当前按钮 offsetLeft，width = offsetWidth
└────────────────────────────────────────────┘       半径 --radius-control-sm，底 --bg-surface（深色 --bg-elevated）
```

- 分段底片用 `translateX(x)` 平移 180ms，曲线取 `--ease-spring`。宽度直接取当前按钮的实测值，首次渲染不做过渡。
- 用 `ResizeObserver` 监听轨道（字体加载、语言切换、计数变化都会改宽度）。
- 按钮透明并位于滑块之上；激活态 `--ink` 字重 500，非激活 `--ink-2`。
- 键盘：保留 `aria-pressed`（兼容现有测试），增加左右方向键漫游焦点。
- 减少动态：滑块直接跳到目标位置。

### 4.6 Sonner 式叠层 Toast 几何

| 项 | 规格 |
|---|---|
| 锚点 | 桌面右下 `right 16px`，`bottom` 由 `useDockStack()` 给出（迷你播放器在右列时位于其上方 8px）；手机底部居中，`bottom: calc(var(--mobile-nav-h) + env(safe-area-inset-bottom) + 12px)`，宽 `calc(100vw - 32px)` |
| 宽度 | 桌面 356px |
| 收起叠层 | 最多显示 3 张；第 i 张（i = 1, 2）`translateY(-10px × i) scale(1 - 0.05 × i)`，不透明度 0.92 / 0.84；更旧的隐藏但保留（store 上限 5） |
| 展开 | 悬停或焦点进入时按真实高度 + 8px 间距展开，260ms 抽屉档 |
| 计时 | 信息/成功 4200ms，警告 6000ms，错误 8000ms；展开或页面隐藏时暂停 |
| 语义 | 错误 `role="alert"`（assertive），其余 `role="status"`；关闭按钮使用本地化 `aria-label`（修复硬编码英文） |
| 手势 | 向右滑动超过自身宽度 45% 或速度 > 0.5px/ms 关闭 |

### 4.7 底部 Sheet 手势阈值（`useSwipeDismiss`）

| 参数 | 值 |
|---|---|
| 触发区域 | 抓手条 + 头部，命中高度 ≥ 44px |
| 跟手 | `translateY = max(0, dy)`；向上拖动阻尼 `0.2 × dy` |
| 关闭条件 | 释放时 `dy > 90px` 或向下速度 `> 0.5px/ms` |
| 关闭动画 | 224ms（Sheet 档 ×0.7）移出到 `translateY(100%)` |
| 回弹 | 320ms `--ease-sheet` 回到 0 |
| 遮罩 | 不透明度随拖动进度线性下降：`0.35 × (1 - dy / sheetHeight)` |
| 冲突处理 | 内容区滚动到顶部（`scrollTop === 0`）时向下拖动才交给手势 |

### 4.8 减少动态效果回退表（系统偏好和 Studio 减弱动画）

| 动效 | 默认 | 回退 |
|---|---|---|
| 抽屉、Sheet、Dock 位移 | 位移 + 弹簧 | 120ms 透明度淡入淡出 |
| 卡片悬浮上移、媒体放大 | `translateY(-2px)`、`scale(1.03)` | 无位移，仅阴影变化 |
| 分段滑块 | 滑动 | 直接跳位 |
| Toast 叠层展开 | 位移展开 | 直接全部展开 |
| 黑胶旋转、流体光斑、频谱 | 持续动画 | 静止帧（频谱停在最后一帧或峰值轮廓） |
| 骨架屏流光 | 1.4s 流光 | 静态 `--bg-well` 底色 |
| 状态呼吸点、Agent 进度点 | 脉冲 | 静止实心点 |
| 页面平滑滚动（大纲跳转） | `smooth` | `auto` |

### 4.9 页面内容按所在列的宽度布局（容器查询，而非窗口断点）

页面内容拿到的宽度不是窗口宽度，而是窗口减去左栏（约 216px）和右抽屉（默认 340px，可拖到 680px）。`sm:`/`md:`/`lg:`/`xl:`/`2xl:` 按**窗口**计算，所以在 1440px 窗口里、右抽屉 680px 时，页面只有约 544px，`xl:grid-cols-3` 仍会挤出三列卡片，`hidden lg:inline` 的标签会逐字折行。

| 范围 | 规则 |
|---|---|
| 页面内容（`features/**`） | 用 Tailwind v4 容器变体（`@md:`、`@2xl:`、`@min-[650px]:`），把 `@container` 放在**叶子布局容器**上；需要 JS 决定的（哪些面板存在、哪些折叠成 Sheet）用 `useElementWidth`（`ResizeObserver`，参照 `useDockStack`） |
| 外壳（`app/**`）与手机/桌面切换 | 保持按视口：`max-md:`、`@media (max-width: 767px)` |
| 阅读器 `.weft-reader-stage`、`library-tools` 等 CSS 文件 | 用 `container:` 命名容器和 `@container name (…)` 查询，流体字号与留白用 `cqw` 而不是 `vw` |
| 禁止 | 在舞台 `<main>`、`PageFrame`、页面根上放 `container-type`：容器会让 auto 宽度的 flex 子项塌成约 2px、让子元素外边距不再穿透，影响其内所有页面；早期容器查询草案还让容器成为 `position: fixed` 后代的包含块（Chromium 159 实测不会，桌面壳所用的系统 WebKit 未实测）。浮层一律 portal 到 `document.body`，叶子容器就不会影响它们 |

回归门禁：`src/design/layoutContainerContract.test.ts` 读取源码，`features/**` 内出现视口 `lg:`/`xl:`/`2xl:` 工具类即失败（仅 `features/monetize/**` 因 `export-only-sharing` 删除而暂列白名单），并检查容器变体所在 feature 内确有 `@container`，且 `AppShell.tsx`、`PageFrame.tsx` 与舞台 CSS 规则没有 `container-type`。

示例阈值：原型工作台（`workbenchLayout.ts`）≥ 1100px 三栏内联，760–1100px 屏幕树折叠为顶栏选择器，< 760px 检视栏变为覆盖 Sheet，预览区在内联时始终 ≥ 360px；阅读器 ≤ 1080px 时目录变为标题加章节胶囊、整页给书，≤ 860px 翻页控件换行，≤ 620px 进入手机排版。

### 4.10 Agent 输入栏只有一种形态

`FloatingAgentBar` 恒为实色双层盒子：`data-surface="solid"`、`data-layout="two-row"`、`rounded-2xl`、`max-w-[640px]`、`bg-[var(--bg-surface)]`、`shadow-[var(--shadow-float)]`。第一层是输入，第二层依次为模型按钮、输出格式、`@`、`/`、抽屉开关和发送。悬停、聚焦、拖入文件、多行文本或实体胶囊**都不改变**它的宽度、圆角和材质，只有文本行在 180px 上限内增高。右抽屉里的输入栏同样恒为 `rounded-2xl`。快捷意图胶囊仍随 `isEngaged` 出现，但位于盒子上方，不推动盒子。

模型按钮的菜单与历史共享确认条也遵循同一原则：菜单是输入栏上方的弹层（手机为底部 Sheet），确认条是输入栏上方的内联条，都不是模态窗口。

### 4.11 材质与光：Tactile Atelier（拟物质感层）

目标是让界面像一张光线良好的工作台：纸有边缘和投影，墨有分量，玻璃浮在上方，字有出版物的层级。实现集中在 `studio/src/styles/atelier.css`（令牌 + 可选 `.at-*` 类），由 `design/atelierContract.test.ts` 守门。不新增依赖、不下载字体，动效沿用站内的指针与弹簧 Hook。

**一个光源，三种材质。** 光来自左上：凸起的东西顶边和左边受光、底边和右边落入阴影。材质只有三种：纸（卡片、页面）、墨（主操作、选中的索引标签、代码舞台）、玻璃（浮动栏、弹层）。

| 主题输入（每个主题只提供这四项） | `light` | `dark` | `sage` | `sand` | `midnight` |
|---|---|---|---|---|---|
| `--shadow-rgb`（阴影色） | `52 38 22`（暖棕） | `0 0 0` | `23 33 27` | `54 38 20` | `2 5 12` |
| `--hi-rgb`（高光色） | `255 253 247` | `255 238 214` | `248 255 246` | `255 250 238` | `190 205 250` |
| `--depth`（阴影深度倍率） | 1.15 | 2.1 | 1.25 | 1.2 | 2.3 |
| `--hi-strength`（高光强度） | 1 | 0.085 | 1 | 1 | 0.09 |

暗色主题不是把浅色反过来：阴影加深一倍多、高光几乎看不见（0.085），否则会出现一圈发白的描边。新增第六个主题只需补这四行。

| 派生令牌 | 作用 |
|---|---|
| `--edge-hi` / `--edge-lo` | 斜面：顶/左受光、底/右阴影（`inset` 阴影） |
| `--lift-1` / `--lift-2` / `--lift-3` | 三档离桌高度：便签 → 悬起的纸 → 手持的纸；每档由接触阴影、环境阴影、半影三层叠成 |
| `--deboss` / `--press` | 压入纸面（输入框、轨道）/ 按键被按下 |

`--shadow-card`、`--shadow-card-hover`、`--shadow-stage`、`--shadow-float`、`--shadow-popover`、`--specular-top` 在五个主题里都指向这些派生令牌，**原有令牌名不变**，所以所有 `weft-card`、`weft-stage`、`weft-popover` 自动获得斜面与分层阴影，组件里不得再写死阴影颜色。

| 类 | 用途 |
|---|---|
| `.at-paper` / `.at-sheet` / `.at-float` | 静止的纸 / 悬起的纸（悬停卡片、舞台）/ 手持的纸（弹层、浮动栏） |
| `.at-well` | 压入纸面：输入框、搜索胶囊、分段控件轨道 |
| `.at-ink` + `.at-press` | 主操作：一块墨，顶边受光、底边收阴影；按住时压入纸面（`--press` 内阴影）。`.at-press` 只是状态变化：没有 `transform`、没有 `transition`，所以不会移动点击热区，也不与外壳已有的按压动效（磁吸按钮面 0.97、普通按钮 0.98、卡片倾斜）争夺 `transform` |
| `.at-stack` | 卡片后面叠两页纸，表示“这里不止一个” |
| `.at-mat` | 照片/封面的裱板：印刷式边框和一圈窗口细线 |
| `.at-fold` | 右上角折角：“这是一份文档”；宿主需 `position: relative`，`--fold` 调大小 |
| `.weft-kbd` | 键帽：顶边受光，底边 2px 表示键的厚度 |

| 排印角色 | 字体与用途 |
|---|---|
| `.at-kicker` | 等宽、`+0.14em` 字距、10px：页眉小标题。字距只用于拉丁与数字，中文不加 |
| `.at-display` / `.at-section` / `.at-title` | 衬线：页面大标题 / 分区标题 / 卡片标题 |
| `.at-standfirst` | 标题下的一句话说明 |
| `.at-numeral` | 衬线、等高数字、`tabular-nums`：KPI 大数字 |
| `.at-folio` / `.at-caption` / `.at-rule` | 等宽页码、计数、时间 / 图注 / 带短粗头的细线 |

使用规则：

1. 层级靠字体、细线和留白，不靠再加一层框；同一元素不叠 `border` 与 `ring` 与 `mat`。细线一律 1px `var(--line)`。
2. 阴影颜色必须来自令牌；不要为了让暗色主题“看得见”而写死白色描边，去调 `--depth` / `--hi-strength` 的输入。
3. 可按压的东西给按压反馈（`.at-press` 的压入阴影，或外壳已有的 `:active` 缩放），可聚焦的东西给 `:focus-visible` 圈；动效只动 `transform`、`opacity`、`clip-path`（`studioMotion.css` / `railMotion.css` 由 `motionPolicy.test.ts` 强制），并为 `prefers-reduced-motion` 与 `[data-reduced-motion="true"]` 提供回退。同一元素只让一套系统拥有 `transform`：不要在 `.at-*` 类上再加位移或缩放。
4. 页眉的 kicker 不得重复标题：用左栏分组名（“工作台”“创作流”，已有 i18n 键），没有合适的词就不传 `kicker`。
5. 材质不是容器：不要为了某个 `@container` 之外的理由给页面根或整页内容包装层加 `container-type`；只放在被查询的叶子网格上（`design/layoutContainerContract.test.ts` 只守舞台、`AppShell` 与 `PageFrame`，其余靠评审）。
6. 受保护的设计不因质感改动结构：Agent 输入栏的固定双层盒子与 640px、Quick Look 停靠在全局右侧栏旁、容器查询布局约定。嵌入的原型预览（沙箱 iframe）保持原型自己的配色，不随主题变暗。
7. V3 互通面板（宿主接入、MCP Apps 舞台、连接器、插件与扩展包、设计检查 2.0、设计系统样张、DTCG / BrandKit）的材质与动效集中在 `studio/src/features/ai/v3InteropCraft.css`，全部由上面的令牌派生。入场与状态：`.v3-rise`（依次入场，用 `--v3-i` 设序号）、`.v3-unfold`（展开的补丁与载荷）、`.v3-swap`（舞台换片，给容器换 `key` 就会重放）、`.v3-pop`（计数变化）、`.v3-led` / `.v3-ping`（呼吸与闪圈）、`.v3-sweep`（检查进行中，光沿细线走过）、`.v3-progress`（用 `scaleX` 填充，不动 `width`）、`.v3-ring-arc` + `.v3-bead`（表盘弧线与游珠，分数变化时一起过渡）。悬停：`.v3-tint`（一层透明度，不插值颜色）、`.v3-lift`、`.v3-specimen` + `.v3-plate`、`.v3-chip`。只动 `transform`、`opacity`、`stroke-dashoffset`，时长只用四档令牌，且在 `prefers-reduced-motion` 与 `[data-reduced-motion="true"]` 下全部停止。
8. V3 的每个实物隐喻只有一种材质：`.v3-keycap`（配电盘按键，`data-lit` 点亮）、`.v3-filetab`（代码井上的文件标签）、`.v3-stage` / `.v3-mat`（舞台与裱板）、`.v3-rail`（JSON-RPC 线）、`.v3-node`（生态总线的节点）、`.v3-spine` / `.v3-slot`（插件卡带的握把与空插槽）、`.v3-stamp` / `.v3-seal`（橡皮章与印章的双圈）。双圈之间的空隙必须填纸色（用 `--v3-paper` 指定所在表面）：`box-shadow` 逐层叠画，写 `transparent` 会露出下面那一圈，双圈就变成一条粗边。
9. 样张用被展示对象自己的颜色和字体，不随主题变化：风格指南样张（`StyleGuidePlate`，尺寸全部用 `cqw`，同一张图从卡片放大到弹窗）与设计系统样张板（`DesignSpecimenBoard`）的颜色只来自数据（`palette_hint`、`tokens.colors`），组件里不写死色值。`palette_hint` 的中间色只有在底色上达到 4.5:1 才当墨色，否则当表面色，墨色由底色混出。WCAG 比值显示时只截断、不进位，4.49 不会显示成 4.5。

---

## 5. 原子组件状态矩阵

通用约定：焦点一律使用 `:focus-visible` 2px `--focus-ring` 实色描边、2px 外偏移、4px `--focus-halo` 光晕；禁用一律 `opacity: 0.4` + `pointer-events: none` + `aria-disabled`；手机端（`<768px`）一律 ≥ 44px 热区。

### 5.1 Button

| 尺寸 | 高 | 水平内边距 | 字号 | 圆角 | 图标 |
|---|---|---|---|---|---|
| xs | 24px | 8px | 11px | 8px | 12px |
| sm（默认） | 28px | 10px | 12px | 10px | 14px |
| md | 32px | 14px | 12px | 10px | 14px |
| touch（新） | 44px | 16px | 14px | 12px | 16px |

| 状态 | primary | secondary | ghost | danger |
|---|---|---|---|---|
| default | `--accent` 底、`--accent-fg` 字、无描边 | `--bg-surface` 底、1px `--line`、`--ink` 字 | 透明、`--ink-2` 字 | `--danger-bg` 底、`--danger` 字、1px `--danger-border` |
| hover | 不透明度 0.92 | `--bg-hover` 叠加、描边 `--line-strong` | `--bg-hover`、字色 `--ink` | 不透明度 0.92 |
| focus-visible | 通用焦点环 | 通用焦点环 | 通用焦点环 | 通用焦点环 |
| active | `scale(0.98)` 120ms | 同左 + `--bg-active` | `--bg-active` | `scale(0.98)` |
| selected（`aria-pressed`） | — | `--bg-active`、字色 `--ink` | `--bg-active` | — |
| disabled | 0.4 不透明 | 同左 | 同左 | 同左 |
| loading | 14px 转圈替换图标，文字保留，宽度锁定，`aria-busy="true"` | 同左 | 同左 | 同左 |
| error | 使用 danger 变体 + 下方一行 `--danger` 说明，不抖动 | — | — | — |
| mobile | 自动使用 touch 尺寸；相邻间距 ≥ 8px | 同左 | 同左 | 同左 |

纪律：每屏最多一个 primary；危险操作必须“图标 + 动词”（如“删除 3 项”），永不只用颜色。

### 5.2 SegmentedPill

| 状态 | 规格 |
|---|---|
| default | 轨道 `--bg-well` + 1px `--line`；选项透明，`--ink-2` |
| hover | 选项字色 `--ink` |
| focus-visible | 单个选项获得焦点环（方向键漫游） |
| active | 选项 `scale(0.98)` |
| selected | 滑块落位（§4.5），字色 `--ink`、字重 500；计数徽章变为 `--bg-well` 底 |
| disabled | 单个选项 0.4 不透明，跳过漫游 |
| loading | 计数位置显示 8px 骨架条 |
| empty | 计数为 0 时显示 `0`，不隐藏选项（保持位置稳定） |
| error | 不适用 |
| mobile | 选项高度 ≥ 44px（轨道 48px），可横向滚动，不换行 |

### 5.3 Skeleton

| 形状 | 规格 |
|---|---|
| 文本行 | 高 10px（meta）/ 12px（body），圆角 4px，末行宽 60% |
| 块 | 与最终内容同尺寸、同圆角（卡片 14px、封面 20px） |
| 圆 | 头像、封面圆盘 |

| 状态 | 规格 |
|---|---|
| default | `--bg-well` 底 + `linear-gradient(90deg, transparent, var(--bg-hover), transparent)` 流光 1.4s |
| loading | 容器 `aria-busy="true"`，区域内只出现一次视觉隐藏文本“正在加载… / Loading…” |
| empty / error | 由 `EmptyState` 或错误提示替换，切换时 120ms 淡入，不发生布局位移 |
| reduced motion | 无流光，静态底色 |
| mobile | 形状随手机布局（两列卡、整宽行） |

规则：骨架几何必须与最终布局一致（行数、列数、密度档位），**零布局位移**。

### 5.4 Tooltip

| 项 | 规格 |
|---|---|
| 外观 | `--ink` 底、`--bg-surface` 字（反色，对比度 ≥ 13:1），12px 字，内边距 6×8px，圆角 8px，最大宽 240px |
| 键帽 | `<kbd>` 11px 等宽、内边距 1×5px、圆角 4px、底 `rgba(255,255,255,0.14)`（深色主题用 `rgba(0,0,0,0.12)`） |
| 定位 | 默认上方，8px 偏移，距视口边 ≥ 8px 自动翻转 |
| 时序 | 悬停 500ms、暖启动 0ms、键盘聚焦立即；离开 120ms 淡出 |
| 语义 | `role="tooltip"`，触发器 `aria-describedby`；`Esc` 关闭；不承载必要信息（可访问名仍由 `aria-label` 提供） |
| 手机 | 不显示悬停 Tooltip；长按 500ms 显示，松手消失 |

### 5.5 EmptyState

```
        ╭──────╮
        │  ◇   │   40px 徽章：--bg-well 底，1.5px 描线几何图标（--ink-3）
        ╰──────╯
   还没有收藏任何声音                ← 14px / 600 / --ink
   把音频拖进资产库，这里就会出现封面与歌词。 ← 12px / --ink-2，最多两行，最宽 320px
        [ 导入音频 ]   ⌘N            ← 唯一主按钮（sm）+ 可选快捷键提示
```

| 变体 | 场景 | 规格 |
|---|---|---|
| region（默认） | 整页、整区为空 | 垂直居中，内部间距 12/16px |
| inline | 列表内、弹层内为空 | 水平排列：24px 徽章 + 一句话 + 文字按钮 |
| filtered | 过滤后为空 | 主按钮固定为“清除条件” |
| first-run | 首次使用 | 允许一个次级文字链接（如“导入 .weftpack”） |
| error | 加载失败 | 徽章改为警示几何，主按钮“重试”，文字说明原因 |

禁止虚线框（`border-dashed` 只保留给拖放目标）。

### 5.6 DynamicPill（动态胶囊外壳）

| 项 | 规格 |
|---|---|
| 外形 | 圆角 9999px，`--bg-glass-strong`，`blur(24px) saturate(1.5)`，`--specular-top`，`--shadow-float`，内边距 6px |
| 高度 | 44px（Agent 栏、批量 Dock）/ 52px（迷你播放器岛形态）/ 66px（迷你播放器完整形态） |
| 状态 | idle（Agent：`opacity-65`）→ engaged（实色 `--bg-surface`、`--line-strong`）→ island（迷你播放器收缩为 52px 封面圆盘）→ expanded |
| 堆叠 | 由 `useDockStack()` 计算，Agent 最低，批量 Dock 在其上 8px，迷你播放器占右列或收为岛（详见蓝图 #06） |
| 动效 | 位移 260ms 抽屉档；形态切换 180ms；reduced motion 下仅淡入淡出 |
| 手机 | Agent 栏不显示；批量 Dock 位于迷你播放器之上 8px；全部位于标签栏之上 |

### 5.7 Modal

| 项 | 规格 |
|---|---|
| 尺寸 | sm 384px / md 512px / lg 640px（命令面板）/ xl 768px |
| 外观 | `weft-glass-float`，圆角 18px，1px `--line-strong`；遮罩 `rgba(0,0,0,0.35)` + `blur(6px)`（沿用） |
| 头部 | 标题 14px/600，副标题 12px `--ink-2`，关闭按钮 28px（手机 44px） |
| 进入 / 退出 | 透明度 + `scale(0.98 → 1)` 180ms / 126ms；reduced motion 仅透明度 |
| 无障碍（新增） | 焦点陷阱；打开时聚焦第一个输入框，否则聚焦关闭按钮；关闭后焦点回到触发器；`aria-labelledby` 指向标题；`Esc` 关闭 |
| 手机 | 宽度 `calc(100vw - 32px)`，最大高 88dvh，内容区滚动 |

### 5.8 MobileBottomSheet

| 状态 | 规格 |
|---|---|
| default | 顶角 28px，`--bg-surface`，1px `--line`（底边无），`--shadow-float`，最大高 88dvh，底部安全区内边距 |
| 抓手 | 36×4px 圆条（`--line-strong`），所在头部命中高 ≥ 44px |
| dragging | 跟手位移，遮罩随进度变淡（§4.7） |
| dismiss | 过阈值后 224ms 移出；`Esc`、点遮罩、标题栏关闭按钮同样关闭 |
| focus | 打开时焦点进入 Sheet；关闭后回到触发器；`aria-modal="true"` |
| loading / empty | 内部使用 `Skeleton` / `EmptyState` inline 变体 |
| reduced motion | 无位移，120ms 淡入淡出；手势仍可关闭 |

### 5.9 FloatingBottomNav（手机悬浮玻璃标签栏）

```
 ╭────────────────────────────────────────────────╮   左右各 16px 内缩，距安全区 8px
 │   ⌂ 资产   落地实现   任务   ( + )   ◯ 我的     │   高 56px，--radius-pill，DynamicPill 材质
 ╰────────────────────────────────────────────────╯   激活项背后 56×32px 滑动底片
```

| 项 | 规格 |
|---|---|
| 预留 | `--mobile-nav-h: 4rem`（56px 胶囊 + 8px 间隙），外壳仍用 `pb-[calc(var(--mobile-nav-h)+env(safe-area-inset-bottom))]`（测试锁定的类名不变） |
| 类名契约 | 保留 `md:hidden` 与 `pb-[env(safe-area-inset-bottom)]` 中的 `safe-area-inset-bottom` |
| 选项 | 全部资产 `/library`、落地实现 `/build`、任务中心 `/tasks`、创建（主色 44px 圆钮，打开 Quick Create）、我的 `/sync`；每项 ≥ 44×44px，标签 11px |
| 激活 | `aria-current="page"`，滑动底片 260ms；图标描边 2.4，字重 600 |
| 按压 | `scale(0.96)` 120ms |
| 键盘弹出 | `visualViewport.height < innerHeight × 0.75` 时隐藏，避免遮挡输入框 |
| reduced motion | 底片直接跳位 |

---

## 附录 A：对比度复现脚本

> 用法：把下面代码保存为任意 `.py` 文件，执行 `python3 -I 文件名.py`。只依赖标准库；输出每个主题的 11 个核心对比度（三级墨色 × canvas/surface/elevated，以及 `accent-fg/accent`、`signal-fg/signal`），并对门槛做断言。完整的 540 项门禁（玻璃最坏情况、纸纹、音乐色调、图表与语义色距离、表面阶梯顺序）由 Wave 0 的 `themeContrast.test.ts` 承担。

```python
T = {
    "light":    dict(canvas="#f8f7f3", surface="#fffefb", elevated="#ffffff", ink="#161513", ink2="#57534c", ink3="#6b665e", accent="#161513", accent_fg="#fffefb", signal="#a8482a", signal_fg="#fffefb"),
    "dark":     dict(canvas="#121211", surface="#1a1a18", elevated="#22221f", ink="#edece8", ink2="#aaa8a1", ink3="#96948d", accent="#edece8", accent_fg="#141413", signal="#e8916c", signal_fg="#1c120d"),
    "sage":     dict(canvas="#f5f8f5", surface="#fcfdfb", elevated="#ffffff", ink="#17211b", ink2="#4b5d52", ink3="#5a6b60", accent="#1f6f5c", accent_fg="#fbfdfb", signal="#1f6f5c", signal_fg="#fbfdfb"),
    "sand":     dict(canvas="#faf7f0", surface="#fffdf9", elevated="#ffffff", ink="#241e18", ink2="#5d5144", ink3="#6e6050", accent="#9a5b25", accent_fg="#fffdf9", signal="#9a5b25", signal_fg="#fffdf9"),
    "midnight": dict(canvas="#0f131a", surface="#161b24", elevated="#1d2330", ink="#e6eaf2", ink2="#a7b0c2", ink3="#8b95a8", accent="#c3d0f4", accent_fg="#0e1422", signal="#8fa9f2", signal_fg="#0b1020"),
}


def lum(hex_color):
    rgb = [int(hex_color[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    lin = [c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4 for c in rgb]
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]


def ratio(a, b):
    hi, lo = sorted((lum(a), lum(b)), reverse=True)
    return (hi + 0.05) / (lo + 0.05)


for name, t in T.items():
    row = [ratio(t[ink], t[bg]) for ink in ("ink", "ink2", "ink3") for bg in ("canvas", "surface", "elevated")]
    row += [ratio(t["accent_fg"], t["accent"]), ratio(t["signal_fg"], t["signal"])]
    assert min(row) >= 4.5, (name, min(row))
    print(name, " ".join(f"{v:.2f}" for v in row))
```

预期输出（与 §2.4 表格逐格一致）：

```text
light 17.02 18.09 18.25 7.13 7.58 7.64 5.31 5.65 5.70 18.09 5.74
dark 15.86 14.74 13.49 7.88 7.32 6.70 6.17 5.74 5.25 15.59 7.62
sage 15.46 16.21 16.54 6.57 6.89 7.03 5.30 5.55 5.67 5.89 5.89
sand 15.41 16.23 16.48 7.20 7.58 7.70 5.69 5.99 6.08 5.30 5.30
midnight 15.43 14.32 13.04 8.54 7.92 7.21 6.17 5.72 5.21 11.95 8.23
```

## 附录 B：Wave 0 主题块写法示例（`midnight`）

其余四个主题按 §2.3 同一顺序写入；`--grain-url` 按 §4.2 配方替换 `opacity` 数值。

<details>
<summary>展开 <code>[data-theme="midnight"]</code> 完整块</summary>

```css
[data-theme="midnight"] {
  color-scheme: dark;
  --bg-shell: #090c11;
  --bg-rail: #10141b;
  --bg-canvas: #0f131a;
  --bg-surface: #161b24;
  --bg-elevated: #1d2330;
  --bg-glass: rgba(22, 27, 36, 0.86);
  --bg-glass-strong: rgba(24, 30, 40, 0.94);
  --bg-hover: rgba(226, 232, 244, 0.055);
  --bg-active: rgba(226, 232, 244, 0.10);
  --bg-well: rgba(226, 232, 244, 0.045);
  --line: rgba(226, 232, 244, 0.095);
  --line-strong: rgba(226, 232, 244, 0.18);
  --line-control: #6c7689;
  --ink: #e6eaf2;
  --ink-2: #a7b0c2;
  --ink-3: #8b95a8;
  --accent: #c3d0f4;
  --accent-fg: #0e1422;
  --signal: #8fa9f2;
  --signal-fg: #0b1020;
  --star: #e6c26c;
  --ok: #73cfa6;
  --danger: #f3828e;
  --focus-ring: #8fa9f2;
  --focus-halo: rgba(143, 169, 242, 0.28);
  --signal-bg: rgba(143, 169, 242, 0.13);
  --signal-border: rgba(143, 169, 242, 0.3);
  --star-bg: rgba(230, 194, 108, 0.13);
  --star-border: rgba(230, 194, 108, 0.3);
  --ok-bg: rgba(115, 207, 166, 0.13);
  --ok-border: rgba(115, 207, 166, 0.3);
  --danger-bg: rgba(243, 130, 142, 0.13);
  --danger-border: rgba(243, 130, 142, 0.3);
  --specular-top: inset 0 1px 0 rgba(200, 215, 255, 0.07);
  --shadow-card: 0 1px 2px rgba(2, 5, 12, 0.30);
  --shadow-card-hover: 0 10px 26px rgba(2, 5, 12, 0.44), 0 2px 6px rgba(2, 5, 12, 0.30);
  --shadow-stage: 0 2px 6px rgba(2, 5, 12, 0.45), 0 14px 36px rgba(2, 5, 12, 0.40);
  --shadow-float: 0 18px 48px rgba(2, 5, 12, 0.58), 0 2px 8px rgba(2, 5, 12, 0.40);
  --shadow-popover: 0 14px 36px rgba(2, 5, 12, 0.50), 0 0 0 1px var(--line-strong);
  --grain-opacity: 0.045;
  --chart-1: #8fa9f2;
  --chart-2: #62c6bd;
  --chart-3: #e1bd66;
  --chart-4: #c4a88f;
  --chart-5: #e092b4;
  --syn-keyword: #9fb6f5;
  --syn-string: #9fd8b0;
  --syn-number: #e8c37c;
  --syn-comment: #8b95a8;
  --syn-fn: #7fd0e2;
  --code-stage: #0b0f15;
  --code-ink: #e1e7f1;
  --code-syn-keyword: #9fb6f5;
  --code-syn-string: #9fd8b0;
  --code-syn-number: #e8c37c;
  --code-syn-comment: #8b95a8;
  --code-syn-fn: #7fd0e2;
}
```

</details>
