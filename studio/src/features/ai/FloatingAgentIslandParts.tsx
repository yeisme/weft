import { targetKey, type AgentTarget, type HistoryDecision } from './ModelPicker'
import { useState } from 'react'
import { agentPromptLabel } from './agentPromptLabel'
import { useQuery, type QueryClient } from '@tanstack/react-query'
import { CheckSquare, FileText, Languages, Tag, Wand2 } from 'lucide-react'
import {
  acpQueryKeys,
  createAgentSession,
  promptAgentSession,
  previewAgentPrompt,
  type AgentHistoryPreview,
  type PromptAgentSessionRequest,
  type AcpAgentDTO,
  type WorkspaceContextDTO,
} from '../../api/endpoints/acp'
import { agentRunQueryKeys, cancelAgentSessionRun } from '../../api/endpoints/agents'
import { getAsset, resolveAssetMediaUrl } from '../../api/endpoints/vault'
import { formatActionError } from '../../api/errorMessage'
import type { AssetDTO, ListAssetsResponse } from '../../api/types.gen'
import { translate, type StudioLocale, type TranslatorFn } from '../../i18n'
import { useAgentRunStore } from '../../state/agentRunStore'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { acceptPrompt, readStream, recordAgentEvent } from './agentStream'

export async function stopAgentTurn(qc: QueryClient, sid: string) {
  try {
    const before = readStream(qc, sid)
    const result = await cancelAgentSessionRun(sid)
    const current = readStream(qc, sid)
    const status = current.turns.at(-1)?.status
    if (result.cancelled !== false) {
      useAgentRunStore.getState().finishRun(sid, 'cancelled', { runId: result.run_id })
    }
    if (
      result.cancelled !== false &&
      current.turns.length === before.turns.length &&
      (!status || status === 'running')
    ) {
      recordAgentEvent(qc, { session_id: sid, status: result.status ?? 'cancelled', queued_count: 0 })
    }
    void qc.invalidateQueries({ queryKey: acpQueryKeys.session(sid) })
    void qc.invalidateQueries({ queryKey: agentRunQueryKeys.status(sid) })
  } catch (err) {
    useUIStore.getState().pushToast({
      tone: 'error',
      ...formatActionError(err, translate('common.actionFailed')),
    })
  }
}

export function useSelectedAssetPreview(
  selectedAssetId: string | null,
  qc: QueryClient,
): { title?: string; thumbUrl?: string; eligible: boolean } {
  const cachedListAsset: AssetDTO | undefined = selectedAssetId
    ? qc
        .getQueriesData<ListAssetsResponse>({ queryKey: queryKeys.vaultAssetsAll })
        .flatMap(([, data]) => data?.items ?? [])
        .find((item) => item.id === selectedAssetId)
    : undefined

  const query = useQuery({
    queryKey: selectedAssetId ? queryKeys.vaultAsset(selectedAssetId) : ['vaultAsset', 'none'],
    queryFn: async ({ signal }) => {
      const data = await getAsset(selectedAssetId!, signal)
      if (!data || typeof data.id !== 'string') throw new Error('Asset metadata unavailable')
      return data
    },
    enabled: Boolean(selectedAssetId) && !cachedListAsset,
    staleTime: 60_000,
    retry: false,
  })

  const asset = cachedListAsset ?? query.data
  const title = selectedAssetId ? asset?.title?.trim() || selectedAssetId : undefined
  const thumbUrl =
    asset?.thumb_url ||
    (asset && (asset.blob?.media_kind === 'image' || asset.blob?.media_kind === 'video')
      ? resolveAssetMediaUrl(asset.id, 'thumb256')
      : undefined)
  return { title, thumbUrl, eligible: asset?.sensitivity === 'normal' || asset?.sensitivity === 'personal' }
}

export function collectLiveWorkspaceContext(opts?: {
  pathname?: string
  projectId?: string | null
  assetIds?: string[]
  dismissed?: boolean
}): WorkspaceContextDTO | undefined {
  if (opts?.dismissed) return undefined
  const ui = useUIStore.getState()
  const route =
    opts?.pathname ?? (typeof window !== 'undefined' ? window.location.pathname : undefined)
  const buildMatch = route ? /^\/build\/([^/]+)/.exec(route) : null
  const routeProjectId = buildMatch ? decodeURIComponent(buildMatch[1]) : undefined
  const projectId =
    opts?.projectId || routeProjectId || ui.activeBuildDocument?.projectId || undefined
  const protoCtx = ui.activePrototypeContext
  const canvasBoardId = ui.activeCanvasBoardId || undefined
  const selectedIds = opts?.assetIds !== undefined
    ? opts.assetIds
    : ui.selectedAssetId
      ? [ui.selectedAssetId]
      : undefined
  const hasMeaningfulRoute = Boolean(route && route !== '/' && route !== '/library')
  if (!hasMeaningfulRoute && !projectId && !protoCtx && !canvasBoardId && !selectedIds?.length) {
    return undefined
  }
  return {
    route: hasMeaningfulRoute ? route : undefined,
    project_id: projectId,
    prototype_id: protoCtx?.prototypeId,
    screen_id: protoCtx?.screenId,
    canvas_board_id: canvasBoardId,
    selected_asset_ids: selectedIds,
  }
}

