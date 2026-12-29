# Weft 视觉设计系统 · 画廊白

> 本文描述当前实现。所有页面都按 §4.12 的版式重做过。还留着旧样子的几处：原型工作台、画布里的节点、决策矩阵、运行时间线、改动对比卡、歌词编辑和歌词海报、文档里的生成式组件、独立的分享页，进度见[变更任务清单](../openspec/changes/gallery-white-and-agent-layer/tasks.md)第 5 组。
> 颜色只写在 `studio/src/styles/paperTokens.css`。§2.3 和 §2.4 的表由 `scripts/design-tokens.py --write` 生成，不手抄。
> 相关规格：[Visual Craft System](../openspec/specs/visual-craft-system/spec.md) · [Studio Craft & Themes](../openspec/specs/studio-craft-and-themes/spec.md)。更早的纸张风格见 git 历史和[归档](archive/m21-studio-atelier-closure.md)。

---

## 0. 三句话

- **素材是主角。** 图片直接放在页面上，不加框、不加阴影、不裱边。
- **没有卡片。** 一页就是一份目录：先靠留白分开，再靠一条细线。阴影只给真正浮起来的东西。
- **一处强调。** 一个蓝色只用于选中、链接和焦点；一屏最多一个实心按钮。

---

## 1. 视觉哲学与反 AI Slop 定律

### 1.1 设计信条

1. **内容先于框**：用户收藏的图、写下的字、听的歌是画面主体；控件只在需要时出现。
2. **一处焦点**：每屏只有一个用 `--signal` 强调的焦点，其余靠层级与留白说话。
3. **格式靠版式区分**：视频显示画面和时长，声音显示波形，字体显示字样，PDF 显示首页，表格显示前几行，配色显示色块。不靠边框、角标或材质。
4. **动作保留，材质去掉**：悬停左右拖看视频、翻面、拖到文件夹上它会打开、整理时一张张翻着归位，这些手势都在；纸纹、斜面、折角、装订、键帽都不要。
5. **动效有目的**：每段动画都在回答“它从哪来、到哪去”，并且有减少动态的等价物。
6. **说人话，写在该写的地方**：出错写在出错的那一处，不弹到别处；状态永远有文字，不只靠图形和颜色。

### 1.2 十二条可量化定律

| # | 定律（中文 · English） | 量化阈值 | M18 前的实测 | 校验方式 |
|---|---|---|---|---|
| L1 | 反框中框 · Anti-Box-in-Box | 页面上 **0 个**装内容的盒子（§4.12）；浮起来的东西 **1 层**描边，里面只用细线、间距和字重分层；名字后面的标记是文字，**0 个**徽章 | 文本/网页/音频/交互卡 = **2 层结构描边 + 1–2 个描边徽章**；代码卡 1 层 + 2 条分隔线 | 组件测试：卡片根节点之外无 `border` ≥ 1px 的后代（焦点环除外） |
| L2 | 顶栏预算 · Chrome Budget | 桌面顶部 chrome **≤ 52px**（目标 48px，单行）；`/build` **1 行**；手机顶栏 56px | `/build` = **3 行 ≈ 144px**（shell 48 + 行一 ≈52 + 行二 ≈43 + 1），打开格式栏 ≈181px，最坏 ≈273px | Playwright 量 `top-query-bar` 与首行正文的 `getBoundingClientRect()` |
| L3 | 强调色纪律 · Accent Discipline | 每屏 **≤ 1 个** `--signal` 填充焦点（文字链接、焦点环除外）；信号色填充面积 ≤ 视口 2%；非测试 TSX 中 **0 个** `#2563eb` 系字面量 | `#2563eb` 字面量 **16 处 / 11 个文件**；浅色主题 `--signal`、`--focus-ring`、`--chart-1` 全是 Tailwind 蓝 | `release-verify` 结构守卫 + 截图审阅 |
| L4 | 留白比 · Negative Space Ratio | 顶部 chrome / 视口高 ≤ **6%**（48/900 = 5.3%）；页面边距桌面 24px、手机 16px；卡内边距 12px（标准）/16px（Hero）；`/library` 首屏留白（非 chrome、非内容块面积）≥ 30% | `/build` chrome / 视口 = 144/900 = **16%** | 1440×900 截图像素统计 |
| L5 | 圆角纪律 · Radius Discipline | **12 个**语义圆角令牌（见 §4.3） | **25 种** `rounded-*` 写法（`[3px]`…`[28px]`），卡片 14px 与内部媒体 12px 不一致 | 视觉回归测试统计 class |
| L6 | 字号纪律 · Type Discipline | UI **9 级**字号 + 文档 3 档阅读字号；页面上的文字最小 12px（10px、11px 只剩快捷键、角标和还没重做的几处） | **22 种**字号写法，含 `9px`、`9.5px`、`10.5px`、`11.5px`、`12.5px`、`13.5px` | 视觉回归测试统计 class |
| L7 | 层级纪律 · Layer Discipline | 全部浮层使用 §4.3 的**命名层级**；全屏浏览必须高于底部胶囊 | **18 种** z 值；Quick Look 灯箱 `z-50` 被迷你播放器 `z-[55]` 与 Agent 栏 `z-[60]` 盖住（真实缺陷） | 组件测试 + 双视口截图 |
| L8 | 动效分级 · Motion Tiers | 4 档时长（120/180/260/320ms），退出 = 进入 × 70%；每段动画都有 reduced-motion 回退 | 时长散落在 150/200/220/260/280/300ms；底部 Sheet 无退出动画 | `prefers-reduced-motion` 模拟截图 + 代码审查 |
| L9 | 可读标签 · Labels | 每个纯图标按钮都有可访问名 + `Tooltip`（有快捷键则带 `<kbd>`）；新代码不允许只靠原生 `title=` | **195 处**原生 `title=`；Toast、灯箱存在硬编码英文 `aria-label` | 单测 + axe 抽查 |
| L10 | 诚实加载 · Loading Honesty | 高度 ≥ 64px 的内容区用 `Skeleton`；转圈只允许在按钮内；禁止整块“Loading…”文字 | **14 个文件**用纯文字加载态；**45 处** `animate-spin` | 结构守卫（grep）+ 组件测试 |
| L11 | 人话文案 · Human Copy | 0 原始枚举、0 机翻腔、新文案不以 emoji 充当图标；英文句首大写（Sentence case） | 已有 zh/en 100% 键对齐测试；`✏️`、`×` 前缀被 M17 测试逐字锁定（保留） | i18n 测试 + 人工评审 |
| L12 | 触控热区 · Touch Targets | `<768px` 时所有可点目标 **≥ 44×44px**，相邻目标间距 ≥ 8px | M17 已修主要热区；`SegmentedPill` 28px、倍速胶囊 24px、Hi-Res 开关 32px 仍不足 | 手机视口自动量测 |

> **反 Slop 的负面清单**：不用紫色/霓虹渐变、不用卡片左侧彩色竖条、不用 `#2563eb` 一类默认蓝字面量、不用 emoji 充当图标、不用“✨ AI 魔法”式文案、不用无意义的毛玻璃叠毛玻璃、不用阴影 + 描边 + 底色三重强调同一个元素。

---

## 2. 五主题 Token 体系

### 2.1 主题性格

