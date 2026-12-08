import { encodePathSegment, request } from '../client'

const BASE = '/api/v1/acp/remote'

export type RemoteNodeTransport = 'wss' | 'https_sse'
export type RemoteNodeState =
  | 'enrolling'
  | 'online'
  | 'degraded'
  | 'draining'
  | 'offline'
  | 'revoked'
export type RemoteSandboxTier =
  | 'tier1_os_sandbox'
  | 'tier2_hardened_container'
  | 'tier3_kata_microvm'
  | 'none'
export type RemoteRiskTier = 'R0' | 'R1' | 'R2' | 'R3' | 'R4'
export type AllowedRemoteRiskTier = 'R0' | 'R1' | 'R2' | 'R3'

export interface RemoteEngineDTO {
  id: string
  engine_id: string
  family?: string
  name: string
  label: string
  binary?: string
  resolved_path?: string
  sha256?: string
  binary_sha256?: string
  version?: string
  available: boolean
  installed: boolean
  local_only_non_route: boolean
  default_sandbox_tier?: string
  compliance_notes?: string[]
}

export interface ListRemoteEnginesResponse {
  protocol: string
  node_protocol?: string
  engines: RemoteEngineDTO[]
}

export interface RemoteAcpNodeDTO {
  id: string
  node_id: string
  name: string
  endpoint_url?: string
  transport: RemoteNodeTransport | string
  state: RemoteNodeState | string
  engines?: string[]
  sandbox_tier: RemoteSandboxTier | string
  allowed_risk_tier: AllowedRemoteRiskTier | string
  tls_ca_path?: string
  redaction_count: number
  has_token?: boolean
  last_heartbeat_at?: string
  last_error?: string
  created_at?: string
  updated_at?: string
}

export interface CreateRemoteNodeRequest {
  name: string
  node_id?: string
  endpoint_url: string
  transport: RemoteNodeTransport
  token?: string
  allowed_risk_tier?: AllowedRemoteRiskTier
  sandbox_tier?: RemoteSandboxTier
  engines?: string[]
  tls_ca_path?: string
}

export interface EnrollRemoteNodeRequest {
  name: string
  node_id?: string
  transport?: RemoteNodeTransport
  allowed_risk_tier?: AllowedRemoteRiskTier
  sandbox_tier?: RemoteSandboxTier
  engines?: string[]
  hub_url?: string
  endpoint_url?: string
}

export interface EnrollRemoteNodeResponse {
  node?: RemoteAcpNodeDTO
  id?: string
  node_id?: string
  enrollment_token: string
  connect_command: string
  expires_at?: string
  protocol?: string
}

export interface RemoteNodeHealthResponse {
  ok: boolean
  state?: string
  latency_ms?: number
  message?: string
  error?: string
  checked_at?: string
  node?: RemoteAcpNodeDTO
}

export interface RemoteNodeRevokeResponse {
  revoked: boolean
  close_code?: number
  error_code?: string
  state?: string
  node?: RemoteAcpNodeDTO
}

export interface ClassifyRemoteRiskRequest {
  engine_id?: string
  remote?: boolean
  tool_name: string
  target_paths?: string[]
  command?: string
  self_approval?: boolean
  disables_audit?: boolean
  reverse_proxy_agy?: boolean
}

export interface ClassifyRemoteRiskResponse {
  risk_tier: RemoteRiskTier
  hard_blocked: boolean
  auto_allow: boolean
  requires_approval: boolean
  allow_always_permitted: boolean
  reason_code?: string
}

export interface RedactionRuleHitDTO {
  rule_kind: string
  action: string
  count: number
}

export interface ScrubPreviewResponse {
  scrubbed_text: string
  total_redactions: number
  rules_hit: RedactionRuleHitDTO[]
}

export const remoteAcpQueryKeys = {
  engines: ['remoteAcpEngines'] as const,
  nodes: ['remoteAcpNodes'] as const,
}

interface RawEngineWire {
  engine_id?: string
  id?: string
  family?: string
  label?: string
  name?: string
  binary?: string
  resolved_path?: string
  binary_sha256?: string
  sha256?: string
  version?: string
  installed?: boolean
  available?: boolean
  local_only_non_route?: boolean
  default_sandbox_tier?: string
  compliance_notes?: string[]
}