export interface SavedDispatch {
  target?: AgentTarget
  prompt: string
  skillSlug: string | null
  assetIds: string[]
  projectId?: string | null
  workspaceContext?: WorkspaceContextDTO | null
  references?: WorkspaceContextDTO['references']
  activeQuery?: string
}

export const lastDispatchKey = (sessionId: string) => ['agentLastDispatch', sessionId] as const

export async function sendAgentPrompt(params: SavedDispatch & {
  qc: QueryClient
  queue: boolean
  activeSessionId: string | null
  onSessionCreated?: (sid: string) => boolean | void
  confirmHistory?: (info: AgentHistoryPreview) => Promise<HistoryDecision>
  currentAgent?: AcpAgentDTO
  locale: StudioLocale
}): Promise<string | null> {
  const effectivePrompt = params.prompt || `/${params.skillSlug}`
  const goal = agentPromptLabel(effectivePrompt)
  const wctx =
    params.workspaceContext !== undefined ? params.workspaceContext : collectLiveWorkspaceContext({
      projectId: params.projectId,
      assetIds: params.assetIds,
    })
  const projectId = params.projectId || wctx?.project_id || undefined
  const context = {
    // An omitted list inherits session assets. An empty list explicitly clears them.
    asset_ids: params.assetIds,
    project_id: projectId,
    query: params.activeQuery || undefined,
    locale: params.locale,
    workspace_context: wctx ?? undefined,
  }

  const body: PromptAgentSessionRequest = {
    ...params.target, ...context, prompt: effectivePrompt,
    workspace_context: params.references?.length ? { ...wctx, references: params.references } : context.workspace_context,
    async: true, queue: params.queue || undefined, skill_slug: params.skillSlug || undefined,
  }
  let sessionId = params.activeSessionId
  if (sessionId && params.target && !params.queue) {
    const info = await previewAgentPrompt(sessionId, body)
    if (info.confirmation_required !== false) {
      if (!info.history_token || !info.target || !Array.isArray(info.scopes) || !params.confirmHistory) {
        throw new Error(translate('ai.dataUnavailable'))
      }
      const decision = await params.confirmHistory(info)
      if (decision === 'cancel') return null
      if (decision === 'fresh') sessionId = null
      else body.history_token = info.history_token
    }
  }
  if (!sessionId) {
    const created = await createAgentSession({
      agent_id: params.currentAgent?.id,
      ...params.target,
      agent_slug: params.currentAgent?.slug,
      title: Array.from(goal).slice(0, 60).join(''),
      ...context,
    })
    sessionId = created.id
    params.qc.setQueryData(acpQueryKeys.session(sessionId), created)
    const activate = !!params.activeSessionId || params.onSessionCreated?.(sessionId) !== false
    const ui = useUIStore.getState()
    if (activate && ui.activeSessionId === params.activeSessionId) ui.setActiveSessionId(sessionId)
  }

  // Keep the exact dispatch across drawer/floating remounts. Never cache a history grant.
  params.qc.setQueryData<SavedDispatch>(lastDispatchKey(sessionId), {
    prompt: params.prompt, skillSlug: params.skillSlug, target: params.target,
    assetIds: params.assetIds, activeQuery: params.activeQuery, projectId,
    workspaceContext: body.workspace_context ?? null,
  })
  const runStore = useAgentRunStore.getState()
  if (!params.queue) {
    runStore.startRun({
      sessionId,
      goal,
      agentId: params.currentAgent?.id,
      agentName: params.currentAgent?.name,
      phase: 'context',
      lastPrompt: effectivePrompt,
    })
  }

  const before = readStream(params.qc, sessionId)
  try {
    const res = await promptAgentSession(sessionId, body)
    if (!params.activeSessionId) params.qc.setQueryData(targetKey(null), null)
    acceptPrompt(params.qc, sessionId, res, before)
    const terminalStatus = (res.session?.status ?? res.status ?? '').toLowerCase()
    if (!params.queue) {
      if (terminalStatus === 'completed' || terminalStatus === 'done') {
        useAgentRunStore.getState().finishRun(sessionId, 'done', { runId: res.run_id })
      } else if (terminalStatus === 'failed' || terminalStatus === 'error') {
        useAgentRunStore.getState().finishRun(sessionId, 'error', { runId: res.run_id })
      } else if (terminalStatus === 'cancelled') {
        useAgentRunStore.getState().finishRun(sessionId, 'cancelled', { runId: res.run_id })
      } else if (res.run_id) {
        useAgentRunStore.getState().updatePhase(sessionId, 'context', { runId: res.run_id })
      }
    }
    return sessionId
  } catch (err) {
    if (!params.queue) {
      const formatted = formatActionError(err, translate('common.actionFailed'))
      useAgentRunStore
        .getState()
        .finishRun(sessionId, 'error', { error: formatted.description ?? formatted.title })
    }
    throw err
  }
}

