import { Moon, Sun } from 'lucide-react'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'

export function ThemeToggle() {
  const theme = useUIStore((s) => s.theme)
  const toggleTheme = useUIStore((s) => s.toggleTheme)
  const { t } = useI18n()
  const isDark = theme === 'darkroom'

  return (
    <button
      type="button"
      onClick={toggleTheme}
      title={isDark ? t('theme.switchToLight') : t('theme.switchToDarkroom')}
      aria-label="Toggle color theme"
      className="inline-flex h-7 items-center gap-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2 text-xs text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
    >
      {isDark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
      <span className="hidden sm:inline">{isDark ? t('theme.light') : t('theme.darkroom')}</span>
    </button>
  )
}
