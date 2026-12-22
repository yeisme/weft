import { useEffect, useMemo, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  ArrowUp,
  AtSign,
  FileText,
  Globe,
  Layers,
  LayoutGrid,
  Loader2,
  Music,
  Paperclip,
  Slash,
  X,
} from 'lucide-react'
import type { AcpAgentDTO } from '../../api/endpoints/acp'
import {
  agentRunQueryKeys,
  getAgentSessionStatus,
  mapSessionStatusToHydrateInput,
  type AgentStreamEventDTO,
} from '../../api/endpoints/agents'
import type { AudioTrackDTO } from '../../api/endpoints/audio'
import { subscribeAgentSSE } from '../../api/sse'
import {
  AcpNodeIcon,
  EdgeDockIcon,
  HeadlessTermIcon,
  WeftMarkIcon,
} from '../../components/icons/WeftIcons'
import { MagneticFace } from '../../components/ui/MagneticFace'
import { useI18n, type StudioLocale } from '../../i18n'
import { useAgentT } from '../../i18n/m18AgentCopy'
import {
  applyAgentSSEToRunStore,
  isAgentRunRunning,
  normalizeAgentRunPhase,
  useAgentRunStore,
} from '../../state/agentRunStore'
import { useUIStore } from '../../state/ui'
import {
  buildContextualIntents,
  MiniAssetThumb,
  renderIntentIcon,
  type ContextualIntentChip,
} from './FloatingAgentIslandParts'
import type { ComposerDropKind } from './useComposerDropZone'

export interface FloatingContextChipProps {
  selectedAssetTitle?: string
  selectedAssetThumbUrl?: string
  routeProjectId: string | null
  projectAlreadyAttached?: boolean
  currentTrack: AudioTrackDTO | null
  dismissed: boolean
  onDismiss: () => void
}

export interface ResolvedFloatingContext {
  label: string
  prefix: ReactNode
}

export function useFloatingContextSpec({
  selectedAssetTitle,
  selectedAssetThumbUrl,
  routeProjectId,
  projectAlreadyAttached = false,
  currentTrack,
  dismissed,
}: Omit<FloatingContextChipProps, 'onDismiss'>): ResolvedFloatingContext | null {
  const agentT = useAgentT()
  const activeBuildDocument = useUIStore((s) => s.activeBuildDocument)
  const activePrototypeContext = useUIStore((s) => s.activePrototypeContext)
  const activeCanvasBoardId = useUIStore((s) => s.activeCanvasBoardId)

  if (dismissed) return null

  if (selectedAssetTitle) {
    return {
      label: selectedAssetTitle,
      prefix: <MiniAssetThumb src={selectedAssetThumbUrl} alt={selectedAssetTitle} />,
    }
  }
  if (activePrototypeContext) {
    return {
      label: `${activePrototypeContext.prototypeTitle} · ${activePrototypeContext.screenTitle}`,
      prefix: <Layers className="h-3 w-3 shrink-0 text-[var(--signal)]" />,
    }
  }
  if (activeCanvasBoardId) {
    return {
      label: `Canvas · ${activeCanvasBoardId}`,
      prefix: <LayoutGrid className="h-3 w-3 shrink-0 text-[var(--signal)]" />,
    }
  }
  if (routeProjectId && !projectAlreadyAttached) {
    const docTitle =
      activeBuildDocument?.projectId === routeProjectId && activeBuildDocument.title.trim()
        ? activeBuildDocument.title.trim()
        : routeProjectId
    return {
      label: agentT('contextProject', { title: docTitle }),
      prefix: <FileText className="h-3 w-3 shrink-0 text-[var(--signal)]" />,
    }
  }
  if (currentTrack) {
    const trackTitle = currentTrack.title || currentTrack.asset_id
    return {
      label: agentT('contextTrack', { title: trackTitle }),
      prefix: <Music className="h-3 w-3 shrink-0 text-[var(--signal)]" />,
    }
  }
  return null
}

