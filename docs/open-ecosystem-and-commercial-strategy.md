# 开放生态与商业策略（MIT 开源版 · 2026）

> **当前策略状态（2026-12，以本版为准）**
>
> 自提交 `5bfb9be` 起，Weft 核心产品已全面转为 **100% 免费、MIT 开源、本地优先**，并已彻底移除本地 Pro gate、离线试用（trial）、license key 与付费墙代码。本策略确立 MIT 开源前提下的可持续商业模型、开放生态边界与 90 天冷启动打法。

---

## 1. 产品定位与生态边界

Weft 的市场切入点是 **「本地优先、Design-to-Agent 的创作者工作台」**：把视觉灵感持续沉淀为个人品味（`TASTE.md`）与设计系统（`DESIGN.md`），就地生成可交互原型、长文蓝图与双语作品，并通过标准 MCP + `SKILL.md` 桥接主流编码 Agent，最终以可审计、可加密的 `.weftpack` / 静态站交付。

### 永久免费且 MIT 开源的本地核心（零阉割承诺）

以下能力永久免费、免登录、无配额上限，用户随时可以自托管或离线运行：

- **完整桌面端、Studio Web 与 CLI**：灵感资产库、空间画布、Live Markdown、原型工坊、沉淀库、自动调研监测、音频库、双语翻译。
- **全部开放协议与本地扩展**：21+ 工具 MCP Server（stdio / HTTP）、AAIF `SKILL.md` 技能引擎、BYOK / Ollama / 本地 ACP & Headless CLI Agent、Remote ACP、局域网/无头自托管同步（`weft serve --headless`）。
- **全部本地交付与品牌自主权**：`.weftpack` 导出导入、`public / unlisted / sealed` 静态分享包导出、`hide_branding` 与 `custom_footer` 元数据控制。

### 开放协议护城河

- **`.weftpack`（`weft.pack.v3`）**：可审计、可校验 SHA-256、支持客户端 AES-256-GCM 加密的创作者作品与模板交换格式。
- **标准 MCP 2.5**：既是外部编码 Agent（Claude Code / Codex / Cursor / Antigravity）的「视觉与设计记忆中枢」，也是可挂载外部 MCP 工具的安全本地宿主。
- **AAIF `SKILL.md` 开放技能标准**：工作流以可读、可版本控制的 Markdown 技能包形式沉淀与分享，不制造私有插件锁定。

### 外部媒体连接器边界（External Media Connectors Boundary）

Weft 的 MIT 开源核心严格聚焦于**本地优先的灵感资产库、设计令牌/原型中枢与母稿唯一事实源（SSOT）**（`/library` 灵感与参考收藏、标签与视觉品味 `TASTE.md`/`DESIGN.md`/W3C DTCG、DOM 原型、`/build` 母稿全文与修订历史、`.weftpack` 静态交付）。登录态社媒抓取、实时多平台热点榜单、多账号隔离浏览器池、7 平台矩阵发布、私域评论商机 CRM 与投放归因等重运营能力**明确留在核心之外，零侵入 Weft SQLite Schema**。

这些外部媒体连接能力通过双向标准 **Streamable HTTP MCP**（同时兼容本机回环与跨机 Tailnet + Bearer Token 鉴权，Weft 已内置 `astralis` 等 14 个外部 MCP 预设）委托给独立媒体连接器（如 Astralis）承接：

- 热点情报与社媒调研通过 `weft_capture` / `weft_project_manage` 进入 Weft；
- 多平台分发包与视觉包装通过 `weft_project_get` 与 `yeisme.design-token.v1` 只读消费 Weft `/build` 母稿与设计令牌；
- 发布结果通过 `weft_project_manage(patch_doc)` 幂等回写至母稿文末的受控 Markdown 标记块（`<!-- astralis:receipts:start -->` ... `<!-- astralis:receipts:end -->`），自然进入 Weft 版本历史且保持 `.weftpack` / Markdown 导出纯净可读。

