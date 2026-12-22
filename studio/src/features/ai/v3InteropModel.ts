import type { ExternalMcpPresetDTO } from '../../api/endpoints/mcpClients'
import type { ConnectHostSpecDTO, MCPAppDescriptorDTO, StyleGuideDTO } from '../../api/endpoints/v3Interop'
import type { V3InteropKey, V3InteropT } from '../../i18n/v3InteropCopy'

/** Pure helpers behind the V3 interop surfaces; no React, so every rule here is unit-testable. */

// ---- Ecosystem connectors -------------------------------------------------------------------

/** The five sibling apps of the Yeisme creative ecosystem, in their canonical order. */
export const ECOSYSTEM_CONNECTOR_IDS = ['astralis', 'muweave', 'layerlab', 'drivebridge', 'lares'] as const

export function groupConnectorPresets(presets: readonly ExternalMcpPresetDTO[]) {
  const ecosystemIds: readonly string[] = ECOSYSTEM_CONNECTOR_IDS
  const ecosystem = ECOSYSTEM_CONNECTOR_IDS.flatMap((id) => presets.filter((p) => p.id === id))
  const design = presets.filter((p) => !ecosystemIds.includes(p.id))
  return { ecosystem, design }
}

// ---- Status LED -----------------------------------------------------------------------------

export type LedState = 'online' | 'checking' | 'warn' | 'error' | 'idle'

export const LED_TONE_CLASS: Record<LedState, string> = {
  online: 'text-[var(--ok)]',
  checking: 'text-[var(--signal)]',
  warn: 'text-[var(--star)]',
  error: 'text-[var(--danger)]',
  idle: 'text-[var(--ink-3)]',
}

/** Maps connector (`online|offline|error|disabled`) and host (`ready|manual_setup_required|...`) statuses. */
export function ledStateForStatus(status: string | undefined): LedState {
  switch (status) {
    case 'online':
    case 'ready':
      return 'online'
    case 'offline':
    case 'manual_setup_required':
      return 'warn'
    case 'error':
    case 'invalid_endpoint':
    case 'unsupported_host':
      return 'error'
    default:
      return 'idle'
  }
}

// ---- 14-host connect ------------------------------------------------------------------------

export type HostRegionFilter = 'all' | 'overseas' | 'domestic'

export function countHostRegions(hosts: readonly ConnectHostSpecDTO[]): Record<HostRegionFilter, number> {
  const overseas = hosts.filter((h) => h.category === 'overseas').length
  return { all: hosts.length, overseas, domestic: hosts.filter((h) => h.category === 'domestic').length }
}

export function filterHostsByRegion(hosts: readonly ConnectHostSpecDTO[], region: HostRegionFilter) {
  return region === 'all' ? [...hosts] : hosts.filter((h) => h.category === region)
}

/** How a host renders a `ui://` app, most capable first. Unknown values read as the text fallback. */
export type HostTier = ConnectHostSpecDTO['ui_support']
export const HOST_TIERS: readonly HostTier[] = ['native', 'bridge', 'fallback']

/** The matrix split into patch bays by UI tier, in tier order and source order within a bay; empty bays are dropped. */
export function groupHostsByTier(hosts: readonly ConnectHostSpecDTO[]): Array<{ tier: HostTier; hosts: ConnectHostSpecDTO[] }> {
  const tierOf = (h: ConnectHostSpecDTO): HostTier => (HOST_TIERS.includes(h.ui_support) ? h.ui_support : 'fallback')
  return HOST_TIERS.map((tier) => ({ tier, hosts: hosts.filter((h) => tierOf(h) === tier) })).filter((bay) => bay.hosts.length > 0)
}

/** Splits a config path hint into a muted folder part and the file name the eye looks for. */
export function splitConfigPath(path: string): { dir: string; file: string } {
  const at = path.lastIndexOf('/')
  return at < 0 ? { dir: '', file: path } : { dir: path.slice(0, at + 1), file: path.slice(at + 1) }
}

/** Two-letter mark for a host tile: initials, inner capitals ("WorkBuddy" -> "WB") or the first two letters. */
export function hostMonogram(name: string): string {
  const words = name.replace(/\(.*?\)/g, '').trim().split(/\s+/).filter(Boolean)
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase()
  const word = words[0] ?? '?'
  const caps = word.match(/[A-Z]/g) ?? []
  if (caps.length >= 2) return caps.slice(0, 2).join('')
  return word.slice(0, 2).toUpperCase()
}

// ---- MCP Apps bridge ------------------------------------------------------------------------

export const MCP_APP_METHODS = ['ui/report-ready', 'ui/update-model-context', 'ui/message', 'ui/request-action'] as const
export const MCP_APP_FRAME_BYTE_CAP = 64 * 1024

export type BridgeRejectReason = 'shape' | 'method' | 'size' | 'uri' | 'nonce'

export interface BridgeFrameCheck {
  id: string
  method: string
  params: Record<string, unknown>
  nonce?: string
  verified: boolean
  reason?: BridgeRejectReason
}

