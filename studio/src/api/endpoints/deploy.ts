import { encodePathSegment, getSessionToken, request } from '../client'
import type { ShowcaseLocale } from './projects'

const BASE = '/api/v1/deploy'

export type DeployProviderId = 'vercel' | 'cloudflare'
export type DeployRunProvider = 'vercel' | 'cloudflare' | 'bundle'
export type DeployTargetKind = 'project' | 'hub'
export type DeployAuthSource = 'token' | 'cli' | 'env' | 'none'
export type DeploymentStatus = 'pending' | 'building' | 'ready' | 'failed'

export interface DeployAccountDTO {
  id: string
  name: string
}

export interface DeployProviderStatusDTO {
  provider: DeployProviderId
  connected: boolean
  auth_source: DeployAuthSource
  cli_installed: boolean
  cli_version?: string
  cli_command?: string
  account_label?: string
  accounts?: DeployAccountDTO[]
  selected_account_id?: string
  token_create_url?: string
  checked_at?: string
}

export interface ConnectDeployProviderRequest {
  token: string
  account_id?: string
}

export interface CliLoginResponse {
  started?: boolean
  cli_installed?: boolean
  login_url?: string
  user_code?: string
  command_hint?: string
  status?: string
  message?: string
}

export interface DeploymentDTO {
  id: string
  provider: DeployRunProvider
  target_kind: DeployTargetKind
  project_id?: string
  site_name: string
  locale: string
  status: DeploymentStatus
  url?: string
  inspect_url?: string
  account_name?: string
  summary?: string
  error_message?: string
  duration_ms?: number
  created_at: string
  updated_at: string
}

export interface DeployRunRequest {
  provider: DeployRunProvider
  target_kind: DeployTargetKind
  project_id?: string
  site_name?: string
  locale?: ShowcaseLocale
  account_id?: string
}

export const deployQueryKeys = {
  providers: ['deployProviders'] as const,
  history: ['deployHistory'] as const,
}

export function listDeployProviders(
  signal?: AbortSignal,
): Promise<{ items: DeployProviderStatusDTO[] }> {
  return request<{ items: DeployProviderStatusDTO[] }>(`${BASE}/providers`, { signal })
}

export function connectDeployProvider(
  provider: DeployProviderId,
  body: ConnectDeployProviderRequest,
): Promise<DeployProviderStatusDTO> {
  return request<DeployProviderStatusDTO>(
    `${BASE}/providers/${encodePathSegment(provider)}:connect`,
    { method: 'POST', body },
  )
}

export function startDeployCliLogin(provider: DeployProviderId): Promise<CliLoginResponse> {
  return request<CliLoginResponse>(
    `${BASE}/providers/${encodePathSegment(provider)}:cli-login`,
    { method: 'POST', body: {} },
  )
}

export function disconnectDeployProvider(
  provider: DeployProviderId,
): Promise<{ disconnected: boolean; provider: string }> {
  return request<{ disconnected: boolean; provider: string }>(
    `${BASE}/providers/${encodePathSegment(provider)}`,
    { method: 'DELETE' },
  )
}

export async function runCloudDeploy(body: DeployRunRequest): Promise<DeploymentDTO> {
  const res = await request<DeploymentDTO | { deployment: DeploymentDTO }>(`${BASE}/run`, {
    method: 'POST',
    body,
  })
  if (res && typeof res === 'object' && 'deployment' in res && res.deployment) {
    return res.deployment
  }
  return res as DeploymentDTO
}

export function listDeployHistory(
  limit = 30,
  signal?: AbortSignal,
): Promise<{ items: DeploymentDTO[] }> {
  return request<{ items: DeploymentDTO[] }>(
    `${BASE}/history?limit=${encodeURIComponent(String(limit))}`,
    { signal },
  )
}

export function getDeployBundleUrl(params: {
  target: DeployTargetKind
  project_id?: string
  locale?: ShowcaseLocale
}): string {
  const sp = new URLSearchParams()
  sp.set('target', params.target)
  if (params.project_id) sp.set('project_id', params.project_id)
  if (params.locale) sp.set('locale', params.locale)
  return `${BASE}/bundle.zip?${sp.toString()}`
}

export async function downloadDeployBundle(params: {
  target: DeployTargetKind
  project_id?: string
  locale?: ShowcaseLocale
  filename?: string
}): Promise<void> {
  const headers = new Headers({ Accept: 'application/zip, application/octet-stream, */*' })
  const token = getSessionToken()
  if (token) headers.set('X-Weft-Token', token)
  const res = await fetch(getDeployBundleUrl(params), {
    credentials: 'same-origin',
    headers,
  })
  if (!res.ok) {
    const errText = await res.text().catch(() => '')
    throw new Error(errText || `Bundle download failed (HTTP ${res.status})`)
  }
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = params.filename || (params.target === 'hub' ? 'weft-creator-hub.zip' : 'weft-pack-deploy.zip')
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}
