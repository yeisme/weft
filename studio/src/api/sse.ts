import type { QueryClient } from '@tanstack/react-query'
import { queryKeys } from '../state/queryClient'
import { useUIStore } from '../state/ui'
import type { DaemonStateEventDTO, ResyncEventDTO, VaultAssetEventDTO } from './types.gen'

const SSE_ENDPOINT = '/api/v1/events'
const MAX_BACKOFF_MS = 15_000

function safeParse<T>(raw: string): T | null {
  try {
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

function parseEventPayload<T>(raw: string): T | null {
  const parsed = safeParse<Record<string, unknown>>(raw)
  if (!parsed || typeof parsed !== 'object') return null
  if ('data' in parsed && parsed.data && typeof parsed.data === 'object') {
    return parsed.data as T
  }
  return parsed as unknown as T
}

export function handleSSEPayload(eventType: string, rawData: string, qc: QueryClient): void {
  const ui = useUIStore.getState()

  switch (eventType) {
    case 'vault.asset': {
      const payload = parseEventPayload<VaultAssetEventDTO>(rawData)
      void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultFacets })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultCollectionsAll })
      void qc.invalidateQueries({ queryKey: queryKeys.tags })
      void qc.invalidateQueries({ queryKey: queryKeys.insights })
      if (payload?.asset_id) {
        void qc.invalidateQueries({ queryKey: queryKeys.vaultAsset(payload.asset_id) })
      }
      return
    }

    case 'vault.collection': {
      void qc.invalidateQueries({ queryKey: queryKeys.vaultCollectionsAll })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultFacets })
      return
    }

    case 'creator.project': {
      void qc.invalidateQueries({ queryKey: queryKeys.projectsAll })
      void qc.invalidateQueries({ queryKey: queryKeys.insights })
      return
    }

    case 'creator.tags': {
      void qc.invalidateQueries({ queryKey: queryKeys.tags })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultFacets })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
      return
    }

    case 'creator.change': {
      void qc.invalidateQueries({ queryKey: queryKeys.changes })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultFacets })
      void qc.invalidateQueries({ queryKey: queryKeys.tags })
      void qc.invalidateQueries({ queryKey: queryKeys.insights })
      return
    }

    case 'daemon.state': {
      const payload = parseEventPayload<DaemonStateEventDTO>(rawData)
      if (!payload) return
      ui.setDaemonReadonly(payload.mode === 'ro' || payload.role === 'readonly')
      return
    }

    case 'resync': {
      const payload = parseEventPayload<ResyncEventDTO>(rawData)
      if (payload?.reason) {
        ui.pushToast({
          tone: 'info',
          title: 'Workspace resynchronized',
          description: payload.reason,
        })
      }
      void qc.invalidateQueries()
      return
    }

    default:
      return
  }
}

export class WeftEventStream {
  private source: EventSource | null = null
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private attempt = 0
  private stopped = false
  private readonly qc: QueryClient

  constructor(qc: QueryClient) {
    this.qc = qc
  }

  start(): void {
    if (typeof EventSource === 'undefined') return
    this.stopped = false
    this.connect()
  }

  stop(): void {
    this.stopped = true
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
    if (this.source) {
      this.source.close()
      this.source = null
    }
    useUIStore.getState().setSseConnected(false)
  }

  private connect(): void {
    if (this.stopped || typeof EventSource === 'undefined') return
    if (this.source) this.source.close()

    const es = new EventSource(SSE_ENDPOINT)
    this.source = es

    es.onopen = () => {
      this.attempt = 0
      useUIStore.getState().setSseConnected(true)
    }

    const eventTypes = [
      'vault.asset',
      'vault.collection',
      'creator.project',
      'creator.tags',
      'creator.change',
      'daemon.state',
      'resync',
    ]

    for (const type of eventTypes) {
      es.addEventListener(type, (evt) => {
        const messageEvent = evt as MessageEvent<string>
        handleSSEPayload(type, messageEvent.data, this.qc)
      })
    }

    es.onerror = () => {
      useUIStore.getState().setSseConnected(false)
      es.close()
      this.source = null
      if (this.stopped) return
      const delay = Math.min(1000 * 2 ** this.attempt, MAX_BACKOFF_MS)
      this.attempt += 1
      this.reconnectTimer = setTimeout(() => {
        this.reconnectTimer = null
        this.connect()
      }, delay)
    }
  }
}
