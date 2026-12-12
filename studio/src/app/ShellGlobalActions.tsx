import { PanelRightOpen, Plus, Sparkles } from 'lucide-react'
import { useLocation } from 'react-router-dom'
import { ToastInboxPopover } from '../components/ui/ToastInboxPopover'
import { Tooltip } from '../components/ui/Tooltip'
import { UndoHistoryPopover } from '../components/ui/UndoHistoryPopover'
import { useI18n } from '../i18n'
import { useUIStore } from '../state/ui'
import { hasRightDetailsPanel } from './router'
import { ThemeSwitcher } from './ThemeSwitcher'

export interface ShellGlobalActionsProps {
  isMobile: boolean
}

export function ShellGlobalActions({ isMobile }: ShellGlobalActionsProps) {
  const { t } = useI18n()
  const { pathname } = useLocation()
  const inspectorTab = useUIStore((s) => s.inspectorTab)
  const inspectorOpen = useUIStore((s) => s.inspectorOpen)
  const rightDrawerMode = useUIStore((s) => s.rightDrawerMode)
  const setInspectorTab = useUIStore((s) => s.setInspectorTab)
  const setRightDrawerMode = useUIStore((s) => s.setRightDrawerMode)
  const openCaptureModal = useUIStore((s) => s.openCaptureModal)
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)

  const detailsIsPanel = hasRightDetailsPanel(pathname)
  const isRightPinned =
    rightDrawerMode === 'pinned' && inspectorOpen && (detailsIsPanel || inspectorTab === 'ai')

  return (
    <>
      <UndoHistoryPopover />
      <ToastInboxPopover />

      {!isMobile && <ThemeSwitcher />}

      {!daemonReadonly && (
        <Tooltip label={t('query.capture')} keys={['⌘', 'N']} side="bottom">
          <button
            type="button"
            data-testid="top-capture-btn"
            aria-label={t('query.capture')}
            onClick={() => openCaptureModal('local')}
            className={`inline-flex items-center justify-center gap-1 rounded-full bg-[var(--accent)] text-xs font-medium text-[var(--accent-fg)] shadow-xs transition-all duration-[var(--dur-micro)] hover:opacity-92 active:scale-[0.98] cursor-pointer ${
              isMobile ? 'h-11 w-11 px-0' : 'h-7 px-2.5'
            }`}
          >
            <Plus className={isMobile ? 'h-4 w-4' : 'h-3.5 w-3.5'} />
            {!isMobile && <span>{t('query.capture')}</span>}
          </button>
        </Tooltip>
      )}

      <Tooltip label={t('inspector.ai')} keys={['⌘', 'J']} side="bottom">
        <button
          type="button"
          aria-label={t('inspector.ai')}
          onClick={() => {
            setInspectorTab('ai')
            setRightDrawerMode('pinned')
          }}
          className={`flex items-center justify-center text-[var(--ink-2)] transition-colors duration-[var(--dur-micro)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer ${
            isMobile ? 'h-11 w-11 rounded-full' : 'h-7 w-7 rounded-[var(--radius-control-sm,8px)]'
          }`}
        >
          <Sparkles className={isMobile ? 'h-4 w-4' : 'h-3.5 w-3.5'} />
        </button>
      </Tooltip>

      {!isMobile && !isRightPinned && (
        <Tooltip label={t('drawer.pin')} keys={['⌘', '.']} side="bottom">
          <button
            type="button"
            data-testid="top-expand-right-btn"
            aria-label={t('drawer.pin')}
            onClick={() => {
              if (!detailsIsPanel && inspectorTab === 'details') {
                setInspectorTab('ai')
              }
              setRightDrawerMode('pinned')
            }}
            className="flex h-7 w-7 items-center justify-center rounded-[var(--radius-control-sm,8px)] text-[var(--ink-2)] transition-colors duration-[var(--dur-micro)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
          >
            <PanelRightOpen className="h-3.5 w-3.5" />
          </button>
        </Tooltip>
      )}
    </>
  )
}
