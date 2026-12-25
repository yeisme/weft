import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { Keyboard, LogIn, Settings2, UserCheck } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { identityQuery } from '../api/endpoints/auth'
import { Tooltip } from '../components/ui/Tooltip'
import { useI18n, type TranslationKey } from '../i18n'
import { useAuthT } from '../i18n/m16AuthCopy'
import { useShellT } from '../i18n/m18ShellCopy'
import { STUDIO_THEMES, useUIStore, type StudioTheme } from '../state/ui'
import { AppearancePrefsSection } from './AppearancePrefsSection'
import { ThemePreviewCard } from './ThemePreviewCard'

/** Everything about how Weft looks: theme, language, letters and movement. */
export function ThemeSwitcher() {
  const { t } = useI18n()
  const st = useShellT()
  const authT = useAuthT()
  const user = useQuery({ ...identityQuery, retry: false }).data?.user
  const signedIn = Boolean(user && user.auth_kind !== 'local')
  const theme = useUIStore((s) => s.theme)
  const setTheme = useUIStore((s) => s.setTheme)
  const [open, setOpen] = useState(false)
  const [popoverPos, setPopoverPos] = useState<{ top: number; left: number }>({ top: 0, left: 12 })
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)
  const optionRefs = useRef<Record<string, HTMLButtonElement | null>>({})

  useLayoutEffect(() => {
    if (!open || !triggerRef.current || typeof window === 'undefined') return
    const update = () => {
      const triggerEl = triggerRef.current
      if (!triggerEl) return
      const rect = triggerEl.getBoundingClientRect()
      const popWidth = 336
      const popHeight = popoverRef.current?.offsetHeight || 136
      const left = Math.max(12, Math.min(rect.left, window.innerWidth - popWidth - 12))
      let top = rect.bottom + 8
      if (top + popHeight > window.innerHeight - 12 && rect.top - popHeight - 8 >= 12) {
        top = rect.top - popHeight - 8
      }
      top = Math.max(12, Math.min(top, window.innerHeight - popHeight - 12))
      setPopoverPos({ top, left })
    }
    update()
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    return () => {
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const currentBtn = optionRefs.current[theme] ?? optionRefs.current[STUDIO_THEMES[0]]
    currentBtn?.focus()

    const onDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (rootRef.current?.contains(target) || popoverRef.current?.contains(target)) {
        return
      }
      setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    const onClosePopovers = (e: Event) => {
      if ((e as CustomEvent<{ except?: string }>).detail?.except !== 'theme') setOpen(false)
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey as unknown as EventListener)
    window.addEventListener('weft:close-popovers', onClosePopovers)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey as unknown as EventListener)
      window.removeEventListener('weft:close-popovers', onClosePopovers)
    }
  }, [open, theme])

  const handleToggle = () => {
    const next = !open
    if (next && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('weft:close-popovers', { detail: { except: 'theme' } }))
    }
    setOpen(next)
  }

  const handleSelect = (nextTheme: StudioTheme) => {
    setTheme(nextTheme)
    setOpen(false)
    triggerRef.current?.focus()
  }

  const handleOptionKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIdx: number | null = null
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      nextIdx = (index + 1) % STUDIO_THEMES.length
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      nextIdx = (index - 1 + STUDIO_THEMES.length) % STUDIO_THEMES.length
    } else if (e.key === 'Home') {
      nextIdx = 0
    } else if (e.key === 'End') {
      nextIdx = STUDIO_THEMES.length - 1
    }
    if (nextIdx === null) return
    e.preventDefault()
    const nextTheme = STUDIO_THEMES[nextIdx]
    optionRefs.current[nextTheme]?.focus()
  }

  return (
    <div ref={rootRef} className="relative">
      <Tooltip label={st('settings')} side="top" disabled={open}>
        <button ref={triggerRef} type="button" data-testid="theme-switcher-btn" aria-label={st('settings')} aria-expanded={open} aria-haspopup="menu" onClick={handleToggle} className="weft-icon-btn">
          <Settings2 size={16} strokeWidth={1.75} />
        </button>
      </Tooltip>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            role="menu"
            aria-label={t('theme.selectorTitle')}
            data-testid="theme-switcher-popover"
            data-popover-open="true"
            style={{ position: 'fixed', top: popoverPos.top, left: popoverPos.left, zIndex: 80 }}
            className="weft-popover weft-popover-enter w-[336px] max-w-[calc(100vw-24px)] rounded-[var(--radius-card)] p-3"
          >
            <div className="mb-2 px-1 text-[12px] font-medium text-[var(--ink-3)]">
              {t('theme.selectorTitle')}
            </div>
            <div className="grid grid-cols-5 gap-1">
              {STUDIO_THEMES.map((themeId, index) => (
                <ThemePreviewCard
                  key={themeId}
                  themeId={themeId}
                  label={t(`theme.${themeId}` as TranslationKey)}
                  selected={theme === themeId}
                  onSelect={handleSelect}
                  onKeyDown={(e) => handleOptionKeyDown(e, index)}
                  buttonRef={(el) => {
                    optionRefs.current[themeId] = el
                  }}
                />
              ))}
            </div>
            <AppearancePrefsSection />
            <div className="mt-2 border-t border-[var(--line)] pt-2">
              <button type="button" className="weft-menu-row" onClick={() => { setOpen(false); useUIStore.getState().setShortcutsOpen(true) }}>
                <Keyboard size={16} strokeWidth={1.75} /><span>{t('nav.shortcuts')}</span><kbd className="weft-kbd ml-auto">?</kbd>
              </button>
              <button type="button" className="weft-menu-row" onClick={() => { setOpen(false); useUIStore.getState().openAuthModal('login') }}>
                {signedIn ? <UserCheck size={16} strokeWidth={1.75} /> : <LogIn size={16} strokeWidth={1.75} />}<span>{signedIn ? authT('title') : authT('signIn')}</span>
              </button>
            </div>
          </div>,
          document.body,
        )}
    </div>
  )
}
