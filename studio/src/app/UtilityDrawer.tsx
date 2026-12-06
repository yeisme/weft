import { useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import {
  Activity,
  Database,
  FileDiff,
  GitBranch,
  KeyRound,
  Keyboard,
  Languages,
  Lock,
  Moon,
  ShieldCheck,
  Sun,
  Unlock,
} from 'lucide-react'
import { createAuthSession, logoutAuthSession } from '../api/endpoints/auth'
import type { AuthStatusResponse, RepoStatusDTO } from '../api/types.gen'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Drawer } from '../components/ui/Drawer'
import { useI18n } from '../i18n'
import { queryKeys } from '../state/queryClient'
import { useUIStore } from '../state/ui'
import { buildReposUrl } from './router'
import { UtilityMcpCard } from './UtilityMcpCard'

interface UtilityDrawerProps {
  open: boolean
  onClose: () => void
  authStatus?: AuthStatusResponse
  repoStatus?: RepoStatusDTO
  activeRepoId?: string
  onOpenGitDiff: () => void
}

export function UtilityDrawer({
  open,
  onClose,
  authStatus,
  repoStatus,
  activeRepoId,
  onOpenGitDiff,
}: UtilityDrawerProps) {
  const { locale, setLocale, t } = useI18n()
  const qc = useQueryClient()
  const navigate = useNavigate()

  const theme = useUIStore((s) => s.theme)
  const setTheme = useUIStore((s) => s.setTheme)
  const setJobsDrawerOpen = useUIStore((s) => s.setJobsDrawerOpen)
  const setShortcutsOpen = useUIStore((s) => s.setShortcutsOpen)
  const setAuthLocked = useUIStore((s) => s.setAuthLocked)
  const pushToast = useUIStore((s) => s.pushToast)
  const jobs = useUIStore((s) => s.jobs)

  const [token, setToken] = useState('')
  const [authBusy, setAuthBusy] = useState(false)
  const [authError, setAuthError] = useState('')

  const runningJobsCount = useMemo(
    () =>
      Object.values(jobs).filter((j) => j.state === 'queued' || j.state === 'running').length,
    [jobs],
  )

  const isLocked = Boolean(
    authStatus && !authStatus.readonly_mode && authStatus.auth_required && !authStatus.authenticated,
  )
  const isUnlockedWithToken = Boolean(
    authStatus && !authStatus.readonly_mode && authStatus.auth_required && authStatus.authenticated,
  )

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!token.trim() || authBusy) return
    setAuthBusy(true)
    setAuthError('')
    try {
      const res = await createAuthSession({ token: token.trim() })
      setAuthLocked(Boolean(res.auth_required && !res.authenticated))
      void qc.invalidateQueries({ queryKey: queryKeys.authStatus })
      setToken('')
      pushToast({
        tone: 'success',
        title: t('auth.unlockedToast'),
        description: t('auth.unlockedToastDesc'),
      })
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : t('auth.invalidToken'))
    } finally {
      setAuthBusy(false)
    }
  }

  const handleLock = async () => {
    if (authBusy) return
    setAuthBusy(true)
    try {
      const res = await logoutAuthSession()
      setAuthLocked(Boolean(res.auth_required && !res.authenticated))
      void qc.invalidateQueries({ queryKey: queryKeys.authStatus })
      pushToast({ tone: 'info', title: t('utility.lockedToast') })
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    } finally {
      setAuthBusy(false)
    }
  }

  return (
    <Drawer
      open={open}
      onClose={onClose}
      widthClass="max-w-md"
      title={t('utility.title')}
      subtitle={t('utility.subtitle')}
    >
      <div data-testid="utility-drawer-content" className="space-y-4 text-xs">
        {/* Session Auth Card */}
        <section className="weft-card space-y-3 rounded-2xl p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-medium text-[var(--text-primary)]">
              {isLocked ? (
                <Lock className="h-4 w-4 text-[var(--amber)]" />
              ) : (
                <ShieldCheck className="h-4 w-4 text-[var(--emerald)]" />
              )}
              <span>{t('utility.sessionTitle')}</span>
            </div>
            <span
              className={`h-2 w-2 rounded-full ${
                isLocked || authStatus?.readonly_mode ? 'bg-[var(--amber)]' : 'bg-[var(--emerald)]'
              }`}
            />
          </div>

          {authStatus?.readonly_mode ? (
            <p className="text-[var(--text-secondary)]">{t('utility.sessionReadonly')}</p>
          ) : isLocked ? (
            <form onSubmit={(e) => void handleUnlock(e)} className="space-y-2.5">
              <p className="leading-relaxed text-[var(--text-secondary)]">
                {t('utility.sessionLockedDesc')}
              </p>
              <div className="flex items-center gap-2">
                <input
                  type="password"
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder={t('auth.tokenPlaceholder')}
                  aria-label={t('auth.tokenLabel')}
                  className="weft-well h-9 min-w-0 flex-1 rounded-xl px-3 font-mono text-xs placeholder:text-[var(--text-muted)]"
                />
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  disabled={!token.trim() || authBusy}
                  data-testid="utility-unlock-submit"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  {authBusy ? t('auth.unlocking') : t('auth.unlockSubmit')}
                </Button>
              </div>
              {authError && (
                <p className="rounded-xl bg-[var(--danger-bg)] px-3 py-2 text-[11px] text-[var(--danger)]">
                  {authError}
                </p>
              )}
            </form>
          ) : isUnlockedWithToken ? (
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="font-medium text-[var(--emerald)]">
                  {t('utility.sessionUnlocked')}
                </div>
                <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                  {t('utility.sessionUnlockedDesc')}
                </p>
              </div>
              <Button
                variant="secondary"
                size="xs"
                disabled={authBusy}
                data-testid="utility-lock-btn"
                onClick={() => void handleLock()}
              >
                <Unlock className="h-3 w-3" />
                {t('utility.lockBtn')}
              </Button>
            </div>
          ) : (
            <p className="text-[var(--text-secondary)]">{t('utility.sessionOpen')}</p>
          )}
        </section>

        {/* MCP Local Truth Source Card */}
        <UtilityMcpCard enabled={open} />

        {/* Git Workspace & Repositories Card */}
        <section className="weft-card space-y-3 rounded-2xl p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-medium text-[var(--text-primary)]">
              <GitBranch className="h-4 w-4 text-[var(--text-secondary)]" />
              <span>{t('utility.gitTitle')}</span>
            </div>
            {repoStatus?.git_branch && (
              <Badge tone="neutral" className="font-mono">
                {repoStatus.git_branch}
              </Badge>
            )}
          </div>

          {repoStatus && (
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <Badge tone={repoStatus.validation_ok ? 'emerald' : 'amber'}>
                {repoStatus.validation_ok ? t('topbar.catalogValid') : t('topbar.needsValidation')}
              </Badge>
              <Badge tone={repoStatus.git_dirty ? 'amber' : 'neutral'}>
                {repoStatus.git_dirty
                  ? t('utility.gitDirtyFiles', { count: repoStatus.changed_files?.length ?? 1 })
                  : t('utility.gitClean')}
              </Badge>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={!activeRepoId}
              onClick={() => {
                onClose()
                onOpenGitDiff()
              }}
            >
              <FileDiff className="h-3.5 w-3.5" />
              {t('utility.gitViewDiff')}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                onClose()
                navigate(buildReposUrl())
              }}
            >
              <Database className="h-3.5 w-3.5" />
              {t('utility.gitManageRepos')}
            </Button>
          </div>
        </section>

        {/* Preferences Card */}
        <section className="weft-card space-y-3.5 rounded-2xl p-4">
          <div className="font-medium text-[var(--text-primary)]">{t('utility.prefsTitle')}</div>

          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-[var(--text-secondary)]">
              <Languages className="h-3.5 w-3.5" />
              {t('utility.language')}
            </span>
            <div className="inline-flex rounded-full bg-[var(--bg-well)] p-0.5">
              <button
                type="button"
                data-testid="lang-zh-btn"
                onClick={() => setLocale('zh-CN')}
                className={`rounded-full px-3 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                  locale === 'zh-CN'
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                简体中文
              </button>
              <button
                type="button"
                data-testid="lang-en-btn"
                onClick={() => setLocale('en')}
                className={`rounded-full px-3 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                  locale === 'en'
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                English
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-[var(--text-secondary)]">
              {theme === 'darkroom' ? (
                <Moon className="h-3.5 w-3.5" />
              ) : (
                <Sun className="h-3.5 w-3.5" />
              )}
              {t('utility.theme')}
            </span>
            <div className="inline-flex rounded-full bg-[var(--bg-well)] p-0.5">
              <button
                type="button"
                onClick={() => setTheme('darkroom')}
                className={`rounded-full px-3 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                  theme === 'darkroom'
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {t('theme.darkroom')}
              </button>
              <button
                type="button"
                onClick={() => setTheme('light')}
                className={`rounded-full px-3 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                  theme === 'light'
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {t('theme.light')}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 pt-1">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                onClose()
                setJobsDrawerOpen(true)
              }}
            >
              <Activity className="h-3.5 w-3.5" />
              <span>{t('utility.jobs')}</span>
              {runningJobsCount > 0 && <Badge tone="info">{runningJobsCount}</Badge>}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                onClose()
                setShortcutsOpen(true)
              }}
            >
              <Keyboard className="h-3.5 w-3.5" />
              <span>{t('utility.shortcuts')}</span>
            </Button>
          </div>
        </section>
      </div>
    </Drawer>
  )
}