| 主题 | 底色 | 主按钮（`--accent`） | 选中、链接、焦点（`--signal`） |
|---|---|---|---|
| `light`（默认） | 白页面，冷浅灰侧栏 | 墨黑 | 蓝 |
| `dark` | 近黑页面，侧栏稍亮 | 浅灰白 | 浅蓝 |
| `sage` | 极淡的绿白 | 深绿 | 同主按钮 |
| `sand` | 极淡的暖白 | 赭褐 | 同主按钮 |
| `midnight` | 深蓝黑 | 淡蓝白 | 淡蓝 |

### 2.2 Token 语义与使用规则

- **底色**：`--bg-shell` 和 `--bg-rail` 是同一个值，窗口和侧栏连成一片。`--bg-canvas` 是页面，`--bg-surface` 是卡片和输入框，`--bg-elevated` 是浮层。越高的层不会更暗；深色主题里每高一层都更亮，因为暗处看不出阴影。
- **`--bg-tile`** 是素材墙上文字、链接和未知文件的底，三级墨色在它上面都 ≥ 4.5:1。侧栏本身就是灰的，停靠在右侧的对话改用 `--bg-surface` 和 `--bg-well`，免得灰叠灰看不见。
- **`--bg-hover`、`--bg-active`、`--bg-well`** 是半透明的，放在任何底上都成立。
- **`--accent` 与 `--signal` 分工**：`--accent` 是“主行动”填充；`--signal` 只用于选中、链接、焦点与数据强调。
- **`--focus-ring`** 是 2px 实色描边。输入框外面有容器时描在容器上，里面的 `input` 不再描一次。
- **`--line` / `--line-strong`** 只作分隔，不计入对比度；靠边界才认得出的控件用 `--line-control`（≥ 3:1）。
- **语义色作文字**：`--star`、`--ok`、`--danger`、`--signal` 在页面、卡片、浮层和自己的浅底上都 ≥ 4.5:1，两两 OKLab 距离 ≥ 0.08。
- **墨台（Code Stage）**：代码素材整卡使用 `--code-stage` + `--code-syn-*`，正文里的代码块用 `--bg-surface` + `--syn-*`。
- **图表色**：`--chart-1..5` 两两 OKLab 距离 ≥ 0.08，≥ 3:1。代码里不写 `var(--chart-N, #hex)` 这样的回退值。
- **阴影**只有一种 `--float`，见 §4.2。`--shadow-card`、`--shadow-card-hover`、`--shadow-stage`、`--specular-top` 在所有主题里都是空的。
- 旧材质的令牌名（`--keycap`、`--paper-face`、`--grain-url`、`--stack-lip` 等）还在，但什么也不画。它们只为还没重做的页面保留，铺开后删除。

### 2.3 颜色表

<!-- tokens: scripts/design-tokens.py -->

