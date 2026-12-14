import { useEffect, useRef, useState } from 'react'
import { CheckSquare, Hammer, Home, Plus, UserRound, type LucideIcon } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import { DynamicPill } from '../components/ui/DynamicPill'
import { useMusicMobileT, type MusicMobileKey } from '../i18n/m17MusicMobileCopy'
import { useI18n } from '../i18n'
import { useUIStore } from '../state/ui'

interface NavTarget {
  key: 'home' | 'build' | 'tasks' | 'profile'
  to: string
  label: string
  Icon: LucideIcon
  isActive: (pathname: string) => boolean
}

const LEFT_TARGETS: readonly NavTarget[] = [
  {
    key: 'home',
    to: '/library',
    label: 'mobileHome',
    Icon: Home,
    isActive: (pathname) => pathname === '/' || pathname.startsWith('/library'),
  },
  {
    key: 'build',
    to: '/build',
    label: '',
    Icon: Hammer,
    isActive: (pathname) => pathname.startsWith('/build'),
  },
  {
    key: 'tasks',
    to: '/tasks',
    label: '',
    Icon: CheckSquare,
    isActive: (pathname) => pathname.startsWith('/tasks'),
  },
]

const PROFILE_TARGET: NavTarget = {
  key: 'profile',
  to: '/sync',
  label: 'mobileProfile',
  Icon: UserRound,
  isActive: (pathname) => pathname.startsWith('/sync'),
}

function NavLinkItem({
  target,
  active,
  itemRef,
}: {
  target: NavTarget
  active: boolean
  itemRef: (el: HTMLAnchorElement | null) => void
}) {
  return (
    <Link
      ref={itemRef}
      to={target.to}
      aria-current={active ? 'page' : undefined}
      className="relative z-[1] flex min-h-11 min-w-[4.25rem] flex-col items-center justify-center gap-0.5 rounded-full px-3 py-1 text-[11px] font-medium text-[var(--ink)] transition-transform duration-[var(--dur-micro)] active:scale-[0.96]"
    >
      <target.Icon className="h-[20px] w-[20px]" strokeWidth={active ? 2.4 : 1.8} />
      <span className={active ? 'font-semibold' : 'text-[var(--ink-2)]'}>{target.label}</span>
    </Link>
  )
}

/**
 * Floating glass capsule tab bar for phones. z-[50] sits under mini-player (55), sheets (72) and modals (75).
 */
export function MobileBottomNav() {
  const t = useMusicMobileT()
  const { t: shellT } = useI18n()
  const { pathname } = useLocation()
  const daemonReadonly = useUIStore((state) => state.daemonReadonly)
  const openQuickCreate = useUIStore((state) => state.openQuickCreate)

  const pillRef = useRef<HTMLDivElement | null>(null)
  const itemRefs = useRef<Record<string, HTMLAnchorElement | null>>({})
  const [indicator, setIndicator] = useState<{ left: number; width: number }>({ left: 0, width: 0 })
  const [ready, setReady] = useState(false)
  const [keyboardOpen, setKeyboardOpen] = useState(false)

  const targets = LEFT_TARGETS.map((target) => ({
    ...target,
    label:
      target.key === 'home'
        ? shellT('nav.all')
        : target.key === 'build'
          ? shellT('nav.build')
          : shellT('nav.tasks'),
  }))

  const activeKey =
    [...targets, { ...PROFILE_TARGET, label: t(PROFILE_TARGET.label as MusicMobileKey) }].find((item) => item.isActive(pathname))?.key ?? null

  useEffect(() => {
    const measure = () => {
      if (!activeKey) {
        setIndicator((prev) => (prev.width === 0 ? prev : { left: 0, width: 0 }))
        return
      }
      const el = itemRefs.current[activeKey]
      if (!el) return
      const left = el.offsetLeft + Math.max(0, (el.offsetWidth - 56) / 2)
      const width = Math.min(56, el.offsetWidth)
      setIndicator((prev) => (prev.left === left && prev.width === width ? prev : { left, width }))
    }
    const raf = requestAnimationFrame(() => {
      measure()
      setReady(true)
    })
    const el = pillRef.current
    if (!el || typeof ResizeObserver === 'undefined') {
      return () => cancelAnimationFrame(raf)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => {
      cancelAnimationFrame(raf)
      observer.disconnect()
    }
  }, [activeKey])

  useEffect(() => {
    const vv = typeof window !== 'undefined' ? window.visualViewport : null
    if (!vv) return
    const check = () => setKeyboardOpen(vv.height < window.innerHeight * 0.75)
    check()
    vv.addEventListener('resize', check)
    return () => vv.removeEventListener('resize', check)
  }, [])

  if (keyboardOpen) return null

  return (
    <nav
      aria-label={t('mainNav')}
      data-testid="mobile-bottom-nav"
      className="pointer-events-none fixed inset-x-0 bottom-0 z-[50] px-4 pb-[calc(0.5rem+env(safe-area-inset-bottom))] md:hidden"
    >
      <div ref={pillRef} className="mx-auto max-w-md">
        <DynamicPill
          state="engaged"
          className="pointer-events-auto relative h-14 w-full justify-around px-2 shadow-[var(--shadow-float)]"
        >
          {indicator.width > 0 && (
            <span
              aria-hidden="true"
              style={{
                transform: `translateX(${indicator.left}px)`,
                width: `${indicator.width}px`,
              }}
              className={`pointer-events-none absolute top-1.5 left-0 h-8 rounded-full bg-[var(--bg-active)] motion-reduce:transition-none ${
                ready
                  ? 'transition-[transform,width] duration-[var(--dur-drawer)] ease-[var(--ease-spring)]'
                  : ''
              }`}
            />
          )}

          {targets.map((target) => (
            <NavLinkItem
              key={target.key}
              target={target}
              active={activeKey === target.key}
              itemRef={(el) => {
                itemRefs.current[target.key] = el
              }}
            />
          ))}

          <button
            type="button"
            data-testid="mobile-create"
            aria-label={t('mobileCreate')}
            disabled={daemonReadonly}
            onClick={() => openQuickCreate('menu')}
            className="relative z-[1] flex h-11 w-11 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--accent-fg)] shadow-[var(--shadow-card)] transition-transform duration-[var(--dur-micro)] active:scale-[0.96] disabled:opacity-40 cursor-pointer"
          >
            <Plus className="h-5 w-5" strokeWidth={2.4} />
          </button>

          <NavLinkItem
            target={{ ...PROFILE_TARGET, label: t(PROFILE_TARGET.label as MusicMobileKey) }}
            active={activeKey === PROFILE_TARGET.key}
            itemRef={(el) => {
              itemRefs.current[PROFILE_TARGET.key] = el
            }}
          />
        </DynamicPill>
      </div>
    </nav>
  )
}
