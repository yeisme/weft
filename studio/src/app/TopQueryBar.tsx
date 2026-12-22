import { useLayoutEffect, useMemo, useRef } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import { PanelLeftOpen } from 'lucide-react'
import { Tooltip } from '../components/ui/Tooltip'
import { TopBarSlotHost } from '../components/ui/TopBarSlot'
import '../components/ui/progressiveBlur.css'
import { useI18n } from '../i18n'
import { useMusicMobileT } from '../i18n/m17MusicMobileCopy'
import { useShellT } from '../i18n/m18ShellCopy'
import { useProtoPlaybookT } from '../i18n/protoPlaybookCopy'
import { useUIStore } from '../state/ui'
import { consumeSidebarMeltOrigin, recordSidebarMeltOrigin } from './LeftDrawerHost'
import { MobileMenuButton } from './MobileShellChrome'
import { formatShortcutKeys, usePlatformInfo } from './platform'
import { parseLibraryUrlParams } from './router'
import { ShellGlobalActions } from './ShellGlobalActions'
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
  const platform = usePlatformInfo()
  const isMobile = useIsMobile()
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const urlParams = useMemo(() => parseLibraryUrlParams(searchParams), [searchParams])
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const sidebarCollapsed = useUIStore((s) => s.sidebarCollapsed)
  const leftDrawerWidth = useUIStore((s) => s.leftDrawerWidth)
  const setSidebarCollapsed = useUIStore((s) => s.setSidebarCollapsed)
  const rightDrawerMode = useUIStore((s) => s.rightDrawerMode)
  const inspectorOpen = useUIStore((s) => s.inspectorOpen)

  const expandBtnRef = useRef<HTMLButtonElement>(null)

  const isRightPinned = rightDrawerMode === 'pinned' && inspectorOpen
  const leftShortcutKeys = useMemo(() => formatShortcutKeys(['mod', 'B'], platform.platform), [platform.platform])
  const macCollapsedInset = !isMobile && platform.isDesktopMac && sidebarCollapsed
  const winRightInset = !isMobile && platform.isDesktopWinOrLinux && !isRightPinned

  useLayoutEffect(() => {
    const btn = expandBtnRef.current
    if (isMobile || !sidebarCollapsed || !btn) return
    const originX = consumeSidebarMeltOrigin()
    const rect = btn.getBoundingClientRect()
    const fallbackOffset = Math.min(Math.max(leftDrawerWidth - 48, 36), 180)
    const rawDelta = originX !== null && rect.width > 0 ? originX - rect.left : fallbackOffset
    const clamped = Math.max(-240, Math.min(240, Math.round(rawDelta)))
    btn.style.setProperty('--melt-from-x', `${clamped}px`)
    btn.dataset.melting = 'true'
    const clear = () => {
      delete btn.dataset.melting
    }
    btn.addEventListener('animationend', clear, { once: true })
    const timer = window.setTimeout(clear, 320)
    return () => {
      window.clearTimeout(timer)
      btn.removeEventListener('animationend', clear)
    }
  }, [isMobile, leftDrawerWidth, sidebarCollapsed])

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

  const desktopPaddingClass = `${
    macCollapsedInset ? 'pl-[max(var(--mygo-titlebar-inset-left,var(--mygo-titlebar-left,76px)),76px)]' : 'pl-3'
  } ${
    winRightInset ? 'pr-[max(var(--mygo-titlebar-inset-right,var(--mygo-titlebar-right,138px)),138px)]' : 'pr-3'
  }`

  return (
    <header
      data-testid="top-query-bar"
      data-sidebar-collapsed={!isMobile && sidebarCollapsed ? 'true' : undefined}
      data-right-pinned={!isMobile ? (isRightPinned ? 'true' : 'false') : undefined}
      className={`weft-query-bar weft-header relative z-20 flex shrink-0 items-center border-b border-[var(--line)] ${
        isMobile ? 'h-[56px] gap-1.5 px-2.5' : `weft-titlebar-drag h-[44px] gap-2 ${desktopPaddingClass}`
      }`}
    >
      {isMobile && <MobileMenuButton />}
      {!isMobile && sidebarCollapsed && (
        <Tooltip label={t('drawer.leftPin')} keys={leftShortcutKeys} side="bottom">
          <button
            ref={expandBtnRef}
            type="button"
            data-testid="top-expand-left-btn"
            aria-label={t('drawer.leftPin')}
            onClick={() => {
              const rect = expandBtnRef.current?.getBoundingClientRect()
              recordSidebarMeltOrigin(rect && rect.width > 0 ? rect.left : null)
              setSidebarCollapsed(false)
            }}
            className="weft-melting-toggle flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-control-sm,8px)] text-[var(--ink-2)] hover:text-[var(--ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] cursor-pointer"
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
          key={location.pathname}
          className={`weft-reveal truncate text-[13px] font-semibold tracking-tight text-[var(--ink)] ${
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

      <div className="weft-global-actions flex shrink-0 items-center gap-1">
        <ShellGlobalActions isMobile={isMobile} />
      </div>
    </header>
  )
}