| Token | `light` | `dark` | `sage` | `sand` | `midnight` |
|---|---|---|---|---|---|
| `--bg-shell` | `#f5f5f7` | `#1c1c1f` | `#f1f5f1` | `#f7f3ec` | `#0b0f18` |
| `--bg-rail` | `#f5f5f7` | `#1c1c1f` | `#f1f5f1` | `#f7f3ec` | `#0b0f18` |
| `--bg-canvas` | `#ffffff` | `#141416` | `#fbfdfb` | `#fffdf9` | `#101521` |
| `--bg-surface` | `#ffffff` | `#1f1f22` | `#ffffff` | `#ffffff` | `#151b29` |
| `--bg-elevated` | `#ffffff` | `#27272a` | `#ffffff` | `#ffffff` | `#1b2233` |
| `--bg-glass` | `rgb(255 255 255 / 0.86)` | `rgb(39 39 42 / 0.86)` | `rgb(255 255 255 / 0.86)` | `rgb(255 255 255 / 0.86)` | `rgb(27 34 51 / 0.86)` |
| `--bg-glass-strong` | `rgb(255 255 255 / 0.95)` | `rgb(39 39 42 / 0.98)` | `rgb(255 255 255 / 0.95)` | `rgb(255 255 255 / 0.95)` | `rgb(27 34 51 / 0.95)` |
| `--bg-hover` | `rgb(0 0 0 / 0.045)` | `rgb(255 255 255 / 0.07)` | `rgb(22 58 40 / 0.07)` | `rgb(92 66 26 / 0.09)` | `rgb(176 196 250 / 0.09)` |
| `--bg-active` | `rgb(0 0 0 / 0.085)` | `rgb(255 255 255 / 0.12)` | `rgb(22 58 40 / 0.115)` | `rgb(92 66 26 / 0.145)` | `rgb(176 196 250 / 0.145)` |
| `--bg-well` | `rgb(0 0 0 / 0.045)` | `rgb(255 255 255 / 0.06)` | `rgb(22 58 40 / 0.055)` | `rgb(92 66 26 / 0.075)` | `rgb(176 196 250 / 0.065)` |
| `--line` | `#e8e8eb` | `#2c2c30` | `#e0e8e1` | `#ece4d7` | `#222b3e` |
| `--line-strong` | `#d9d9dd` | `#3b3b40` | `#cfdad1` | `#dcd1bf` | `#313c54` |
| `--line-control` | `#86868b` | `#76767d` | `#7b8a7f` | `#93846c` | `#6d7a96` |
| `--ink` | `#1d1d1f` | `#f2f2f4` | `#15211b` | `#231c12` | `#e8edf8` |
| `--ink-2` | `#4a4a4f` | `#b4b4ba` | `#435248` | `#594d3c` | `#a8b4cc` |
| `--ink-3` | `#68686d` | `#93939a` | `#5d6b62` | `#706350` | `#8894ae` |
| `--accent` | `#1d1d1f` | `#f2f2f4` | `#1d5f4d` | `#8f4f1c` | `#c6d4ff` |
| `--accent-fg` | `#ffffff` | `#141416` | `#ffffff` | `#ffffff` | `#101521` |
| `--signal` | `#0a60d6` | `#7fb0ff` | `#1d6b56` | `#95521d` | `#93aefc` |
| `--signal-fg` | `#ffffff` | `#0c1526` | `#ffffff` | `#ffffff` | `#0d1424` |
| `--star` | `#8a5a00` | `#e6b75c` | `#7f5c00` | `#6f6400` | `#e3ba62` |
| `--ok` | `#1c7a4f` | `#6bcb9a` | `#38750f` | `#2a7550` | `#64c9a4` |
| `--danger` | `#c5283d` | `#ff8595` | `#b42a45` | `#b0264b` | `#fb8a9c` |
| `--focus-ring` | `#0a60d6` | `#7fb0ff` | `#1d6b56` | `#95521d` | `#93aefc` |
| `--focus-halo` | `rgb(10 96 214 / 0.2)` | `rgb(127 176 255 / 0.28)` | `rgb(29 107 86 / 0.2)` | `rgb(149 82 29 / 0.2)` | `rgb(147 174 252 / 0.28)` |
| `--bg-tile` | `#f4f4f6` | `#232326` | `#edf2ed` | `#f5f0e7` | `#192031` |
| `--signal-bg` | `rgb(10 96 214 / 0.09)` | `rgb(127 176 255 / 0.15)` | `rgb(29 107 86 / 0.09)` | `rgb(149 82 29 / 0.09)` | `rgb(147 174 252 / 0.14)` |
| `--signal-border` | `rgb(10 96 214 / 0.28)` | `rgb(127 176 255 / 0.36)` | `rgb(29 107 86 / 0.28)` | `rgb(149 82 29 / 0.28)` | `rgb(147 174 252 / 0.34)` |
| `--star-bg` | `rgb(138 90 0 / 0.09)` | `rgb(230 183 92 / 0.14)` | `rgb(127 92 0 / 0.09)` | `rgb(111 100 0 / 0.09)` | `rgb(227 186 98 / 0.14)` |
| `--star-border` | `rgb(138 90 0 / 0.28)` | `rgb(230 183 92 / 0.34)` | `rgb(127 92 0 / 0.28)` | `rgb(111 100 0 / 0.28)` | `rgb(227 186 98 / 0.34)` |
| `--ok-bg` | `rgb(28 122 79 / 0.09)` | `rgb(107 203 154 / 0.14)` | `rgb(56 117 15 / 0.09)` | `rgb(42 117 80 / 0.09)` | `rgb(100 201 164 / 0.14)` |
| `--ok-border` | `rgb(28 122 79 / 0.28)` | `rgb(107 203 154 / 0.34)` | `rgb(56 117 15 / 0.28)` | `rgb(42 117 80 / 0.28)` | `rgb(100 201 164 / 0.34)` |
| `--danger-bg` | `rgb(197 40 61 / 0.09)` | `rgb(255 133 149 / 0.14)` | `rgb(180 42 69 / 0.09)` | `rgb(176 38 75 / 0.09)` | `rgb(251 138 156 / 0.14)` |
| `--danger-border` | `rgb(197 40 61 / 0.28)` | `rgb(255 133 149 / 0.34)` | `rgb(180 42 69 / 0.28)` | `rgb(176 38 75 / 0.28)` | `rgb(251 138 156 / 0.34)` |
| `--scrim` | `rgb(12 16 24 / .26)` | `rgb(0 0 0 / .52)` | `rgb(12 16 24 / .26)` | `rgb(12 16 24 / .26)` | `rgb(0 0 0 / .52)` |
| `--chart-1` | `#0a60d6` | `#7fb0ff` | `#1d6b56` | `#95521d` | `#93aefc` |
| `--chart-2` | `#0f8a80` | `#4fc4b6` | `#2f6cb3` | `#2f6f8f` | `#55c3c8` |
| `--chart-3` | `#b57700` | `#e0b252` | `#a87400` | `#8a7a00` | `#dfb25a` |
| `--chart-4` | `#7d7d84` | `#a0a0a8` | `#7d8a80` | `#8d8371` | `#94a2bd` |
| `--chart-5` | `#a4478b` | `#d98fc2` | `#99518a` | `#8c4a78` | `#d493cb` |
| `--syn-keyword` | `#7a3fc4` | `#c7a5f5` | `#6c45b8` | `#7a3fa8` | `#c4a8fa` |
| `--syn-string` | `#1c6f49` | `#9fd8b4` | `#1c6f49` | `#2a6b45` | `#93d3b2` |
| `--syn-number` | `#8a5600` | `#e9c57d` | `#7f5600` | `#7d5200` | `#e6c37f` |
| `--syn-comment` | `#68686d` | `#93939a` | `#5d6b62` | `#706350` | `#8894ae` |
| `--syn-fn` | `#1f5fae` | `#8fbdf5` | `#1f5fae` | `#28609c` | `#94bff8` |
| `--code-stage` | `#1c1c1f` | `#0e0e10` | `#141d18` | `#1f1a12` | `#090c14` |
| `--code-ink` | `#ececf0` | `#ececf0` | `#e4ebe5` | `#efe8dc` | `#e3e9f6` |
| `--code-syn-keyword` | `#c7a5f5` | `#c7a5f5` | `#c7a5f5` | `#cfaef0` | `#c4a8fa` |
| `--code-syn-string` | `#9fd8b4` | `#9fd8b4` | `#9fd8b4` | `#a9d5a0` | `#93d3b2` |
| `--code-syn-number` | `#e9c57d` | `#e9c57d` | `#e9c57d` | `#e8c37c` | `#e6c37f` |
| `--code-syn-comment` | `#93939a` | `#93939a` | `#8a988e` | `#9c907c` | `#8894ae` |
| `--code-syn-fn` | `#8fbdf5` | `#8fbdf5` | `#8fbdf5` | `#9fc5e8` | `#94bff8` |

<!-- /tokens -->

### 2.4 对比度

相对亮度和对比度按 WCAG 2.1 计算，半透明色先合成到真实背景上。门禁在 `studio/src/design/themeContrast.test.ts`，低于门槛测试就会失败。

<!-- contrast: scripts/design-tokens.py -->

| 前景 / 背景 | light | dark | sage | sand | midnight | 门槛 |
|---|---:|---:|---:|---:|---:|---|
| `--ink` 在页面、侧栏、文字底块、浮层上（最差） | 15.32 | 13.32 | 14.64 | 14.84 | 13.52 | ≥ 4.5 |
| `--ink-2` 在页面、侧栏、文字底块、浮层上（最差） | 8.02 | 7.21 | 7.29 | 7.25 | 7.60 | ≥ 4.5 |
| `--ink-3` 在页面、侧栏、文字底块、浮层上（最差） | 5.04 | 4.88 | 4.94 | 5.15 | 5.21 | ≥ 4.5 |
| `--accent-fg` / `--accent` | 16.82 | 16.45 | 7.50 | 6.35 | 12.38 | ≥ 4.5 |
| `--signal-fg` / `--signal` | 5.74 | 8.30 | 6.38 | 5.99 | 8.48 | ≥ 4.5 |
| `--signal` 作文字（最差） | 5.74 | 6.77 | 6.24 | 5.90 | 7.33 | ≥ 4.5 |
| `--star` 作文字（最差） | 5.92 | 8.00 | 5.98 | 5.90 | 8.66 | ≥ 4.5 |
| `--ok` 作文字（最差） | 5.32 | 7.54 | 5.52 | 5.49 | 7.88 | ≥ 4.5 |
| `--danger` 作文字（最差） | 5.60 | 6.41 | 6.11 | 6.40 | 6.96 | ≥ 4.5 |
| `--signal` 作文字，落在自己的浅底上（最差） | 5.03 | 5.07 | 5.60 | 5.27 | 5.57 | ≥ 4.5 |
| `--star` 作文字，落在自己的浅底上（最差） | 5.22 | 5.93 | 5.38 | 5.29 | 6.46 | ≥ 4.5 |
| `--ok` 作文字，落在自己的浅底上（最差） | 4.71 | 5.66 | 4.98 | 4.94 | 5.95 | ≥ 4.5 |
| `--danger` 作文字，落在自己的浅底上（最差） | 4.87 | 5.00 | 5.42 | 5.63 | 5.44 | ≥ 4.5 |
| `--focus-ring`、`--line-control`（最差） | 3.62 | 3.30 | 3.55 | 3.59 | 3.68 | ≥ 3.0 |
| `--chart-1..5`（最差） | 3.74 | 5.73 | 3.53 | 3.67 | 6.16 | ≥ 3.0 |
| 12 枚身份色（最差） | 3.27 | 3.03 | 3.20 | 3.22 | 3.23 | ≥ 3.0 |
| 三级墨色在 `--bg-glass-strong` 上，底下是纯黑或纯白（最差） | 4.96 | 4.60 | 5.02 | 5.23 | 4.51 | ≥ 4.5 |

