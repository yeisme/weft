import { queryOptions } from '@tanstack/react-query'
import { isWeftAPIError, request } from '../client'
import type { AuthModalTab } from '../../state/ui'

export type LicenseTierName = 'free' | 'trial' | 'pro' | 'studio' | 'team'
export type LicenseSourceName = 'none' | 'trial' | 'license_key' | 'account'
export type ProFeatureKey =
  | 'max_sync_peers'
  | 'max_research_watches'
  | 'max_workspaces'
  | 'remote_acp'
  | 'white_label_branding'

export interface ActiveLicenseDTO {
  key_id: string
  plan: string
  edition: string
  product?: string
  holder: string
  email?: string
  seats: number
  issued_at: string
  expires_at?: string
  features?: string[]
}

export interface EntitlementLimitsDTO {
  max_sync_peers: number
  max_research_watches: number
  max_workspaces: number
  remote_acp: boolean
  white_label_branding: boolean
}

export interface EntitlementUsageDTO {
  sync_peers: number
  research_watches: number
  workspaces: number
  remote_acp_nodes: number
}

export interface EntitlementsDTO {
  tier: LicenseTierName
  source: LicenseSourceName
  pro_active: boolean
  trial_active: boolean
  trial_days_left: number
  trial_used: boolean
  trial_started_at?: string
  trial_ends_at?: string
  entitlement_mode: 'soft' | 'enforced'
  license?: ActiveLicenseDTO | null
  limits: EntitlementLimitsDTO
  usage?: EntitlementUsageDTO
}

export const licenseQueryKeys = {
  all: ['license'] as const,
  status: ['license', 'status'] as const,
}

export const licenseQuery = queryOptions({
  queryKey: licenseQueryKeys.status,
  queryFn: ({ signal }) => request<EntitlementsDTO>('/api/v1/license/status', { signal }),
  staleTime: 15_000,
})

export function activateLicense(licenseKey: string): Promise<EntitlementsDTO> {
  return request<EntitlementsDTO>('/api/v1/license/activate', {
    method: 'POST',
    body: { license_key: licenseKey },
  })
}

export function startProTrial(): Promise<EntitlementsDTO> {
  return request<EntitlementsDTO>('/api/v1/license/trial:start', {
    method: 'POST',
    body: {},
  })
}

export function deactivateLicense(): Promise<EntitlementsDTO> {
  return request<EntitlementsDTO>('/api/v1/license', {
    method: 'DELETE',
  })
}

export function isProRequiredError(err: unknown): boolean {
  return isWeftAPIError(err) && (err.status === 402 || err.code === 'PRO_REQUIRED')
}

export function extractProFeature(err: unknown): ProFeatureKey | undefined {
  if (!isWeftAPIError(err)) return undefined
  const feature = err.details?.feature
  if (
    feature === 'max_sync_peers' ||
    feature === 'max_research_watches' ||
    feature === 'max_workspaces' ||
    feature === 'remote_acp' ||
    feature === 'white_label_branding'
  ) {
    return feature
  }
  return undefined
}

export function handleProGateError(
  err: unknown,
  openAuthModal: (tab?: AuthModalTab, reasonFeature?: string) => void,
  fallbackFeature?: ProFeatureKey,
): boolean {
  if (!isProRequiredError(err)) return false
  openAuthModal('license', extractProFeature(err) ?? fallbackFeature)
  return true
}
