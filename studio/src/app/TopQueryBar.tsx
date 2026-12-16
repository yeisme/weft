import { useMemo } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import { PanelLeftOpen } from 'lucide-react'
import { Tooltip } from '../components/ui/Tooltip'
import { TopBarSlotHost } from '../components/ui/TopBarSlot'
import { useI18n } from '../i18n'
import { useMusicMobileT } from '../i18n/m17MusicMobileCopy'
import { useShellT } from '../i18n/m18ShellCopy'
import { useProtoPlaybookT } from '../i18n/protoPlaybookCopy'
import { useUIStore } from '../state/ui'
import { MobileMenuButton } from './MobileShellChrome'
import { parseLibraryUrlParams } from './router'
import { ShellGlobalActions } from './ShellGlobalActions'
import { TopLibraryControls } from './TopLibraryControls'
import { TopSearchCapsule } from './TopSearchCapsule'
import { useIsMobile } from './useIsMobile'

interface TopQueryBarProps {
  searchInputRef: React.RefObject<HTMLInputElement | null>
}

export function TopQueryBar({ searchInputRef }: TopQueryBarProps) {
  const { t } = useI18n()
  const mt = useMusicMobileT()
  const st = useShellT()
  const pt = useProtoPlaybookT()
  const isMobile = useIsMobile()
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const urlParams = useMemo(() => parseLibraryUrlParams(searchParams), [searchParams])
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const sidebarCollapsed = useUIStore((s) => s.sidebarCollapsed)
  const setSidebarCollapsed = useUIStore((s) => s.setSidebarCollapsed)

  const isLibrary = location.pathname === '/' || location.pathname === '/library'
  const isBuild = location.pathname === '/build' || location.pathname.startsWith('/build/')
  const isSearch = location.pathname === '/search'

  const routeTitle = useMemo(() => {
    if (location.pathname === '/search') return t('nav.search')
    if (location.pathname === '/tags') return t('nav.tags')
    if (location.pathname === '/tasks') return t('nav.tasks')
    if (location.pathname === '/topics') return t('nav.topics')
    if (location.pathname.startsWith('/build')) return t('nav.build')
    if (location.pathname === '/monetize' || location.pathname === '/share') return t('nav.monetize')
    if (location.pathname === '/insights') return t('nav.insights')
    if (location.pathname === '/sync') return t('sync.title')
    if (location.pathname === '/ai') return t('nav.aiMcp')
    if (location.pathname === '/prototypes' || location.pathname.startsWith('/prototypes/')) return pt('proto.title')
    if (location.pathname === '/playbook' || location.pathname.startsWith('/playbook/')) return pt('pb.title')
    if (urlParams.q === 'stage:spark') return t('nav.sparks')
    if (urlParams.sort === 'recent') return t('nav.recent')
    return t('nav.all')
  }, [location.pathname, pt, t, urlParams.q, urlParams.sort])

  const title = location.pathname === '/music' ? mt('music') : routeTitle

  return (
    <header
      data-testid="top-query-bar"
      className={`relative z-20 flex shrink-0 items-center border-b border-[var(--line)] bg-[var(--bg-glass)] backdrop-blur-md ${
        isMobile ? 'h-[56px] gap-1.5 px-2' : 'h-[48px] gap-2 px-3'
      }`}
    >
      {isMobile && <MobileMenuButton />}
      {!isMobile && sidebarCollapsed && (
        <Tooltip label={t('drawer.leftPin')} keys={['⌘', 'B']} side="bottom">
          <button
            type="button"
            data-testid="top-expand-left-btn"
            aria-label={t('drawer.leftPin')}
            onClick={() => setSidebarCollapsed(false)}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-control-sm,8px)] text-[var(--ink-2)] transition-colors duration-[var(--dur-micro)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
          >
            <PanelLeftOpen className="h-3.5 w-3.5" />
          </button>
        </Tooltip>
      )}
      <div
        className={`${isMobile ? 'hidden' : 'flex'} min-w-0 ${
          isBuild ? 'flex-1 gap-1' : 'shrink gap-2 overflow-hidden'
        } items-center`}
      >
        <span
          className={`whitespace-nowrap text-[13px] font-semibold tracking-tight text-[var(--ink)] ${
            isBuild ? 'hidden 2xl:inline' : ''
          }`}
        >
          {title}
        </span>
        {daemonReadonly && (
          <span
            data-testid="top-readonly-pill"
            className="rounded-full bg-[var(--bg-well)] px-2 py-0.5 text-[10px] font-medium text-[var(--ink-2)]"
          >
            {st('readOnlyPill')}
          </span>
        )}
        {!isMobile && <TopBarSlotHost />}
      </div>

      {isSearch ? (
        <div className="min-w-0 flex-1" aria-hidden="true" />
      ) : (
        <TopSearchCapsule searchInputRef={searchInputRef} isMobile={isMobile} compact={isBuild} />
      )}

      <div className="flex shrink-0 items-center gap-1">
        {isLibrary && !isMobile && (
          <>
            <TopLibraryControls />
            <span className="mx-0.5 h-4 w-px bg-[var(--line)]" aria-hidden="true" />
          </>
        )}
        <ShellGlobalActions isMobile={isMobile} />
      </div>
    </header>
  )
}
