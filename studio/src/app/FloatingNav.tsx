import { useMemo } from 'react'
import { Link, NavLink, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft, History, Plus, Search, Settings } from 'lucide-react'
import type { RepoDTO, RepoStatusDTO } from '../api/types.gen'
import { CustomSelect, type CustomSelectOption } from '../components/ui/CustomSelect'
import { useI18n } from '../i18n'
import { useUIStore } from '../state/ui'
import {
  buildKitsUrl,
  buildLibraryUrl,
  buildRecipesUrl,
  buildVaultUrl,
} from './router'

interface FloatingNavProps {
  repos: RepoDTO[]
  activeRepoId?: string
  status?: RepoStatusDTO
  onSelectRepo: (repoId: string) => void
  onOpenGitDiff: () => void
}

export function FloatingNav({
  repos,
  activeRepoId,
  status,
  onSelectRepo,
  onOpenGitDiff,
}: FloatingNavProps) {
  const { t } = useI18n()
  const location = useLocation()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()

  const setCommandPaletteOpen = useUIStore((s) => s.setCommandPaletteOpen)
  const setUtilityDrawerOpen = useUIStore((s) => s.setUtilityDrawerOpen)
  const triggerStudioAction = useUIStore((s) => s.triggerStudioAction)
  const authLocked = useUIStore((s) => s.authLocked)
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)

  const inDesigner = location.pathname.startsWith('/s/')
  const inVault = location.pathname.startsWith('/vault')
  const inKits = location.pathname.startsWith('/kits')
  const inLibrary = location.pathname.startsWith('/library')

  const rawDesignerMode = searchParams.get('mode')
  const isAuthorMode =
    rawDesignerMode === 'author' ||
    rawDesignerMode === 'prompt' ||
    rawDesignerMode === 'contract' ||
    rawDesignerMode === 'evidence'

  const repoOptions = useMemo<CustomSelectOption[]>(() => {
    if (repos.length === 0) {
      return [{ value: '', label: t('topbar.noRepos'), disabled: true }]
    }
    return repos.map((r) => ({
      value: r.id,
      label: r.display_label || r.id,
      badge: r.id !== r.display_label ? r.id : undefined,
    }))
  }, [repos, t])

  const statusNeedsAttention = Boolean(authLocked || daemonReadonly || status?.git_dirty)
  const writeDisabled = authLocked || daemonReadonly

  const switchDesignerSurface = (surface: 'compose' | 'author') => {
    const next = new URLSearchParams(searchParams)
    if (surface === 'compose') {
      next.delete('mode')
    } else {
      next.set('mode', 'author')
    }
    setSearchParams(next, { replace: true })
  }

  const navItems = [
    { to: buildVaultUrl(), label: t('nav.vault'), active: inVault },
    { to: buildKitsUrl(), label: t('nav.kits'), active: inKits },
    { to: buildLibraryUrl({ repo: activeRepoId }), label: t('nav.library'), active: inLibrary },
    {
      to: buildRecipesUrl({ repo: activeRepoId }),
      label: t('nav.recipes'),
      active: location.pathname.startsWith('/recipes'),
    },
  ]

  return (
    <header
      data-testid="floating-nav"
      className="pointer-events-none fixed left-0 right-0 top-0 z-40 flex h-16 items-center justify-between gap-3 px-6"
    >
      {/* Left Cluster */}
      <div className="pointer-events-auto flex min-w-0 items-center gap-2.5">
        {inDesigner ? (
          <>
            <button
              type="button"
              onClick={() => navigate(buildLibraryUrl({ repo: activeRepoId }))}
              className="weft-glass inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-medium text-[var(--text-secondary)] transition-all duration-150 hover:bg-[var(--bg-hover)]/70 hover:text-[var(--text-primary)] active:scale-95 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>{t('nav.backToGallery')}</span>
            </button>
            <Link
              to={buildVaultUrl()}
              aria-label="Weft Studio"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-sm font-bold tracking-tight text-[var(--accent-fg)] transition-opacity hover:opacity-90"
            >
              W
            </Link>
          </>
        ) : (
          <>
            <Link
              to={buildVaultUrl()}
              aria-label="Weft Studio"
              className="weft-glass flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold tracking-tight text-[var(--text-primary)] shadow-sm transition-colors hover:bg-[var(--bg-hover)]/70"
            >
              W
            </Link>
            <CustomSelect
              variant="glass"
              value={activeRepoId ?? ''}
              options={repoOptions}
              onChange={onSelectRepo}
              ariaLabel={t('topbar.activeRepo')}
              dataTestId="floating-repo-select"
              placeholder={t('topbar.noRepos')}
              className="w-40 sm:w-44"
            />
          </>
        )}
      </div>

      {/* Center Floating Glass Capsule */}
      <nav
        aria-label="Primary navigation"
        className="weft-glass pointer-events-auto flex items-center gap-1 rounded-full p-1 shadow-lg"
      >
        {inDesigner ? (
          <>
            <button
              type="button"
              data-testid="designer-nav-compose"
              onClick={() => switchDesignerSurface('compose')}
              className={`rounded-full px-4 py-1.5 text-xs font-medium transition-all duration-150 cursor-pointer ${
                !isAuthorMode
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)] font-semibold'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/50 hover:text-[var(--text-primary)]'
              }`}
            >
              {t('nav.modeCompose')}
            </button>
            <button
              type="button"
              data-testid="designer-nav-author"
              onClick={() => switchDesignerSurface('author')}
              className={`rounded-full px-4 py-1.5 text-xs font-medium transition-all duration-150 cursor-pointer ${
                isAuthorMode
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)] font-semibold'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/50 hover:text-[var(--text-primary)]'
              }`}
            >
              {t('nav.modeAuthor')}
            </button>
          </>
        ) : (
          navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-all duration-150 sm:px-4 ${
                item.active
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)] font-semibold'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/45 hover:text-[var(--text-primary)]'
              }`}
            >
              {item.label}
            </NavLink>
          ))
        )}
      </nav>

      {/* Right Cluster */}
      <div className="pointer-events-auto flex items-center gap-2">
        {inDesigner && (
          <button
            type="button"
            onClick={onOpenGitDiff}
            title={t('nav.historyDiff')}
            aria-label={t('nav.historyDiff')}
            data-testid="floating-history-btn"
            className="weft-glass flex h-9 w-9 items-center justify-center rounded-full text-[var(--text-secondary)] transition-all duration-150 hover:bg-[var(--bg-hover)]/70 hover:text-[var(--text-primary)] active:scale-95 cursor-pointer"
          >
            <History className="h-4 w-4" />
          </button>
        )}

        <button
          type="button"
          onClick={() => setCommandPaletteOpen(true)}
          title={t('topbar.command')}
          aria-label={t('topbar.command')}
          className="weft-glass inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-xs text-[var(--text-secondary)] transition-all duration-150 hover:bg-[var(--bg-hover)]/70 hover:text-[var(--text-primary)] active:scale-95 cursor-pointer"
        >
          <Search className="h-3.5 w-3.5" />
          <span className="hidden font-mono text-[11px] tracking-wide sm:inline">⌘K</span>
        </button>

        {inVault && (
          <button
            type="button"
            disabled={writeDisabled}
            data-testid="floating-primary-action"
            onClick={() => triggerStudioAction('vault-import')}
            className="inline-flex h-9 items-center gap-1 rounded-full bg-[var(--accent)] px-4 text-xs font-semibold text-[var(--accent-fg)] transition-all duration-150 hover:opacity-90 active:scale-95 disabled:pointer-events-none disabled:opacity-40 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t('nav.importAssets')}</span>
          </button>
        )}

        {inKits && (
          <button
            type="button"
            disabled={writeDisabled}
            data-testid="floating-primary-action"
            onClick={() => triggerStudioAction('kit-create')}
            className="inline-flex h-9 items-center gap-1 rounded-full bg-[var(--accent)] px-4 text-xs font-semibold text-[var(--accent-fg)] transition-all duration-150 hover:opacity-90 active:scale-95 disabled:pointer-events-none disabled:opacity-40 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t('nav.newKit')}</span>
          </button>
        )}

        {inLibrary && (
          <button
            type="button"
            disabled={writeDisabled}
            data-testid="floating-primary-action"
            onClick={() => triggerStudioAction('solution-create')}
            className="inline-flex h-9 items-center gap-1 rounded-full bg-[var(--accent)] px-4 text-xs font-semibold text-[var(--accent-fg)] transition-all duration-150 hover:opacity-90 active:scale-95 disabled:pointer-events-none disabled:opacity-40 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t('nav.newRecipe')}</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setUtilityDrawerOpen(true)}
          title={t('nav.utilities')}
          aria-label={t('nav.utilities')}
          data-testid="utility-drawer-trigger"
          className="weft-glass relative flex h-9 w-9 items-center justify-center rounded-full text-[var(--text-secondary)] transition-all duration-150 hover:bg-[var(--bg-hover)]/70 hover:text-[var(--text-primary)] active:scale-95 cursor-pointer"
        >
          <Settings className="h-4 w-4" />
          <span
            data-testid="utility-status-dot"
            data-status={statusNeedsAttention ? 'attention' : 'ready'}
            className={`absolute right-1.5 top-1.5 h-[7px] w-[7px] rounded-full ${
              statusNeedsAttention ? 'bg-[var(--amber)]' : 'bg-[var(--emerald)]'
            }`}
          />
        </button>
      </div>
    </header>
  )
}
