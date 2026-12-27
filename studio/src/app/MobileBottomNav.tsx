import { useEffect, useState, type ComponentType } from 'react'
import { Plus } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import { AccountIcon } from '../components/icons/settings'
import { DynamicPill } from '../components/ui/DynamicPill'
import { MobileAgentItem } from '../features/ai/layer/MobileAgentItem'
import { useMusicMobileT } from '../i18n/m17MusicMobileCopy'
import { useI18n } from '../i18n'
import { useUIStore } from '../state/ui'
import { isPage, MAIN_PAGES } from './rail/pages'
import { useRailIndicator } from './useRailIndicator'

interface NavTarget {
  key: string
  to: string
  label: string
  Icon: ComponentType<{ size?: number }>
  isActive: (pathname: string) => boolean
}

/** The first three of the pages in the side bar. The other ones are behind the menu at the top. */
const TARGETS = MAIN_PAGES.slice(0, 3)

function NavLinkItem({
  target,
  active,
}: {
  target: NavTarget
  active: boolean
}) {
  return (
    <Link
      to={target.to}
      aria-current={active ? 'page' : undefined}
      className="relative z-[1] flex min-h-11 min-w-11 flex-1 flex-col items-center justify-center gap-0.5 rounded-full px-0.5 py-1 text-[12px] font-medium text-[var(--ink)] weft-mobile-target"
    >
      <target.Icon size={20} />
      <span className={`max-w-full truncate ${active ? 'font-semibold' : 'text-[var(--ink-2)]'}`}>{target.label}</span>
    </Link>
  )
}

/**
 * Floating glass capsule tab bar for phones. z-[50] sits under mini-player (55), sheets (72) and modals (75).
 */
export function MobileBottomNav() {
  const t = useMusicMobileT()
  const zh = useI18n().locale === 'zh-CN'
  const { pathname } = useLocation()
  const daemonReadonly = useUIStore((state) => state.daemonReadonly)
  const openCaptureModal = useUIStore((state) => state.openCaptureModal)

  const [keyboardOpen, setKeyboardOpen] = useState(false)

  const indicatorRef = useRailIndicator('horizontal', keyboardOpen)

  const targets: NavTarget[] = TARGETS.map((page) => ({ key: page.path.slice(1), to: page.path, label: zh ? page.zh : page.en, Icon: page.Icon, isActive: (path) => isPage(page, path) }))
  const profile: NavTarget = { key: 'profile', to: '/settings', label: t('mobileProfile'), Icon: AccountIcon, isActive: (path) => path.startsWith('/settings') }
  const activeKey = [...targets, profile].find((item) => item.isActive(pathname))?.key ?? null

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
      className="pointer-events-none fixed inset-x-0 bottom-0 z-[50] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pb-[calc(0.5rem+env(safe-area-inset-bottom))] md:hidden"
    >
      <div className="mx-auto max-w-md">
        <DynamicPill
          state="engaged"
          className="at-float pointer-events-auto relative h-14 w-full justify-around px-2 shadow-[var(--shadow-float)]"
        >
          <span ref={indicatorRef} aria-hidden="true" className="weft-mobile-indicator" />

          {targets.map((target) => (
            <NavLinkItem
              key={target.key}
              target={target}
              active={activeKey === target.key}
            />
          ))}

          <button
            type="button"
            data-testid="mobile-create"
            aria-label={t('mobileCreate')}
            disabled={daemonReadonly}
            onClick={() => openCaptureModal('local')}
            className="relative z-[1] flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--accent-fg)] shadow-[var(--shadow-card)] transition-transform active:scale-95 weft-mobile-target disabled:opacity-40 cursor-pointer"
          >
            <Plus className="h-5 w-5" strokeWidth={2.4} />
          </button>

          <MobileAgentItem />

          <NavLinkItem target={profile} active={activeKey === profile.key} />
        </DynamicPill>
      </div>
    </nav>
  )
}
