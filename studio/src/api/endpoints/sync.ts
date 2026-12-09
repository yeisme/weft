import { queryOptions } from '@tanstack/react-query'
import { encodePathSegment, request } from '../client'

export interface SyncConfig {
  device_name: string
  lan_sync_enabled: boolean
  lan_port: number
  sync_hub_url: string
}

export interface RuntimeInfoDTO extends SyncConfig {
  mode: 'embedded' | 'headless'
  device_id: string
  platform: string
  version: string
  listen_addr: string
  public_url: string
  peer_count: number
  online_peers: number
  open_conflicts: number
  last_hlc: string
  last_sync_at: string
}

export interface SyncDeviceDTO {
  id: string
  device_id: string
  name: string
  mode: 'embedded' | 'lan_peer' | 'headless_hub'
  endpoint_url: string
  has_key: boolean
  state: 'paired' | 'online' | 'offline' | 'revoked'
  last_sync_at?: string
}

export interface LanBeaconDTO {
  device_id: string
  device_name: string
  endpoint_url: string
}

export interface PairingDTO {
  pair_code: string
  device_id: string
  device_name: string
  endpoint_url: string
  expires_at: string
}

export interface SyncConflictDTO {
  id: string
  entity_id: string
  entity_kind: string
  entity_title: string
  field_names: string[]
  local_hlc: string
  remote_hlc: string
  remote_device_id: string
  remote_device_name?: string
  local_snapshot: Record<string, unknown> | null
  remote_snapshot: Record<string, unknown> | null
  status: string
}

export type Resolution = 'keep_local' | 'keep_remote' | 'keep_both' | 'manual_merge'

const sync = '/api/v1/sync'
export const peerSyncKey = ['sync', 'exchange'] as const
export const runtimeQuery = queryOptions({
  queryKey: ['runtime', 'info'],
  queryFn: ({ signal }) => request<RuntimeInfoDTO>('/api/v1/runtime/info', { signal }),
  refetchInterval: 30_000,
})

export const peersQuery = queryOptions({
  queryKey: ['sync', 'peers'],
  queryFn: ({ signal }) => request<{ peers: SyncDeviceDTO[]; lan_discovered: LanBeaconDTO[] }>(sync + '/peers', { signal }),
  refetchInterval: 30_000,
})

export function conflictsQuery(status: 'open' | 'all' = 'open') {
  return queryOptions({
    queryKey: ['sync', 'conflicts', status],
    queryFn: ({ signal }) => request<{ conflicts: SyncConflictDTO[]; open_count: number }>(
      sync + '/conflicts?status=' + status, { signal },
    ),
    refetchInterval: 30_000,
  })
}

export function updateSyncConfig(body: Partial<SyncConfig>) {
  return request<RuntimeInfoDTO>('/api/v1/runtime/sync-config', { method: 'PUT', body })
}

export function createPairing() {
  return request<PairingDTO>(sync + '/pairing:create', { method: 'POST', body: {} })
}

export function claimPairing(endpoint_url: string, pair_code: string) {
  return request<{ peer: SyncDeviceDTO }>(sync + '/pairing:claim', { method: 'POST', body: { endpoint_url, pair_code } })
}

export function connectHub(peer: SyncDeviceDTO) {
  const { device_id, name, endpoint_url } = peer
  return request<{ peer: SyncDeviceDTO }>(sync + '/peers', {
    method: 'POST', body: { device_id, name, endpoint_url, mode: 'headless_hub' },
  })
}

function peerPath(id: string) {
  return sync + '/peers/' + encodePathSegment(id)
}

export function revokePeer(id: string) {
  return request<{ deleted: boolean; id: string }>(peerPath(id), { method: 'DELETE' })
}

export function syncPeer(id: string) {
  return request<{
    peer: SyncDeviceDTO
    pushed: number
    pulled: number
    auto_merged: number
    conflicts_created: number
    blobs_transferred: number
    last_hlc: string
  }>(peerPath(id) + ':sync', { method: 'POST', body: {} })
}

export function resolveConflict(id: string, strategy: Resolution, merged_fields?: Record<string, unknown>) {
  return request<{ conflict: SyncConflictDTO; created_copy_id?: string }>(
    sync + '/conflicts/' + encodePathSegment(id) + ':resolve', { method: 'POST', body: { strategy, merged_fields } },
  )
}
