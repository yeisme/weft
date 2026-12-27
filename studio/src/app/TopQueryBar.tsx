import { useLayoutEffect, useMemo, useRef } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import { PanelLeftOpen } from 'lucide-react'
import { Tooltip } from '../components/ui/Tooltip'
import { SlotHost } from '../components/page/Slots'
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
import { TrashTitle } from '../features/vault/trash/TrashTitle'
import { PlaceTitle } from './PlaceTitle'
import { TopSearchCapsule } from './TopSearchCapsule'
import { useIsMobile } from './useIsMobile'
import { useWindowTitle } from './windowTitle'

interface TopQueryBarProps {
  searchInputRef: React.RefObject<HTMLInputElement | null>
}

export function TopQueryBar({ searchInputRef }: TopQueryBarProps) {
  const { locale, t } = useI18n()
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
  const isLibrary = location.pathname === '/' || location.pathname === '/library'

  const routeTitle = useMemo(() => {
    if (location.pathname === '/search') return t('nav.search')
    if (location.pathname === '/tags') return t('nav.tags')
    if (location.pathname === '/trash') return locale === 'zh-CN' ? '回收站' : 'Trash'
    if (location.pathname === '/tasks') return t('nav.tasks')
    if (location.pathname === '/topics') return t('nav.topics')
    if (location.pathname.startsWith('/build')) return t('nav.build')
    if (location.pathname === '/monetize' || location.pathname === '/share') return t('nav.monetize')
    if (location.pathname === '/insights') return t('nav.insights')
    if (location.pathname === '/sync') return t('sync.title')
    if (location.pathname === '/ai') return t('nav.aiMcp')
    if (location.pathname === '/prototypes' || location.pathname.startsWith('/prototypes/')) return pt('proto.title')
    if (location.pathname === '/playbook' || location.pathname.startsWith('/playbook/')) return pt('pb.title')
    if (urlParams.view === 'unsorted') return locale === 'zh-CN' ? '未整理' : 'Unsorted'
    if (urlParams.sort === 'recent') return t('nav.recent')
    return t('nav.all')
  }, [locale, location.pathname, pt, t, urlParams.sort, urlParams.view])

  const title = location.pathname === '/music' ? mt('music') : routeTitle
  useWindowTitle(title, 1)

  const desktopPaddingClass = `${
    macCollapsedInset ? 'pl-[max(var(--mygo-titlebar-inset-left,var(--mygo-titlebar-left,76px)),76px)]' : 'pl-6'
  } ${
    winRightInset ? 'pr-[max(var(--mygo-titlebar-inset-right,var(--mygo-titlebar-right,138px)),138px)]' : 'pr-3'
  }`

  return (
    <header
      data-testid="top-query-bar"
      data-sidebar-collapsed={!isMobile && sidebarCollapsed ? 'true' : undefined}
      data-right-pinned={!isMobile ? (isRightPinned ? 'true' : 'false') : undefined}
      className={`weft-query-bar weft-header relative z-20 flex shrink-0 items-center ${
        isMobile ? 'h-[56px] gap-1 px-1.5' : `weft-titlebar-drag h-[52px] gap-3 ${desktopPaddingClass}`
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
            className="weft-melting-toggle weft-icon-btn -ml-2"
          >
            <PanelLeftOpen size={16} strokeWidth={1.75} />
          </button>
        </Tooltip>
      )}
      <div
        className={`${isMobile ? 'hidden' : 'flex'} min-w-0 ${
          isBuild ? 'flex-1 gap-1' : 'shrink gap-2 overflow-hidden'
        } items-center`}
      >
        {/* On a phone the name of a place has a line of its own, see PhonePlace. */}
        {!isMobile && <SlotHost name="name" />}
        <div className="weft-slot-rest">
          {isLibrary ? <PlaceTitle url={urlParams} fallback={title} /> : location.pathname === '/trash' ? <TrashTitle /> : (
            <h1 className={`weft-place ${isBuild ? 'max-2xl:hidden' : ''}`}><span className="weft-place-name">{title}</span></h1>
          )}
        </div>
        {daemonReadonly && (
          <span
            data-testid="top-readonly-pill"
            className="shrink-0 rounded-full bg-[var(--bg-well)] px-2.5 text-[12px] leading-6 text-[var(--ink-2)]"
          >
            {st('readOnlyPill')}
          </span>
        )}
        {!isMobile && <TopBarSlotHost />}
      </div>

      <SlotHost name="search" />
      <div className="weft-slot-rest">
        {isSearch ? (
          <div className="min-w-0 flex-1" aria-hidden="true" />
        ) : (
          <TopSearchCapsule searchInputRef={searchInputRef} isMobile={isMobile} compact={isBuild} />
        )}
      </div>

      <div className="weft-global-actions flex shrink-0 items-center gap-1">
        <ShellGlobalActions isMobile={isMobile} />
      </div>
    </header>
  )
}
