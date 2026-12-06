import { useEffect, useMemo, useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import { NavLink, Outlet, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  Activity,
  ChevronLeft,
  ChevronRight,
  Database,
  FileCode2,
  Images,
  Library,
  Workflow,
} from 'lucide-react'
import { getAuthStatus } from '../api/endpoints/auth'
import { getHealth, getRepoStatus, listRepos } from '../api/endpoints/repos'
import { AuthBanner } from '../components/ui/AuthBanner'
import { Badge } from '../components/ui/Badge'
import { ShortcutsModal } from '../components/ui/ShortcutsModal'
import { GitDiffDrawer } from '../features/designer/GitDiffDrawer'
import { JobsDrawer } from '../features/repos/JobsDrawer'
import { host } from '../host'
import { useI18n } from '../i18n'
import { useDraftsStore } from '../state/drafts'
import { queryKeys } from '../state/queryClient'
import { useUIStore } from '../state/ui'
import { CommandPalette } from './CommandPalette'
import { buildLibraryUrl, buildRecipesUrl, buildReposUrl, buildVaultUrl } from './router'
import { TopBar } from './TopBar'

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable ||
    Boolean(target.closest('.cm-editor'))
  )
}

export function AppShell() {
  const { t } = useI18n()
  const sidebarCollapsed = useUIStore((s) => s.sidebarCollapsed)
  const toggleSidebar = useUIStore((s) => s.toggleSidebar)
  const setSidebarCollapsed = useUIStore((s) => s.setSidebarCollapsed)
  const setJobsDrawerOpen = useUIStore((s) => s.setJobsDrawerOpen)
  const setShortcutsOpen = useUIStore((s) => s.setShortcutsOpen)
  const gitDiffDrawer = useUIStore((s) => s.gitDiffDrawer)
  const openGitDiffDrawer = useUIStore((s) => s.openGitDiffDrawer)
  const closeGitDiffDrawer = useUIStore((s) => s.closeGitDiffDrawer)
  const lastSolutionRoute = useUIStore((s) => s.lastSolutionRoute)
  const setLastSolutionRoute = useUIStore((s) => s.setLastSolutionRoute)
  const setDaemonReadonly = useUIStore((s) => s.setDaemonReadonly)
  const setAuthLocked = useUIStore((s) => s.setAuthLocked)
  const jobs = useUIStore((s) => s.jobs)
  const dirtyCount = useDraftsStore(
    (s) => Object.values(s.drafts).filter((d) => d.text !== d.baseText).length,
  )

  const navigate = useNavigate()
  const location = useLocation()
  const params = useParams<{ repo?: string }>()
  const [searchParams, setSearchParams] = useSearchParams()

  const inDesigner = location.pathname.startsWith('/s/')
  const prevInDesignerRef = useRef(false)

  useEffect(() => {
    if (inDesigner) {
      setLastSolutionRoute(`${location.pathname}${location.search}`)
      if (!prevInDesignerRef.current) {
        setSidebarCollapsed(true)
      }
    }
    prevInDesignerRef.current = inDesigner
  }, [inDesigner, location.pathname, location.search, setLastSolutionRoute, setSidebarCollapsed])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === '?' && !e.metaKey && !e.ctrlKey && !e.altKey && !isEditableElement(e.target)) {
        e.preventDefault()
        setShortcutsOpen(!useUIStore.getState().shortcutsOpen)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [setShortcutsOpen])

  const healthQuery = useQuery({
    queryKey: queryKeys.health,
    queryFn: ({ signal }) => getHealth(signal),
    staleTime: 30_000,
  })

  const authQuery = useQuery({
    queryKey: queryKeys.authStatus,
    queryFn: ({ signal }) => getAuthStatus(signal),
    staleTime: 30_000,
  })

  useEffect(() => {
    const healthRo =
      healthQuery.data?.mode === 'ro' || healthQuery.data?.role === 'readonly'
    const authRo = Boolean(authQuery.data?.readonly_mode)
    setDaemonReadonly(Boolean(healthRo || authRo))
    setAuthLocked(Boolean(authQuery.data?.auth_required && !authQuery.data?.authenticated))
  }, [authQuery.data, healthQuery.data, setAuthLocked, setDaemonReadonly])

  useEffect(() => {
    return host.onHostEvent((event) => {
      if (event.type === 'capsule.handoff' && event.route) {
        navigate(event.route)
      }
    })
  }, [navigate])

  const reposQuery = useQuery({
    queryKey: queryKeys.repos,
    queryFn: ({ signal }) => listRepos(signal),
  })

  const repos = useMemo(() => reposQuery.data?.items ?? [], [reposQuery.data?.items])
  const urlRepo = params.repo || searchParams.get('repo') || undefined
  const activeRepoId = useMemo(() => {
    if (urlRepo && repos.some((r) => r.id === urlRepo)) return urlRepo
    if (urlRepo) return urlRepo
    return repos[0]?.id
  }, [repos, urlRepo])

  const statusQuery = useQuery({
    queryKey: queryKeys.repoStatus(activeRepoId ?? ''),
    queryFn: ({ signal }) => getRepoStatus(activeRepoId!, signal),
    enabled: Boolean(activeRepoId),
    staleTime: 20_000,
  })

  const runningJobsCount = useMemo(
    () =>
      Object.values(jobs).filter((j) => j.state === 'queued' || j.state === 'running').length,
    [jobs],
  )

  const handleRepoSelect = (nextRepoId: string) => {
    if (location.pathname.startsWith('/library')) {
      const next = new URLSearchParams(searchParams)
      next.set('repo', nextRepoId)
      setSearchParams(next)
    } else if (location.pathname.startsWith('/recipes')) {
      navigate(buildRecipesUrl({ repo: nextRepoId }))
    } else {
      navigate(buildLibraryUrl({ repo: nextRepoId }))
    }
  }

  const handleOpenDesignerNav = () => {
    navigate(lastSolutionRoute || buildLibraryUrl({ repo: activeRepoId }))
  }

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-2.5 rounded-md px-2.5 py-2 text-xs font-medium transition-colors ${
      isActive
        ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
    }`

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <aside
        className={`flex shrink-0 flex-col border-r border-[var(--border-hairline)] bg-[var(--bg-panel)] transition-[width] duration-150 ${
          sidebarCollapsed ? 'w-14' : 'w-52'
        }`}
      >
        <div className="flex h-12 items-center justify-between border-b border-[var(--border-hairline)] px-3">
          <div className="flex items-center gap-2 overflow-hidden">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] font-mono text-xs font-bold tracking-tight">
              W
            </div>
            {!sidebarCollapsed && (
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold tracking-tight">Weft Studio</div>
                <div className="truncate text-[10px] text-[var(--text-muted)]">
                  {t('brand.subtitle')}
                </div>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={toggleSidebar}
            title={sidebarCollapsed ? t('nav.expandSidebar') : t('nav.collapseSidebar')}
            aria-label="Toggle navigation rail"
            className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            {sidebarCollapsed ? (
              <ChevronRight className="h-3.5 w-3.5" />
            ) : (
              <ChevronLeft className="h-3.5 w-3.5" />
            )}
          </button>
        </div>

        <nav className="flex flex-1 flex-col gap-1 p-2">
          <NavLink
            to={buildLibraryUrl({ repo: activeRepoId })}
            className={navLinkClass}
            title={sidebarCollapsed ? t('nav.library') : undefined}
          >
            <Library className="h-4 w-4 shrink-0" />
            {!sidebarCollapsed && <span>{t('nav.library')}</span>}
          </NavLink>

          <NavLink
            to={buildVaultUrl()}
            className={navLinkClass}
            title={sidebarCollapsed ? t('nav.vault') : undefined}
          >
            <Images className="h-4 w-4 shrink-0" />
            {!sidebarCollapsed && <span>{t('nav.vault')}</span>}
          </NavLink>

          <NavLink
            to={buildRecipesUrl({ repo: activeRepoId })}
            className={navLinkClass}
            title={sidebarCollapsed ? t('nav.recipes') : undefined}
          >
            <Workflow className="h-4 w-4 shrink-0" />
            {!sidebarCollapsed && <span>{t('nav.recipes')}</span>}
          </NavLink>

          <button
            type="button"
            onClick={handleOpenDesignerNav}
            title={t('nav.designerTooltip')}
            className={`relative flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-xs font-medium transition-colors cursor-pointer ${
              inDesigner
                ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
            }`}
          >
            <FileCode2 className="h-4 w-4 shrink-0" />
            {!sidebarCollapsed ? (
              <span className="flex flex-1 items-center justify-between">
                <span>{t('nav.designer')}</span>
                {dirtyCount > 0 && <Badge tone="amber">{dirtyCount}</Badge>}
              </span>
            ) : (
              dirtyCount > 0 && (
                <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[var(--amber)]" />
              )
            )}
          </button>

          <NavLink
            to={buildReposUrl()}
            className={navLinkClass}
            title={sidebarCollapsed ? t('nav.repos') : undefined}
          >
            <Database className="h-4 w-4 shrink-0" />
            {!sidebarCollapsed && <span>{t('nav.repos')}</span>}
          </NavLink>
        </nav>

        <div className="border-t border-[var(--border-hairline)] p-2">
          <button
            type="button"
            onClick={() => setJobsDrawerOpen(true)}
            title={sidebarCollapsed ? t('nav.jobs') : undefined}
            className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <Activity className="h-4 w-4 shrink-0" />
            {!sidebarCollapsed && (
              <span className="flex flex-1 items-center justify-between">
                <span>{t('nav.jobs')}</span>
                {runningJobsCount > 0 && <Badge tone="info">{runningJobsCount}</Badge>}
              </span>
            )}
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          repos={repos}
          activeRepoId={activeRepoId}
          status={statusQuery.data}
          onSelectRepo={handleRepoSelect}
          onOpenGitDiff={() => openGitDiffDrawer(activeRepoId)}
        />
        <AuthBanner authStatus={authQuery.data} />
        <main className="min-h-0 flex-1 overflow-hidden">
          <Outlet context={{ activeRepoId, repos }} />
        </main>
      </div>

      <CommandPalette
        activeRepoId={activeRepoId}
        repos={repos}
        onSelectRepo={handleRepoSelect}
      />
      <JobsDrawer />
      <GitDiffDrawer
        open={gitDiffDrawer.open}
        repoId={gitDiffDrawer.repoId ?? activeRepoId}
        path={gitDiffDrawer.path}
        onClose={closeGitDiffDrawer}
      />
      <ShortcutsModal />
    </div>
  )
}
