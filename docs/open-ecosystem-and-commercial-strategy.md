# 开放生态与商业策略

> **当前状态（2026-12）** 这份文档保留早期商业化探索，以下约束优先于后文的历史方案。Weft 当前核心是 MIT 授权的免费本地优先产品，已移除 Pro、trial、entitlement 和 license API。当前商业化交付围绕可审计 `.weftpack`、public/unlisted/sealed 静态分享、双语 storefront、MCP、Skill 和部署包展开。未知的商业指标保持未知，不用试用或付费数字填充。

## 当前开放生态边界

- Desktop、Studio、CLI 和 Go 服务遵循本地优先工作流，不要求登录、试用或付费授权才能使用核心能力。
- `.weftpack`、静态分享 viewer、MCP 工具、Skill、Creator Hub 和部署包是当前可用的扩展与交付面。
- `hide_branding` 和 `custom_footer` 是项目元数据与展示控制，不代表付费 entitlement。部署前应使用项目当前品牌状态进行确认。
- 远程 ACP、研究、同步和白标能力按当前本地配置与运行模式判断。文档、UI 和 API 不应声称存在已实现的 Pro gate。
- 历史 license 与 trial 说明仅用于追溯旧版本，不能作为当前操作步骤。

Weft 采用 **Obsidian × Raycast** 的组合。桌面端和 Studio 保持闭源、高工艺和一致的本地体验，围绕 `.weftpack`、MCP、社区 Skill、主题与无头自托管协议建立开放生态。创作者可以先在本地完成工作，再决定是否登录、试用或购买 Pro。

## 产品边界

### 闭源高工艺核心

- Desktop 和 Studio 负责创作工作台、空间画布、Live Markdown、研究调度、Agent 调度和商业化交付。
- Local-first 是默认体验。第一次打开时创建本地 owner 和默认 workspace，捕获、整理、写作、研究、打包都不要求登录。
- AuthModal 只在账户、远程服务或 Pro 功能需要时按需出现。三条路径分别是 OAuth PKCE、Headless Server 和 Offline Pro License。

### 开放协议生态

- `.weftpack` 是可审计的内容交换格式，带 SHA-256 对象、项目关系、翻译记录和公开许可信息。
- MCP 提供稳定的只读和受控写入入口，方便外部 Agent 读取工作台上下文。
- 社区 Skill 通过声明式输入、输出和权限边界扩展工作流。默认生成可审阅 proposal，不静默修改创作者内容。
- 主题、Creator Hub 和无头自托管协议允许社区做视觉与部署层的扩展，核心数据仍由创作者掌握。

## 黄金三层权益矩阵

| 层级 | 适用人群 | 核心权益 | 商业入口 |
| --- | --- | --- | --- |
| **Local Free** | 只想本地创作的人 | 永久免登录，2 台内网同步，3 条调研监测，1 个 workspace，带克制的 `Built with Weft` 导流角标 | 完整使用本地核心，分享 `.weftpack` 和公开 storefront |
| **Signed-in Free** | 需要跨设备认领的人 | OAuth 登录，无损认领本地 owner 和内容，保留 Free 配额 | AuthModal 的 OAuth PKCE 标签页 |
| **Weft Pro** | 要求自动化、远程和白标交付的创作者 | Local Free 全部权益，5 个 Pro gate 解锁，Remote ACP，白标 storefront，14 天离线试用 | 早鸟买断 ¥199 / $29，或订阅 ¥28/月 / $6/月 |

Pro 的授权 payload 预留 `product: "suite"`。未来 Creative Suite 联名授权可以复用同一套本地验证器和 `key_id` 轮换机制，不改变现有买家的离线使用方式。Studio 和 Team 是更高的 entitlement tier，可继续沿用 `hide_branding`、`custom_footer`、席位和团队配额字段。

## 极简履约链路

支付和授权验证分离。Lemon Squeezy、Polar 或 Gumroad 负责支付、退款和买家邮件，Weft 负责离线签发和本地验证。

1. 买家在支付页选择买断或订阅，支付平台发送签名 webhook。
2. 一个最小 webhook worker 校验订单状态和产品 SKU，只提取 holder、email、plan、edition、product 和订单号。
3. worker 在隔离环境调用 `weft license issue --privkey-file <issuer-key> --plan pro --edition perpetual --product weft --holder <holder> --json`。
4. 命令输出 `WEFT-PRO.<payload>.<sig>`。worker 将授权 key 放入一次性邮件模板并自动邮件发送给买家，同时保存订单号与 `key_id` 的去重记录。
5. 买家在 AuthModal 的 Offline Pro License 标签页激活。验证完全在本地完成，网络中断不影响后续使用。

