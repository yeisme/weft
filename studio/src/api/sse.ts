import type { QueryClient } from '@tanstack/react-query'
import { MENTION_CANDIDATES_QUERY_KEY } from '../components/markdown/mentionSources'
import { recordAgentEvent } from '../features/ai/agentStream'
import { applyResearchEvent } from '../features/ai/layer/useResearchRuns'
import { queryKeys } from '../state/queryClient'
import { useUIStore } from '../state/ui'
import { acpQueryKeys } from './endpoints/acp'
import { agentActivityKeys } from './endpoints/agentActivity'
import { audioQueryKeys } from './endpoints/audio'
import { canvasQueryKeys } from './endpoints/canvas'
import { companionQueryKeys } from './endpoints/companion'
import { deployQueryKeys } from './endpoints/deploy'
import { engineQueryKeys } from './endpoints/engine'
import { placeQueryKeys } from './endpoints/folders'
import { prototypeQueryKeys } from './endpoints/prototypes'
import { regionQueryKeys } from './endpoints/regions'
import { remoteAcpQueryKeys } from './endpoints/remoteAcp'
import { researchQueryKeys } from './endpoints/research'
import type { ResearchRunEvent } from './endpoints/researchRuns'
import { searchQueryKeys } from './endpoints/search'
import { tasksQueryKeys } from './endpoints/tasks'
import { topicsQueryKeys } from './endpoints/topics'
import { translationQueryKeys } from './endpoints/translate'
import { trashQueryKeys } from './endpoints/trash'
import type {
  DaemonStateEventDTO,
  ResyncEventDTO,
  SkillProposalDTO,
  VaultAssetEventDTO,
} from './types.gen'

const SSE_ENDPOINT = '/api/v1/events'
const MAX_BACKOFF_MS = 15_000

export interface AgentChunkEventDTO {
  session_id: string
  agent_id?: string
  run_id?: string
  step_id?: string
  step_status?: 'running' | 'done' | string
  step_label?: string
  message_id?: string
  kind?: 'step' | 'text' | 'tool' | 'proposal' | 'status' | 'error' | 'done' | string
  content?: string
  delta?: string
  tool_name?: string
  result_preview?: string
  provider_mode?: string
  duration_ms?: number
  proposals?: SkillProposalDTO[]
  metadata?: Record<string, unknown>
}

export interface AgentStatusEventDTO {
  message_id?: string
  queued_count?: number
  session_id?: string
  agent_id?: string
  agent_slug?: string
  status: string
  error?: string
  message?: string
}

export interface EngineRunEventDTO {
  run_id?: string
  rule_id?: string
  rule_name?: string
  status?: string
  summary?: string
  duration_ms?: number
}

export interface TranslationUpdatedEventDTO {
  entity_type?: string
  entity_id?: string
  locale?: string
}

export interface DeployProgressEventDTO {
  deployment_id?: string
  provider?: string
  target_kind?: string
  project_id?: string
  step?: string
  status?: string
  message?: string
  percent?: number
  progress?: number
  url?: string
  login_url?: string
  user_code?: string
  error?: string
}

export interface ShareProgressEventDTO {
  operation?: 'export' | 'import' | string
  phase?: 'started' | 'packed' | 'completed' | string
  series_id?: string
  visibility?: string
  version?: number
  bytes?: number
  imported?: number
  blobs_imported?: number
  dry_run?: boolean
}

export interface ResearchDigestEventDTO {
  watch_id?: string
  digest_id?: string
  target_kind?: string
  target_id?: string
  title?: string
  unread_count?: number
}

export interface CanvasUpdatedEventDTO {
  board_id?: string
  action?: string
  node_id?: string
  edge_id?: string
}

export interface RemoteAcpNodeEventDTO {
  id?: string
  node_id?: string
  name?: string
  state?: string
  error?: string
}

export interface LicenseUpdatedEventDTO {
  tier?: string
  source?: string
  key_id?: string
}

