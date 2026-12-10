import { Home, Music2, Plus, UserRound, type LucideIcon } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import { useMusicMobileT, type MusicMobileKey } from '../i18n/m17MusicMobileCopy'
import { useUIStore } from '../state/ui'

interface NavTarget {
  to: string
  label: MusicMobileKey
  Icon: LucideIcon
  isActive: (pathname: string) => boolean
}

const TARGETS: readonly NavTarget[] = [
  {
    to: '/library',
    label: 'mobileHome',
    Icon: Home,
    isActive: (pathname) => pathname === '/' || pathname.startsWith('/library'),
  },
  {
    to: '/music',
    label: 'mobileMusic',
    Icon: Music2,
    isActive: (pathname) => pathname.startsWith('/music'),
  },
]

const PROFILE: NavTarget = {
  to: '/sync',
  label: 'mobileProfile',
  Icon: UserRound,
  isActive: (pathname) => pathname.startsWith('/sync'),
}

function NavLinkItem({ target, pathname }: { target: NavTarget; pathname: string }) {
  const t = useMusicMobileT()
  const active = target.isActive(pathname)
  return (
    <Link
      to={target.to}
      aria-current={active ? 'page' : undefined}
      className="flex min-h-11 min-w-[4.5rem] flex-col items-center justify-center gap-0.5 rounded-2xl px-3 py-1 text-[11px] font-medium text-[var(--ink)]"
    >
      <span
        className={`flex h-7 w-14 items-center justify-center rounded-full transition-colors ${
          active ? 'bg-[var(--bg-active)]' : ''
        }`}
      >
        <target.Icon className="h-[22px] w-[22px]" strokeWidth={active ? 2.4 : 1.8} />
      </span>
      <span className={active ? 'font-semibold' : 'text-[var(--ink-2)]'}>{t(target.label)}</span>
    </Link>
  )
}

/**
 * Phone-only tab bar. z-[50]: it sits under the mini-player (55), sheets (72) and modals (75).
 * Its height is `--mobile-nav-h` plus the home-indicator inset; AppShell reserves exactly that.
 */
export function MobileBottomNav() {
  const t = useMusicMobileT()
  const { pathname } = useLocation()
  const daemonReadonly = useUIStore((state) => state.daemonReadonly)
  const openQuickCreate = useUIStore((state) => state.openQuickCreate)

  return (
    <nav
      aria-label={t('mainNav')}
      data-testid="mobile-bottom-nav"
      className="fixed inset-x-0 bottom-0 z-[50] border-t border-[var(--line)] bg-[var(--bg-glass-strong)] pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden"
    >
      <div className="mx-auto flex h-[var(--mobile-nav-h)] max-w-md items-center justify-around px-2">
        {TARGETS.map((target) => (
          <NavLinkItem key={target.to} target={target} pathname={pathname} />
        ))}
        <button
          type="button"
          data-testid="mobile-create"
          aria-label={t('mobileCreate')}
          title={t('mobileCreate')}
          disabled={daemonReadonly}
          onClick={() => openQuickCreate('menu')}
          className="flex h-11 w-14 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--accent-fg)] shadow-[var(--shadow-card)] transition-transform active:scale-95 disabled:opacity-40"
        >
          <Plus className="h-6 w-6" strokeWidth={2.4} />
        </button>
        <NavLinkItem target={PROFILE} pathname={pathname} />
      </div>
    </nav>
  )
}
