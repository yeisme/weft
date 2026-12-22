import { useCallback, useMemo, useRef } from 'react'
import { Columns2, ListChecks, ListFilter } from 'lucide-react'
import type { AssetDTO, AssetSortMode } from '../../api/types.gen'
import { Tooltip } from '../../components/ui/Tooltip'
import { useI18n } from '../../i18n'
import { useGalleryCraftT } from '../../i18n/galleryCraftCopy'
import { useUIStore, type LibraryViewMode } from '../../state/ui'
import { LibraryColorRibbon } from './LibraryColorRibbon'
import {
  clearLibraryFilterPredicates,
  countActiveLibraryFilters,
  LibraryFilterPopover,
} from './LibraryFilterPopover'
import { LibraryToolbarControls } from './LibraryToolbarControls'
import { parseQueryTokens, toggleQueryPredicate } from './querySyntax'
import './libraryWorkspace.css'

const MEDIA_TABS = [
  ['', '全部', 'All'],
  ['image', '图片', 'Images'],
  ['video', '视频', 'Video'],
  ['audio', '音频', 'Audio'],
  ['document', '文档', 'Docs'],
  ['interactive', '交互', 'Interactive'],
] as const

export interface LibraryWorkspaceBarProps {
  items: AssetDTO[]
  query: string
  sort?: AssetSortMode
  onChangeQuery: (q: string) => void
  onChangeSort?: (sort: AssetSortMode) => void
  viewMode: LibraryViewMode
  onChangeViewMode: (mode: LibraryViewMode) => void
  frameless: boolean
  onToggleFrameless: () => void
  kbdHintOpen: boolean
  onToggleKbdHint: () => void
  unfiledCount?: number
  onOpenTriage?: () => void
}