export interface CompanionPairRequestedEventDTO {
  challenge_id: string
  code: string
  name: string
  kind?: string
  allowed_origin?: string
  origin?: string
  scopes?: string[]
  expires_at: string
  created_at?: string
}

export interface VaultRegionEventDTO {
  op?: string
  asset_id?: string
  region_id?: string
}

export type LiveSSEEvent =
  | { type: 'agent.chunk'; payload: AgentChunkEventDTO }
  | { type: 'agent.status'; payload: AgentStatusEventDTO }
  | { type: 'engine.run'; payload: EngineRunEventDTO }
  | { type: 'translation.updated'; payload: TranslationUpdatedEventDTO }
  | { type: 'deploy.progress'; payload: DeployProgressEventDTO }
  | { type: 'share.progress'; payload: ShareProgressEventDTO }
  | { type: 'research.digest'; payload: ResearchDigestEventDTO }
  | { type: 'canvas.updated'; payload: CanvasUpdatedEventDTO }
  | { type: 'acp.remote.node'; payload: RemoteAcpNodeEventDTO }
  | { type: 'companion.pair_requested'; payload: CompanionPairRequestedEventDTO }

type LiveSSEListener = (event: LiveSSEEvent) => void
type DeployProgressListener = (payload: DeployProgressEventDTO) => void
type CompanionPairingListenerFn = (payload: CompanionPairRequestedEventDTO) => void

const liveListeners = new Set<LiveSSEListener>()
const deployListeners = new Set<DeployProgressListener>()
const shareProgressListeners = new Set<(payload: ShareProgressEventDTO) => void>()
const companionPairListeners = new Set<CompanionPairingListenerFn>()

export function subscribeAgentSSE(listener: LiveSSEListener): () => void {
  liveListeners.add(listener)
  return () => {
    liveListeners.delete(listener)
  }
}

export function subscribeDeploySSE(listener: DeployProgressListener): () => void {
  deployListeners.add(listener)
  return () => {
    deployListeners.delete(listener)
  }
}

export function subscribeShareProgressSSE(listener: (payload: ShareProgressEventDTO) => void): () => void {
  shareProgressListeners.add(listener)
  return () => { shareProgressListeners.delete(listener) }
}

export function subscribeCompanionPairingSSE(listener: CompanionPairingListenerFn): () => void {
  companionPairListeners.add(listener)
  return () => {
    companionPairListeners.delete(listener)
  }
}