<!-- /contrast -->

危险操作永远同时带图标与动词（如“删除”），不单靠颜色区分。

### 2.5 主题从哪里来

1. 五个主题的颜色与字体统一在 `studio/src/styles/paperTokens.css`，Studio、桌面悬浮窗及离线查看器共用。
2. `studio/src/state/ui.ts` 的 `STUDIO_THEMES` 顺序为 `light, dark, sage, sand, midnight`。旧值 `darkroom` 映射到 `dark`，未知值回落 `light`。
3. 新增主题只需在两个文件里各写一块：颜色（`paperTokens.css`），以及阴影的颜色和深度（`atelier.css` 的 `--shadow-rgb`、`--depth`）。

### 2.6 共享色板与阶段色

用户可选的颜色和阶段色各有一处来源，页面只引用、不自定义。

**`studio/src/design/swatches.ts`：12 枚身份色**，不随主题变化，在五个主题的页面、卡片和浮层上都 ≥ 3:1，两两 OKLab 距离 ≥ 0.09。相邻色相交替两档明度，免得挨着的两色分不清。

| # | 名称 · Name | Hex | OKLCH（L C h） |
|---|---|---|---|
| 1 | 陶土 · Terracotta | `#ab5a4a` | 0.560 0.110 32° |
| 2 | 赭石 · Ochre | `#bc7c40` | 0.640 0.110 62° |
| 3 | 芥黄 · Mustard | `#8c7210` | 0.560 0.110 92° |
| 4 | 苔绿 · Moss | `#819648` | 0.640 0.108 122° |
| 5 | 鼠尾草 · Sage | `#3a8753` | 0.560 0.110 152° |
| 6 | 松石 · Teal | `#1c9f8f` | 0.634 0.108 182° |
| 7 | 湖蓝 · Lake | `#098395` | 0.560 0.096 212° |
| 8 | 雾蓝 · Mist | `#4894c9` | 0.640 0.110 242° |
| 9 | 石青 · Azurite | `#5e6fb5` | 0.560 0.110 272° |
| 10 | 藤紫 · Wisteria | `#997bc4` | 0.640 0.110 302° |
| 11 | 梅灰 · Plum | `#9a5b91` | 0.560 0.110 332° |
| 12 | 胭脂 · Rouge | `#c36e87` | 0.640 0.110 2° |

使用规则：色点直径 ≥ 8px，选中态加 2px `--focus-ring` 外环；色点永远配名称（`aria-label` 使用上表中英文名）；作为大面积底色时只能以 ≤ 12% 混入 `--bg-surface`。已存储的旧颜色值照常显示。

**文件夹颜色**（`features/vault/folders/folderColors.ts`）另有一组七色：红、橙、黄、绿、蓝、紫、粉，加上默认的中性色。侧栏里图标只有 16px，颜色必须一眼分得开，所以比身份色更鲜明。颜色旁边总有文件夹名。

**`studio/src/design/stageColors.ts`：素材与项目共用的阶段色**，随主题变化，没有一档是红色（红色只表示出了问题）。

| 阶段 | 素材 / 项目 | 颜色 |
|---|---|---|
| 收集箱 / 构想 | spark / idea | `--ink-3` |
| 已整理 | curated | `--stage-curated`（`--chart-2`） |
| 实现中 | building | `--stage-building`（`--signal`） |
| 已落地 | realized | `--stage-realized`（`--ok`） |
| 已变现 | monetized | `--stage-monetized`（`--chart-3`） |

阶段色只用于圆点、细条与图例，旁边总有阶段名称。

---

## 3. 字体、版心与编辑阅读系统

### 3.1 字体栈（零网络字体，Local-first）

Weft 是本地优先应用，**不下载任何网络字体**（离线可用、零隐私外泄、零首屏闪烁）。三套字体栈全部依赖系统字体，拉丁字形优先命中前段字体，中文字形自然回落到后段中文字体：

| 令牌 | 字体栈 | 用途 |
|---|---|---|
| `--font-sans` | `-apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", "PingFang SC", "Hiragino Sans GB", "Noto Sans SC", "Microsoft YaHei", sans-serif` | 全部 UI、默认正文 |
| `--font-serif` | `ui-serif, "New York", "Iowan Old Style", "Charter", Georgia, "Songti SC", "Noto Serif SC", "Source Han Serif SC", "STSong", serif` | 只用于长文：`/build` 的标题、引文和首字、衬线阅读模式、歌词海报。界面不用 |
| `--font-mono` | `ui-monospace, "SF Mono", SFMono-Regular, "JetBrains Mono", Menlo, Monaco, Consolas, "Noto Sans Mono CJK SC", monospace` | 代码、快捷键、哈希与路径、手稿等宽模式 |

中英配对原则：衬线模式下拉丁用 New York / Iowan / Charter（编辑气质、x 高度适中），中文用宋体系（Songti SC / 思源宋体）；两者笔画粗细接近，混排不“跳”。无衬线模式拉丁用 SF Pro，中文用苹方。

### 3.2 UI 字号阶梯（9 级）

| 令牌 | 字号 / 行高 | 字重与字距 | 用途 | 合并的旧写法 |
|---|---|---|---|---|
| `--text-micro` | 10 / 14px | 600，大写，`+0.06em`（仅拉丁） | 分组小标题、数字徽章 | `9px`、`9.5px`、`10px` |
| `--text-meta` | 11 / 16px | 450 | 元信息、时间、快捷键 | `10.5px`、`11px` |
| `--text-ui` | 12 / 18px | 450–500 | 紧凑 UI、按钮 xs/sm | `11.5px`、`text-xs`、`12px` |
| `--text-body` | 13 / 20px | 400 | UI 正文、列表行 | `12.5px`、`13px`、`13.5px`（UI 场景） |
| `--text-emph` | 14 / 21px | 500–600 | 一行的名字 | `text-sm`、`14px` |
| `--text-title` | 16 / 24px | 600 | 弹窗和空状态的标题（`.at-title`） | `15px`、`text-base`、`16px` |
| `--text-section` | 20 / 28px | 600，`-0.01em` | 页面标题（`PageFrame` h1） | `text-lg`、`text-xl` |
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

计数、时长（`3:42`）、文件大小、采样率（`24-bit / 96 kHz`）、热力图日期统一 `tabular-nums`；等宽字体只用于代码、快捷键、查询语法、哈希与路径，不用于普通数字。

---

## 4. 表面、层级与动效

### 4.1 表面

| 层 | 令牌 | 典型元素 |
|---|---|---|
| 窗口与侧栏 | `--bg-shell`、`--bg-rail` | 左右侧栏、表头 |
| 页面 | `--bg-canvas` | 素材墙、文档 |
| 文字底块 | `--bg-tile` | 想法、链接、未知文件；无描边、无阴影 |
| 卡片 | `--bg-surface` + 1px `--line`（`.at-card`） | 装文字或控件的卡片。图片从不放进卡片 |
| 压低的底 | `--bg-well`（`.at-tray`、`.at-well`） | 看板列、分段控件的轨道、搜索框 |
| 浮层 | `--bg-elevated` + 1px `--line-strong` + `--float` | 菜单、弹窗、消息、Agent 层 |

