import { useState, type ReactNode } from 'react'
import { useQuery, type QueryClient } from '@tanstack/react-query'
import { CheckSquare, FileText, Languages, Sparkles, Tag, Wand2 } from 'lucide-react'
import {
  createAgentSession,
  cancelAgentSession,
  acpQueryKeys,
  promptAgentSession,
  type AcpAgentDTO,
  type WorkspaceContextDTO,
} from '../../api/endpoints/acp'
import { getAsset, resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { AssetDTO, ListAssetsResponse } from '../../api/types.gen'
import { translate, useI18n, type StudioLocale, type TranslatorFn } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { acceptPrompt, readStream, recordAgentEvent } from './agentStream'

export async function stopAgentTurn(qc: QueryClient, sid: string) {
  try {
    const before = readStream(qc, sid)
    const result = await cancelAgentSession(sid)
    const current = readStream(qc, sid)
    const status = current.turns.at(-1)?.status
    if (result.cancelled !== false && current.turns.length === before.turns.length && (!status || status === 'running')) {
      recordAgentEvent(qc, { session_id: sid, status: result.status ?? 'cancelled', queued_count: 0 })
    }
    void qc.invalidateQueries({ queryKey: acpQueryKeys.session(sid) })
  } catch {
    useUIStore.getState().pushToast({ tone: 'error', title: translate('common.actionFailed') })
  }
}

export function useSelectedAssetPreview(
  selectedAssetId: string | null,
  qc: QueryClient,
): { title?: string; thumbUrl?: string } {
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
  return { title, thumbUrl }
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
  const selectedIds = opts?.assetIds?.length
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

export async function sendAgentPrompt(params: {
  qc: QueryClient
  queue: boolean
  prompt: string
  skillSlug: string | null
  assetIds: string[]
  projectId?: string | null
  workspaceContext?: WorkspaceContextDTO
  activeQuery?: string
  activeSessionId: string | null
  currentAgent?: AcpAgentDTO
  locale: StudioLocale
}): Promise<string> {
  const effectivePrompt = params.prompt || `/${params.skillSlug}`
  const wctx =
    params.workspaceContext ??
    collectLiveWorkspaceContext({
      projectId: params.projectId,
      assetIds: params.assetIds,
    })
  const projectId = params.projectId || wctx?.project_id || undefined
  const context = {
    asset_ids: params.assetIds.length ? params.assetIds : undefined,
    project_id: projectId,
    query: params.activeQuery || undefined,
    locale: params.locale,
    workspace_context: wctx,
  }

  let sessionId = params.activeSessionId
  if (!sessionId) {
    const created = await createAgentSession({
      agent_id: params.currentAgent?.id,
      agent_slug: params.currentAgent?.slug,
      title: effectivePrompt.slice(0, 60),
      ...context,
    })
    sessionId = created.id
    const ui = useUIStore.getState()
    if (!ui.activeSessionId) ui.setActiveSessionId(sessionId)
  }

  const before = readStream(params.qc, sessionId)
  const res = await promptAgentSession(sessionId, {
    prompt: effectivePrompt,
    ...context,
    async: true,
    queue: params.queue || undefined,
    skill_slug: params.skillSlug || undefined,
  })
  acceptPrompt(params.qc, sessionId, res, before)
  return sessionId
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
  const isBuildOrMonetize = pathname.startsWith('/build') || pathname === '/monetize' || pathname === '/share'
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

interface FloatingCollapsedIslandProps {
  agentIcon: ReactNode
  agentStreaming: boolean
  disabled: boolean
  selectedAssetTitle?: string
  selectedAssetThumbUrl?: string
  onExpand: () => void
  onQuickCurate: () => void
  onQuickTranslate: () => void
}

export function FloatingCollapsedIsland({
  agentIcon,
  agentStreaming,
  disabled,
  selectedAssetTitle,
  selectedAssetThumbUrl,
  onExpand,
  onQuickCurate,
  onQuickTranslate,
}: FloatingCollapsedIslandProps) {
  const { t } = useI18n()
  return (
    <div
      data-testid="floating-agent-island"
      className="weft-glass-float flex h-10 max-w-full items-center gap-1.5 rounded-full pl-3 pr-1.5 text-xs transition-all duration-200 hover:border-[var(--line-strong)]"
    >
      <button
        type="button"
        data-testid="floating-agent-pill"
        onClick={onExpand}
        className="flex min-w-0 items-center gap-2 py-1 text-left text-[var(--ink-2)] transition-colors hover:text-[var(--ink)] cursor-pointer"
      >
        <span className="flex shrink-0 items-center text-[var(--ink)]">{agentIcon}</span>
        {selectedAssetTitle && (
          <span
            data-testid="floating-collapsed-asset"
            className="inline-flex max-w-[140px] shrink-0 items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--bg-surface)]/90 px-1.5 py-0.5 text-[10px] font-medium text-[var(--ink)]"
          >
            <MiniAssetThumb src={selectedAssetThumbUrl} alt={selectedAssetTitle} />
            <span className="truncate">{selectedAssetTitle}</span>
          </span>
        )}
        <span className="truncate">{t('agentBar.pillPlaceholder')}</span>
        {agentStreaming && (
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--ok)] animate-pulse" />
        )}
        <kbd className="hidden rounded-[5px] border border-[var(--line)] bg-[var(--bg-surface)]/80 px-1.5 py-0.5 font-mono text-[10px] leading-none text-[var(--ink-3)] sm:inline-block">
          ⌘J
        </kbd>
      </button>

      <div className="h-4 w-px shrink-0 bg-[var(--line)]" />

      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          data-testid="floating-quick-curate"
          disabled={disabled}
          onClick={onQuickCurate}
          className="inline-flex h-7 items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--bg-surface)]/90 px-2.5 text-[11px] font-medium text-[var(--ink-2)] transition-all hover:border-[var(--line-strong)] hover:bg-[var(--bg-surface)] hover:text-[var(--ink)] active:scale-[0.97] disabled:pointer-events-none disabled:opacity-40 cursor-pointer"
        >
          <Sparkles className="h-3 w-3 text-[var(--ink-3)]" />
          <span>{t('agentBar.quickCurate')}</span>
        </button>
        <button
          type="button"
          data-testid="floating-quick-translate"
          disabled={disabled}
          onClick={onQuickTranslate}
          className="inline-flex h-7 items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--bg-surface)]/90 px-2.5 text-[11px] font-medium text-[var(--ink-2)] transition-all hover:border-[var(--line-strong)] hover:bg-[var(--bg-surface)] hover:text-[var(--ink)] active:scale-[0.97] disabled:pointer-events-none disabled:opacity-40 cursor-pointer"
        >
          <Languages className="h-3 w-3 text-[var(--ink-3)]" />
          <span>{t('agentBar.quickTranslate')}</span>
        </button>
      </div>
    </div>
  )
}
