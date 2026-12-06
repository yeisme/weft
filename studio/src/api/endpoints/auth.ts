import { request } from '../client'
import type { AuthSessionRequest, AuthStatusResponse } from '../types.gen'

const BASE = '/api/v1/auth'

export function getAuthStatus(signal?: AbortSignal): Promise<AuthStatusResponse> {
  return request<AuthStatusResponse>(`${BASE}/status`, { signal })
}

export function createAuthSession(body: AuthSessionRequest): Promise<AuthStatusResponse> {
  return request<AuthStatusResponse>(`${BASE}/session`, {
    method: 'POST',
    body,
  })
}

export function logoutAuthSession(): Promise<AuthStatusResponse> {
  return request<AuthStatusResponse>(`${BASE}/logout`, {
    method: 'POST',
    body: {},
  })
}
