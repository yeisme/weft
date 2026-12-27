import { encodePathSegment, request } from '../client'
import type { DesignSystemDTO } from './prototypes'

/**
 * Weft V3 Wave 6 ecosystem interop endpoints (`internal/httpapi/v3_interop.go`).
 * Every payload here is redacted server-side: no tokens, no token paths, no host filesystem paths.
 */

const BASE = '/api/v1'

// ---- Discovery & events -------------------------------------------------------------------

export interface DiscoveryDTO {
  schema: string
  product_id: string
  app: string
  handoff_protocol: string
  supported_kinds: string[]
  mcp_apps_supported: boolean
  version: string
  base_url: string
  mcp_endpoint: string
  health_url: string
  capabilities: string[]
  auth_required: boolean
  started_at: string
}

export interface EventsCursorDTO {
  cursor: number
  events: Array<Record<string, unknown>>
}

// ---- Design tokens / DTCG / BrandKit --------------------------------------------------------

export interface DesignSystemMdDTO {
  design_system_id: string
  slug: string
  name: string
  version: string
  sha256: string
  design_md: string
}

export interface DesignTokenSnapshotDTO {
  schema: string
  source_app: string
  design_system_id?: string
  slug: string
  name: string
  version: string
  sha256: string
  theme_axes: { mode: string; density: string }
  design_md?: string
  tokens: Record<string, unknown>
  updated_at?: string
}

export interface DesignSystemCreatedDTO {
  design_system: DesignSystemDTO
  snapshot: DesignTokenSnapshotDTO
}

// ---- Design Lint 2.0 ------------------------------------------------------------------------

export type DesignLintSeverity = 'error' | 'warn' | 'info'
export type DesignLintCategory = 'a11y' | 'typography' | 'layout' | 'safezone' | 'brand' | 'antislop' | 'states'
export type DesignLintChannel = 'deterministic' | 'advisory'

export interface DesignLintAutoFixDTO {
  supported: boolean
  risk_level?: 'R1' | 'R2'
  summary?: string
  patch_preview?: Record<string, unknown>
}

export interface DesignLintIssueDTO {
  issue_id: string
  rule_id: string
  severity: DesignLintSeverity
  category: DesignLintCategory
  channel: DesignLintChannel
  locator: string
  platform?: string
  message: string
  evidence?: Record<string, unknown>
  autofix?: DesignLintAutoFixDTO
}

export interface DesignLintReportDTO {
  schema: string
  domain: string
  target_id: string
  revision: string
  deterministic: boolean
  composite_score: number
  passed: boolean
  issues: DesignLintIssueDTO[]
}

// ---- L3 plugins & L1 packs ------------------------------------------------------------------

export type PluginCapability = 'importer' | 'enricher' | 'linter' | 'exporter' | 'view'

export interface PluginInfoDTO {
  id: string
  slug: string
  name: string
  version: string
  license?: string
  description?: string
  interop_schema: string
  capabilities: string[]
  permissions?: string[]
  runtime: string
  enabled: boolean
  env_allowlist?: string[]
  mcp_tools?: string[]
  mcp_apps?: string[]
  handoff_kinds?: string[]
  schemas?: string[]
  source: string
  valid: boolean
  validation_error?: string
}

export interface StyleGuideDTO {
  slug: string
  name: string
  category: string
  summary: string
  tags: string[]
  source: string
  content_md: string
  palette_hint?: string[]
}

export interface PackSummaryDTO {
  slug: string
  style_guide_count: number
  template_count: number
  token_set_count: number
  style_guide_slugs?: string[]
  template_slugs?: string[]
  token_set_slugs?: string[]
}

export interface PackTemplateDTO {
  slug: string
  pack_slug: string
  name: string
  description?: string
  tags?: string[]
  source: string
  payload: Record<string, unknown>
}

export interface PackTokenSetDTO {
  slug: string
  pack_slug: string
  name: string
  source: string
  tokens: Record<string, unknown>
}