---

## 2. MIT 开源下的四层可持续商业模型

参考 Obsidian（核心免费 + Sync/Publish 订阅）、Raycast（免费启动器 + 托管 AI 便利）、AFFiNE（MIT 开源 + Cloud/Team）的成熟路径，Weft **不靠阉割本地功能收税，而靠「托管基础设施便利 + 免配多模态算力 + 创作者交易市场 + 团队品味治理」实现长期复利**：

| 商业层级 | 目标人群 | 参考定价（双币种） | 付费价值主张（为什么愿意买单） | 与 MIT 本地的边界 |
| :--- | :--- | :--- | :--- | :--- |
| **1. Weft Local (MIT)** | 所有个人创作者与开发者 | **$0 / ¥0** | 完整本地工作台、自托管同步、BYOK、MCP/Skills、静态分享导出 | 永久开源免费，建立最高开发者口碑与传播势能 |
| **2. Weft Cloud (Sync + Publish)** | 多设备创作者、自由职业设计师、独立开发者 | **$6/月 或 ¥29/月**（年付优惠） | ① **零运维 E2EE 多端中继同步**（Mac / Windows / 手机秒同步，无需自购 VPS 配反向代理）；② **`*.weft.run` / 自定义域名一键托管分享**，支持 Sealed 加密分享的**在线即时吊销访问码、版本更新与聚合访问统计**（无需重新导出上传静态托管） | 卖的是「零运维基础设施与持续托管便利」；自托管与手工静态托管永远免费 |
| **3. Weft AI Credits（可选免配路由）** | 不愿折腾多家 API Key 或受限于跨境支付的视觉创作者 | **按量 $5 起 / ¥35 起** 或 **$12/月** | 开箱即用的多模态视觉打标、OCR、参考图拆解、原型生成与双语翻译额度；透明按次计费、不绑卡 | BYOK、Ollama、本地 Claude/Codex 永远免费且不设任何限制 |
| **4. Weft Hub 市场 & Studio Team** | 模板/设计系统作者；产品设计与研发团队 | **市场分成 85/15**；**团队版 $18/人/月** | ① **Weft Hub 精选市场**：官方与社区高质量 `.weftpack`（行业 `DESIGN.md` 套件、交互原型库、Playbook 模式包、验证过的 `SKILL.md` 包）；② **团队治理版**：团队共享品牌 `DESIGN.md` / `TASTE.md` 规范库、多成员 RBAC、客户审稿批注流、SSO 与 CI 规范校验 | 创作者生态反哺获客；团队为「跨设计-工程一致性」买单 |

> **阶段纪律**：在真实周活创作者未达 1,000 人前，**先不投入重支付/账单系统研发**；优先上线高质量开源产品 + 5 套标杆免费 `.weftpack` + `weft.run` Cloud Waitlist，用真实留存与 Waitlist 意愿验证定价，再开支付履约（Stripe / Polar / 微信支付宝）。

---

## 3. PLG 自然增长飞轮

```mermaid
flowchart LR
  A["创作者用 MIT Weft Local 完成真实作品<br/>(参考库 -> DESIGN.md -> 原型/蓝图)"] --> B["导出免费 .weftpack / 静态分享站<br/>(克制的 Built with Weft 来源链接，零追踪脚本)"]
  B --> C["读者/客户/工程师预览作品或导入模板包<br/>30 秒体验完整本地工作台"]
  C --> D["开发者一键接入 MCP + SKILL.md<br/>进入日常高频编码与设计闭环"]
  D --> E["产生多端同步 / 一键发布 / 团队共享刚需<br/>自然转化为 Weft Cloud / Hub / Team"]
```

