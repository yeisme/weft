import { useEffect, useMemo, useRef, useState } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import {
  Bot,
  Clapperboard,
  Compass,
  Globe,
  Images,
  LayoutDashboard,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Settings,
  Sparkles,
  Upload,
  Workflow,
} from 'lucide-react'
import type { RepoDTO, RepoStatusDTO } from '../api/types.gen'
import type { CustomSelectOption } from '../components/ui/CustomSelect'
import { useI18n } from '../i18n'
import { useUIStore, type StudioActionKind } from '../state/ui'
import {
  CapsuleQuickCreatePopover,
  CapsuleRepoPopover,
  type QuickCreateItem,
} from './CapsulePopovers'
import {
  buildDramaUrl,
  buildOverviewUrl,
  buildRecipesUrl,
  buildReposUrl,
  buildTemplatesUrl,
  buildVaultUrl,
} from './router'

interface LeftCapsuleNavProps {
  repos: RepoDTO[]
  activeRepoId?: string
  status?: RepoStatusDTO
  onSelectRepo: (repoId: string) => void
}

export function LeftCapsuleNav({
  repos,
  activeRepoId,
  status,
  onSelectRepo,
}: LeftCapsuleNavProps) {
  const { t } = useI18n()
  const location = useLocation()
  const navigate = useNavigate()

  const capsuleExpanded = useUIStore((s) => s.capsuleExpanded)
  const toggleCapsuleExpanded = useUIStore((s) => s.toggleCapsuleExpanded)
  const setCommandPaletteOpen = useUIStore((s) => s.setCommandPaletteOpen)
  const setUtilityDrawerOpen = useUIStore((s) => s.setUtilityDrawerOpen)
  const triggerStudioAction = useUIStore((s) => s.triggerStudioAction)
  const agentMode = useUIStore((s) => s.agentMode)
  const toggleAgentSurface = useUIStore((s) => s.toggleAgentSurface)
  const authLocked = useUIStore((s) => s.authLocked)
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)

  const [repoPopoverOpen, setRepoPopoverOpen] = useState(false)
  const [createPopoverOpen, setCreatePopoverOpen] = useState(false)
  const capsuleRef = useRef<HTMLElement>(null)

  useEffect(() => {
    if (!repoPopoverOpen && !createPopoverOpen) return
    const onMouseDown = (e: MouseEvent) => {
      if (capsuleRef.current && !capsuleRef.current.contains(e.target as Node)) {
        setRepoPopoverOpen(false)
        setCreatePopoverOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setRepoPopoverOpen(false)
        setCreatePopoverOpen(false)
      }
    }
    window.addEventListener('mousedown', onMouseDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('mousedown', onMouseDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [createPopoverOpen, repoPopoverOpen])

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

  const activeRepo = useMemo(
    () => repos.find((r) => r.id === activeRepoId),
    [activeRepoId, repos],
  )

  const statusNeedsAttention = Boolean(authLocked || daemonReadonly || status?.git_dirty)
  const writeDisabled = authLocked || daemonReadonly
  const path = location.pathname

  const navItems = [
    { id: 'overview', to: buildOverviewUrl({ repo: activeRepoId }), label: t('nav.overview'), icon: LayoutDashboard, active: path.startsWith('/overview') },
    { id: 'drama', to: buildDramaUrl(), label: t('nav.drama'), icon: Clapperboard, active: path === '/' || path.startsWith('/drama') || path.startsWith('/kits') },
    { id: 'templates', to: buildTemplatesUrl({ repo: activeRepoId }), label: t('nav.templates'), icon: Compass, active: path.startsWith('/templates') || path.startsWith('/library') || path.startsWith('/s/') },
    { id: 'vault', to: buildVaultUrl(), label: t('nav.vault'), icon: Images, active: path.startsWith('/vault') },
    { id: 'recipes', to: buildRecipesUrl({ repo: activeRepoId }), label: t('nav.recipes'), icon: Workflow, active: path.startsWith('/recipes') },
  ]

  const dispatchQuickCreate = (targetRoute: string, action: StudioActionKind) => {
    setCreatePopoverOpen(false)
    navigate(targetRoute)
    setTimeout(() => triggerStudioAction(action), 40)
  }

  const quickCreateItems: QuickCreateItem[] = [
    { id: 'create-drama', label: t('capsuleNav.newDrama'), icon: Clapperboard, disabled: writeDisabled, onSelect: () => dispatchQuickCreate(buildDramaUrl(), 'drama-create') },
    { id: 'import-vault', label: t('capsuleNav.importVault'), icon: Upload, disabled: writeDisabled, onSelect: () => dispatchQuickCreate(buildVaultUrl(), 'vault-import') },
    { id: 'create-template', label: t('capsuleNav.newTemplate'), icon: Sparkles, disabled: writeDisabled, onSelect: () => dispatchQuickCreate(buildTemplatesUrl({ repo: activeRepoId, tab: 'local' }), 'solution-create') },
    { id: 'add-remote', label: t('capsuleNav.addRemote'), icon: Globe, disabled: writeDisabled, onSelect: () => dispatchQuickCreate(buildTemplatesUrl({ repo: activeRepoId, tab: 'remotes' }), 'remote-add') },
    { id: 'import-pack', label: t('capsuleNav.importPack'), icon: Package, disabled: writeDisabled, onSelect: () => dispatchQuickCreate(buildTemplatesUrl({ repo: activeRepoId, tab: 'packs' }), 'pack-import') },
  ]

  const tooltipClass =
    'weft-glass weft-float pointer-events-none absolute left-full ml-3 whitespace-nowrap rounded-xl px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] opacity-0 transition-opacity duration-150 group-hover:opacity-100'

  return (
    <aside
      ref={capsuleRef}
      data-testid="left-capsule-nav"
      data-expanded={capsuleExpanded ? 'true' : 'false'}
      aria-label={t('capsuleNav.ariaLabel')}
      className={`weft-glass weft-float fixed bottom-3.5 left-3.5 top-3.5 z-40 flex flex-col justify-between rounded-[24px] py-3 transition-[width] duration-200 ease-out ${
        capsuleExpanded ? 'w-[196px] px-2.5' : 'w-[60px] px-2'
      }`}
    >
      <div className="space-y-3">
        <div className="relative flex items-center justify-between gap-1.5 px-0.5">
          <button
            type="button"
            data-testid="capsule-brand-repo-btn"
            onClick={() => {
              setCreatePopoverOpen(false)
              setRepoPopoverOpen((v) => !v)
            }}
            title={
              activeRepo
                ? `${t('topbar.activeRepo')}: ${activeRepo.display_label || activeRepo.id}`
                : 'Weft Studio'
            }
            className={`group flex min-w-0 items-center gap-2.5 rounded-2xl p-1 text-left transition-colors hover:bg-[var(--bg-hover)]/60 cursor-pointer ${
              capsuleExpanded ? 'flex-1' : 'mx-auto'
            }`}
          >
            <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-sm font-bold tracking-tight text-[var(--accent-fg)] shadow-sm">
              W
              <span
                className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-[var(--bg-panel)] ${
                  status?.git_dirty ? 'bg-[var(--amber)]' : 'bg-[var(--emerald)]'
                }`}
              />
            </span>
            {capsuleExpanded && (
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-semibold tracking-tight text-[var(--text-primary)]">
                  Weft
                </span>
                <span className="block truncate text-[10px] text-[var(--text-muted)]">
                  {activeRepo?.display_label || activeRepoId || t('topbar.noRepos')}
                </span>
              </span>
            )}
          </button>

          {capsuleExpanded && (
            <button
              type="button"
              data-testid="capsule-toggle-btn"
              onClick={toggleCapsuleExpanded}
              title={`${t('nav.collapseSidebar')} (⌘B)`}
              aria-label={t('nav.collapseSidebar')}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)]/70 hover:text-[var(--text-primary)] cursor-pointer"
            >
              <PanelLeftClose className="h-3.5 w-3.5" />
            </button>
          )}

          {repoPopoverOpen && (
            <CapsuleRepoPopover
              activeRepoId={activeRepoId}
              repoOptions={repoOptions}
              onSelectRepo={(nextId) => {
                onSelectRepo(nextId)
                setRepoPopoverOpen(false)
              }}
              onManageRepos={() => {
                setRepoPopoverOpen(false)
                navigate(buildReposUrl())
              }}
            />
          )}
        </div>

        <div className="mx-1.5 h-px bg-[var(--border-hairline)]" />

        <nav aria-label={t('capsuleNav.primarySpaces')} className="space-y-1.5">
          {navItems.map((item) => {
            const Icon = item.icon
            return (
              <NavLink
                key={item.id}
                to={item.to}
                data-testid={`capsule-nav-${item.id}`}
                aria-current={item.active ? 'page' : undefined}
                className={`group relative flex h-10 items-center rounded-2xl text-xs font-medium transition-all duration-150 ${
                  capsuleExpanded ? 'gap-3 px-3' : 'justify-center px-0'
                } ${
                  item.active
                    ? 'bg-[var(--accent)] font-semibold text-[var(--accent-fg)] shadow-sm'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/65 hover:text-[var(--text-primary)]'
                }`}
              >
                <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={item.active ? 2.1 : 1.85} />
                {capsuleExpanded && <span className="truncate">{item.label}</span>}
                {!capsuleExpanded && (
                  <span role="tooltip" className={tooltipClass}>
                    {item.label}
                  </span>
                )}
              </NavLink>
            )
          })}
        </nav>
      </div>

      <div className="relative space-y-1.5 pt-2">
        <div className="mx-1.5 mb-2 h-px bg-[var(--border-hairline)]" />

        {!capsuleExpanded && (
          <button
            type="button"
            data-testid="capsule-toggle-btn"
            onClick={toggleCapsuleExpanded}
            title={`${t('nav.expandSidebar')} (⌘B)`}
            aria-label={t('nav.expandSidebar')}
            className="group relative flex h-10 w-full items-center justify-center rounded-2xl text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)]/65 hover:text-[var(--text-primary)] cursor-pointer"
          >
            <PanelLeftOpen className="h-4 w-4" />
            <span className={tooltipClass}>{t('nav.expandSidebar')} (⌘B)</span>
          </button>
        )}

        <button
          type="button"
          data-testid="capsule-command-btn"
          onClick={() => setCommandPaletteOpen(true)}
          aria-label={t('topbar.command')}
          className={`group relative flex h-10 w-full items-center rounded-2xl text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)]/65 hover:text-[var(--text-primary)] cursor-pointer ${
            capsuleExpanded ? 'justify-between px-3' : 'justify-center'
          }`}
        >
          <span className="flex items-center gap-3">
            <Search className="h-[17px] w-[17px] shrink-0" />
            {capsuleExpanded && <span>{t('topbar.command')}</span>}
          </span>
          {capsuleExpanded && (
            <kbd className="rounded-md bg-[var(--bg-well)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
              ⌘K
            </kbd>
          )}
          {!capsuleExpanded && <span className={tooltipClass}>{t('topbar.command')} (⌘K)</span>}
        </button>

        <div className="relative">
          <button
            type="button"
            data-testid="capsule-quick-create-btn"
            aria-expanded={createPopoverOpen}
            aria-label={t('capsuleNav.quickCreate')}
            onClick={() => {
              setRepoPopoverOpen(false)
              setCreatePopoverOpen((v) => !v)
            }}
            className={`group relative flex h-10 w-full items-center rounded-2xl text-xs font-medium transition-colors cursor-pointer ${
              capsuleExpanded ? 'gap-3 px-3' : 'justify-center'
            } ${
              createPopoverOpen
                ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/65 hover:text-[var(--text-primary)]'
            }`}
          >
            <Plus className="h-[18px] w-[18px] shrink-0" />
            {capsuleExpanded && <span>{t('capsuleNav.quickCreate')}</span>}
            {!capsuleExpanded && !createPopoverOpen && (
              <span className={tooltipClass}>{t('capsuleNav.quickCreate')}</span>
            )}
          </button>

          {createPopoverOpen && <CapsuleQuickCreatePopover items={quickCreateItems} />}
        </div>

        <button
          type="button"
          data-testid="capsule-agent-trigger"
          onClick={toggleAgentSurface}
          aria-label={t('agent.orbTitle')}
          className={`group relative flex h-10 w-full items-center rounded-2xl text-xs font-medium transition-colors cursor-pointer ${
            capsuleExpanded ? 'justify-between px-3' : 'justify-center'
          } ${
            agentMode !== 'closed'
              ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/65 hover:text-[var(--text-primary)]'
          }`}
        >
          <span className="flex items-center gap-3">
            <Bot className="h-[17px] w-[17px] shrink-0 text-[var(--pal-amber)]" />
            {capsuleExpanded && <span>Agent</span>}
          </span>
          {capsuleExpanded && (
            <kbd className="rounded-md bg-[var(--bg-well)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
              ⌘J
            </kbd>
          )}
          {!capsuleExpanded && <span className={tooltipClass}>{t('agent.orbTitle')}</span>}
        </button>

        <button
          type="button"
          data-testid="utility-drawer-trigger"
          onClick={() => setUtilityDrawerOpen(true)}
          aria-label={t('nav.utilities')}
          className={`group relative flex h-10 w-full items-center rounded-2xl text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)]/65 hover:text-[var(--text-primary)] cursor-pointer ${
            capsuleExpanded ? 'gap-3 px-3' : 'justify-center'
          }`}
        >
          <span className="relative flex items-center justify-center">
            <Settings className="h-[17px] w-[17px] shrink-0" />
            <span
              data-testid="utility-status-dot"
              data-status={statusNeedsAttention ? 'attention' : 'ready'}
              className={`absolute -right-1 -top-1 h-[7px] w-[7px] rounded-full ${
                statusNeedsAttention ? 'bg-[var(--amber)]' : 'bg-[var(--emerald)]'
              }`}
            />
          </span>
          {capsuleExpanded && <span className="truncate">{t('nav.utilities')}</span>}
          {!capsuleExpanded && <span className={tooltipClass}>{t('nav.utilities')}</span>}
        </button>
      </div>
    </aside>
  )
}
