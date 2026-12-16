import { useMemo } from 'react'
import { FileText, LayoutGrid, Layers, Music, X } from 'lucide-react'
import type { AudioTrackDTO } from '../../api/endpoints/audio'
import { useI18n } from '../../i18n'
import { useAgentT } from '../../i18n/m18AgentCopy'
import { useUIStore } from '../../state/ui'
import {
  buildContextualIntents,
  MiniAssetThumb,
  renderIntentIcon,
  type ContextualIntentChip,
} from './FloatingAgentIslandParts'

interface FloatingContextChipProps {
  selectedAssetTitle?: string
  selectedAssetThumbUrl?: string
  routeProjectId: string | null
  currentTrack: AudioTrackDTO | null
  dismissed: boolean
  onDismiss: () => void
}

export function FloatingContextChip({
  selectedAssetTitle,
  selectedAssetThumbUrl,
  routeProjectId,
  currentTrack,
  dismissed,
  onDismiss,
}: FloatingContextChipProps) {
  const agentT = useAgentT()
  const activeBuildDocument = useUIStore((s) => s.activeBuildDocument)
  const activePrototypeContext = useUIStore((s) => s.activePrototypeContext)
  const activeCanvasBoardId = useUIStore((s) => s.activeCanvasBoardId)
  if (dismissed) return null

  let label: string | null = null
  let prefix: React.ReactNode = null

  if (selectedAssetTitle) {
    label = selectedAssetTitle
    prefix = <MiniAssetThumb src={selectedAssetThumbUrl} alt={selectedAssetTitle} />
  } else if (activePrototypeContext) {
    label = `${activePrototypeContext.prototypeTitle} · ${activePrototypeContext.screenTitle}`
    prefix = <Layers className="h-3 w-3 shrink-0 text-[var(--signal)]" />
  } else if (activeCanvasBoardId) {
    label = `Canvas · ${activeCanvasBoardId}`
    prefix = <LayoutGrid className="h-3 w-3 shrink-0 text-[var(--signal)]" />
  } else if (routeProjectId) {
    const docTitle =
      activeBuildDocument?.projectId === routeProjectId && activeBuildDocument.title.trim()
        ? activeBuildDocument.title.trim()
        : routeProjectId
    label = agentT('contextProject', { title: docTitle })
    prefix = <FileText className="h-3 w-3 shrink-0 text-[var(--signal)]" />
  } else if (currentTrack) {
    const trackTitle = currentTrack.title || currentTrack.asset_id
    label = agentT('contextTrack', { title: trackTitle })
    prefix = <Music className="h-3 w-3 shrink-0 text-[var(--signal)]" />
  }

  if (!label) return null

  return (
    <span
      data-testid="floating-context-pill"
      className="inline-flex max-w-[160px] shrink-0 items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[10px] font-medium text-[var(--ink)]"
    >
      {prefix}
      <span className="truncate">{label}</span>
      <button
        type="button"
        aria-label={agentT('removeContext', { label })}
        onClick={onDismiss}
        className="text-[var(--ink-3)] hover:text-[var(--ink)] cursor-pointer"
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
  onPrefill: (intent: ContextualIntentChip) => void
}

export function FloatingQuickIntents({
  pathname,
  visible,
  disabled,
  onPrefill,
}: FloatingQuickIntentsProps) {
  const { t } = useI18n()
  const intents = useMemo(() => buildContextualIntents(pathname, t).slice(0, 2), [pathname, t])

  if (!visible || intents.length === 0) return null

  return (
    <div
      data-testid="floating-quick-intents"
      className="pointer-events-auto mb-1.5 flex flex-wrap items-center justify-center gap-1.5"
    >
      {intents.map((intent) => (
        <button
          key={intent.id}
          type="button"
          data-testid={`floating-intent-${intent.id}`}
          disabled={disabled}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onPrefill(intent)}
          className="inline-flex h-6 items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 text-[11px] font-medium text-[var(--ink-2)] shadow-[var(--shadow-popover)] transition-colors hover:border-[var(--line-strong)] hover:text-[var(--ink)] disabled:pointer-events-none disabled:opacity-40 cursor-pointer"
        >
          {renderIntentIcon(intent.icon)}
          <span>{intent.label}</span>
        </button>
      ))}
    </div>
  )
}
