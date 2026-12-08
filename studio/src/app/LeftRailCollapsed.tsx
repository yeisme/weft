import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import {
  BarChart3,
  CheckSquare,
  Cpu,
  Hammer,
  Inbox,
  Layers,
  LayoutGrid,
  PanelLeftOpen,
  Plus,
  Tag,
} from 'lucide-react'
import { PackBoxIcon, WeftMarkIcon } from '../components/icons/WeftIcons'
import { useI18n } from '../i18n'
import { useUIStore } from '../state/ui'
import { buildLibraryUrl, parseLibraryUrlParams } from './router'

interface CollapsedNavItem {
  id: string
  label: string
  active: boolean
  icon: React.ReactNode
  onClick: () => void
}

function CollapsedIconButton({ item }: { item: CollapsedNavItem }) {
  return (
    <div className="group relative flex items-center justify-center">
      <button
        type="button"
        data-testid={`collapsed-nav-${item.id}`}
        aria-label={item.label}
        aria-current={item.active ? 'page' : undefined}
        title={item.label}
        onClick={item.onClick}
        className={`flex h-9 w-9 items-center justify-center rounded-[11px] border transition-all duration-150 active:scale-[0.96] cursor-pointer ${
          item.active
            ? 'border-[var(--line)] bg-[var(--bg-surface)] text-[var(--ink)] shadow-xs'
            : 'border-transparent text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
        }`}
      >
        {item.icon}
      </button>
      <span
        role="tooltip"
        className="weft-glass-float pointer-events-none absolute left-full z-50 ml-2.5 hidden whitespace-nowrap rounded-[9px] px-2.5 py-1 text-[11px] font-medium text-[var(--ink)] group-hover:flex group-focus-within:flex"
      >
        {item.label}
      </span>
    </div>
  )
}

export function LeftRailCollapsed() {
  const { t } = useI18n()
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const urlParams = parseLibraryUrlParams(searchParams)

  const toggleSidebar = useUIStore((s) => s.toggleSidebar)
  const openCaptureModal = useUIStore((s) => s.openCaptureModal)
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)

  const isLibrary = location.pathname === '/' || location.pathname === '/library'
  const q = urlParams.q ?? ''

  const vaultItems: readonly CollapsedNavItem[] = [
    {
      id: 'all',
      label: t('nav.all'),
      active: isLibrary && q !== 'stage:spark',
      icon: <Layers className="h-4 w-4" />,
      onClick: () => navigate('/library'),
    },
    {
      id: 'sparks',
      label: t('nav.sparks'),
      active: isLibrary && q === 'stage:spark',
      icon: <Inbox className="h-4 w-4" />,
      onClick: () => navigate(buildLibraryUrl({ q: 'stage:spark' })),
    },
    {
      id: 'tags',
      label: t('nav.tags'),
      active: location.pathname === '/tags',
      icon: <Tag className="h-4 w-4" />,
      onClick: () => navigate('/tags'),
    },
  ]

  const creatorItems: readonly CollapsedNavItem[] = [
    {
      id: 'tasks',
      label: t('nav.tasks'),
      active: location.pathname === '/tasks',
      icon: <CheckSquare className="h-4 w-4" />,
      onClick: () => navigate('/tasks'),
    },
    {
      id: 'topics',
      label: t('nav.topics'),
      active: location.pathname === '/topics',
      icon: <LayoutGrid className="h-4 w-4" />,
      onClick: () => navigate('/topics'),
    },
    {
      id: 'build',
      label: t('nav.build'),
      active: location.pathname.startsWith('/build'),
      icon: <Hammer className="h-4 w-4" />,
      onClick: () => navigate('/build'),
    },
    {
      id: 'monetize',
      label: t('nav.monetize'),
      active: location.pathname === '/monetize',
      icon: <PackBoxIcon size={16} />,
      onClick: () => navigate('/monetize'),
    },
    {
      id: 'insights',
      label: t('nav.insights'),
      active: location.pathname === '/insights',
      icon: <BarChart3 className="h-4 w-4" />,
      onClick: () => navigate('/insights'),
    },
    {
      id: 'ai',
      label: t('nav.aiMcp'),
      active: location.pathname === '/ai',
      icon: <Cpu className="h-4 w-4" />,
      onClick: () => navigate('/ai'),
    },
  ]

  return (
    <aside
      data-testid="left-rail-collapsed"
      aria-label={t('nav.workspace')}
      className="weft-glass relative z-20 flex h-full w-[60px] shrink-0 flex-col items-center justify-between overflow-visible rounded-[16px] py-2.5 select-none"
    >
      {/* Top Weft mark */}
      <button
        type="button"
        title="Weft"
        aria-label="Weft"
        onClick={() => navigate('/library')}
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-[var(--accent)] text-[var(--accent-fg)] shadow-xs transition-transform active:scale-[0.96] cursor-pointer"
      >
        <WeftMarkIcon size={15} />
      </button>

      {/* Primary navigation icon stack */}
      <nav className="flex flex-1 flex-col items-center gap-1.5 py-3">
        {vaultItems.map((item) => (
          <CollapsedIconButton key={item.id} item={item} />
        ))}

        <div className="my-1 h-px w-6 bg-[var(--line)]" />

        {creatorItems.map((item) => (
          <CollapsedIconButton key={item.id} item={item} />
        ))}
      </nav>

      {/* Bottom quick capture & expand toggle */}
      <div className="flex flex-col items-center gap-1.5">
        {!daemonReadonly && (
          <CollapsedIconButton
            item={{
              id: 'capture',
              label: `${t('query.capture')} (⌘N)`,
              active: false,
              icon: <Plus className="h-4 w-4" />,
              onClick: () => openCaptureModal('local'),
            }}
          />
        )}
        <div className="group relative flex items-center justify-center">
          <button
            type="button"
            data-testid="left-rail-expand-btn"
            aria-label={t('nav.expandSidebar')}
            title={t('nav.expandSidebar')}
            onClick={toggleSidebar}
            className="flex h-8 w-8 items-center justify-center rounded-[10px] border border-transparent text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
          >
            <PanelLeftOpen className="h-4 w-4" />
          </button>
          <span
            role="tooltip"
            className="weft-glass-float pointer-events-none absolute left-full z-50 ml-2.5 hidden whitespace-nowrap rounded-[9px] px-2.5 py-1 text-[11px] font-medium text-[var(--ink)] group-hover:flex group-focus-within:flex"
          >
            {t('nav.expandSidebar')}
          </span>
        </div>
      </div>
    </aside>
  )
}
