import { useEffect, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { NavLink, Outlet, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  Activity,
  ChevronLeft,
  ChevronRight,
  Command,
  Database,
  FileCode2,
  GitBranch,
  Images,
  Library,
  ShieldAlert,
  Workflow,
} from 'lucide-react'
import { getHealth, getRepoStatus, listRepos } from '../api/endpoints/repos'
import { Badge } from '../components/ui/Badge'
import { ThemeToggle } from '../components/ui/ThemeToggle'
import { JobsDrawer } from '../features/repos/JobsDrawer'
import { host } from '../host'
import { useDraftsStore } from '../state/drafts'
import { queryKeys } from '../state/queryClient'
import { useUIStore } from '../state/ui'
import { CommandPalette } from './CommandPalette'
import { buildLibraryUrl, buildRecipesUrl, buildReposUrl, buildVaultUrl } from './router'

export function AppShell() {
  const sidebarCollapsed = useUIStore((s) => s.sidebarCollapsed)
  const toggleSidebar = useUIStore((s) => s.toggleSidebar)
  const setCommandPaletteOpen = useUIStore((s) => s.setCommandPaletteOpen)
  const setJobsDrawerOpen = useUIStore((s) => s.setJobsDrawerOpen)
  const sseConnected = useUIStore((s) => s.sseConnected)
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const setDaemonReadonly = useUIStore((s) => s.setDaemonReadonly)
  const jobs = useUIStore((s) => s.jobs)
  const dirtyCount = useDraftsStore(
    (s) => Object.values(s.drafts).filter((d) => d.text !== d.baseText).length,
  )

  const navigate = useNavigate()
  const location = useLocation()
  const params = useParams<{ repo?: string }>()
  const [searchParams, setSearchParams] = useSearchParams()

  const healthQuery = useQuery({
    queryKey: queryKeys.health,
    queryFn: ({ signal }) => getHealth(signal),
    staleTime: 30_000,
  })

  useEffect(() => {
    if (healthQuery.data) {
      setDaemonReadonly(healthQuery.data.mode === 'ro' || healthQuery.data.role === 'readonly')
    }
  }, [healthQuery.data, setDaemonReadonly])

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

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-2.5 rounded-md px-2.5 py-2 text-xs font-medium transition-colors ${
      isActive
        ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
    }`

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Collapsible Left Icon Rail */}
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
                <div className="truncate text-[10px] text-[var(--text-muted)]">Prompt Workbench</div>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={toggleSidebar}
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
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
          <NavLink to={buildLibraryUrl({ repo: activeRepoId })} className={navLinkClass}>
            <Library className="h-4 w-4 shrink-0" />
            {!sidebarCollapsed && <span>Library</span>}
          </NavLink>

          <NavLink to={buildVaultUrl()} className={navLinkClass}>
            <Images className="h-4 w-4 shrink-0" />
            {!sidebarCollapsed && <span>Vault</span>}
          </NavLink>

          <NavLink to={buildRecipesUrl({ repo: activeRepoId })} className={navLinkClass}>
            <Workflow className="h-4 w-4 shrink-0" />
            {!sidebarCollapsed && <span>Recipes</span>}
          </NavLink>

          <div
            className={`flex items-center gap-2.5 rounded-md px-2.5 py-2 text-xs font-medium ${
              location.pathname.startsWith('/s/')
                ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                : 'text-[var(--text-muted)]'
            }`}
            title="Select a solution from Library to open Designer"
          >
            <FileCode2 className="h-4 w-4 shrink-0" />
            {!sidebarCollapsed && (
              <span className="flex flex-1 items-center justify-between">
                <span>Designer</span>
                {dirtyCount > 0 && <Badge tone="amber">{dirtyCount}</Badge>}
              </span>
            )}
          </div>

          <NavLink to={buildReposUrl()} className={navLinkClass}>
            <Database className="h-4 w-4 shrink-0" />
            {!sidebarCollapsed && <span>Repositories</span>}
          </NavLink>
        </nav>

        <div className="border-t border-[var(--border-hairline)] p-2">
          <button
            type="button"
            onClick={() => setJobsDrawerOpen(true)}
            className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <Activity className="h-4 w-4 shrink-0" />
            {!sidebarCollapsed && (
              <span className="flex flex-1 items-center justify-between">
                <span>Jobs</span>
                {runningJobsCount > 0 && <Badge tone="info">{runningJobsCount}</Badge>}
              </span>
            )}
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Control Bar */}
        <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-[var(--border-hairline)] bg-[var(--bg-panel)] px-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <label htmlFor="weft-repo-select" className="sr-only">
              Active repository
            </label>
            <select
              id="weft-repo-select"
              value={activeRepoId ?? ''}
              onChange={(e) => handleRepoSelect(e.target.value)}
              className="h-7 max-w-[220px] rounded-md border border-[var(--border-strong)] bg-[var(--bg-input)] px-2 text-xs font-medium text-[var(--text-primary)] focus:outline-none"
            >
              {repos.length === 0 ? (
                <option value="">No repositories</option>
              ) : (
                repos.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.display_label} ({r.id})
                  </option>
                ))
              )}
            </select>

            {statusQuery.data && (
              <div className="hidden items-center gap-1.5 md:flex">
                {statusQuery.data.git_branch && (
                  <Badge tone="neutral">
                    <GitBranch className="h-3 w-3" />
                    {statusQuery.data.git_branch}
                  </Badge>
                )}
                <Badge tone={statusQuery.data.validation_ok ? 'emerald' : 'amber'}>
                  {statusQuery.data.validation_ok ? 'Catalog Valid' : 'Needs Validation'}
                </Badge>
                {statusQuery.data.git_dirty && <Badge tone="amber">Dirty</Badge>}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            {daemonReadonly && (
              <Badge tone="amber" title="Daemon is running in read-only fallback mode">
                <ShieldAlert className="h-3 w-3" />
                Read-only
              </Badge>
            )}

            <span
              className={`h-2 w-2 rounded-full ${
                sseConnected ? 'bg-[var(--emerald)]' : 'bg-[var(--text-muted)]'
              }`}
              title={sseConnected ? 'Live SSE connected' : 'SSE disconnected'}
            />

            <button
              type="button"
              onClick={() => setCommandPaletteOpen(true)}
              className="inline-flex h-7 items-center gap-2 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-input)] px-2.5 text-xs text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <Command className="h-3 w-3" />
              <span className="hidden sm:inline">Command</span>
              <kbd className="rounded border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-1 text-[10px] text-[var(--text-muted)]">
                ⌘K
              </kbd>
            </button>

            <ThemeToggle />
          </div>
        </header>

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
    </div>
  )
}
