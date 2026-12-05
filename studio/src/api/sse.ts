import type { QueryClient } from '@tanstack/react-query'
import { useDraftsStore } from '../state/drafts'
import { queryKeys } from '../state/queryClient'
import { useUIStore } from '../state/ui'
import type {
  DaemonStateEventDTO,
  JobDoneEventDTO,
  JobProgressEventDTO,
  RepoStatusEventDTO,
  ResyncEventDTO,
  SolutionChangedEventDTO,
  VaultAssetEventDTO,
} from './types.gen'

const SSE_ENDPOINT = '/api/v1/events'
const MAX_BACKOFF_MS = 15_000

function safeParse<T>(raw: string): T | null {
  try {
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

export function handleSSEPayload(
  eventType: string,
  rawData: string,
  qc: QueryClient,
): void {
  const ui = useUIStore.getState()
  const drafts = useDraftsStore.getState()

  switch (eventType) {
    case 'solution.changed': {
      const payload = safeParse<SolutionChangedEventDTO>(rawData)
      if (!payload?.key) return
      const { repo, package: pkg, id } = payload.key
      const dirtyAffected = drafts.markConflictForSolution({
        repo: payload.repo || repo,
        pkg,
        id,
        serverRevision: payload.revision,
        origin: payload.origin,
        relPaths: payload.rel_paths,
      })

      void qc.invalidateQueries({ queryKey: queryKeys.solutionsForRepo(payload.repo || repo) })
      void qc.invalidateQueries({ queryKey: queryKeys.repoFacets(payload.repo || repo) })
      void qc.invalidateQueries({ queryKey: queryKeys.solution(payload.repo || repo, pkg, id) })

      if (dirtyAffected.length === 0) {
        void qc.invalidateQueries({
          queryKey: queryKeys.filesForSolution(payload.repo || repo, pkg, id),
        })
      } else {
        ui.pushToast({
          tone: 'warning',
          title: `External change detected on ${pkg}/${id}`,
          description: 'Your unsaved draft was preserved. Review the conflict banner to reload or overwrite.',
        })
      }
      return
    }

    case 'repo.status': {
      const payload = safeParse<RepoStatusEventDTO>(rawData)
      if (!payload?.repo_id) return
      void qc.invalidateQueries({ queryKey: queryKeys.repoStatus(payload.repo_id) })
      void qc.invalidateQueries({ queryKey: queryKeys.repos })
      return
    }

    case 'job.progress': {
      const payload = safeParse<JobProgressEventDTO>(rawData)
      if (!payload?.job_id) return
      ui.patchJob(payload.job_id, {
        kind: payload.kind,
        repo_id: payload.repo_id,
        state: payload.state,
        progress: payload.progress,
        message: payload.message,
      })
      return
    }

    case 'job.done': {
      const payload = safeParse<JobDoneEventDTO>(rawData)
      if (!payload?.job_id) return
      ui.patchJob(payload.job_id, {
        kind: payload.kind,
        state: payload.ok ? 'succeeded' : 'failed',
        progress: 1,
        error_code: payload.error?.code,
        message: payload.error?.message ?? (payload.ok ? 'Completed' : 'Failed'),
        finished_at: new Date().toISOString(),
      })
      ui.pushToast({
        tone: payload.ok ? 'success' : 'error',
        title: `Job ${payload.kind} ${payload.ok ? 'succeeded' : 'failed'}`,
        description: payload.error?.message,
      })
      void qc.invalidateQueries({ queryKey: queryKeys.repos })
      void qc.invalidateQueries({ queryKey: ['repoStatus'] })
      void qc.invalidateQueries({ queryKey: ['repoFacets'] })
      void qc.invalidateQueries({ queryKey: ['solutions'] })
      void qc.invalidateQueries({ queryKey: ['solution'] })
      void qc.invalidateQueries({ queryKey: queryKeys.recipesAll })
      void qc.invalidateQueries({ queryKey: ['recipe'] })
      return
    }

    case 'vault.asset': {
      const payload = safeParse<VaultAssetEventDTO>(rawData)
      void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultLinksAll })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultCollectionsAll })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultEvidenceAll })
      if (payload?.asset_id) {
        void qc.invalidateQueries({ queryKey: queryKeys.vaultAsset(payload.asset_id) })
      }
      return
    }

    case 'daemon.state': {
      const payload = safeParse<DaemonStateEventDTO>(rawData)
      if (!payload) return
      ui.setDaemonReadonly(payload.mode === 'ro' || payload.role === 'readonly')
      return
    }

    case 'resync': {
      const payload = safeParse<ResyncEventDTO>(rawData)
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
    if (this.source) {
      this.source.close()
    }

    const es = new EventSource(SSE_ENDPOINT)
    this.source = es

    es.onopen = () => {
      this.attempt = 0
      useUIStore.getState().setSseConnected(true)
    }

    const eventTypes = [
      'solution.changed',
      'repo.status',
      'job.progress',
      'job.done',
      'vault.asset',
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
