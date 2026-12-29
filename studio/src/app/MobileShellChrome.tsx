import { useEffect, useRef } from 'react'
import { Menu, X } from 'lucide-react'
import { useLocation } from 'react-router-dom'
import { takeModalEscape, useModalLayer } from '../components/ui/useModalLayer'
import { useMusicMobileT } from '../i18n/m17MusicMobileCopy'
import { useUIStore } from '../state/ui'
import { LeftRail } from './LeftRail'
import { MobileBottomNav } from './MobileBottomNav'

/** Hamburger shown in the compact top bar on phones. */
export function MobileMenuButton() {
  const t = useMusicMobileT()
  const openDrawer = useUIStore((state) => state.setLeftDrawerPeeking)
  return (
    <button
      type="button"
      data-testid="mobile-menu-btn"
      aria-label={t('openMenu')}
      onClick={() => openDrawer(true)}
      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--ink-2)] transition-colors active:scale-95 hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] weft-mobile-target"
    >
      <Menu className="h-5 w-5" />
    </button>
  )
}

/**
 * Slide-in navigation. The full LeftRail (collections, tags, theme, language) is reused as-is; it
 * reuses `leftDrawerPeeking` as its open flag so the desktop hover-peek state machine is untouched.
 */
function MobileNavDrawer() {
  const t = useMusicMobileT()
  const location = useLocation()
  const open = useUIStore((state) => state.leftDrawerPeeking)
  const setOpen = useUIStore((state) => state.setLeftDrawerPeeking)
  const openedAt = useRef<string | null>(null)
  const drawerRef = useRef<HTMLElement>(null)
  useModalLayer(drawerRef, open)

  // Navigating anywhere (a rail row, a deep link, back) dismisses the drawer.
  useEffect(() => {
    if (!open) {
      openedAt.current = null
      return
    }
    if (openedAt.current === null) openedAt.current = location.key
    else if (openedAt.current !== location.key) setOpen(false)
  }, [location.key, open, setOpen])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (takeModalEscape(event, drawerRef.current)) setOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, setOpen])

  if (!open) return null
  const close = () => setOpen(false)

  return (
    <div data-testid="mobile-nav-drawer" className="fixed inset-0 z-[var(--z-sheet)] md:hidden">
      <button
        type="button"
        aria-label={t('close')}
        tabIndex={-1}
        onClick={close}
        className="absolute inset-0 bg-black/35 backdrop-blur-[6px] transition-opacity"
      />
      <aside
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-label={t('menu')}
        className="music-drawer-enter absolute inset-y-0 left-0 w-[min(86vw,320px)] overflow-hidden rounded-r-2xl border-r border-[var(--line)] bg-[var(--bg-surface)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pt-[env(safe-area-inset-top)] shadow-[var(--shadow-float)]"
      >
        <button
          type="button"
          data-testid="mobile-nav-close-btn"
          aria-label={t('close')}
          onClick={close}
          className="absolute right-2 top-[calc(env(safe-area-inset-top)+0.5rem)] z-10 flex h-11 w-11 items-center justify-center rounded-full text-[var(--ink-2)] transition-colors active:scale-95 hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] weft-mobile-target"
        >
          <X className="h-4 w-4" />
        </button>
        <LeftRail mode="sheet" onClosePeek={close} />
      </aside>
    </div>
  )
}

/** Keeps the browser / installed-PWA chrome colour in step with the active studio theme. */
function useThemeColorMeta() {
  const theme = useUIStore((state) => state.theme)
  useEffect(() => {
    const canvas = getComputedStyle(document.documentElement).getPropertyValue('--bg-canvas').trim()
    if (canvas) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', canvas)
  }, [theme])
}

/** Everything that only exists below 768px. Mounted by AppShell when `useIsMobile()` is true. */
export function MobileShellChrome() {
  useThemeColorMeta()
  return (
    <>
      <MobileNavDrawer />
      <MobileBottomNav />
    </>
  )
}
