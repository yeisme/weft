import { PanelRightOpen, Plus } from 'lucide-react'
import { useLocation } from 'react-router-dom'
import { ToastInboxPopover } from '../components/ui/ToastInboxPopover'
import { Tooltip } from '../components/ui/Tooltip'
import { UndoHistoryPopover } from '../components/ui/UndoHistoryPopover'
import { useI18n } from '../i18n'
import { useUIStore } from '../state/ui'
import { formatShortcutKeys, usePlatformInfo } from './platform'
import { useInspectorHost } from './InspectorSelection'
import { canOpenRightDetails } from './router'

export interface ShellGlobalActionsProps {
  isMobile: boolean
}

export function ShellGlobalActions({ isMobile }: ShellGlobalActionsProps) {
  const { t } = useI18n()
  const platform = usePlatformInfo()
  const { pathname } = useLocation()
  const inspectorOpen = useUIStore((s) => s.inspectorOpen)
  const rightDrawerMode = useUIStore((s) => s.rightDrawerMode)
  const dockAgent = useUIStore((s) => s.dockAgent)
  const setRightDrawerMode = useUIStore((s) => s.setRightDrawerMode)
  const openCaptureModal = useUIStore((s) => s.openCaptureModal)
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)

  const canOpenDetails = canOpenRightDetails(pathname, Boolean(useInspectorHost()?.selection))
  const isRightPinned = rightDrawerMode === 'pinned' && inspectorOpen

  const openPanel = () => {
    if (canOpenDetails) setRightDrawerMode('pinned')
    else dockAgent(true)
  }

  return (
    <>
      <UndoHistoryPopover />
      <ToastInboxPopover />

      {/* On a phone both of these are in the bar at the bottom. */}
      {!isMobile && !daemonReadonly && (
        <Tooltip label={t('query.capture')} keys={formatShortcutKeys(['mod', 'N'], platform.platform)} side="bottom">
          <button type="button" data-testid="top-capture-btn" aria-label={t('query.capture')} onClick={() => openCaptureModal('local')}
            className="at-ink mx-1 inline-flex h-8 cursor-pointer items-center gap-1 rounded-full pr-3.5 pl-2.5 text-[13px] font-medium">
            <Plus className="h-4 w-4" strokeWidth={2} />
            <span>{t('query.capture')}</span>
          </button>
        </Tooltip>
      )}

      {!isMobile && !isRightPinned && (
        <Tooltip label={t('drawer.pin')} keys={formatShortcutKeys(['mod', '.'], platform.platform)} side="bottom">
          <button type="button" data-testid="top-expand-right-btn" aria-label={t('drawer.pin')} onClick={openPanel} className="weft-icon-btn">
            <PanelRightOpen size={16} strokeWidth={1.75} />
          </button>
        </Tooltip>
      )}
    </>
  )
}
