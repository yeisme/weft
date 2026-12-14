import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { CheckSquare, Hammer, LayoutGrid } from 'lucide-react'
import { PackBoxIcon } from '../components/icons/WeftIcons'
import { useI18n } from '../i18n'
import { useShellT } from '../i18n/m18ShellCopy'

export interface PinnedSpacesGridProps {
  totalAssets?: number
  projectsCount: number
  openTasksCount: number
  monetizedCount: number
  isAllActive: boolean
  isBuildActive: boolean
  isTasksActive: boolean
  isMonetizeActive: boolean
  onNavigate?: () => void
}

interface SpaceTile {
  key: string
  to: string
  label: string
  count?: number
  active: boolean
  chartVar: string
  icon: ReactNode
}

export function PinnedSpacesGrid({
  totalAssets,
  projectsCount,
  openTasksCount,
  monetizedCount,
  isAllActive,
  isBuildActive,
  isTasksActive,
  isMonetizeActive,
  onNavigate,
}: PinnedSpacesGridProps) {
  const { t } = useI18n()
  const st = useShellT()

  const tiles: SpaceTile[] = [
    {
      key: 'all',
      to: '/library',
      label: t('nav.all'),
      count: totalAssets,
      active: isAllActive,
      chartVar: 'var(--chart-1)',
      icon: <LayoutGrid className="h-3.5 w-3.5" />,
    },
    {
      key: 'build',
      to: '/build',
      label: t('nav.build'),
      count: projectsCount,
      active: isBuildActive,
      chartVar: 'var(--chart-2)',
      icon: <Hammer className="h-3.5 w-3.5" />,
    },
    {
      key: 'tasks',
      to: '/tasks',
      label: t('nav.tasks'),
      count: openTasksCount,
      active: isTasksActive,
      chartVar: 'var(--chart-3)',
      icon: <CheckSquare className="h-3.5 w-3.5" />,
    },
    {
      key: 'monetize',
      to: '/monetize',
      label: t('nav.monetize'),
      count: monetizedCount,
      active: isMonetizeActive,
      chartVar: 'var(--chart-4)',
      icon: <PackBoxIcon size={14} />,
    },
  ]

  return (
    <div role="group" aria-label={st('pinnedSpacesLabel')} className="grid grid-cols-2 gap-1.5">
      {tiles.map((tile) => (
        <Link
          key={tile.key}
          to={tile.to}
          aria-current={tile.active ? 'page' : undefined}
          onClick={() => onNavigate?.()}
          style={{
            backgroundColor: `color-mix(in srgb, ${tile.chartVar} 12%, var(--bg-surface))`,
          }}
          className={`flex min-h-[64px] flex-col justify-between rounded-[var(--radius-card,14px)] p-2.5 transition-[box-shadow,transform] duration-[var(--dur-micro)] active:scale-[0.98] ${
            tile.active
              ? 'ring-[1.5px] ring-inset ring-[var(--ink)] shadow-[var(--shadow-card)]'
              : 'hover:shadow-[var(--shadow-card)]'
          }`}
        >
          <div className="flex items-center justify-between gap-1">
            <span style={{ color: tile.chartVar }} className="flex shrink-0 items-center">
              {tile.icon}
            </span>
            {tile.count !== undefined && (
              <span className="font-mono text-[15px] leading-none font-semibold tabular-nums text-[var(--ink)]">
                {tile.count.toLocaleString()}
              </span>
            )}
          </div>
          <span className="truncate text-[11px] leading-tight font-medium text-[var(--ink-2)]">
            {tile.label}
          </span>
        </Link>
      ))}
    </div>
  )
}
