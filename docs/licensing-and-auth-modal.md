> **历史文档** 该文档描述的 Pro、trial、entitlement 和 license API 已在 Weft 的 MIT 免费版本中移除。请参阅 [Monetization and `.weftpack`](monetization-and-weftpack.md) 了解当前导出与 storefront metadata。登录弹窗（AuthModal）也已移除：登录、OAuth 设置和认领登录以前的素材都在 **设置 → 账号**（`/settings/account`），连接 Headless 服务器在 **设置 → 运行与诊断**。

# Licensing and AuthModal 操作指南

本指南面向维护 Weft 本地 vault、签发 Pro license 和排查 entitlement 的 operator。授权验证在本地完成，支付平台只负责订单和 webhook 履约。

## License key 格式

授权 key 由三个点分隔的 segment 组成。

```text
WEFT-PRO.<base64url(canonical-payload)>.<base64url(ed25519-signature)>
```

签名覆盖 canonical payload 的 UTF-8 bytes。payload 至少包含以下字段。

```json
{
  "key_id": "issuer-2026-01",
  "plan": "pro",
  "edition": "perpetual",
  "product": "weft",
  "holder": "Creator name",
  "seats": 1,
  "issued_at": "2026-01-15T12:00:00Z",
  "features": ["remote_acp", "white_label_branding"]
}
```

`expires_at` 可选。`edition=perpetual` 不需要到期时间，订阅授权可以带到期时间。`product` 必须与当前产品匹配。签名、产品、日期、`key_id` 和 payload 编码任何一项不通过，激活都失败。日志中只记录错误代码和 `key_id`，不记录完整 key。

## 公钥配置和轮换

运行时从 `WEFT_LICENSE_PUBKEY` 读取验证公钥。多个 overlap key 可以用逗号分隔。部署时通过受限的环境变量注入，不要写进仓库、`.weftpack`、截图或日志。轮换按以下顺序执行。

1. 生成新的 Ed25519 key pair，把新公钥加入验证配置，并保留上一把公钥用于 overlap window。
2. 使用新的 `key_id` 签发新 license。让 webhook worker 以订单号和 `key_id` 做幂等。
3. 等待有效买家完成迁移或确认旧 key 的 grandfather 规则，再移除旧公钥。
4. 重启 daemon，执行 `weft license status --no-daemon --json`，确认当前 tier 和 license summary 可读。

私钥只供 `weft license issue` 使用，保存于签发环境的 owner-only 文件。不要把私钥复制到运行 Studio 的设备。

## Entitlement 模式

`WEFT_ENTITLEMENT_MODE` 取值为 `enforced` 或 `soft`。

- `enforced` 在五个 Pro gate 上阻止可选操作并返回 `402 PRO_REQUIRED`。
- `soft` 保留相同的 tier、limits、usage 和错误结构，便于逐步启用策略和演练升级体验。核心本地能力始终可用。

五个 gate 的 key 和 Free 限额如下。

| feature | Free limit | Pro 行为 |
| --- | ---: | --- |
| `max_sync_peers` | 2 | 提升内网同步配额 |
| `max_research_watches` | 3 | 增加调研监测 |
| `max_workspaces` | 1 | 创建更多 workspace |
| `remote_acp` | `false` | 解锁 Remote ACP |
| `white_label_branding` | `false` | `hide_branding` 与 `custom_footer` |

状态接口还会返回 `tier`、`source`、`pro_active`、`trial_active`、`trial_days_left`、`trial_used`、`entitlement_mode`、`limits`、`usage` 和可选的公开 license summary。tier 允许 `free`、`trial`、`pro`、`studio`、`team`。

## License CLI

在隔离的签发目录中生成 key pair。命令只把 keygen 的 JSON 输出交给当前 operator。

```sh
weft license keygen --json
umask 077
printf '%s\n' '<private_key_from_keygen>' > issuer.key
chmod 600 issuer.key
```

签发买断 Pro key。holder 来自已验证的订单信息，禁止把支付平台 secret 放进参数。

```sh
weft license issue \
  --privkey-file issuer.key \
  --plan pro \
  --edition perpetual \
  --product weft \
  --holder "Creator name" \
  --json
```

在不启动 daemon 的设备上激活和查看状态。

```sh
WEFT_LICENSE_PUBKEY='<public_key>' \
  weft license activate 'WEFT-PRO.<payload>.<sig>' --no-daemon --json

WEFT_LICENSE_PUBKEY='<public_key>' \
  weft license status --no-daemon --json
```

本地试用也可以通过 CLI 启动，重复执行不会重置结束时间。