私钥只存在签发环境的受限文件或密钥管理器中，文档、日志、webhook 响应和邮件模板都不得包含私钥。Webhook 重试使用订单号和 `key_id` 幂等。退款由支付平台处理，产品可以在下一次状态同步时标记订阅到期，买断授权保持其约定的 perpetual 语义。

这种链路不把每次启动绑定到云端授权验证，消除了云端授权验证单点故障。支付平台不可用时，已激活的本地授权仍然可以使用。平台迁移时只需要保留产品 SKU、签发私钥和公开 key rotation 记录。

## PLG 获客飞轮

1. 创作者用 Local Free 完成一个真实项目，得到一个双语 `.weftpack` 和 standalone storefront。
2. Free storefront 保留小型 `Built with Weft` 角标。角标链接到 Creator Hub 的模板页，展示可复制的 pack、主题和 MCP Skill。
3. 访客先下载一个可审计的免费 pack，再在本地打开并看到完整的 Studio 工作流。
4. Remote ACP、research watches、多个 workspace 和 storefront branding 在当前 MIT 版本中按本地能力提供，不依赖付费 entitlement。
5. 14 天离线 trial 让 Pro 价值在真实项目中被验证。完成项目后，买断或订阅 CTA 回到支付平台，webhook 自动履约。

导流角标只承担发现入口。它不遮挡内容，不把买家数据上传到 Weft，也不在 `.weftpack` 中注入追踪脚本。Pro 的 `hide_branding` 和 `custom_footer` 让付费创作者控制自己的品牌边界。

## 90 天冷启动打法

| 阶段 | 重点动作 | 渠道节奏 | 观察指标 |
| --- | --- | --- | --- |
| 1–14 天 | 准备 3 个双语 pack，分别覆盖研究、视觉参考和 Creator Hub | GitHub 发布 pack 与 MCP 示例，X 发布短视频和构建记录，小红书发布中文拆解 | pack 下载、首次打开、首个项目完成率 |
| 15–30 天 | 发布 Local Free 和 14 天离线 trial，收集 gate 触发反馈 | Product Hunt 首发，X 做 build in public，即刻邀请本地创作者体验 | 激活率、trial start、首个导出时间、首个 `PRO_REQUIRED` 触发 |
| 31–60 天 | 扩大模板和 Skill 供给，展示真实交付 | GitHub MCP 生态提交可复用工具，小红书发布前后对比，Creator Hub 上线精选 pack | pack 到 storefront 转化、角标点击、MCP 安装、激活到付费 |
| 61–90 天 | 打磨 Pro 白标、Remote ACP 和 suite 联名预告 | Product Hunt 更新帖，X 分享客户案例，即刻组织小型工作流讨论 | trial 到付费、买断与订阅比例、退款率、30 日留存 |

每周只调整一个变量。首发期优先提高真实项目完成率，再优化支付页。渠道素材保持一套双语事实表，统一写清楚本地数据、离线试用和 Pro 配额，避免把 Local Free 描述成限时试用。

## 转化看板

看板按匿名 installation、pack slug 和订单号聚合，禁止采集项目正文和原始资产。建议保留以下漏斗。

| 漏斗节点 | 计算方式 | 决策用途 |
| --- | --- | --- |
| Install → Seed | 完成首次启动并载入 starter workspace | 判断首屏和首次价值是否清楚 |
| Seed → Pack | 创建或导入一个 `.weftpack` | 判断开放生态的可分享性 |
| Pack → Showcase | 生成 standalone storefront | 判断交付链路是否顺畅 |
| Showcase → Trial | 从 gate 或 AuthModal 开始 trial | 判断 Pro 价值表达 |
| Trial → Paid | trial 内完成支付并成功激活 | 判断定价和履约 |
| Paid → Share | Pro 用户发布白标 storefront 或 Creator Hub | 判断 PLG 复利 |

报警只针对履约和体验异常，例如 webhook 重复签发、激活失败、trial 天数异常或 storefront 仍显示已隐藏的默认角标。不要用虚构的增长数字填充缺失数据。未知指标保持未知，按周记录覆盖范围和样本量。

## 操作入口

- License 格式、轮换、环境变量、API 和 CLI 见 [Licensing and AuthModal](licensing-and-auth-modal.md)。
- Pack 隐私审计、导入和 storefront 发布见 [Monetization and `.weftpack`](monetization-and-weftpack.md)。
- 可观察行为和 Migration `010` 见 [licensing-and-auth-modal spec](../openspec/specs/licensing-and-auth-modal/spec.md)。
