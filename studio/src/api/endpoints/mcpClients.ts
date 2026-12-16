import { encodePathSegment, request } from '../client'

export interface ExternalMcpPresetDTO {
  id: string
  name: string
  category: string
  description: string
  transport: 'stdio' | 'http'
  command?: string
  args?: string[]
  url?: string
  env_allowlist?: string[]
  docs_url?: string
}

export interface ExternalMcpClientDTO {
  id: string
  name: string
  description?: string
  transport: 'stdio' | 'http'
  command?: string
  args?: string[]
  env_allowlist?: string[]
  url?: string
  headers?: Record<string, string>
  credential_ref?: string
  has_secret: boolean
  enabled: boolean
  preset_id?: string
  updated_at?: string
}

export interface DiscoveredMcpToolDTO {
  server_id: string
  name: string
  full_name: string
  description?: string
  read_only: boolean
}

export interface ExternalMcpTestReportDTO {
  ok: boolean
  server_id: string
  latency_ms: number
  tool_count: number
  tools: DiscoveredMcpToolDTO[]
  error?: string
}

export const mcpClientQueryKeys = {
  presets: ['mcp-client-presets'] as const,
  clients: ['mcp-clients'] as const,
}

export async function listMcpClientPresets(signal?: AbortSignal): Promise<{ items: ExternalMcpPresetDTO[]; total: number }> {
  return request('/api/v1/mcp/client-presets', { signal })
}

export async function listMcpClients(signal?: AbortSignal): Promise<{ items: ExternalMcpClientDTO[]; total: number }> {
  return request('/api/v1/mcp/clients', { signal })
}

export async function upsertMcpClient(body: {
  id: string
  name: string
  description?: string
  transport: 'stdio' | 'http'
  command?: string
  args?: string[]
  env_allowlist?: string[]
  url?: string
  bearer_token?: string
  enabled?: boolean
  preset_id?: string
}): Promise<ExternalMcpClientDTO> {
  return request('/api/v1/mcp/clients', { method: 'POST', body })
}

export async function deleteMcpClient(id: string): Promise<{ deleted: boolean; id: string }> {
  return request(`/api/v1/mcp/clients/${encodePathSegment(id)}`, { method: 'DELETE' })
}

export async function testMcpClient(id: string): Promise<ExternalMcpTestReportDTO> {
  return request(`/api/v1/mcp/clients/${encodePathSegment(id)}:test`, { method: 'POST', body: {} })
}