```sh
weft license trial --no-daemon --json
```

CLI 进程对 tampered key 返回非零退出码。`${WEFT_DATA}/license.json` 由 CLI 写成 `0600`，只保存规范化后的公开 license 摘要和试用状态。私钥不写入此文件。

## AuthModal 三个标签页

### OAuth PKCE

OAuth 标签页使用 RFC 7636 S256、短期 state 和精确 redirect URI。client secret、access token 和 refresh token 只存放在 owner-only credential store。API 和 UI 只展示 provider、client ID、启用状态和 `has_secret`。

### Headless Server

Headless 标签页连接现有 `weft serve --headless` 服务，通过 pairing 或 session 完成设备绑定。它不强制创建云账户。连接失败时保留本地 vault 和未提交的编辑。

### Offline Pro License

License 标签页可以粘贴 `WEFT-PRO.<payload>.<sig>`、启动 14 天 trial 或查看当前 tier。来自 API 的 `402 PRO_REQUIRED` 应携带 feature context，让 modal 直接展示对应权益。

## API 合约

查看当前 entitlement。

```http
GET /api/v1/license/status
```

Free 示例。

```json
{
  "tier": "free",
  "source": "none",
  "pro_active": false,
  "trial_active": false,
  "trial_days_left": 0,
  "trial_used": false,
  "entitlement_mode": "enforced",
  "limits": {
    "max_sync_peers": 2,
    "max_research_watches": 3,
    "max_workspaces": 1,
    "remote_acp": false,
    "white_label_branding": false
  }
}
```

启动一次 14 天本地 trial。

```http
POST /api/v1/license/trial:start
Content-Type: application/json

{}
```

首次成功响应的关键字段是 `tier=trial`、`pro_active=true`、`trial_active=true`、`trial_used=true`、`trial_days_left=14`，并且 `limits.remote_acp` 与 `limits.white_label_branding` 为 `true`。试用状态写入 `${WEFT_DATA}/license.json`。回拨系统时钟不能延长 trial。

激活离线 key。

```http
POST /api/v1/license/activate
Content-Type: application/json

{"license_key":"WEFT-PRO.<payload>.<sig>"}
```

五个 gate 使用统一错误 envelope。

```http
HTTP/1.1 402 Payment Required
Content-Type: application/json

{
  "error": {
    "code": "PRO_REQUIRED",
    "message": "Pro is required for this feature",
    "details": {"feature": "remote_acp"},
    "retryable": false
  }
}
```

客户端应读取 `error.details.feature`，再打开 AuthModal 的 License 标签页。不要根据 message 文本推断 gate。

## Local claim

OAuth 成功后，客户端可以把本地 owner 认领到外部身份。

```http
POST /api/v1/auth/claim-local
Content-Type: application/json

{"provider":"github","subject":"provider-subject","idempotency_key":"claim-once-001"}
```

服务端在一个事务中完成身份检查、owner 迁移和 `identity_claims` 插入。重复提交相同 `idempotency_key` 返回原 claim 结果。仍然以 `usr_local_owner` 发起、又没有可认领 external identity 的请求返回 `400 INVALID_ARGUMENT`。客户端收到超时可以安全重试，不要先创建第二个 workspace。

## Migration 010

Migration `010` 增加 `identity_claims`，并在 `creator_projects` 增加 `hide_branding` 与 `custom_footer`。升级前备份已停止的 vault 和 owner-only credentials。升级后用只读 SQLite 检查表和列，再运行 `weft doctor --json` 确认 `schema_version=10`、合法 `license_tier` 和整数 `trial_days_left`。

Free showcase 始终渲染 `Built with Weft`。Trial、Pro、Studio 和 Team 可以设置 `hide_branding=true` 与 `custom_footer`。custom footer 作为文本转义后写入页面。将两个字段重置为 `false` 和空字符串即可恢复默认 attribution。

## 排障顺序

1. 先运行 `weft license status --no-daemon --json`，记录 tier、source、trial 状态和 `key_id`，不要复制完整 key。
2. 检查 `WEFT_LICENSE_PUBKEY` 是否对应签发 key 的 `key_id`，并确认系统时钟没有回拨。
3. 检查 `${WEFT_DATA}/license.json` 的 mode 是否为 `0600`，确认 owner-only credential store 可读。
4. 对 API gate 只看 HTTP 状态、`error.code` 和 `error.details.feature`。
5. 如果 showcase 仍显示默认 footer，确认当前 tier、项目 revision 和 `hide_branding` 更新是否成功，再重新获取 HTML。
