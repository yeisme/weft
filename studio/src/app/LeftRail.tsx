import type { ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useLocation, useNavigate } from 'react-router-dom'
import { PanelLeftClose } from 'lucide-react'
import { getVaultFacets } from '../api/endpoints/vault'
import { WeftMarkIcon } from '../components/icons/WeftIcons'
import { Tooltip } from '../components/ui/Tooltip'
import { TrashDock } from '../features/vault/trash/TrashDock'
import { useI18n } from '../i18n'
import { queryKeys } from '../state/queryClient'
import { useUIStore } from '../state/ui'
import { formatShortcutKeys, usePlatformInfo } from './platform'
import { RailPages } from './rail/RailPages'
import { railOf } from './rail/rails'
import { useRailIndicator } from './useRailIndicator'
import { UserSyncFooter } from './UserSyncFooter'
import './rail/rail.css'

export interface LeftRailProps {
  /** `sheet` is the phone drawer: same content as `pinned`, minus the collapse control and resizer. */
  mode?: 'pinned' | 'sheet'
  width?: number
  resizing?: boolean
  resizer?: ReactNode
  onClosePeek?: () => void
}

/** The side bar: the pages of Weft on top, then what is inside the one you are in, then the trash and who you are. */
export function LeftRail({ mode = 'pinned', width, resizing = false, resizer, onClosePeek }: LeftRailProps) {
  const zh = useI18n().locale === 'zh-CN'
  const platform = usePlatformInfo()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const toggleSidebar = useUIStore((s) => s.toggleSidebar)
  const leftDrawerWidth = useUIStore((s) => s.leftDrawerWidth)
  const readOnly = useUIStore((s) => s.daemonReadonly)
  const rail = railOf(pathname)
  const markerRef = useRailIndicator('vertical', mode)
  const facets = useQuery({ queryKey: queryKeys.vaultFacets, queryFn: ({ signal }) => getVaultFacets(signal), staleTime: 15_000 }).data
  const collapseLabel = zh ? '收起左侧栏' : 'Collapse left sidebar'

  const content = (
    <>
      <div data-testid="left-rail-header" className={`relative z-10 flex shrink-0 items-center justify-between gap-1 ${
        mode === 'pinned' ? `weft-titlebar-drag h-[52px] ${platform.isDesktopMac ? 'pl-0 pr-2.5' : 'pl-[18px] pr-2.5'}` : 'h-[56px] pl-[18px] pr-14'}`}>
        <div className="flex min-w-0 items-center">
          {mode === 'pinned' && (
            <div aria-hidden="true" data-testid="left-rail-mac-drag-strip" className={`weft-mac-traffic-strip weft-titlebar-drag shrink-0 ${
              platform.isDesktopMac ? '!block h-[52px] w-[max(var(--mygo-titlebar-inset-left,78px),78px)]' : ''}`} />
          )}
          <button type="button" onClick={() => navigate('/library')} className="flex min-w-0 cursor-pointer items-center gap-2 text-[16px] font-semibold tracking-[-0.03em] text-[var(--ink)]">
            <WeftMarkIcon size={20} className="shrink-0" />
            <span className="truncate">Weft</span>
          </button>
        </div>
        {mode !== 'sheet' && (
          <Tooltip label={collapseLabel} keys={formatShortcutKeys(['mod', 'B'], platform.platform)} side="bottom">
            <button type="button" data-testid="left-rail-collapse-btn" aria-label={collapseLabel} onClick={toggleSidebar} className="weft-icon-btn">
              <PanelLeftClose size={16} strokeWidth={1.75} />
            </button>
          </Tooltip>
        )}
      </div>

      <RailPages counts={{}} />

      <nav className="relative min-h-0 flex-1 overflow-y-auto px-2 pt-1 pb-4" aria-label={zh ? rail.zh : rail.en}>
        <span ref={markerRef} aria-hidden="true" className="weft-rail-indicator" />
        <rail.Content />
      </nav>

      <div className="weft-rail-foot">
        <TrashDock count={facets?.trash_count} active={pathname === '/trash'} readOnly={readOnly} />
        <UserSyncFooter assetCount={facets?.total} onNavigate={mode === 'sheet' ? undefined : onClosePeek} />
      </div>
    </>
  )

  if (mode === 'sheet') return <div data-testid="left-rail" className="weft-rail flex h-full w-full flex-col overflow-hidden select-none">{content}</div>

  return (
    <aside data-testid="left-rail" data-resizing={resizing ? 'true' : undefined} style={{ width: `${width ?? leftDrawerWidth}px` }}
      className="weft-rail relative flex h-full shrink-0 flex-col overflow-hidden rounded-none select-none transition-none">
      {content}
      {resizer}
    </aside>
  )
}
