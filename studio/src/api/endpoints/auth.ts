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

export function logoutAuthSession(): Promise<AuthStatusResponse> {
  return request<AuthStatusResponse>('/api/v1/auth/logout', {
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