export function LibraryWorkspaceBar({
  items,
  query,
  sort = 'newest',
  onChangeQuery,
  onChangeSort,
  viewMode,
  onChangeViewMode,
  frameless,
  onToggleFrameless,
  kbdHintOpen,
  onToggleKbdHint,
  unfiledCount = 0,
  onOpenTriage,
}: LibraryWorkspaceBarProps) {
  const { locale, t } = useI18n()
  const gc = useGalleryCraftT()
  const zh = locale === 'zh-CN'
  const selected = useUIStore((s) => s.selectedAssetId)
  const checked = useUIStore((s) => s.selectedAssetIds)
  const readonly = useUIStore((s) => s.daemonReadonly)
  const filterStripOpen = useUIStore((s) => s.filterStripOpen)
  const toggleFilterStrip = useUIStore((s) => s.toggleFilterStrip)
  const filterBtnRef = useRef<HTMLButtonElement>(null)

  const tokens = useMemo(() => parseQueryTokens(query), [query])
  const isPositiveType = (token: (typeof tokens)[number]) =>
    token.isPredicate && token.field === 'type' && !token.negated
  const activeKind = tokens.find(isPositiveType)?.value.toLowerCase() ?? ''

  const activeFilterCount = useMemo(
    () => countActiveLibraryFilters(query, sort),
    [query, sort],
  )

  const handleToggleFilter = () => {
    const opening = !filterStripOpen
    if (opening && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('weft:close-popovers', { detail: { except: 'filter' } }))
    }
    toggleFilterStrip()
  }

  const closeFilterPopover = useCallback(() => {
    if (useUIStore.getState().filterStripOpen) {
      useUIStore.getState().toggleFilterStrip()
    }
  }, [])

  const handleCompare = () => {
    const byId = new Map(items.map((item) => [item.id, item]))
    const ids = checked.length ? checked : selected ? [selected] : []
    useUIStore.getState().openAssetComparison(ids.flatMap((id) => byId.get(id) ?? []))
  }

  return (
    <div className="weft-library-bar" data-testid="library-workspace-bar">
      <div className="library-tools">
        <div
          role="group"
          className="library-types"
          aria-label={zh ? '按媒体类型筛选' : 'Filter by media type'}
        >
          {MEDIA_TABS.map(([id, cn, en]) => (
            <button
              type="button"
              key={id}
              data-testid={`library-type-${id || 'all'}`}
              aria-pressed={id === activeKind}
              onClick={() => {
                if (id === activeKind) return
                onChangeQuery(
                  id
                    ? toggleQueryPredicate(query, 'type', id)
                    : tokens
                        .filter((token) => !isPositiveType(token))
                        .map((token) => token.raw)
                        .join(' '),
                )
              }}
            >
              {zh ? cn : en}
            </button>
          ))}
        </div>

        <div className="library-tools-secondary">
          <LibraryColorRibbon query={query} onChangeQuery={onChangeQuery} />

          <Tooltip label={t('query.filter')} side="bottom">
            <button
              ref={filterBtnRef}
              type="button"
              data-testid="toggle-filter-strip"
              aria-label={t('query.filter')}
              aria-pressed={filterStripOpen}
              aria-haspopup="dialog"
              aria-expanded={filterStripOpen}
              onClick={handleToggleFilter}
              className={`library-filter-btn ${
                filterStripOpen || activeFilterCount > 0 ? 'is-active' : ''
              }`}
            >
              <ListFilter className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{t('query.filter')}</span>
              {activeFilterCount > 0 && (
                <span
                  data-testid="filter-active-count"
                  className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--signal)] px-1 font-mono text-[10px] font-semibold tabular-nums text-[var(--signal-fg)]"
                >
                  {activeFilterCount}
                </span>
              )}
            </button>
          </Tooltip>

          <LibraryFilterPopover
            open={filterStripOpen}
            anchorRef={filterBtnRef}
            query={query}
            sort={sort}
            activeCount={activeFilterCount}
            onChangeQuery={onChangeQuery}
            onChangeSort={(nextSort) => onChangeSort?.(nextSort)}
            onReset={() => {
              onChangeQuery(clearLibraryFilterPredicates(query))
              onChangeSort?.('newest')
            }}
            onClose={closeFilterPopover}
          />

          {!readonly && unfiledCount > 0 && onOpenTriage && (
            <Tooltip label={gc('triage.triggerAria', { count: unfiledCount })} side="bottom">
              <button
                type="button"
                data-testid="library-triage-trigger"
                aria-label={gc('triage.triggerAria', { count: unfiledCount })}
                onClick={onOpenTriage}
                className="inline-flex h-7 items-center gap-1.5 rounded-full bg-[var(--bg-well)] px-2.5 text-[length:var(--text-ui)] leading-[var(--leading-ui)] font-medium text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
              >
                <ListChecks className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{gc('triage.trigger')}</span>
                <span
                  data-testid="library-triage-count"
                  className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--bg-surface)] px-1.5 font-mono text-[length:var(--text-micro)] leading-[var(--leading-micro)] font-semibold tabular-nums text-[var(--ink)]"
                >
                  {unfiledCount}
                </span>
              </button>
            </Tooltip>
          )}

          {!readonly && (
            <Tooltip label={zh ? '对照素材或进入决策 PK' : 'Compare assets or start decision PK'} side="bottom">
              <button
                className="library-compare"
                type="button"
                data-testid="library-compare"
                onClick={handleCompare}
                aria-label={zh ? '素材对照' : 'Compare assets'}
              >
                <Columns2 size={14} aria-hidden="true" />
                <span>{zh ? '素材对照' : 'Compare'}</span>
              </button>
            </Tooltip>
          )}
        </div>

        <LibraryToolbarControls
          viewMode={viewMode}
          onChangeViewMode={onChangeViewMode}
          frameless={frameless}
          onToggleFrameless={onToggleFrameless}
          kbdHintOpen={kbdHintOpen}
          onToggleKbdHint={onToggleKbdHint}
        />
      </div>
    </div>
  )
}