function normalizeEngine(raw: RawEngineWire): RemoteEngineDTO {
  const id = raw.engine_id || raw.id || ''
  const label = raw.label || raw.name || id
  const sha = raw.binary_sha256 || raw.sha256 || ''
  const installed = Boolean(raw.installed ?? raw.available)
  return {
    id,
    engine_id: id,
    family: raw.family,
    name: label,
    label,
    binary: raw.binary || raw.resolved_path,
    resolved_path: raw.resolved_path,
    sha256: sha || undefined,
    binary_sha256: sha || undefined,
    version: raw.version,
    available: installed,
    installed,
    local_only_non_route: Boolean(raw.local_only_non_route),
    default_sandbox_tier: raw.default_sandbox_tier,
    compliance_notes: raw.compliance_notes,
  }
}

export async function listRemoteEngines(
  signal?: AbortSignal,
): Promise<ListRemoteEnginesResponse> {
  const raw = await request<{
    protocol?: string
    node_protocol?: string
    engines?: RawEngineWire[]
    items?: RawEngineWire[]
  }>(`${BASE}/engines`, { signal })
  const list = Array.isArray(raw.engines)
    ? raw.engines
    : Array.isArray(raw.items)
      ? raw.items
      : []
  return {
    protocol: raw.protocol ?? 'acp.remote.v1',
    node_protocol: raw.node_protocol ?? 'lares.node.v2',
    engines: list.map(normalizeEngine),
  }
}

export async function listRemoteNodes(
  signal?: AbortSignal,
): Promise<{ items: RemoteAcpNodeDTO[] }> {
  const raw = await request<{ items?: RemoteAcpNodeDTO[]; nodes?: RemoteAcpNodeDTO[] }>(
    `${BASE}/nodes`,
    { signal },
  )
  const items = Array.isArray(raw.items)
    ? raw.items
    : Array.isArray(raw.nodes)
      ? raw.nodes
      : []
  return { items }
}

export async function createRemoteNode(
  body: CreateRemoteNodeRequest,
): Promise<RemoteAcpNodeDTO> {
  const raw = await request<RemoteAcpNodeDTO | { node: RemoteAcpNodeDTO }>(`${BASE}/nodes`, {
    method: 'POST',
    body,
  })
  return 'node' in raw && raw.node ? raw.node : (raw as RemoteAcpNodeDTO)
}

export async function enrollRemoteNode(
  body: EnrollRemoteNodeRequest,
): Promise<EnrollRemoteNodeResponse> {
  const raw = await request<
    Partial<EnrollRemoteNodeResponse> & {
      token?: string
      cli_command?: string
      command?: string
    }
  >(`${BASE}/nodes:enroll`, {
    method: 'POST',
    body,
  })
  const token = raw.enrollment_token ?? raw.token ?? ''
  const connectCommand =
    raw.connect_command ??
    raw.cli_command ??
    raw.command ??
    `lares-node connect --hub http://127.0.0.1:7777 --token ${token} --protocol acp.remote.v1`
  return {
    node: raw.node,
    id: raw.id ?? raw.node?.id,
    node_id: raw.node_id ?? raw.node?.node_id,
    enrollment_token: token,
    connect_command: connectCommand,
    expires_at: raw.expires_at,
    protocol: raw.protocol ?? 'acp.remote.v1',
  }
}

export function checkRemoteNodeHealth(id: string): Promise<RemoteNodeHealthResponse> {
  return request<RemoteNodeHealthResponse>(
    `${BASE}/nodes/${encodePathSegment(id)}:health`,
    { method: 'POST', body: {} },
  )
}

export function revokeRemoteNode(id: string): Promise<RemoteNodeRevokeResponse> {
  return request<RemoteNodeRevokeResponse>(
    `${BASE}/nodes/${encodePathSegment(id)}:revoke`,
    { method: 'POST', body: {} },
  )
}

export function deleteRemoteNode(id: string): Promise<{ deleted: string }> {
  return request<{ deleted: string }>(`${BASE}/nodes/${encodePathSegment(id)}`, {
    method: 'DELETE',
  })
}

export function classifyRemoteRisk(
  body: ClassifyRemoteRiskRequest,
): Promise<ClassifyRemoteRiskResponse> {
  return request<ClassifyRemoteRiskResponse>(`${BASE}:classify-risk`, {
    method: 'POST',
    body,
  })
}

export async function previewRemoteScrub(text: string): Promise<ScrubPreviewResponse> {
  const raw = await request<{
    scrubbed_text?: string
    scrubbed?: string
    total_redactions?: number
    summary?: { total_redactions?: number; rules_hit?: RedactionRuleHitDTO[] }
  }>(`${BASE}:scrub-preview`, {
    method: 'POST',
    body: { text },
  })
  return {
    scrubbed_text: raw.scrubbed_text ?? raw.scrubbed ?? text,
    total_redactions: raw.total_redactions ?? raw.summary?.total_redactions ?? 0,
    rules_hit: raw.summary?.rules_hit ?? [],
  }
}
