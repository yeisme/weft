import type { QueryClient } from '@tanstack/react-query'
import { MENTION_CANDIDATES_QUERY_KEY } from '../components/markdown/mentionSources'
import { recordAgentEvent } from '../features/ai/agentStream'
import { applyResearchEvent } from '../features/ai/layer/useResearchRuns'
import { queryKeys } from '../state/queryClient'
import { refreshSoon } from '../state/refreshSoon'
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
  SkillProposalDTO,
  VaultAssetEventDTO,
} from './types.gen'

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

const everyEventListeners = new Set<(type: string, raw: string) => void>()
const liveListeners = new Set<LiveSSEListener>()
const deployListeners = new Set<DeployProgressListener>()
const shareProgressListeners = new Set<(payload: ShareProgressEventDTO) => void>()
const companionPairListeners = new Set<CompanionPairingListenerFn>()

/** Every event as it comes in. The page has one stream; whoever wants to show it listens here. */
export function subscribeEveryEvent(listener: (type: string, raw: string) => void): () => void {
  everyEventListeners.add(listener)
  return () => { everyEventListeners.delete(listener) }
}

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
  for (const listener of everyEventListeners) listener(eventType, rawData)

  switch (eventType) {
    case 'vault.asset': {
      const payload = parseEventPayload<VaultAssetEventDTO>(rawData)
      refreshSoon(qc, placeQueryKeys.all)
      refreshSoon(qc, trashQueryKeys.all)
      refreshSoon(qc, queryKeys.vaultAssetsAll)
      refreshSoon(qc, queryKeys.vaultFacets)
      refreshSoon(qc, queryKeys.vaultCollectionsAll)
      refreshSoon(qc, queryKeys.tags)
      refreshSoon(qc, queryKeys.insights)
      refreshSoon(qc, MENTION_CANDIDATES_QUERY_KEY)
      refreshSoon(qc, searchQueryKeys.all)
      if (payload?.asset_id) {
        refreshSoon(qc, queryKeys.vaultAsset(payload.asset_id))
        refreshSoon(qc, translationQueryKeys.entity('asset', payload.asset_id))
      }
      return
    }

    case 'vault.collection': {
      refreshSoon(qc, placeQueryKeys.all)
      refreshSoon(qc, trashQueryKeys.all)
      refreshSoon(qc, queryKeys.vaultCollectionsAll)
      refreshSoon(qc, queryKeys.vaultFacets)
      return
    }

    case 'creator.project': {
      refreshSoon(qc, queryKeys.projectsAll)
      refreshSoon(qc, ['project'])
      refreshSoon(qc, translationQueryKeys.byType('project'))
      refreshSoon(qc, queryKeys.insights)
      refreshSoon(qc, searchQueryKeys.all)
      return
    }

    case 'creator.tags': {
      refreshSoon(qc, queryKeys.tags)
      refreshSoon(qc, queryKeys.vaultFacets)
      refreshSoon(qc, queryKeys.vaultAssetsAll)
      refreshSoon(qc, MENTION_CANDIDATES_QUERY_KEY)
      refreshSoon(qc, searchQueryKeys.all)
      return
    }

    case 'creator.change': {
      refreshSoon(qc, queryKeys.changes)
      refreshSoon(qc, trashQueryKeys.all)
      refreshSoon(qc, placeQueryKeys.all)
      refreshSoon(qc, queryKeys.vaultAssetsAll)
      refreshSoon(qc, queryKeys.vaultFacets)
      refreshSoon(qc, queryKeys.tags)
      refreshSoon(qc, queryKeys.insights)
      refreshSoon(qc, audioQueryKeys.library)
      refreshSoon(qc, MENTION_CANDIDATES_QUERY_KEY)
      refreshSoon(qc, searchQueryKeys.all)
      return
    }

    case 'creator.task': {
      refreshSoon(qc, tasksQueryKeys.all)
      refreshSoon(qc, topicsQueryKeys.all)
      refreshSoon(qc, ['tagEntities'])
      refreshSoon(qc, queryKeys.tags)
      refreshSoon(qc, queryKeys.projectsAll)
      refreshSoon(qc, MENTION_CANDIDATES_QUERY_KEY)
      refreshSoon(qc, searchQueryKeys.all)
      return
    }

    case 'creator.topic': {
      refreshSoon(qc, topicsQueryKeys.all)
      refreshSoon(qc, ['topic'])
      refreshSoon(qc, tasksQueryKeys.all)
      refreshSoon(qc, ['tagEntities'])
      refreshSoon(qc, queryKeys.tags)
      refreshSoon(qc, MENTION_CANDIDATES_QUERY_KEY)
      refreshSoon(qc, searchQueryKeys.all)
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
      refreshSoon(qc, deployQueryKeys.history)
      refreshSoon(qc, deployQueryKeys.providers)
      if (payload?.status === 'ready' || payload?.url) {
        refreshSoon(qc, queryKeys.projectsAll)
        refreshSoon(qc, ['project'])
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
      refreshSoon(qc, agentActivityKeys.list)
      refreshSoon(qc, acpQueryKeys.sessions)
      refreshSoon(qc, acpQueryKeys.agents)
      if (payload.session_id) {
        refreshSoon(qc, acpQueryKeys.session(payload.session_id))
      }
      return
    }

    case 'engine.run': {
      const payload = parseEventPayload<EngineRunEventDTO>(rawData)
      if (payload) {
        emitLiveEvent({ type: 'engine.run', payload })
      }
      refreshSoon(qc, engineQueryKeys.runs)
      refreshSoon(qc, engineQueryKeys.rules)
      refreshSoon(qc, queryKeys.changes)
      refreshSoon(qc, queryKeys.vaultAssetsAll)
      refreshSoon(qc, queryKeys.vaultFacets)
      refreshSoon(qc, queryKeys.tags)
      refreshSoon(qc, queryKeys.insights)
      return
    }

    case 'translation.updated': {
      const payload = parseEventPayload<TranslationUpdatedEventDTO>(rawData)
      if (payload) {
        emitLiveEvent({ type: 'translation.updated', payload })
      }
      refreshSoon(qc, translationQueryKeys.all)
      refreshSoon(qc, queryKeys.vaultAssetsAll)
      refreshSoon(qc, queryKeys.projectsAll)
      if (payload?.entity_type === 'asset' && payload.entity_id) {
        refreshSoon(qc, queryKeys.vaultAsset(payload.entity_id))
      } else if (payload?.entity_type === 'project' && payload.entity_id) {
        refreshSoon(qc, queryKeys.project(payload.entity_id))
      }
      return
    }

    case 'research.digest': {
      const payload = parseEventPayload<ResearchDigestEventDTO>(rawData)
      if (payload) {
        emitLiveEvent({ type: 'research.digest', payload })
      }
      refreshSoon(qc, researchQueryKeys.watchesAll)
      refreshSoon(qc, researchQueryKeys.digestsAll)
      refreshSoon(qc, topicsQueryKeys.all)
      refreshSoon(qc, ['topic'])
      refreshSoon(qc, queryKeys.vaultAssetsAll)
      refreshSoon(qc, queryKeys.vaultFacets)
      refreshSoon(qc, searchQueryKeys.all)
      return
    }

    case 'canvas.updated': {
      const payload = parseEventPayload<CanvasUpdatedEventDTO>(rawData)
      if (payload) {
        emitLiveEvent({ type: 'canvas.updated', payload })
      }
      refreshSoon(qc, canvasQueryKeys.boards)
      refreshSoon(qc, ['canvasBoard'])
      if (payload?.board_id) {
        refreshSoon(qc, canvasQueryKeys.board(payload.board_id))
      }
      refreshSoon(qc, tasksQueryKeys.all)
      refreshSoon(qc, searchQueryKeys.all)
      return
    }

    case 'acp.remote.node': {
      const payload = parseEventPayload<RemoteAcpNodeEventDTO>(rawData)
      if (payload) {
        emitLiveEvent({ type: 'acp.remote.node', payload })
      }
      refreshSoon(qc, remoteAcpQueryKeys.nodes)
      refreshSoon(qc, remoteAcpQueryKeys.engines)
      refreshSoon(qc, acpQueryKeys.agents)
      return
    }

    case 'audio.updated': {
      refreshSoon(qc, audioQueryKeys.library)
      refreshSoon(qc, audioQueryKeys.playlists)
      return
    }

    case 'prototype.updated': {
      const payload = parseEventPayload<{ id?: string; screen_id?: string; op?: string }>(rawData)
      refreshSoon(qc, ['prototypes'])
      if (payload?.id) {
        refreshSoon(qc, prototypeQueryKeys.prototype(payload.id))
        if (payload.screen_id) {
          refreshSoon(qc, prototypeQueryKeys.observation(payload.id, payload.screen_id))
          refreshSoon(qc, prototypeQueryKeys.revisions(payload.id, payload.screen_id))
          refreshSoon(qc, prototypeQueryKeys.annotations(payload.id, payload.screen_id))
        }
      }
      return
    }

    case 'design_system.updated': {
      refreshSoon(qc, prototypeQueryKeys.designSystems)
      return
    }

    case 'playbook.updated': {
      refreshSoon(qc, ['playbook-inbox'])
      refreshSoon(qc, ['playbook-patterns'])
      refreshSoon(qc, ['playbook-prompts'])
      refreshSoon(qc, ['playbook-taste'])
      return
    }

    case 'sync.status':
    case 'sync.conflict': {
      refreshSoon(qc, ['runtime', 'info'])
      refreshSoon(qc, ['sync', eventType === 'sync.status' ? 'peers' : 'conflicts'])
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
      refreshSoon(qc, companionQueryKeys.clients)
      return
    }

    case 'vault.region': {
      const payload = parseEventPayload<VaultRegionEventDTO>(rawData)
      if (payload?.asset_id) {
        refreshSoon(qc, regionQueryKeys.byAsset(payload.asset_id))
      } else {
        refreshSoon(qc, regionQueryKeys.all)
      }
      return
    }

    case 'daemon.state': {
      const payload = parseEventPayload<DaemonStateEventDTO>(rawData)
      if (!payload) return
      ui.setDaemonReadonly(payload.mode === 'ro' || payload.role === 'readonly')
      return
    }

    case 'resync':
      // More was missed than the daemon keeps, or it was started anew: everything is asked for again.
      void qc.invalidateQueries()
      return

    default:
      return
  }
}
