import { useCallback, useMemo, useRef } from 'react'
import { ListFilter } from 'lucide-react'
import type { AssetDTO, AssetSortMode } from '../../api/types.gen'
import { useI18n } from '../../i18n'
import { useUIStore, type LibraryViewMode } from '../../state/ui'
import { LibraryDisplayMenu } from './LibraryDisplayMenu'
import { clearLibraryFilterPredicates, countActiveLibraryFilters, LibraryFilterPopover } from './LibraryFilterPopover'
import { LibraryViewMenu } from './LibraryViewMenu'
import { parseQueryTokens, toggleQueryPredicate } from './querySyntax'
import './libraryWorkspace.css'

const TYPES = [
  ['', '全部', 'All'], ['image', '图片', 'Images'], ['video', '视频', 'Video'], ['audio', '音频', 'Audio'], ['document', '文档', 'Docs'], ['interactive', '交互', 'Interactive'],
] as const

export interface LibraryWorkspaceBarProps {
  items: AssetDTO[]
  query: string
  sort?: AssetSortMode
  onChangeQuery: (q: string) => void
  onChangeSort: (sort: AssetSortMode) => void
  reverse?: boolean
  onReverse: (on: boolean) => void
  deep?: boolean
  onDeep: (on: boolean) => void
  viewMode: LibraryViewMode
  onChangeViewMode: (mode: LibraryViewMode) => void
  names: boolean
  onToggleNames: () => void
  kbdHintOpen: boolean
  onToggleKbdHint: () => void
}

type Token = ReturnType<typeof parseQueryTokens>[number]
const isType = (token: Token) => token.isPredicate && token.field === 'type' && !token.negated

/** One line above the library: what kind of files on the left, how to look at them on the right. */
export function LibraryWorkspaceBar({
  items, query, sort = 'newest', onChangeQuery, onChangeSort, reverse = false, onReverse, deep, onDeep, viewMode, onChangeViewMode, names, onToggleNames, kbdHintOpen, onToggleKbdHint,
}: LibraryWorkspaceBarProps) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const selected = useUIStore((s) => s.selectedAssetId)
  const checked = useUIStore((s) => s.selectedAssetIds)
  const readonly = useUIStore((s) => s.daemonReadonly)
  const open = useUIStore((s) => s.filterStripOpen)
  const toggle = useUIStore((s) => s.toggleFilterStrip)
  const filterButton = useRef<HTMLButtonElement>(null)

  const tokens = useMemo(() => parseQueryTokens(query), [query])
  const active = tokens.find(isType)?.value.toLowerCase() ?? ''
  const count = useMemo(() => countActiveLibraryFilters(query), [query])
  const close = useCallback(() => { if (useUIStore.getState().filterStripOpen) useUIStore.getState().toggleFilterStrip() }, [])

  const compare = () => {
    const byId = new Map(items.map((item) => [item.id, item]))
    const ids = checked.length ? checked : selected ? [selected] : []
    useUIStore.getState().openAssetComparison(ids.flatMap((id) => byId.get(id) ?? []))
  }

  return (
    <div className="weft-library-bar" data-testid="library-workspace-bar">
      <div role="group" className="library-types" aria-label={zh ? '按媒体类型筛选' : 'Filter by media type'}>
        {TYPES.map(([id, cn, en]) => (
          <button key={id} type="button" data-testid={`library-type-${id || 'all'}`} aria-pressed={id === active} className="weft-chip"
            onClick={() => {
              if (id === active) return
              onChangeQuery(id ? toggleQueryPredicate(query, 'type', id) : tokens.filter((token) => !isType(token)).map((token) => token.raw).join(' '))
            }}>
            {zh ? cn : en}
          </button>
        ))}
      </div>
      <div className="library-tools">
        <button ref={filterButton} type="button" data-testid="toggle-filter-strip" aria-label={t('query.filter')} aria-haspopup="dialog" aria-expanded={open} onClick={toggle} className="weft-tool">
          <ListFilter className="h-4 w-4" /><span>{t('query.filter')}</span>
          {count > 0 && <b data-testid="filter-active-count">{count}</b>}
        </button>
        <LibraryViewMenu value={viewMode} onChange={onChangeViewMode} onCompare={readonly ? undefined : compare} />
        <LibraryDisplayMenu viewMode={viewMode} sort={sort} onChangeSort={onChangeSort} reverse={reverse} onReverse={onReverse} deep={deep} onDeep={onDeep} names={names} onToggleNames={onToggleNames} kbdHintOpen={kbdHintOpen} onToggleKbdHint={onToggleKbdHint} />
      </div>
      <LibraryFilterPopover open={open} anchorRef={filterButton} query={query} activeCount={count} onChangeQuery={onChangeQuery}
        onReset={() => onChangeQuery(clearLibraryFilterPredicates(query))} onClose={close} />
    </div>
  )
}