图片自己就是瓦片：圆角，没有描边、阴影和内边距。白底图片在白页面上需要边界，用一条压在图上的细线，不占地方。滚动内容和网格不做背景模糊；只有盖在图片或视频上的工具条可以用 `weft-glass`。

### 4.2 阴影

只有一种，给真正浮起来的东西：

```css
--float:
  0 1px 2px rgb(var(--shadow-rgb) / calc(.05 * var(--depth))),
  0 12px 32px -8px rgb(var(--shadow-rgb) / calc(.16 * var(--depth)));
```

主题只决定 `--shadow-rgb`（颜色）和 `--depth`（深度，深色主题为 3.4）。组件里不写阴影颜色。`--raised` 是唯一的例外：列表里“你在这里”的那一项，一枚几乎贴着底的白键。

### 4.3 圆角、层级与间距尺度

**圆角**

| 令牌 | 值 | 用途 |
|---|---|---|
| `--radius-micro` | 4px | 复选框、行内代码 |
| `--radius-chip` | 6px | 行内引用、快捷键 |
| `--radius-plate` | 6px | 直接放在页面上的图：素材、封面、截图 |
| `--radius-control-sm` | 8px | 菜单里的一行、工具提示 |
| `--radius-control` | 10px | 输入框、下拉选择 |
| `--radius-card-sm` | 12px | 小卡片、行内的空状态 |
| `--radius-card` | 14px | 弹层、消息 |
| `--radius-stage` | 16px | 大型独立浮层。工作台与检视栏沿用 14px 卡片圆角 |
| `--radius-overlay` | 18px | 模态框、悬停抽屉、命令面板 |
| `--radius-art` | 20px | 网格中的专辑封面（测试锁定） |
| `--radius-sheet` | 28px | 底部 Sheet 顶角、全屏播放器封面（测试锁定） |
| `--radius-pill` | 9999px | 所有按钮、标签、搜索框、分段控件、底部栏、头像 |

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
| Quick Look 桌面 | 58 | `AssetLightbox` 桌面态，令牌 `--z-lightbox-stage`：盖住页面和播放器，与右侧面板并排而不覆盖它 |
| Quick Look 手机（全屏） | 65 | `AssetLightbox` 手机态 |
| 手机抽屉 / 斜杠菜单 | 70 | 手机右侧 AI 抽屉、`MarkdownSlashMenu` |
| Sheet | 72 | `NowPlayingSheet`、`MobileBottomSheet`、手机导航抽屉 |
| **Agent 层** | **74** | `AgentLayer`，令牌 `--z-agent-layer`：高于以上全部，低于需要先回答的弹窗 |
| 模态 | 75 | `Modal`、解锁窗、修订抽屉 |
| 弹层 | 80–82 | 过滤弹层（80）、画布菜单与弹层（82） |
| 通知与右键菜单 | 85 | `ToastViewport`、`ContextMenu` |

**间距**：4px 基线，常用 `4 / 8 / 12 / 16 / 24 / 32 / 48`；页面边距桌面 24px、手机 16px；分区节奏 32px（现有 28px 允许保留到所在文件被改动时）；卡内边距 12px（标准）/ 16px（Hero）。

### 4.4 动效分级

| 档位 | 进入 | 退出（×0.7） | 曲线 | 适用 |
|---|---|---|---|---|
| 微 Micro | 120ms | 84ms | `--ease-spring` | 开关、复选框、悬停变色 |
| 浮层 Popover | 180ms | 126ms | `--ease-spring` | 菜单、弹层、命令面板、消息滑入、分段滑块 |
| 抽屉 Drawer | 260ms | 182ms | `--ease-spring` | 侧边抽屉、检视栏、停靠栏让位、消息展开 |
| 页签 Sheet | 320ms | 224ms | `--ease-sheet` | 底部 Sheet、全屏播放器、手机素材详情 |

静置时一切静止。播放和加载中的进度只反映当前活动。系统或应用开启减弱动画时，反馈改用颜色、轮廓或最终位置。

```css
:root {
  --dur-micro: 120ms; --dur-popover: 180ms; --dur-drawer: 260ms; --dur-sheet: 320ms;
  --ease-spring: cubic-bezier(0.16, 1, 0.3, 1);
  --ease-sheet: var(--ease-spring);
}
```

#### 外壳与指针反馈

- 悬停、按下、选中只改变颜色。卡片和按钮不倾斜、不靠近指针、不移动点击区域，没有追光和扫光。
- 侧栏和手机底栏的当前项底片用 transform 平移到位，不动画尺寸。
- 路由标题和正文首帧直接显示。WKWebView 隐藏时可能暂停动画，`AppProviders` 同步 `data-page-hidden`，这时直接显示结果。
- 用户主动触发的翻面、拖动与归位保留。翻面卡必须隐藏非活动面并加 `inert`。
- 就地打开的输入框（改名、加标签、菜单里的搜索）出现时光标就在里面。Studio 运行在 Preact 上，它不会执行 `autoFocus`，SVG 里的 `tabIndex` 也不生效，两处都由 `app/preactGaps.ts` 补上。
- 手机主要控件触区至少 44 × 44px。悬浮窗使用桌面密度，紧凑 360 × 64px，展开 360 × 420px。

Tooltip 时序：指针悬停 500ms 后出现；800ms 内移到下一个触发器时 0ms 出现（暖启动）；键盘聚焦立即出现。

### 4.5 SegmentedPill 滑动指示器几何

```
╭────────────────────────────────────────────╮  轨道：内边距 3px，胶囊形，底 --bg-well，无描边
│ ╭──────────╮                                │  选项高：sm 28px，xs 24px，手机 44px
│ │  ◉ 网格  │   ☰ 列表        ▦ 拼贴          │  滑块：上下各留 3px，胶囊形，底 --seg-on，无阴影
│ ╰──────────╯                                │  位置和宽度取当前按钮的实测值
╰────────────────────────────────────────────╯
```

- 分段底片用 `translateX(x)` 平移 180ms，曲线取 `--ease-spring`。宽度直接取当前按钮的实测值，首次渲染不做过渡。
- 用 `ResizeObserver` 监听轨道（字体加载、语言切换、计数变化都会改宽度）。
- 按钮透明并位于滑块之上；当前项 `--ink`，其余 `--ink-2`，字重都是 500，切换时不会变宽。
- 一行放不下时可以横向滚动，右边淡出表示后面还有。
- 键盘：`aria-pressed` 表示当前项，左右方向键、`Home`、`End` 切换。
- 减少动态：滑块直接跳到目标位置。

### 4.6 消息

