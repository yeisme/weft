import { PanelRightOpen } from 'lucide-react'
import { useLocation } from 'react-router-dom'
import { NewButton } from '../components/page/NewButton'
import { SlotHost } from '../components/page/Slots'
import { Tooltip } from '../components/ui/Tooltip'
import { UndoHistoryPopover } from '../components/ui/UndoHistoryPopover'
import { useI18n } from '../i18n'
import { useUIStore } from '../state/ui'
import { formatShortcutKeys, usePlatformInfo } from './platform'
import { useInspectorHost } from './InspectorSelection'
import { NotificationBell } from './NotificationBell'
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
  const showCapture = pathname !== '/insights' && pathname !== '/settings' && !pathname.startsWith('/settings/')

  const openPanel = () => {
    if (canOpenDetails) setRightDrawerMode('pinned')
    else dockAgent(true)
  }

  return (
    <>
      <UndoHistoryPopover />
      <NotificationBell />

      {/* On a phone both of these are in the bar at the bottom. */}
      {!isMobile && !daemonReadonly && (
        <>
          <SlotHost name="main" />
          {showCapture && (
            <div className="weft-slot-rest">
              <NewButton label={t('query.capture')} keys={['mod', 'N']} testId="top-capture-btn" onClick={() => openCaptureModal('local')} />
            </div>
          )}
        </>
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