export function FloatingContextChip({ onDismiss, ...specProps }: FloatingContextChipProps) {
  const agentT = useAgentT()
  const spec = useFloatingContextSpec(specProps)
  if (!spec) return null

  return (
    <span
      data-testid="floating-context-pill"
      className="inline-flex max-w-[220px] shrink-0 items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--bg-surface)] py-0.5 pl-2 pr-1 text-[10.5px] font-medium text-[var(--ink)] shadow-xs transition-colors hover:border-[var(--line-strong)]"
    >
      {spec.prefix}
      <span className="truncate">{spec.label}</span>
      <button
        type="button"
        aria-label={agentT('removeContext', { label: spec.label })}
        onMouseDown={(e) => e.preventDefault()}
        onClick={onDismiss}
        className="shrink-0 cursor-pointer rounded-full p-0.5 text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]"
      >
        <X className="h-2.5 w-2.5" />
      </button>
    </span>
  )
}

interface FloatingQuickIntentsProps {
  pathname: string
  visible: boolean
  disabled: boolean
  className?: string
  onPrefill: (intent: ContextualIntentChip) => void
}

export function FloatingQuickIntents({
  pathname,
  visible,
  disabled,
  className = 'mb-1.5',
  onPrefill,
}: FloatingQuickIntentsProps) {
  const { t } = useI18n()
  const intents = useMemo(() => buildContextualIntents(pathname, t).slice(0, 2), [pathname, t])

  if (!visible || intents.length === 0) return null

  return (
    <div
      data-testid="floating-quick-intents"
      className={`pointer-events-auto flex flex-wrap items-center justify-center gap-1.5 ${className}`}
    >
      {intents.map((intent) => (
        <button
          key={intent.id}
          type="button"
          data-testid={`floating-intent-${intent.id}`}
          disabled={disabled}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onPrefill(intent)}
          className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 text-[11px] font-medium text-[var(--ink-2)] shadow-[var(--shadow-popover)] transition-colors hover:border-[var(--line-strong)] hover:text-[var(--ink)] disabled:pointer-events-none disabled:opacity-40"
        >
          {renderIntentIcon(intent.icon)}
          <span>{intent.label}</span>
        </button>
      ))}
    </div>
  )
}

export function renderFloatingAgentIcon(agent?: AcpAgentDTO): ReactNode {
  if (agent?.kind === 'acp_remote') return <Globe className="h-3.5 w-3.5" />
  if (agent?.kind === 'acp_stdio') return <AcpNodeIcon size={14} />
  if (agent?.kind === 'headless_cli') return <HeadlessTermIcon size={14} />
  return <WeftMarkIcon size={14} />
}

export function FloatingDropOverlay({
  dropKind,
  locale,
}: {
  dropKind: ComposerDropKind
  locale: StudioLocale
}) {
  return (
    <div
      data-testid="floating-drop-overlay"
      data-drop-kind={dropKind ?? 'mention'}
      className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center gap-1.5 rounded-[inherit] border-2 border-[var(--signal)] bg-[var(--bg-surface)]/95 px-3 text-xs font-medium text-[var(--signal)] shadow-[var(--shadow-float)] backdrop-blur-xs"
    >
      {dropKind === 'file' ? (
        <Paperclip className="h-3.5 w-3.5 shrink-0" />
      ) : (
        <AtSign className="h-3.5 w-3.5 shrink-0" />
      )}
      <span>
        {dropKind === 'file'
          ? locale === 'zh-CN'
            ? '松开上传并引用'
            : 'Drop to upload & reference'
          : locale === 'zh-CN'
            ? '松开以引用'
            : 'Drop to reference'}
      </span>
    </div>
  )
}

