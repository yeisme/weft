import { useContext, useMemo, type ReactNode } from 'react'
import { QueryClientContext } from '@tanstack/react-query'
import { CheckSquare, Hammer, LayoutGrid } from 'lucide-react'
import type { ListCollectionsResponse } from '../api/types.gen'
import { PackBoxIcon } from '../components/icons/WeftIcons'
import {
  extractFolderPreviewIds,
  FanningFolderCard,
  type CollectionWithPreviews,
} from '../features/vault/FanningFolderCard'
import { useI18n } from '../i18n'
import { useShellT } from '../i18n/m18ShellCopy'
import { queryKeys } from '../state/queryClient'

export type PinnedSpaceKey = 'all' | 'build' | 'tasks' | 'monetize'

export interface PinnedSpacesGridProps {
  totalAssets?: number
  projectsCount: number
  openTasksCount: number
  monetizedCount: number
  isAllActive: boolean
  isBuildActive: boolean
  isTasksActive: boolean
  isMonetizeActive: boolean
  spacePreviews?: Partial<Record<PinnedSpaceKey, readonly string[]>>
  onNavigate?: () => void
}

interface SpaceTile {
  key: PinnedSpaceKey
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
  spacePreviews,
  onNavigate,
}: PinnedSpacesGridProps) {
  const { t } = useI18n()
  const st = useShellT()
  const queryClient = useContext(QueryClientContext)

  const cachedCollections = queryClient?.getQueryData<ListCollectionsResponse>(
    queryKeys.vaultCollectionsAll,
  )?.items as CollectionWithPreviews[] | undefined

  const explicitAllPreviews = spacePreviews?.all

  const inferredAllPreviews = useMemo(() => {
    if (explicitAllPreviews) return explicitAllPreviews
    if (!cachedCollections?.length) return []
    const seen = new Set<string>()
    const out: string[] = []
    for (const col of cachedCollections) {
      for (const id of extractFolderPreviewIds(col)) {
        if (!seen.has(id)) {
          seen.add(id)
          out.push(id)
          if (out.length >= 3) return out
        }
      }
    }
    return out
  }, [cachedCollections, explicitAllPreviews])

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
      to: '/share',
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
        <FanningFolderCard
          key={tile.key}
          testId={`pinned-space-card-${tile.key}`}
          variant="compact"
          to={tile.to}
          name={tile.label}
          count={tile.count}
          active={tile.active}
          color={tile.chartVar}
          icon={tile.icon}
          previewAssetIds={
            tile.key === 'all' ? inferredAllPreviews : (spacePreviews?.[tile.key] ?? [])
          }
          onClick={() => onNavigate?.()}
        />
      ))}
    </div>
  )
}