- **尊重隐私的发现入口**：默认公开分享页脚保留克制的 `Built with Weft` 指向 Weft Hub 模板库，**绝不注入第三方追踪脚本、绝不回传创作者正文**，且用户随时可在本地通过 `hide_branding` 关闭。
- **双引擎拉新**：
  - **开发者引擎**：`brew install` + `weft mcp setup --install` + 官方 `weft-workbench/SKILL.md`；
  - **设计师引擎**：`Weft Clipper` 浏览器插件 + `weft import eagle` 无损迁移 + 免费精选 `DESIGN.md` / 原型 `.weftpack`。

---

## 4. 90 天双语冷启动打法

| 阶段 | 核心交付与抓手 | 主力渠道节奏 | 核心观察指标（未知指标保持实测空白，不虚构） |
| :--- | :--- | :--- | :--- |
| **Day 1–21：破冰种子期** | ① 预编译 `brew`/DMG/Release 上线；② 30 秒高冲击力 Demo（「5 张参考图 → `DESIGN.md` → 可点原型 → Claude Code 经 MCP 还原代码」）；③ 发布官方 `weft-workbench/SKILL.md` 与 `weft import eagle` | GitHub Open Source、Hacker News (Show HN)、X/Twitter (Build in Public)、V2EX、即刻、Linux.do | 安装下载数、GitHub Stars、首次启动完成率、MCP 成功连接率 |
| **Day 22–60：生态扩散期** | ① 发布 `Weft Clipper` Chrome/Arc 插件；② 联合 5–10 位独立开发者与设计师推出 5 套标杆开源 `.weftpack`（SaaS 定价模式包、Swiss 杂志 `DESIGN.md`、独立开发 Launch Kit 等）；③ 发布双语实测对比文 | Product Hunt 正式首发、小红书、B 站、少数派、Figma/Cursor 社区 | Clipper 安装与日均采集数、`.weftpack` 下载导入数、7 日留存、首个原型/分享导出时间 |
| **Day 61–90：商业验证期** | ① 在 `/share` 导出完成页自然挂出「一键发布到 `weft.run`」Beta Waitlist；② 上线 `Weft Hub` 社区模板与 Skill 目录站；③ 发布 3 篇真实设计-开发工作室案例 | Product Hunt Update、X 案例长文、Discord / 微信创作者社群 | `weft.run` Waitlist 登记率、外部静态分享回流率、30 日留存、首批付费意向访谈 |

---

## 5. 匿名转化漏斗与健康度量

坚持零隐私侵入原则：仅在用户明确开启或通过开源发布页/Hub/Cloud 服务端侧统计聚合漏斗，**严禁采集本地工作区正文、资产文件与私有 `TASTE.md`**。

| 漏斗节点 | 度量定义 | 决策用途 |
| :--- | :--- | :--- |
| **Install → First Spark** | 安装后首次成功采集（拖入 / Clipper / Eagle 导入 / 示例库） | 检验冷启动与采集入口顺滑度 |
| **First Spark → Compound** | 至少生成 1 份 `DESIGN.md` / Pattern Card / Prototype / Build 项目 | 检验「从收集走向产出」核心价值是否成立 |
| **Compound → Agent Bridge** | 使用内置 Agent 2.0 审批提案或接入外部 MCP 客户端 | 检验 Agentic 生态粘性 |
| **Compound → Share** | 导出 1 次 `.weftpack` 或静态分享站 | 检验交付与 PLG 传播能力 |
| **Share → Cloud Waitlist / Paid** | 登记或订阅 `Weft Cloud` / `AI Credits` / `Team` | 检验商业化 PMF 与定价合理性 |

---

## 6. 历史方案归档说明

早期版本（v1.6.0 / M16）曾探索过「闭源桌面核 + 离线 Ed25519 Pro License + 5 项本地配额门禁 + 14 天离线试用」方案。随着项目转为 MIT 全面开源，该方案已废弃并从代码库移除；历史设计与归档记录仅保留在 `CHANGELOG.md`（v1.6.0 节）与 `docs/licensing-and-auth-modal.md` 的历史注记中，不再作为当前产品或接口约束。