| 项 | 规格 |
|---|---|
| 什么时候用 | 事情发生在别处，或需要撤销。就在眼前的结果不再弹消息；输入框里的事写在输入框里 |
| 位置 | 桌面右上 `top 64px; right 16px`，从右侧滑入。底部留给 Agent、播放器和批量操作。手机在底栏上方，对话打开时改到顶部 |
| 宽度 | 桌面 356px，手机 `calc(100vw - 32px)` |
| 叠放 | 最多 3 张。最新的在最前，旧的只露出边：`translateY(10px × i) scale(1 - 0.05 × i)`，内容隐藏 |
| 展开 | 悬停或焦点进入时排成一列，间距 8px |
| 计时 | 信息/成功 4200ms，警告 6000ms，错误 8000ms；展开或页面隐藏时暂停 |
| 语义 | 错误 `role="alert"`，其余 `role="status"` |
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
| 卡片悬停 | 颜色与可用操作 | 相同 |
| 分段滑块 | 滑动 | 直接跳位 |
| 消息滑入与展开 | 位移 | 直接出现、直接全部展开 |
| 播放中的黑胶、频谱 | 跟随播放状态 | 静止帧 |
| 骨架 | 静态 | 静态 |
| Agent 小形象 | 随状态变化的小动作 | 静止的姿势，文字照常更新 |
| 页面平滑滚动（大纲跳转） | `smooth` | `auto` |

### 4.9 页面内容按所在列的宽度布局（容器查询，而非窗口断点）

页面内容拿到的宽度不是窗口宽度，而是窗口减去左栏（约 216px）和右抽屉（默认 340px，可拖到 680px）。`sm:`/`md:`/`lg:`/`xl:`/`2xl:` 按**窗口**计算，所以在 1440px 窗口里、右抽屉 680px 时，页面只有约 544px，`xl:grid-cols-3` 仍会挤出三列卡片，`hidden lg:inline` 的标签会逐字折行。

| 范围 | 规则 |
|---|---|
| 页面内容（`features/**`） | 用 Tailwind v4 容器变体（`@md:`、`@2xl:`、`@min-[650px]:`），把 `@container` 放在**叶子布局容器**上；需要 JS 决定的（哪些面板存在、哪些折叠成 Sheet）用 `useElementWidth`（`ResizeObserver`，参照 `useDockStack`） |
| 外壳（`app/**`）与手机/桌面切换 | 保持按视口：`max-md:`、`@media (max-width: 767px)` |
| 阅读器 `.weft-reader-stage`、`library-tools` 等 CSS 文件 | 用 `container:` 命名容器和 `@container name (…)` 查询，流体字号与留白用 `cqw` 而不是 `vw` |
| 禁止 | 在舞台 `<main>`、`PageFrame`、页面根上放 `container-type`：容器会让 auto 宽度的 flex 子项塌成约 2px、让子元素外边距不再穿透，影响其内所有页面；早期容器查询草案还让容器成为 `position: fixed` 后代的包含块（Chromium 159 实测不会，桌面壳所用的系统 WebKit 未实测）。浮层一律 portal 到 `document.body`，叶子容器就不会影响它们 |

回归门禁：`src/design/layoutContainerContract.test.ts` 读取源码，`features/**` 内出现视口 `lg:`/`xl:`/`2xl:` 工具类即失败，没有例外，并检查容器变体所在 feature 内确有 `@container`，且 `AppShell.tsx`、`PageFrame.tsx` 与舞台 CSS 规则没有 `container-type`。

示例阈值：原型工作台（`workbenchLayout.ts`）≥ 720px 时面板在画面旁边，画面始终 ≥ 380px，更窄时面板盖在画面上、用完收走；电脑屏的画面从不窄于 1024px，放不下就整张缩小；阅读器 ≤ 1080px 时目录变为标题加章节胶囊、整页给书，≤ 860px 翻页控件换行，≤ 620px 进入手机排版。

### 4.10 Agent 层

`features/ai/layer/AgentLayer.tsx` 挂在 `document.body` 上，按内容区居中，层级见 §4.3。它是**一整张**实色的面板，宽度上限 640px：

```
┌──────────────────────────────────────┐
│ 上方面板：一次只放一种内容            │  优先级：需要回答的问题 › @ 和 / 列表 › 对话 › 粘贴的内容 › 建议
├──────────────────────────────────────┤
│ ◉  状态一句话            0:12  停止  │
│    问点什么，或者贴个链接让它去读      │  第一行：文字，只有它会增高
│ +  正在看的素材     权限  模型   ↑   │  第二行：控件
└──────────────────────────────────────┘
```

- 标签、提示、预览都在这张面板里，不单独浮在页面上。面板后面的页面底部淡出，停靠栏按 `--composer-clear` 让位。
- 粘贴的内容各有样子：链接一枚一枚，重复的合并；表格还是表格；颜色是色块；超过 1,500 字的长文收成一块，点一下放回来。每样都能去掉。
- 发不出去的原因写在输入框里，改了内容就消失。
- 忙的时候回车排队、⌘回车接手。调研时说的话直接改方向，不算排队。
- 停靠到右侧时层不渲染，同一段对话和草稿在右侧面板里，下次打开还记得。手机上小形象在底栏，点开是整屏对话。

**小形象**（`AgentFigure`）是一团毛线，同一个形状有八种状态：空闲、在听、在读、在找、在写、等你、完成、出错。旁边永远有文字。点它看“在做和做过的事”。已经结束的条目显示结果的第一句。只有不回答就做不下去的才叫“在等你”；报告里的整理建议可做可不做，看过就不再提示。

