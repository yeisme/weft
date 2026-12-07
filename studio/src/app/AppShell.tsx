import { useEffect, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Outlet, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { getAuthStatus } from '../api/endpoints/auth'
import { getHealth, getRepoStatus, listRepos } from '../api/endpoints/repos'
import { ShortcutsModal } from '../components/ui/ShortcutsModal'
import { AgentSidebar } from '../features/agent/AgentSidebar'
import { FloatingAgentOrb } from '../features/agent/FloatingAgentOrb'
import { GitDiffDrawer } from '../features/designer/GitDiffDrawer'
import { McpHubPanel } from '../features/mcp/McpHubPanel'
import { JobsDrawer } from '../features/repos/JobsDrawer'
import { host } from '../host'
import { queryKeys } from '../state/queryClient'
import { useUIStore } from '../state/ui'
import { CommandPalette } from './CommandPalette'
import { LeftCapsuleNav } from './LeftCapsuleNav'
import { buildOverviewUrl, buildRecipesUrl, buildTemplatesUrl } from './router'
import { UtilityDrawer } from './UtilityDrawer'

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    target.isContentEditable ||
    Boolean(target.closest('.cm-editor'))
  )
}

export function AppShell() {
  const capsuleExpanded = useUIStore((s) => s.capsuleExpanded)
  const toggleCapsuleExpanded = useUIStore((s) => s.toggleCapsuleExpanded)
  const utilityDrawerOpen = useUIStore((s) => s.utilityDrawerOpen)
  const setUtilityDrawerOpen = useUIStore((s) => s.setUtilityDrawerOpen)
  const setShortcutsOpen = useUIStore((s) => s.setShortcutsOpen)
  const gitDiffDrawer = useUIStore((s) => s.gitDiffDrawer)
  const openGitDiffDrawer = useUIStore((s) => s.openGitDiffDrawer)
  const closeGitDiffDrawer = useUIStore((s) => s.closeGitDiffDrawer)
  const setLastSolutionRoute = useUIStore((s) => s.setLastSolutionRoute)
  const setDaemonReadonly = useUIStore((s) => s.setDaemonReadonly)
  const setAuthLocked = useUIStore((s) => s.setAuthLocked)
  const agentMode = useUIStore((s) => s.agentMode)
  const agentSidebarWidth = useUIStore((s) => s.agentSidebarWidth)
  const toggleAgentSurface = useUIStore((s) => s.toggleAgentSurface)
  const mcpHubOpen = useUIStore((s) => s.mcpHubOpen)
  const setMcpHubOpen = useUIStore((s) => s.setMcpHubOpen)

  const navigate = useNavigate()
  const location = useLocation()
  const params = useParams<{ repo?: string }>()
  const [searchParams, setSearchParams] = useSearchParams()

  const inDesigner = location.pathname.startsWith('/s/')

  useEffect(() => {
    if (inDesigner) {
      setLastSolutionRoute(`${location.pathname}${location.search}`)
    }
  }, [inDesigner, location.pathname, location.search, setLastSolutionRoute])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === '?' && !e.metaKey && !e.ctrlKey && !e.altKey && !isEditableElement(e.target)) {
        e.preventDefault()
        setShortcutsOpen(!useUIStore.getState().shortcutsOpen)
      } else if (
        (e.metaKey || e.ctrlKey) &&
        !e.shiftKey &&
        e.key.toLowerCase() === 'b' &&
        !isEditableElement(e.target)
      ) {
        e.preventDefault()
        toggleCapsuleExpanded()
      } else if (
        (e.metaKey || e.ctrlKey) &&
        !e.shiftKey &&
        e.key.toLowerCase() === 'j'
      ) {
        e.preventDefault()
        toggleAgentSurface()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [setShortcutsOpen, toggleAgentSurface, toggleCapsuleExpanded])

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

  const handleRepoSelect = (nextRepoId: string) => {
    if (!nextRepoId) return
    if (location.pathname.startsWith('/templates') || location.pathname.startsWith('/library')) {
      const next = new URLSearchParams(searchParams)
      next.set('repo', nextRepoId)
      setSearchParams(next)
    } else if (location.pathname.startsWith('/overview')) {
      navigate(buildOverviewUrl({ repo: nextRepoId }))
    } else if (location.pathname.startsWith('/recipes')) {
      navigate(buildRecipesUrl({ repo: nextRepoId }))
    } else {
      navigate(buildTemplatesUrl({ repo: nextRepoId }))
    }
  }

  return (
    <div className="relative flex h-screen w-screen overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <LeftCapsuleNav
        repos={repos}
        activeRepoId={activeRepoId}
        status={statusQuery.data}
        onSelectRepo={handleRepoSelect}
      />

      <main
        style={{
          paddingRight: agentMode === 'docked' ? `${agentSidebarWidth + 24}px` : undefined,
        }}
        className={`min-h-0 min-w-0 flex-1 overflow-hidden transition-[padding] duration-200 ease-out ${
          capsuleExpanded ? 'pl-[220px]' : 'pl-[84px]'
        }`}
      >
        <Outlet context={{ activeRepoId, repos }} />
      </main>

      <FloatingAgentOrb activeRepoId={activeRepoId} />
      <AgentSidebar activeRepoId={activeRepoId} />
      <McpHubPanel open={mcpHubOpen} onClose={() => setMcpHubOpen(false)} />

      <UtilityDrawer
        open={utilityDrawerOpen}
        onClose={() => setUtilityDrawerOpen(false)}
        authStatus={authQuery.data}
        repoStatus={statusQuery.data}
        activeRepoId={activeRepoId}
        onOpenGitDiff={() => openGitDiffDrawer(activeRepoId)}
      />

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
