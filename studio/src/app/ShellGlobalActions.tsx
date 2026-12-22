import { PanelRightOpen, Plus, MessageSquareText } from 'lucide-react'
import { useLocation } from 'react-router-dom'
import { MagneticFace } from '../components/ui/MagneticFace'
import { ToastInboxPopover } from '../components/ui/ToastInboxPopover'
import { Tooltip } from '../components/ui/Tooltip'
import { UndoHistoryPopover } from '../components/ui/UndoHistoryPopover'
import { useI18n } from '../i18n'
import { useUIStore } from '../state/ui'
import { formatShortcutKeys, usePlatformInfo } from './platform'
import { useInspectorHost } from './InspectorSelection'
import { canOpenRightDetails } from './router'
import { ThemeSwitcher } from './ThemeSwitcher'

export interface ShellGlobalActionsProps {
  isMobile: boolean
}

export function ShellGlobalActions({ isMobile }: ShellGlobalActionsProps) {
  const { t } = useI18n()
  const platform = usePlatformInfo()
  const { pathname } = useLocation()
  const inspectorTab = useUIStore((s) => s.inspectorTab)
  const inspectorOpen = useUIStore((s) => s.inspectorOpen)
  const rightDrawerMode = useUIStore((s) => s.rightDrawerMode)
  const setInspectorTab = useUIStore((s) => s.setInspectorTab)
  const setRightDrawerMode = useUIStore((s) => s.setRightDrawerMode)
  const openCaptureModal = useUIStore((s) => s.openCaptureModal)
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const agentStreaming = useUIStore((s) => s.agentStreaming)

  const canOpenDetails = canOpenRightDetails(pathname, Boolean(useInspectorHost()?.selection))
  const isRightPinned = rightDrawerMode === 'pinned' && inspectorOpen

  return (
    <>
      <UndoHistoryPopover />
      <ToastInboxPopover />

      {!isMobile && <ThemeSwitcher />}

      {!daemonReadonly && (
        <Tooltip label={t('query.capture')} keys={formatShortcutKeys(['mod', 'N'], platform.platform)} side="bottom">
          <button
            type="button"
            data-testid="top-capture-btn"
            aria-label={t('query.capture')}
            onClick={() => openCaptureModal('local')}
            className={`weft-magnetic inline-flex rounded-full text-xs font-medium cursor-pointer ${isMobile ? 'h-11 w-11 weft-mobile-target' : 'h-7'}`}
          >
            <MagneticFace className={isMobile ? 'h-full' : 'h-full gap-1 px-2.5'}>
              <Plus className={isMobile ? 'h-4 w-4' : 'h-3.5 w-3.5'} />
              {!isMobile && <span>{t('query.capture')}</span>}
            </MagneticFace>
          </button>
        </Tooltip>
      )}

      <Tooltip label={t('inspector.ai')} keys={formatShortcutKeys(['mod', 'J'], platform.platform)} side="bottom">
        <button
          type="button"
          aria-label={t('inspector.ai')}
          onClick={() => {
            setInspectorTab('ai')
            setRightDrawerMode('pinned')
          }}
          className={`flex items-center justify-center text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer ${
            isMobile ? 'h-11 w-11 rounded-full weft-mobile-target' : 'h-7 w-7 rounded-[var(--radius-control-sm,8px)]'
          }`}
        >
          <MessageSquareText className={isMobile ? 'h-4 w-4' : 'h-3.5 w-3.5'} />
        </button>
      </Tooltip>

      {!isMobile && !isRightPinned && (
        <Tooltip label={t('drawer.pin')} keys={formatShortcutKeys(['mod', '.'], platform.platform)} side="bottom">
          <button
            type="button"
            data-testid="top-expand-right-btn"
            aria-label={t('drawer.pin')}
            onClick={() => {
              if (!canOpenDetails && inspectorTab === 'details') {
                setInspectorTab('ai')
              }
              setRightDrawerMode('pinned')
            }}
            className="relative flex h-7 w-7 items-center justify-center rounded-[var(--radius-control-sm,8px)] text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
          >
            <PanelRightOpen className="h-3.5 w-3.5" />
            {agentStreaming && (
              <span
                data-testid="top-right-streaming-dot"
                className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-[var(--ok)] animate-pulse"
              />
            )}
          </button>
        </Tooltip>
      )}
    </>
  )
}
