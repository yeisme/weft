import { useEffect, useRef, useState } from 'react'
import { Check } from 'lucide-react'
import { ThemeSwatchIcon } from '../components/icons/WeftIcons'
import { useI18n, type TranslationKey } from '../i18n'
import { useUIStore, type StudioTheme } from '../state/ui'

interface ThemeOption {
  id: StudioTheme
  labelKey: TranslationKey
  canvas: string
  accent: string
  border: string
}

const THEME_OPTIONS: readonly ThemeOption[] = [
  { id: 'light', labelKey: 'theme.light', canvas: '#f8f8f6', accent: '#141413', border: '#d6d6d0' },
  { id: 'dark', labelKey: 'theme.dark', canvas: '#131312', accent: '#ededea', border: '#383834' },
  { id: 'sage', labelKey: 'theme.sage', canvas: '#f5f8f5', accent: '#1f6f5c', border: '#c4d2c6' },
  { id: 'sand', labelKey: 'theme.sand', canvas: '#faf7f0', accent: '#9a5b25', border: '#d8cbb8' },
]

export function ThemeSwitcher() {
  const { t } = useI18n()
  const theme = useUIStore((s) => s.theme)
  const setTheme = useUIStore((s) => s.setTheme)
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  const activeOpt = THEME_OPTIONS.find((opt) => opt.id === theme) ?? THEME_OPTIONS[0]

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        data-testid="theme-switcher-btn"
        aria-label={t('theme.selectorTitle')}
        aria-expanded={open}
        aria-haspopup="menu"
        title={`${t('theme.selectorTitle')} · ${t(activeOpt.labelKey)}`}
        onClick={() => setOpen((v) => !v)}
        className="flex h-7 items-center gap-1.5 rounded-[9px] border border-[var(--line)] bg-[var(--bg-surface)]/85 px-2 text-[var(--ink-2)] shadow-2xs transition-all hover:border-[var(--line-strong)] hover:text-[var(--ink)] active:scale-[0.98] cursor-pointer"
      >
        <ThemeSwatchIcon size={14} className="shrink-0" />
        <span
          className="h-2.5 w-2.5 rounded-full border"
          style={{
            background: `linear-gradient(135deg, ${activeOpt.canvas} 50%, ${activeOpt.accent} 50%)`,
            borderColor: activeOpt.border,
          }}
        />
      </button>

      {open && (
        <div
          role="menu"
          data-testid="theme-switcher-popover"
          data-popover-open="true"
          className="absolute right-0 top-full z-[75] mt-2 w-44 rounded-[14px] border border-[var(--line-strong)] bg-[var(--bg-surface)] p-1.5 shadow-[var(--shadow-float)]"
        >
          <div className="px-2 py-1 text-[10px] font-medium uppercase tracking-wider text-[var(--ink-3)]">
            {t('theme.selectorTitle')}
          </div>
          <div className="space-y-0.5">
            {THEME_OPTIONS.map((opt) => {
              const selected = theme === opt.id
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={selected}
                  data-testid={`theme-option-${opt.id}`}
                  onClick={() => {
                    setTheme(opt.id)
                    setOpen(false)
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-[9px] px-2 py-1.5 text-left text-xs transition-colors cursor-pointer ${
                    selected
                      ? 'bg-[var(--bg-active)] font-medium text-[var(--ink)]'
                      : 'text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <span
                      className="h-3.5 w-3.5 shrink-0 rounded-full border"
                      style={{
                        background: `linear-gradient(135deg, ${opt.canvas} 52%, ${opt.accent} 52%)`,
                        borderColor: opt.border,
                      }}
                    />
                    <span>{t(opt.labelKey)}</span>
                  </span>
                  {selected && <Check className="h-3 w-3 shrink-0 text-[var(--ink)]" />}
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