export function FloatingActionButtons({
  disabled,
  canSend,
  submitting,
  onTriggerAt,
  onTriggerSlash,
  onOpenDrawer,
  onSend,
}: {
  disabled: boolean
  canSend: boolean
  submitting: boolean
  onTriggerAt: () => void
  onTriggerSlash: () => void
  onOpenDrawer: () => void
  onSend: () => void
}) {
  const { t } = useI18n()
  return (
    <>
      <button
        type="button"
        data-agent-trigger-btn="true"
        data-testid="floating-trigger-at"
        aria-label={t('agentBar.mentionTitle')} title={t('agentBar.mentionTitle')}
        disabled={disabled}
        onClick={onTriggerAt}
        className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] disabled:opacity-35"
      >
        <AtSign className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        data-agent-trigger-btn="true"
        data-testid="floating-trigger-slash"
        aria-label={t('agentBar.slashTitle')} title={t('agentBar.slashTitle')}
        disabled={disabled}
        onClick={onTriggerSlash}
        className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] disabled:opacity-35"
      >
        <Slash className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        title={t('agentBar.openDrawer')}
        aria-label={t('agentBar.openDrawer')}
        onClick={onOpenDrawer}
        className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]"
      >
        <EdgeDockIcon size={13} />
      </button>
      <button
        type="button"
        data-testid="floating-agent-send"
        disabled={!canSend}
        aria-label={t('agentBar.send')}
        onClick={onSend}
        className="at-ink at-press weft-magnetic flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full disabled:pointer-events-none disabled:opacity-35"
      >
        <MagneticFace className="h-full">
          {submitting ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <ArrowUp className="h-3.5 w-3.5" />
          )}
        </MagneticFace>
      </button>
    </>
  )
}

export function useFloatingAgentSSESync(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return
    return subscribeAgentSSE((evt) => {
      if (evt.type === 'agent.chunk') {
        applyAgentSSEToRunStore(evt.payload as AgentStreamEventDTO, false)
      } else if (evt.type === 'agent.status') {
        applyAgentSSEToRunStore(evt.payload as unknown as AgentStreamEventDTO, true)
      }
    })
  }, [enabled])
}

export function useHydrateActiveRun(sessionId: string | null, enabled: boolean) {
  const hydrateRun = useAgentRunStore((s) => s.hydrateRun)
  const query = useQuery({
    queryKey: sessionId ? agentRunQueryKeys.status(sessionId) : ['agentSessionStatus', 'none'],
    queryFn: ({ signal }) => getAgentSessionStatus(sessionId!, signal),
    enabled: Boolean(sessionId) && enabled,
    staleTime: 2_000,
    refetchOnMount: 'always',
    retry: false,
  })
  useEffect(() => {
    const res = query.data
    if (!res || typeof res.session_id !== 'string' || !res.session_id) return
    const incoming = normalizeAgentRunPhase(res.phase)
    if (!res.active && incoming === 'idle' && !(res.steps?.length || res.artifacts?.length)) return
    const existing = useAgentRunStore.getState().runsBySession[res.session_id]
    if (
      existing &&
      res.run_id &&
      existing.runId === res.run_id &&
      !isAgentRunRunning(existing.phase) &&
      existing.phase !== 'idle' &&
      isAgentRunRunning(incoming)
    ) {
      return
    }
    hydrateRun(mapSessionStatusToHydrateInput(res))
  }, [hydrateRun, query.data])
}

export function FloatingAgentQueryError({ onRetry }: { onRetry: () => void }) {
  const { t } = useI18n()
  return (
    <span
      data-testid="floating-agent-query-error"
      role="status"
      className="flex shrink-0 items-center gap-1 text-[10px] text-[var(--danger)]"
    >
      {t('ai.dataUnavailable')}
      <button
        type="button"
        data-testid="floating-agent-query-retry"
        className="cursor-pointer font-medium underline underline-offset-2"
        onClick={onRetry}
      >
        {t('ai.retryData')}
      </button>
    </span>
  )
}
