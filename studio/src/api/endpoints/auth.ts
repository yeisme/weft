import { queryOptions } from '@tanstack/react-query'
import { request } from '../client'
import type {
  AuthSessionRequest,
  AuthStatusResponse,
  HealthResponse,
  VaultGCResponse,
} from '../types.gen'

export function getHealth(signal?: AbortSignal): Promise<HealthResponse> {
  return request<HealthResponse>('/api/v1/health', { signal })
}

export function getAuthStatus(signal?: AbortSignal): Promise<AuthStatusResponse> {
  return request<AuthStatusResponse>('/api/v1/auth/status', { signal })
}

export function createAuthSession(body: AuthSessionRequest): Promise<AuthStatusResponse> {
  return request<AuthStatusResponse>('/api/v1/auth/session', {
    method: 'POST',
    body,
  })
}

export function logoutAuthSession() {
  return request<{ ok: boolean; user: UserDTO }>('/api/v1/auth/logout', {
    method: 'POST',
    body: {},
  })
}

export function runVaultGC(dryRun = false): Promise<VaultGCResponse> {
  return request<VaultGCResponse>('/api/v1/admin/vault/gc', {
    method: 'POST',
    body: { dry_run: dryRun },
  })
}

export type OAuthKind = 'github' | 'google' | 'feishu' | 'oidc'

export interface UserDTO {
  id: string
  handle: string
  display_name: string
  auth_kind: 'local' | OAuthKind
  avatar_url?: string
  email?: string
}

export interface WorkspaceDTO {
  id: string
  name: string
}

export interface IdentityDTO {
  user: UserDTO
  users: UserDTO[]
  workspace: WorkspaceDTO
  workspaces: WorkspaceDTO[]
  device_id: string
  runtime_mode: 'embedded' | 'headless'
  has_unclaimed_local?: boolean
}

export interface IdentityClaimDTO {
  id: string
  from_user_id: string
  to_user_id: string
  migrated_workspaces: number
  migrated_devices: number
  migrated_oplog: number
  claimed_at: string
}

export interface ClaimLocalResponse {
  claimed: boolean
  claim: IdentityClaimDTO
  user: UserDTO
  workspace: WorkspaceDTO
}

export interface OAuthConfig {
  enabled: boolean
  client_id: string
  redirect_uri: string
  issuer_url?: string
}

export interface OAuthProviderDTO extends OAuthConfig {
  provider: OAuthKind
  has_secret: boolean
}

const auth = '/api/v1/auth'

export const identityQuery = queryOptions({
  queryKey: ['auth', 'me'],
  queryFn: ({ signal }) => request<IdentityDTO>(auth + '/me', { signal }),
  refetchOnWindowFocus: 'always',
})

export const providersQuery = queryOptions({
  queryKey: ['auth', 'oauth', 'providers'],
  queryFn: ({ signal }) => request<{ providers: OAuthProviderDTO[] }>(auth + '/oauth/providers', { signal }),
})

export function saveProvider(kind: OAuthKind, body: OAuthConfig & { client_secret?: string }) {
  return request<{ provider: OAuthProviderDTO }>(auth + '/oauth/providers/' + kind, { method: 'PUT', body })
}

export function startOAuth(kind: OAuthKind) {
  return request<{ provider: OAuthKind; state: string; authorize_url: string; code_challenge_method: 'S256' }>(
    auth + '/oauth/' + kind + ':start', { method: 'POST', body: {} },
  )
}

export function claimLocalVault(): Promise<ClaimLocalResponse> {
  return request<ClaimLocalResponse>(auth + '/claim-local', { method: 'POST', body: {} })
}

export function createUser(display_name: string) {
  return request<{ user: UserDTO }>(auth + '/users', { method: 'POST', body: { display_name } })
}

export function switchUser(user_id: string) {
  return request<{ user: UserDTO; workspace: WorkspaceDTO }>(auth + '/users/switch', { method: 'POST', body: { user_id } })
}

export function createWorkspace(name: string) {
  return request<{ workspace: WorkspaceDTO }>(auth + '/workspaces', { method: 'POST', body: { name } })
}

export function switchWorkspace(workspace_id: string) {
  return request<{ workspace: WorkspaceDTO }>(auth + '/workspaces/switch', { method: 'POST', body: { workspace_id } })
}