export interface PluginsListDTO {
  plugins: PluginInfoDTO[]
  packs: PackSummaryDTO[]
  style_guides: StyleGuideDTO[]
}

export interface PluginsReloadDTO extends PluginsListDTO {
  reloaded: boolean
}

export interface PacksListDTO {
  packs: PackSummaryDTO[]
  style_guides: StyleGuideDTO[]
  templates: PackTemplateDTO[]
  token_sets: PackTokenSetDTO[]
}

// ---- External MCP connector host-check ------------------------------------------------------

export type HostCheckStatus = 'online' | 'offline' | 'error' | 'disabled'

export interface HostCheckResultDTO {
  connected: boolean
  server_id: string
  name?: string
  transport?: string
  status: HostCheckStatus
  tool_count: number
  latency_ms: number
  checked_at: string
  message?: string
}

// ---- 14-host connect ------------------------------------------------------------------------

export type ConnectHostCategory = 'overseas' | 'domestic'
export type ConnectHostFormat = 'json' | 'toml' | 'form'

export interface ConnectHostSpecDTO {
  id: string
  name: string
  category: ConnectHostCategory
  format: ConnectHostFormat
  root_key?: string
  transport: 'stdio' | 'http' | 'manual'
  ui_support: 'native' | 'bridge' | 'fallback'
  fallback_support: boolean
  approval_support: boolean
  config_path_hint: string
  notes?: string
}

export interface ConnectFormFieldDTO {
  key: string
  label: string
  value: string
  required: boolean
  hint?: string
}

export interface ConnectPlanDTO {
  host: string
  name: string
  category: ConnectHostCategory
  format: ConnectHostFormat
  transport: string
  config_path_hint: string
  dry_run: boolean
  manual_only?: boolean
  exists: boolean
  backup_hint?: string
  /** The Weft entry alone, never the rest of the file. */
  preview: string
  /** The file cannot be written by Weft (comments in JSON), so the entry has to be put in by hand. */
  cannot_merge?: boolean
  print_form_fields?: ConnectFormFieldDTO[]
  notes?: string
}

export interface ConnectHostCheckDTO {
  connected: boolean
  status: string
  host: string
  protocol: string
  ui_support: string
  fallback_support: boolean
  approval_support: boolean
  version: string
  hint: string
}

export interface ConnectPreviewOptions {
  http_mode?: boolean
  allow_write?: boolean
  toolset?: string
  endpoint?: string
}

// ---- MCP Apps (ui://) -----------------------------------------------------------------------

export interface MCPAppDescriptorDTO {
  id: string
  uri: string
  uriTemplate: string
  name: string
  description: string
  mimeType: string
  _meta?: Record<string, unknown>
}

export const v3InteropQueryKeys = {
  discovery: ['v3-discovery'] as const,
  eventsCursor: (since: number) => ['v3-events-cursor', since] as const,
  designMd: (id: string) => ['v3-design-md', id] as const,
  designTokens: (id: string, revision = 0) => ['v3-design-tokens', id, revision] as const,
  plugins: ['v3-plugins'] as const,
  packs: (q: string, tag: string) => ['v3-packs', q, tag] as const,
  connectHosts: ['v3-connect-hosts'] as const,
  connectPreview: (host: string, opts: ConnectPreviewOptions) =>
    ['v3-connect-preview', host, Boolean(opts.http_mode), Boolean(opts.allow_write), opts.toolset ?? 'full'] as const,
  mcpApps: ['v3-mcp-apps'] as const,
  /** Deterministic per screen revision, so the revision is part of the key. */
  lint: (prototypeId: string, screenId: string, revision: number) =>
    ['v3-design-lint', prototypeId, screenId, revision] as const,
}

export async function getDiscovery(signal?: AbortSignal): Promise<DiscoveryDTO> {
  return request(`${BASE}/discovery`, { signal })
}

