import { encodePathSegment, request } from '../client'
import type {
  ApprovePairingRequest,
  ApprovePairingResponse,
  CompanionClientDTO,
  CreatePairingChallengeRequest,
  ListCompanionClientsResponse,
  PairingChallengeDTO,
} from '../types.gen'

export const companionQueryKeys = {
  all: ['companion'] as const,
  clients: ['companion', 'clients'] as const,
}

function normalizeClientsList(
  raw: ListCompanionClientsResponse | { clients?: CompanionClientDTO[] } | CompanionClientDTO[] | undefined,
): CompanionClientDTO[] {
  if (!raw) return []
  if (Array.isArray(raw)) return raw
  if ('items' in raw && Array.isArray(raw.items)) return raw.items
  if ('clients' in raw && Array.isArray(raw.clients)) return raw.clients
  return []
}

export async function listCompanionClients(signal?: AbortSignal): Promise<CompanionClientDTO[]> {
  const res = await request<ListCompanionClientsResponse | { clients?: CompanionClientDTO[] } | CompanionClientDTO[]>(
    '/api/v1/companion/clients',
    { signal },
  )
  return normalizeClientsList(res)
}

export async function startCompanionPairing(
  body: CreatePairingChallengeRequest,
): Promise<PairingChallengeDTO> {
  return request<PairingChallengeDTO>('/api/v1/companion/pair:start', {
    method: 'POST',
    body,
  })
}

export async function pollCompanionPairing(
  challengeId: string,
  signal?: AbortSignal,
): Promise<PairingChallengeDTO> {
  return request<PairingChallengeDTO>(
    `/api/v1/companion/pair/${encodePathSegment(challengeId)}`,
    { signal },
  )
}

export async function approveCompanionPairing(
  challengeId: string,
  body?: ApprovePairingRequest,
): Promise<ApprovePairingResponse> {
  return request<ApprovePairingResponse>(
    `/api/v1/companion/pair/${encodePathSegment(challengeId)}:approve`,
    { method: 'POST', body: body ?? { approved: true } },
  )
}

export async function denyCompanionPairing(
  challengeId: string,
): Promise<ApprovePairingResponse> {
  return request<ApprovePairingResponse>(
    `/api/v1/companion/pair/${encodePathSegment(challengeId)}:approve`,
    { method: 'POST', body: { deny: true, approved: false } },
  )
}

export async function revokeCompanionClient(
  clientId: string,
): Promise<{ revoked?: boolean; deleted?: boolean; id?: string }> {
  return request<{ revoked?: boolean; deleted?: boolean; id?: string }>(
    `/api/v1/companion/clients/${encodePathSegment(clientId)}`,
    { method: 'DELETE' },
  )
}