function emitLiveEvent(event: LiveSSEEvent): void {
  for (const listener of liveListeners) {
    try {
      listener(event)
    } catch {
      // Isolate subscriber errors so SSE stream stays healthy.
    }
  }
  if (event.type === 'deploy.progress') {
    for (const listener of deployListeners) {
      try {
        listener(event.payload)
      } catch {
        // Isolate subscriber errors so SSE stream stays healthy.
      }
    }
  }
  if (event.type === 'share.progress') {
    for (const listener of shareProgressListeners) {
      try { listener(event.payload) } catch { /* isolate subscriber errors */ }
    }
  }
  if (event.type === 'companion.pair_requested') {
    for (const listener of companionPairListeners) {
      try {
        listener(event.payload)
      } catch {
        // Isolate subscriber errors so SSE stream stays healthy.
      }
    }
  }
}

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
      void qc.invalidateQueries({ queryKey: placeQueryKeys.all })
      void qc.invalidateQueries({ queryKey: trashQueryKeys.all })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultFacets })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultCollectionsAll })
      void qc.invalidateQueries({ queryKey: queryKeys.tags })
      void qc.invalidateQueries({ queryKey: queryKeys.insights })
      void qc.invalidateQueries({ queryKey: MENTION_CANDIDATES_QUERY_KEY })
      void qc.invalidateQueries({ queryKey: searchQueryKeys.all })
      if (payload?.asset_id) {
        void qc.invalidateQueries({ queryKey: queryKeys.vaultAsset(payload.asset_id) })
        void qc.invalidateQueries({
          queryKey: translationQueryKeys.entity('asset', payload.asset_id),
        })
      }
      return
    }

    case 'vault.collection': {
      void qc.invalidateQueries({ queryKey: placeQueryKeys.all })
      void qc.invalidateQueries({ queryKey: trashQueryKeys.all })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultCollectionsAll })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultFacets })
      return
    }

    case 'creator.project': {
      void qc.invalidateQueries({ queryKey: queryKeys.projectsAll })
      void qc.invalidateQueries({ queryKey: ['project'] })
      void qc.invalidateQueries({ queryKey: translationQueryKeys.byType('project') })
      void qc.invalidateQueries({ queryKey: queryKeys.insights })
      void qc.invalidateQueries({ queryKey: searchQueryKeys.all })
      return
    }

    case 'creator.tags': {
      void qc.invalidateQueries({ queryKey: queryKeys.tags })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultFacets })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
      void qc.invalidateQueries({ queryKey: MENTION_CANDIDATES_QUERY_KEY })
      void qc.invalidateQueries({ queryKey: searchQueryKeys.all })
      return
    }

    case 'creator.change': {
      void qc.invalidateQueries({ queryKey: queryKeys.changes })
      void qc.invalidateQueries({ queryKey: trashQueryKeys.all })
      void qc.invalidateQueries({ queryKey: placeQueryKeys.all })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultFacets })
      void qc.invalidateQueries({ queryKey: queryKeys.tags })
      void qc.invalidateQueries({ queryKey: queryKeys.insights })
      void qc.invalidateQueries({ queryKey: audioQueryKeys.library })
      void qc.invalidateQueries({ queryKey: MENTION_CANDIDATES_QUERY_KEY })
      void qc.invalidateQueries({ queryKey: searchQueryKeys.all })
      return
    }

    case 'creator.task': {
      void qc.invalidateQueries({ queryKey: tasksQueryKeys.all })
      void qc.invalidateQueries({ queryKey: topicsQueryKeys.all })
      void qc.invalidateQueries({ queryKey: ['tagEntities'] })
      void qc.invalidateQueries({ queryKey: queryKeys.tags })
      void qc.invalidateQueries({ queryKey: queryKeys.projectsAll })
      void qc.invalidateQueries({ queryKey: MENTION_CANDIDATES_QUERY_KEY })
      void qc.invalidateQueries({ queryKey: searchQueryKeys.all })
      return
    }

    case 'creator.topic': {
      void qc.invalidateQueries({ queryKey: topicsQueryKeys.all })
      void qc.invalidateQueries({ queryKey: ['topic'] })
      void qc.invalidateQueries({ queryKey: tasksQueryKeys.all })
      void qc.invalidateQueries({ queryKey: ['tagEntities'] })
      void qc.invalidateQueries({ queryKey: queryKeys.tags })
      void qc.invalidateQueries({ queryKey: MENTION_CANDIDATES_QUERY_KEY })
      void qc.invalidateQueries({ queryKey: searchQueryKeys.all })
      return
    }

    case 'deploy.progress': {
      const payload = parseEventPayload<DeployProgressEventDTO>(rawData)
      if (payload) {
        const normalized: DeployProgressEventDTO =
          payload.percent === undefined && payload.progress !== undefined
            ? { ...payload, percent: payload.progress }
            : payload
        emitLiveEvent({ type: 'deploy.progress', payload: normalized })
      }
      void qc.invalidateQueries({ queryKey: deployQueryKeys.history })
      void qc.invalidateQueries({ queryKey: deployQueryKeys.providers })
      if (payload?.status === 'ready' || payload?.url) {
        void qc.invalidateQueries({ queryKey: queryKeys.projectsAll })
        void qc.invalidateQueries({ queryKey: ['project'] })
      }
      return
    }

    case 'share.progress': {
      const payload = parseEventPayload<ShareProgressEventDTO>(rawData)
      if (payload) emitLiveEvent({ type: 'share.progress', payload })
      return
    }

    case 'agent.chunk': {
      const payload = parseEventPayload<AgentChunkEventDTO>(rawData)
      if (!payload || !payload.session_id) return
      recordAgentEvent(qc, payload)
      emitLiveEvent({ type: 'agent.chunk', payload })
      return
    }

    case 'agent.status': {
      const payload = parseEventPayload<AgentStatusEventDTO>(rawData)
      if (!payload) return
      recordAgentEvent(qc, payload)
      emitLiveEvent({ type: 'agent.status', payload })
      void qc.invalidateQueries({ queryKey: agentActivityKeys.list })
      void qc.invalidateQueries({ queryKey: acpQueryKeys.sessions })
      void qc.invalidateQueries({ queryKey: acpQueryKeys.agents })
      if (payload.session_id) {
        void qc.invalidateQueries({ queryKey: acpQueryKeys.session(payload.session_id) })
      }
      return
    }

    case 'engine.run': {
      const payload = parseEventPayload<EngineRunEventDTO>(rawData)
      if (payload) {
        emitLiveEvent({ type: 'engine.run', payload })
      }
      void qc.invalidateQueries({ queryKey: engineQueryKeys.runs })
      void qc.invalidateQueries({ queryKey: engineQueryKeys.rules })
      void qc.invalidateQueries({ queryKey: queryKeys.changes })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultFacets })
      void qc.invalidateQueries({ queryKey: queryKeys.tags })
      void qc.invalidateQueries({ queryKey: queryKeys.insights })
      return
    }

    case 'translation.updated': {
      const payload = parseEventPayload<TranslationUpdatedEventDTO>(rawData)
      if (payload) {
        emitLiveEvent({ type: 'translation.updated', payload })
      }
      void qc.invalidateQueries({ queryKey: translationQueryKeys.all })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
      void qc.invalidateQueries({ queryKey: queryKeys.projectsAll })
      if (payload?.entity_type === 'asset' && payload.entity_id) {
        void qc.invalidateQueries({ queryKey: queryKeys.vaultAsset(payload.entity_id) })
      } else if (payload?.entity_type === 'project' && payload.entity_id) {
        void qc.invalidateQueries({ queryKey: queryKeys.project(payload.entity_id) })
      }
      return
    }

    case 'research.digest': {
      const payload = parseEventPayload<ResearchDigestEventDTO>(rawData)
      if (payload) {
        emitLiveEvent({ type: 'research.digest', payload })
      }
      void qc.invalidateQueries({ queryKey: researchQueryKeys.watchesAll })
      void qc.invalidateQueries({ queryKey: researchQueryKeys.digestsAll })
      void qc.invalidateQueries({ queryKey: topicsQueryKeys.all })
      void qc.invalidateQueries({ queryKey: ['topic'] })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultFacets })
      void qc.invalidateQueries({ queryKey: searchQueryKeys.all })
      return
    }

    case 'canvas.updated': {
      const payload = parseEventPayload<CanvasUpdatedEventDTO>(rawData)
      if (payload) {
        emitLiveEvent({ type: 'canvas.updated', payload })
      }
      void qc.invalidateQueries({ queryKey: canvasQueryKeys.boards })
      void qc.invalidateQueries({ queryKey: ['canvasBoard'] })
      if (payload?.board_id) {
        void qc.invalidateQueries({ queryKey: canvasQueryKeys.board(payload.board_id) })
      }
      void qc.invalidateQueries({ queryKey: tasksQueryKeys.all })
      void qc.invalidateQueries({ queryKey: searchQueryKeys.all })
      return
    }

    case 'acp.remote.node': {
      const payload = parseEventPayload<RemoteAcpNodeEventDTO>(rawData)
      if (payload) {
        emitLiveEvent({ type: 'acp.remote.node', payload })
      }
      void qc.invalidateQueries({ queryKey: remoteAcpQueryKeys.nodes })
      void qc.invalidateQueries({ queryKey: remoteAcpQueryKeys.engines })
      void qc.invalidateQueries({ queryKey: acpQueryKeys.agents })
      return
    }

    case 'audio.updated': {
      void qc.invalidateQueries({ queryKey: audioQueryKeys.library })
      void qc.invalidateQueries({ queryKey: audioQueryKeys.playlists })
      return
    }

    case 'prototype.updated': {
      const payload = parseEventPayload<{ id?: string; screen_id?: string; op?: string }>(rawData)
      void qc.invalidateQueries({ queryKey: ['prototypes'] })
      if (payload?.id) {
        void qc.invalidateQueries({ queryKey: prototypeQueryKeys.prototype(payload.id) })
        if (payload.screen_id) {
          void qc.invalidateQueries({
            queryKey: prototypeQueryKeys.observation(payload.id, payload.screen_id),
          })
          void qc.invalidateQueries({
            queryKey: prototypeQueryKeys.revisions(payload.id, payload.screen_id),
          })
          void qc.invalidateQueries({
            queryKey: prototypeQueryKeys.annotations(payload.id, payload.screen_id),
          })
        }
      }
      return
    }

    case 'design_system.updated': {
      void qc.invalidateQueries({ queryKey: prototypeQueryKeys.designSystems })
      return
    }

    case 'playbook.updated': {
      void qc.invalidateQueries({ queryKey: ['playbook-inbox'] })
      void qc.invalidateQueries({ queryKey: ['playbook-patterns'] })
      void qc.invalidateQueries({ queryKey: ['playbook-prompts'] })
      void qc.invalidateQueries({ queryKey: ['playbook-taste'] })
      return
    }

    case 'sync.status':
    case 'sync.conflict': {
      void qc.invalidateQueries({ queryKey: ['runtime', 'info'] })
      void qc.invalidateQueries({ queryKey: ['sync', eventType === 'sync.status' ? 'peers' : 'conflicts'] })
      return
    }

    case 'companion.pair_requested': {
      const payload = parseEventPayload<CompanionPairRequestedEventDTO>(rawData)
      if (payload?.challenge_id && payload.code) {
        emitLiveEvent({ type: 'companion.pair_requested', payload })
      }
      return
    }

    case 'research.run': {
      const payload = parseEventPayload<ResearchRunEvent>(rawData)
      if (payload?.run_id) applyResearchEvent(qc, payload)
      return
    }

    case 'companion.client':
    case 'companion.clients': {
      void qc.invalidateQueries({ queryKey: companionQueryKeys.clients })
      return
    }

    case 'vault.region': {
      const payload = parseEventPayload<VaultRegionEventDTO>(rawData)
      if (payload?.asset_id) {
        void qc.invalidateQueries({ queryKey: regionQueryKeys.byAsset(payload.asset_id) })
      } else {
        void qc.invalidateQueries({ queryKey: regionQueryKeys.all })
      }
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
      if (this.attempt) void this.qc.invalidateQueries({ queryKey: ['agentSession'] })
      this.attempt = 0
      useUIStore.getState().setSseConnected(true)
    }

    const eventTypes = [
      'vault.asset',
      'vault.collection',
      'creator.project',
      'creator.tags',
      'creator.change',
      'creator.task',
      'creator.topic',
      'deploy.progress',
      'share.progress',
      'agent.chunk',
      'agent.status',
      'engine.run',
      'translation.updated',
      'research.digest',
      'research.run',
      'canvas.updated',
      'acp.remote.node',
      'audio.updated',
      'prototype.updated',
      'design_system.updated',
      'playbook.updated',
      'sync.status',
      'sync.conflict',
      'companion.pair_requested',
      'companion.client',
      'companion.clients',
      'vault.region',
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
