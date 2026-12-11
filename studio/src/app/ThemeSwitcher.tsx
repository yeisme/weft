import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { ThemeSwatchIcon } from '../components/icons/WeftIcons'
import { Tooltip } from '../components/ui/Tooltip'
import { useI18n, type TranslationKey } from '../i18n'
import { STUDIO_THEMES, useUIStore, type StudioTheme } from '../state/ui'
import { ThemePreviewCard } from './ThemePreviewCard'

export interface ThemeSwitcherProps {
  triggerTestId?: string
  popoverAlign?: 'left' | 'right'
  compact?: boolean
}

export function ThemeSwitcher({
  triggerTestId = 'theme-switcher-btn',
  popoverAlign = 'right',
  compact = false,
}: ThemeSwitcherProps) {
  const { t } = useI18n()
  const theme = useUIStore((s) => s.theme)
  const setTheme = useUIStore((s) => s.setTheme)
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const optionRefs = useRef<Record<string, HTMLButtonElement | null>>({})

  useEffect(() => {
    if (!open) return
    const currentBtn = optionRefs.current[theme] ?? optionRefs.current[STUDIO_THEMES[0]]
    currentBtn?.focus()

    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey as unknown as EventListener)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey as unknown as EventListener)
    }
  }, [open, theme])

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

  const activeLabel = t(`theme.${theme}` as TranslationKey)

  return (
    <div ref={rootRef} className="relative">
      <Tooltip label={`${t('theme.selectorTitle')} · ${activeLabel}`} side="bottom">
        <button
          ref={triggerRef}
          type="button"
          data-testid={triggerTestId}
          aria-label={t('theme.selectorTitle')}
          aria-expanded={open}
          aria-haspopup="menu"
          onClick={() => setOpen((v) => !v)}
          className={`flex items-center justify-center rounded-[var(--radius-control-sm,8px)] text-[var(--ink-2)] transition-colors duration-[var(--dur-micro)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] active:scale-[0.98] cursor-pointer ${
            compact ? 'h-7 w-7' : 'h-7 gap-1 px-1.5'
          }`}
        >
          <ThemeSwatchIcon size={14} className="shrink-0" />
          {!compact && (
            <span
              data-theme={theme}
              className="h-2.5 w-2.5 rounded-full border border-[var(--line-strong)] bg-[var(--signal)]"
            />
          )}
        </button>
      </Tooltip>

      {open && (
        <div
          role="menu"
          aria-label={t('theme.selectorTitle')}
          data-testid="theme-switcher-popover"
          data-popover-open="true"
          className={`weft-glass-float absolute top-full z-[80] mt-2 w-[336px] rounded-[var(--radius-card,14px)] border border-[var(--line-strong)] p-2.5 shadow-[var(--shadow-float)] ${
            popoverAlign === 'left' ? 'left-0' : 'right-0'
          }`}
        >
          <div className="mb-1.5 px-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--ink-3)]">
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
        </div>
      )}
    </div>
  )
}