export async function getEventsCursor(
  params: { since?: number; limit?: number } = {},
  signal?: AbortSignal,
): Promise<EventsCursorDTO> {
  const sp = new URLSearchParams({ since: String(params.since ?? 0), limit: String(params.limit ?? 50) })
  return request(`${BASE}/events/cursor?${sp.toString()}`, { signal })
}

export async function getDesignSystemMd(id: string, signal?: AbortSignal): Promise<DesignSystemMdDTO> {
  return request(`${BASE}/design-systems/${encodePathSegment(id)}/design-md`, { signal })
}

export async function getDesignSystemTokens(id: string, signal?: AbortSignal): Promise<DesignTokenSnapshotDTO> {
  return request(`${BASE}/design-systems/${encodePathSegment(id)}/tokens`, { signal })
}

export async function importDesignSystemDtcg(body: { name: string; tokens_json: unknown }): Promise<DesignSystemCreatedDTO> {
  return request(`${BASE}/design-systems:import-dtcg`, { method: 'POST', body })
}

export async function extractDesignSystemBrand(body: {
  name?: string
  url?: string
  html?: string
}): Promise<DesignSystemCreatedDTO> {
  return request(`${BASE}/design-systems:extract-brand`, { method: 'POST', body })
}

export async function lintPrototypeScreen(prototypeId: string, screenId: string): Promise<DesignLintReportDTO> {
  return request(
    `${BASE}/prototypes/${encodePathSegment(prototypeId)}/screens/${encodePathSegment(screenId)}:lint`,
    { method: 'POST', body: {} },
  )
}

export async function listPlugins(signal?: AbortSignal): Promise<PluginsListDTO> {
  return request(`${BASE}/plugins`, { signal })
}

export async function reloadPlugins(): Promise<PluginsReloadDTO> {
  return request(`${BASE}/plugins:reload`, { method: 'POST', body: {} })
}

export async function togglePlugin(id: string, enabled: boolean): Promise<{ plugin: PluginInfoDTO }> {
  return request(`${BASE}/plugins/${encodePathSegment(id)}:toggle`, { method: 'POST', body: { enabled } })
}

export async function listPacks(params: { q?: string; tag?: string } = {}, signal?: AbortSignal): Promise<PacksListDTO> {
  const sp = new URLSearchParams({ q: params.q?.trim() ?? '', tag: params.tag?.trim() ?? '' })
  return request(`${BASE}/packs?${sp.toString()}`, { signal })
}

export async function hostCheckAllMcpClients(signal?: AbortSignal): Promise<{ items: HostCheckResultDTO[]; total: number }> {
  return request(`${BASE}/mcp-clients:host-check`, { signal })
}

export async function hostCheckMcpClient(id: string): Promise<HostCheckResultDTO> {
  return request(`${BASE}/mcp-clients/${encodePathSegment(id)}:host-check`, { method: 'POST', body: {} })
}

export async function listConnectHosts(signal?: AbortSignal): Promise<{ hosts: ConnectHostSpecDTO[]; total: number }> {
  return request(`${BASE}/connect/hosts`, { signal })
}

export async function previewConnectHost(
  host: string,
  body: ConnectPreviewOptions = {},
  signal?: AbortSignal,
): Promise<ConnectPlanDTO> {
  return request(`${BASE}/connect/${encodePathSegment(host)}:preview`, { method: 'POST', body, signal })
}

export async function checkConnectHost(host: string, body: { endpoint?: string } = {}): Promise<ConnectHostCheckDTO> {
  return request(`${BASE}/connect/${encodePathSegment(host)}:check`, { method: 'POST', body })
}

export async function listMcpApps(signal?: AbortSignal): Promise<{ apps: MCPAppDescriptorDTO[]; total: number }> {
  return request(`${BASE}/mcp-apps`, { signal })
}

/** Same-origin preview document for a `ui://` MCP App; load it ONLY into `sandbox="allow-scripts"`. */
export function getMcpAppPreviewUrl(uri: string): string {
  return `${BASE}/mcp-apps/preview?uri=${encodeURIComponent(uri)}`
}