export interface ContextualIntentChip {
  id: string
  label: string
  prompt: string
  skillSlug?: string
  icon: 'tag' | 'translate' | 'summary' | 'blueprint' | 'checklist'
}

export function buildContextualIntents(
  pathname: string,
  t: TranslatorFn,
): readonly ContextualIntentChip[] {
  const isZH = translate('nav.all') !== 'Library' && translate('nav.all') !== 'All'
  if (pathname.startsWith('/prototypes/')) {
    return [
      {
        id: 'proto-observe',
        label: isZH ? '实时观察并诊断' : 'Observe & Diagnose',
        prompt: isZH
          ? '实时观察当前原型页面的 DOM 状态、对比度与可访问性问题'
          : 'Observe this prototype screen live DOM telemetry, contrast, and accessibility issues',
        icon: 'summary',
      },
      {
        id: 'proto-autofix',
        label: isZH ? '自动修复问题' : 'Auto-Fix Issues',
        prompt: isZH
          ? '自动修复当前原型页面的可访问性、外链与布局问题并复验'
          : 'Auto-fix accessibility, CDN, token, and layout issues on this screen and re-verify',
        icon: 'blueprint',
      },
    ]
  }
  if (pathname.startsWith('/tasks') || pathname.startsWith('/canvas')) {
    return [
      {
        id: 'canvas-layout',
        label: isZH ? '诊断并整理画布' : 'Diagnose & Arrange Canvas',
        prompt: isZH
          ? '检查当前空间画布是否存在卡片重叠并给出自动整理方案'
          : 'Inspect this spatial canvas board for overlapping cards and arrange the layout',
        icon: 'blueprint',
      },
      {
        id: 'canvas-export',
        label: isZH ? '画布沉淀为项目' : 'Board to Project Doc',
        prompt: isZH
          ? '将当前画布内容汇总沉淀为一篇项目文档'
          : 'Synthesize this canvas board into a structured Build project document',
        icon: 'summary',
      },
    ]
  }
  const isBuildOrMonetize =
    pathname.startsWith('/build') || pathname === '/monetize' || pathname === '/share'
  if (isBuildOrMonetize) {
    return [
      {
        id: 'build-to-prototype',
        label: isZH ? '生成交互原型' : 'Generate Prototype',
        prompt: isZH
          ? '根据当前项目文档生成多屏可交互 HTML5 原型'
          : 'Generate an interactive multi-screen HTML5 prototype from this Build document',
        icon: 'blueprint',
      },
      {
        id: 'bilingual',
        label: t('agentBar.intentBilingual'),
        prompt: t('agentBar.intentBilingualPrompt'),
        icon: 'translate',
      },
      {
        id: 'listing',
        label: t('agentBar.intentListing'),
        prompt: t('agentBar.intentListingPrompt'),
        skillSlug: 'monetize-pack',
        icon: 'blueprint',
      },
      {
        id: 'deliverables',
        label: t('agentBar.intentDeliverables'),
        prompt: t('agentBar.intentDeliverablesPrompt'),
        skillSlug: 'monetize-pack',
        icon: 'checklist',
      },
      {
        id: 'key-points',
        label: t('agentBar.intentKeyPoints'),
        prompt: t('agentBar.intentKeyPointsPrompt'),
        skillSlug: 'distill-sparks',
        icon: 'summary',
      },
    ]
  }
  return [
    {
      id: 'suggest-tags',
      label: t('agentBar.intentSuggestTags'),
      prompt: t('agentBar.intentSuggestTagsPrompt'),
      skillSlug: 'auto-tagger',
      icon: 'tag',
    },
    {
      id: 'translate',
      label: t('agentBar.intentTranslate'),
      prompt: t('agentBar.intentTranslatePrompt'),
      icon: 'translate',
    },
    {
      id: 'summarize',
      label: t('agentBar.intentSummarize'),
      prompt: t('agentBar.intentSummarizePrompt'),
      skillSlug: 'distill-sparks',
      icon: 'summary',
    },
    {
      id: 'blueprint',
      label: t('agentBar.intentBlueprint'),
      prompt: t('agentBar.intentBlueprintPrompt'),
      skillSlug: 'realize-blueprint',
      icon: 'blueprint',
    },
  ]
}

export function renderIntentIcon(icon: ContextualIntentChip['icon']) {
  switch (icon) {
    case 'tag':
      return <Tag className="h-3 w-3 text-[var(--ink-3)]" />
    case 'translate':
      return <Languages className="h-3 w-3 text-[var(--ink-3)]" />
    case 'summary':
      return <FileText className="h-3 w-3 text-[var(--ink-3)]" />
    case 'checklist':
      return <CheckSquare className="h-3 w-3 text-[var(--ink-3)]" />
    default:
      return <Wand2 className="h-3 w-3 text-[var(--ink-3)]" />
  }
}

export function MiniAssetThumb({ src, alt }: { src?: string; alt: string }) {
  const [failed, setFailed] = useState(false)
  if (!src || failed) return null
  return (
    <img
      src={src}
      alt={alt}
      onError={() => setFailed(true)}
      className="h-4 w-4 shrink-0 rounded-[4px] border border-[var(--line)] object-cover"
    />
  )
}
