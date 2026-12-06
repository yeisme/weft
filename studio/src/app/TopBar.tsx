import { Command, GitBranch, HelpCircle, ShieldAlert } from 'lucide-react'
import type { RepoDTO, RepoStatusDTO } from '../api/types.gen'
import { Badge } from '../components/ui/Badge'
import { ThemeToggle } from '../components/ui/ThemeToggle'
import { useI18n } from '../i18n'
import { useUIStore } from '../state/ui'

interface TopBarProps {
  repos: RepoDTO[]
  activeRepoId?: string
  status?: RepoStatusDTO
  onSelectRepo: (repoId: string) => void
  onOpenGitDiff: () => void
}

export function TopBar({
  repos,
  activeRepoId,
  status,
  onSelectRepo,
  onOpenGitDiff,
}: TopBarProps) {
  const { locale, toggleLocale, t } = useI18n()
  const setCommandPaletteOpen = useUIStore((s) => s.setCommandPaletteOpen)
  const setShortcutsOpen = useUIStore((s) => s.setShortcutsOpen)
  const sseConnected = useUIStore((s) => s.sseConnected)
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)

  return (
    <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-[var(--border-hairline)] bg-[var(--bg-panel)] px-4">
      <div className="flex min-w-0 items-center gap-2.5">
        <label htmlFor="weft-repo-select" className="sr-only">
          {t('topbar.activeRepo')}
        </label>
        <select
          id="weft-repo-select"
          value={activeRepoId ?? ''}
          onChange={(e) => onSelectRepo(e.target.value)}
          className="h-7 max-w-[280px] truncate rounded-md border border-[var(--border-strong)] bg-[var(--bg-input)] px-2.5 text-xs font-medium text-[var(--text-primary)] focus:outline-none"
        >
          {repos.length === 0 ? (
            <option value="">{t('topbar.noRepos')}</option>
          ) : (
            repos.map((r) => (
              <option key={r.id} value={r.id}>
                {r.display_label} ({r.id})
              </option>
            ))
          )}
        </select>

        {status && (
          <div className="hidden items-center gap-1.5 md:flex">
            {status.git_branch && (
              <Badge tone="neutral" className="font-mono">
                <GitBranch className="h-3 w-3" />
                {status.git_branch}
              </Badge>
            )}
            <Badge tone={status.validation_ok ? 'emerald' : 'amber'}>
              {status.validation_ok ? t('topbar.catalogValid') : t('topbar.needsValidation')}
            </Badge>
            {status.git_dirty && (
              <button
                type="button"
                onClick={onOpenGitDiff}
                title={t('topbar.dirtyTooltip')}
                data-testid="topbar-dirty-btn"
                className="inline-flex cursor-pointer transition-opacity hover:opacity-85"
              >
                <Badge tone="amber">{t('topbar.dirty')}</Badge>
              </button>
            )}
          </div>
        )}
      </div>

      <div className="flex items-center gap-1.5">
        {daemonReadonly && (
          <Badge tone="amber" title={t('topbar.readonlyTooltip')}>
            <ShieldAlert className="h-3 w-3" />
            {t('topbar.readonly')}
          </Badge>
        )}

        <span
          className={`h-2 w-2 rounded-full ${
            sseConnected ? 'bg-[var(--emerald)]' : 'bg-[var(--text-muted)]'
          }`}
          title={sseConnected ? t('topbar.sseConnected') : t('topbar.sseDisconnected')}
        />

        <button
          type="button"
          onClick={() => setCommandPaletteOpen(true)}
          className="inline-flex h-7 items-center gap-2 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-input)] px-2.5 text-xs text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          <Command className="h-3 w-3" />
          <span className="hidden sm:inline">{t('topbar.command')}</span>
          <kbd className="rounded border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-1 text-[10px] text-[var(--text-muted)]">
            ⌘K
          </kbd>
        </button>

        <button
          type="button"
          onClick={toggleLocale}
          title={t('topbar.switchLang')}
          aria-label={t('topbar.switchLang')}
          data-testid="lang-toggle-btn"
          className="inline-flex h-7 items-center rounded-md border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2 font-mono text-[11px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          <span
            className={
              locale === 'zh-CN' ? 'font-semibold text-[var(--text-primary)]' : 'opacity-50'
            }
          >
            中
          </span>
          <span className="mx-1 opacity-40">/</span>
          <span
            className={locale === 'en' ? 'font-semibold text-[var(--text-primary)]' : 'opacity-50'}
          >
            EN
          </span>
        </button>

        <button
          type="button"
          onClick={() => setShortcutsOpen(true)}
          title={t('topbar.shortcuts')}
          aria-label={t('topbar.shortcuts')}
          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          <HelpCircle className="h-3.5 w-3.5" />
        </button>

        <ThemeToggle />
      </div>
    </header>
  )
}