const isRecord = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v)

/**
 * Validates one `postMessage` frame from a sandboxed MCP App. The caller has already matched
 * `event.source` to the iframe; this checks the JSON-RPC 2.0 shape, the byte cap, the four-method
 * allowlist, that the frame names the app on stage, and that the capability nonce never changes.
 */
export function inspectBridgeFrame(data: unknown, ctx: { uri: string; pinnedNonce: string | null }): BridgeFrameCheck {
  const blocked = (reason: BridgeRejectReason, method = '—'): BridgeFrameCheck => ({ id: '', method, params: {}, verified: false, reason })
  if (!isRecord(data)) return blocked('shape')
  let size: number
  try {
    size = JSON.stringify(data).length
  } catch {
    return blocked('shape')
  }
  const method = typeof data.method === 'string' ? data.method : ''
  if (size > MCP_APP_FRAME_BYTE_CAP) return blocked('size', method || '—')
  if (data.jsonrpc !== '2.0' || !method) return blocked('shape', method || '—')
  const id = typeof data.id === 'string' || typeof data.id === 'number' ? String(data.id) : ''
  const params = isRecord(data.params) ? data.params : {}
  const nonce = typeof params.capability_nonce === 'string' ? params.capability_nonce : undefined
  const base = { id, method, params, nonce }
  if (!(MCP_APP_METHODS as readonly string[]).includes(method)) return { ...base, verified: false, reason: 'method' }
  if (typeof params.uri === 'string' && params.uri !== ctx.uri) return { ...base, verified: false, reason: 'uri' }
  if (ctx.pinnedNonce && nonce && nonce !== ctx.pinnedNonce) return { ...base, verified: false, reason: 'nonce' }
  return { ...base, verified: true }
}

const TARGET_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._,-]{0,399}$/

export function isValidMcpAppTarget(targetId: string): boolean {
  const id = targetId.trim()
  return TARGET_ID_RE.test(id) && !id.includes('..')
}

/** The concrete `ui://` URI to stage: the template with its id slot filled, else the app's default URI. */
export function resolveMcpAppUri(app: MCPAppDescriptorDTO, targetId: string): string {
  const id = targetId.trim()
  if (!id || !app.uriTemplate.includes('{id}') || !isValidMcpAppTarget(id)) return app.uri
  return app.uriTemplate.replace('{id}', id)
}

export function formatFrameClock(at: number): string {
  const d = new Date(at)
  const pad = (n: number, w = 2) => String(n).padStart(w, '0')
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`
}

// ---- Plugins & packs ------------------------------------------------------------------------

export const PLUGIN_DIR_HINT = '${WEFT_DATA}/plugins/<slug>/weft-plugin.json'

export const PLUGIN_MANIFEST_SKELETON = JSON.stringify(
  {
    interop_schema: 'yeisme.plugin-interop.v1',
    id: 'my-plugin',
    name: 'My Plugin',
    version: '0.1.0',
    capabilities: ['enricher'],
    permissions: ['vault:read'],
    runtime: 'stdio-jsonrpc',
    entrypoint: 'bin/my-plugin',
    env_allowlist: [],
  },
  null,
  2,
)

/** Distinct style-guide categories with counts, most common first, then alphabetical. */
export function styleGuideCategories(guides: readonly StyleGuideDTO[]): Array<{ value: string; count: number }> {
  const counts = new Map<string, number>()
  for (const g of guides) {
    const c = g.category?.trim()
    if (c) counts.set(c, (counts.get(c) ?? 0) + 1)
  }
  return [...counts.entries()]
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value))
}

const GUIDE_CATEGORY_KEY: Record<string, V3InteropKey> = {
  editorial: 'packs.cat.editorial',
  'developer-tool': 'packs.cat.developer-tool',
  experimental: 'packs.cat.experimental',
  fintech: 'packs.cat.fintech',
  portfolio: 'packs.cat.portfolio',
  saas: 'packs.cat.saas',
  studio: 'packs.cat.studio',
}

/** A readable name for a curated category; a category a pack invents is shown as written. */
export function guideCategoryLabel(category: string, t: V3InteropT): string {
  const key = GUIDE_CATEGORY_KEY[category]
  return key ? t(key) : category
}

/**
 * How many specimens lead the gallery at double width, so that `count` cards always end on a full row
 * of `columns`: ten cards on four columns lead with two (2 x 2 + 8 = 12 cells). A single card stays single.
 */
export function leadSpecimenCount(count: number, columns = 4): number {
  if (count < 2) return 0
  return Math.min((columns - (count % columns)) % columns, count)
}

/** Up to three palette swatches; anything that is not a plain hex colour is dropped. */
export function paletteDots(hints: readonly string[] | undefined): string[] {
  return (hints ?? []).filter((c) => /^#[0-9a-f]{3,8}$/i.test(c.trim())).slice(0, 3)
}