**对话**不装框：提问是右侧的浅色气泡，回答直接写在面板上。执行步骤默认收起，需要确认的改动和失败原因留在正文里。报告是一张卡：先一句结论，再逐条要点和出处，然后是没查到的、可以接着做的、要不要顺手整理。窄于 400px 时，建议的按钮换到文字下面。清单和选项的保存规则见[写作与撤销](markdown-and-undo-history.md#在文档中保留生成结果)。

### 4.11 平面与共用控件

`studio/src/styles/atelier.css` 是唯一的共用样式层，`design/atelierContract.test.ts`、`design/swissCardContract.test.ts` 校验它。页面不自己画按钮、标签和菜单。

| 类 | 用途 |
|---|---|
| `.at-card` | 装内容的卡片。新页面不用，只剩捕捉小窗、独立分享页和开头列出的那几处旧界面 |
| `.at-well` | 压低的底：轨道 |
| `.at-ink`、`.at-key` | 实心主按钮；带细线的次按钮 |
| `.weft-search` | 搜索框：胶囊形，焦点描在整个胶囊上 |
| `.weft-chip` | 几个里选一个，选中的填实 |
| `.weft-tool`、`.weft-icon-btn` | 栏里的安静按钮，指到或菜单打开时才有底 |
| `.weft-seg` | 分段控件：轨道和当前项的一块面 |
| `.weft-select`、`.weft-menu-row` | 下拉选择；菜单里的一行 |
| `.weft-count`、`.weft-swatch`、`.weft-range` | 角标数字；色块；滑杆 |
| `.weft-popover` | 菜单和气泡面板，正文 13/20px |

| 排印角色 | 用途 |
|---|---|
| `.at-display` / `.at-title` | 大标题 / 小标题，同一种无衬线字体，靠字号和字重分级。页面和各部分的名字由 `PageFrame`、`Part` 写 |
| `.at-kicker`、`.at-caption`、`.at-folio` | 标题上方的小字；图注；计数和时间 |
| `.at-numeral` | 大数字，等宽数字 |
| `.at-rule` | 贯穿一行的 1px 分隔线 |

使用规则：

1. 层级靠字号、字重和留白，不靠再加一层框。一个元素最多一条描边，描边和阴影不叠用。
2. 颜色和阴影只引用令牌。`!important` 只允许出现在 `index.css` 的减弱动画和强制颜色规则里。
3. 页眉的小字不重复标题；没有合适的词就不写。
4. 样张用被展示对象自己的颜色和字体，不随主题变化：风格指南样张、设计系统样张板的颜色只来自数据，组件里不写死色值。
5. 嵌入的网页和原型在沙箱里保持自己的配色。

### 4.12 版式：一页就是一份目录

所有页面用同一套版式。它写在 `studio/src/components/page/page.css`（全部在 `@layer components` 里），组件在 `studio/src/components/page/`。页面自己的样式只写它独有的东西。

**规则**

1. **没有盒子。** 内容直接放在页面上：不用白底框、不用描边框、不用静止阴影，也不在框里再放框。阴影只给浮起来的东西：Agent 层、菜单、对话框、多选操作条。
2. **线分两种。** 一栏或一组数字的开头用 1px 墨线（`--ink`）；两条内容之间用 1px 细线（`--line`）。
3. **名字在左，内容在右。** 每个部分的名字占左边 168px 的一栏，内容从同一条线开始。窄于 780px 时名字移到上面。每页只有这两条左边界。
4. **底色只表示两件事**：指针在上面（`--bg-hover`），或者它被选中了（`--signal-bg`）。
5. **种类是文字，不是按钮。** 页面第一行的几种内容用 `Kinds`（文字，选中的下面有一条线）。胶囊形的 `Choice` 只用来选一个设置值。
6. **状态和标记是文字。** 「默认」「内置」「已存密钥」用小一号的灰字写在名字后面，不用胶囊徽章。出错用 `--danger`，正常不用颜色。
7. **一个窗口一个实心按钮**，在右上角，由页面的 `main` 给出。页面里的其他动作是文字按钮（`.weft-tool`）、图标按钮（`.weft-icon-btn`）或 `Button`（`secondary`）。
8. **一行的动作平时不出现**，指针移上去或键盘走到时才出现（`.weft-line-acts`）；超过两个就收进 `⋯` 菜单。开关一直在。触屏上全部常显。
9. **要填好几项的事放进对话框**，不在页面上展开一整块表单。
10. **不能反悔的事先问一句**，用 `Question`；能撤销的事直接做，再给撤销。看得见的结果不再弹消息。
11. **图就是图。** 图片、封面、截图直接放在页面上，圆角 6px（`--radius-plate`），名字和说明写在下面，不压在图上。
12. **侧栏跟着页面走。** 每一页的侧栏列出这一页里面的东西，见 `studio/src/app/rail/`。素材库是文件夹和标签，落地是文档，任务是今天、进行中和各个话题，音乐是歌单，设置是它的各个部分。没有自己内容的页面显示素材库的侧栏。
13. **同一件事只有一个叫法和一个入口。** 能新建的东西都写在 `newThings.ts`，主按钮旁的菜单、⌥N 和 ⌘K 从同一处读。设置只有 `/settings` 一页，发出去的东西只有 `/share` 一页，旧地址会转过去。

**组件**

| 用途 | 用什么 |
|---|---|
| 一整页 | `PageFrame`（名字、第一行、搜索、主按钮），设置里用 `SettingsSection` |
| 第一行的几种内容；一个设置值 | `Kinds`；`Choice` |
| 页面的版心 | `<Sheet>`；阅读和设置用 `<Sheet narrow>` |
| 一个部分 | `<Part name count note beside>` |
| 一条内容 | `.weft-line`，两行以上加 `data-tall`；里面依次放 `.weft-line-sign`（图标）、`.weft-line-words`（`b` 名字、`em` 名字后的小字、`small` 事实）、`.weft-line-facts`、`.weft-line-acts`、开关 |
| 一项设置 | `<SetRow name help>`，控件放不下一行时加 `tall` |
| 一句提醒 | `<Say tone icon>` |
| 填几项的窗口 | `FormSheet`：几个字段、取消和保存，左下角是删除 |
| 不能反悔时问的那一句 | `Question`，焦点先在安全的答案上 |
| 边打字边挑一个 | `Picker`；在窗口里用 `PickList`；挑素材用 `AssetField` |
| 挂在按钮上的小面板 | `Popover`，会避开窗口边缘，Esc 关掉，焦点还给按钮 |
| 一件素材本来的样子 | `ObjectLook`，⌘K 的预览和引用的预览都用它 |
| 看板的一栏 | `.weft-column`，里面是 `.weft-block` |
| 一面墙 | `.weft-wall`，里面是 `<Plate>` |
| 一排数字 | `.weft-figures` 里放 `.weft-figure`（`small` 名字、`b` 数字、`p` 说明） |
| 什么都没有 | `.weft-part-none` 一句话；整页都空才用 `EmptyState` |
| 从几个里选一个，选之前能看到样子 | `.weft-samples`，见 `AppearanceSettings.tsx` |
| 一行里的一个值，点了才换 | `CustomSelect variant="bare"`：平时只有字，指上去才有底 |
| 会随字数变高的名字 | `GrowingLine` |
| 改动前后 | `DiffRows` |

**文档里的东西**：图、影、声、存下来的网页、图形和小页面都用 `EmbedFrame`（`components/markdown/MarkdownEmbedFrame.tsx`）：东西在上，一行小字在下，能做的事在那一行的末尾，指上去才出现。Agent 画的数字、图表、清单和对照用 `generativeUi.css`，字号跟着正文。`/` 和 `@` 的列表用 `caretMenu.css`，引用的预览用 `peek.css`，源码、分屏和双语用 `features/build/documentViews.css`。这几个文件不放进 `@layer`，因为正文的 `.weft-prose` 也不在层里，放进去会被它盖过。

**样板**：设置里的「外观与语言」「模型」「Agent」、任务的时间线、话题的模块页、交付的「作品」。

**首屏**：每一页都要等 `main.tsx` 静态引用的全部代码。Markdown 解析器、YAML、公式、压缩包和二维码跟着用到它们的页面加载，`design/firstLoad.test.ts` 看着这件事，并说出是哪一串引用把它们带了进来。

---

## 5. 原子组件状态矩阵

通用约定：焦点一律使用 `:focus-visible` 2px `--focus-ring` 实色描边、2px 外偏移、4px `--focus-halo` 光晕；禁用一律 `opacity: 0.4` + `pointer-events: none` + `aria-disabled`；手机端（`<768px`）一律 ≥ 44px 热区。

### 5.1 Button

| 尺寸 | 高 | 水平内边距 | 字号 |
|---|---|---|---|
| xs | 26px | 10px | 12px |
| sm（默认） | 32px | 14px | 13px |
| md | 36px | 16px | 13px |
| touch | 44px | 20px | 14px |

全部是胶囊形。

| 状态 | primary | secondary | ghost | danger |
|---|---|---|---|---|
| default | `--accent` 底、`--accent-fg` 字 | `--bg-surface` 底、1px `--line-strong`、`--ink` 字 | 透明、`--ink-2` 字 | `--danger-bg` 底、`--danger` 字 |
| hover | 填充混入 14% 底色 | `--bg-hover` | `--bg-hover`、字色 `--ink` | 描边 `--danger-border` |
| focus-visible | 通用焦点环 | 通用焦点环 | 通用焦点环 | 通用焦点环 |
| active | 填充混入 24% 底色 | `--bg-active` | `--bg-active` | 描边 `--danger` |
| selected（`aria-pressed`） | — | `--bg-active`、字色 `--ink` | `--bg-active` | — |
| disabled | 0.4 不透明 | 同左 | 同左 | 同左 |
| loading | 14px 转圈替换图标，文字保留，宽度锁定，`aria-busy="true"` | 同左 | 同左 | 同左 |
| error | 使用 danger 变体 + 下方一行 `--danger` 说明，不抖动 | — | — | — |
| mobile | 自动使用 touch 尺寸；相邻间距 ≥ 8px | 同左 | 同左 | 同左 |

纪律：每屏最多一个 primary；危险操作必须“图标 + 动词”（如“删除 3 项”），永不只用颜色。

### 5.2 SegmentedPill

| 状态 | 规格 |
|---|---|
| default | 轨道 `--bg-well`，胶囊形；选项透明，`--ink-2` |
| hover | 选项字色 `--ink` |
| focus-visible | 单个选项获得焦点环（方向键漫游） |
| active | 字色 `--ink` |
| selected | 滑块（`--seg-on`）落位（§4.5），字色 `--ink` |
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
| default | 静态 `--bg-well` 底色 |
| loading | 容器 `aria-busy="true"`，区域内只出现一次视觉隐藏文本“正在加载… / Loading…” |
| empty / error | 由 `EmptyState` 或错误提示替换，切换时 120ms 淡入，不发生布局位移 |
| reduced motion | 无流光，静态底色 |
| mobile | 形状随手机布局（两列卡、整宽行） |

规则：骨架几何必须与最终布局一致（行数、列数、密度档位），**零布局位移**。

### 5.4 Tooltip

| 项 | 规格 |
|---|---|
| 外观 | `--ink` 底、`--bg-surface` 字（反色，对比度 ≥ 13:1），12px 字，内边距 6×8px，圆角 8px，最大宽 240px |
| 快捷键 | `<kbd>` 11px 等宽，圆角 6px，底是文字底色的 16% |
| 定位 | 默认上方，8px 偏移，距视口边 ≥ 8px 自动翻转 |
| 时序 | 悬停 500ms、暖启动 0ms、键盘聚焦立即；离开或按下立即消失 |
| 语义 | `role="tooltip"`，触发器 `aria-describedby`；`Esc` 关闭；不承载必要信息（可访问名仍由 `aria-label` 提供） |
| 手机 | 不显示悬停提示，按钮必须有可访问名 |

### 5.5 EmptyState

```
              ◇                      ← 描线图标，28–30px，--ink-3，后面没有底
       还没有能交付的作品              ← 16px / 600 / --ink
在「落地」里把文档推到「已定稿」，它就会出现在这里。 ← 13px / --ink-2，最宽 380px
          [ 去落地 ]                 ← 一个次按钮 + 可选快捷键提示
```

| 变体 | 场景 | 规格 |
|---|---|---|
| region（默认） | 整页、整区为空 | 居中，上下留白 56px，最宽 460px |
| inline | 列表内、弹层内为空 | 水平排列：图标 + 一句话 + 按钮 |
| filtered | 过滤后为空 | 主按钮固定为“清除条件” |
| first-run | 首次使用 | 允许一个次级文字链接（如“导入 .weftpack”） |
| error | 加载失败 | 图标换成 `--danger` 色，按钮“重试”，文字说明原因 |

禁止虚线框（`border-dashed` 只保留给拖放目标）。一页里只有一部分是空的，用 `.weft-part-none` 写一句话。

### 5.6 底部操作区

`useDockStack()` 统一计算底部间距，同时考虑 Agent 输入栏、批量操作、播放器和通知的位置。

| 元素 | 结构与用途 |
|---|---|
| Agent 层 | 见第 4.10 节 |
| 素材批量操作 | 一条浮起的工具栏，始终在 Agent 输入框上方，手机按三列排列。菜单向上打开 |
| 手机导航和迷你歌词 | `DynamicPill` 使用 `--radius-pill`、实色底、细边与 `--shadow-float`。底栏有六个触控目标，见 §5.9 |

### 5.7 Modal

| 项 | 规格 |
|---|---|
| 尺寸 | sm 384px / md 512px / lg 640px（命令面板）/ xl 768px |
| 外观 | `weft-glass-float`，圆角 18px，1px `--line-strong`；遮罩 `--scrim`，不模糊 |
| 头部 | 标题 15px/600，副标题 13px `--ink-2`，关闭按钮 26px（手机 44px） |
| 进入 / 退出 | 透明度 + `scale(0.98 → 1)` 180ms / 126ms；reduced motion 仅透明度 |
| 无障碍 | 焦点陷阱；打开时焦点进到标了 `autofocus` 的那一项，没有就是第一个输入框，再没有就是窗口本身，不落在关闭按钮上；关闭后回到打开它的地方；`aria-labelledby` 指向标题；`Esc` 只关最上面的一个 |
| 变体 | `question`：一句话加两个答案，没有关闭按钮；`bare`：内容自己占满，从上方垂下来，⌘K 用它 |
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

### 5.9 MobileBottomNav（手机底部导航）

```
 ╭────────────────────────────────────────────────╮   左右各 16px 内缩，距安全区 8px
 │ 素材库    落地    任务   ( + )   ◉ Agent   我的 │   高 56px，胶囊形，实色底加 --shadow-float
 ╰────────────────────────────────────────────────╯   当前项背后有一块平移的底片
```

| 项 | 规格 |
|---|---|
| 预留 | `--mobile-nav-h: 4rem`（56px 胶囊 + 8px 间隙），外壳仍用 `pb-[calc(var(--mobile-nav-h)+env(safe-area-inset-bottom))]`（测试锁定的类名不变） |
| 类名契约 | 保留 `md:hidden` 与 `pb-[env(safe-area-inset-bottom)]` 中的 `safe-area-inset-bottom` |
| 选项 | 素材库 `/library`、落地 `/build`、任务 `/tasks`、创建（主色 44px 圆钮，打开采集窗口）、Agent（小形象和它此刻的状态，点开是整屏对话）、我的 `/settings`；每项 ≥ 44×44px，标签 11px |
| 激活 | `aria-current="page"`，滑动底片 260ms；图标描边 2.4，字重 600 |
| 按压 | `scale(0.96)` 120ms |
| 键盘弹出 | `visualViewport.height < innerHeight × 0.75` 时隐藏，避免遮挡输入框 |
| reduced motion | 底片直接跳位 |

---

## 附录：重新生成颜色表

```sh
python3 -I scripts/design-tokens.py            # 打印两张表
python3 -I scripts/design-tokens.py --write    # 写回 §2.3 和 §2.4
```

只依赖标准库。有一格低于门槛时脚本报错退出；同样的门槛由 `studio/src/design/themeContrast.test.ts` 在每次测试时检查。
