import { CalendarDays, Columns2, LayoutGrid, LayoutList, List, Rows3, Table2, type LucideIcon } from 'lucide-react'
import { ViewMenu } from '../../components/page/PageTools'
import { useI18nStore } from '../../i18n'
import type { LibraryViewMode } from '../../state/ui'

const VIEWS: readonly { id: LibraryViewMode; zh: string; en: string; Icon: LucideIcon }[] = [
  { id: 'justified', zh: '画廊', en: 'Wall', Icon: Rows3 },
  { id: 'grid', zh: '网格', en: 'Grid', Icon: LayoutGrid },
  { id: 'deck', zh: '图录', en: 'Catalogue', Icon: LayoutList },
  { id: 'list', zh: '列表', en: 'List', Icon: List },
  { id: 'ledger', zh: '表格', en: 'Table', Icon: Table2 },
  { id: 'timeline', zh: '按天', en: 'By day', Icon: CalendarDays },
]

/** Six ways to look at the same files, and the one that puts two of them side by side. */
export function LibraryViewMenu({ value, onChange, onCompare }: {
  value: LibraryViewMode
  onChange: (mode: LibraryViewMode) => void
  onCompare?: () => void
}) {
  const zh = useI18nStore((s) => s.locale) === 'zh-CN'
  return (
    <ViewMenu value={value} onChange={onChange} label={zh ? '素材视图' : 'Library view'} testId="library-view-btn" menuTestId="library-view-menu"
      options={VIEWS.map((view) => ({ id: view.id, label: zh ? view.zh : view.en, Icon: view.Icon }))}
      more={onCompare && [{ id: 'line', divider: true }, { id: 'compare', label: zh ? '素材对照' : 'Compare assets', icon: <Columns2 className="h-4 w-4" />, onSelect: onCompare }]} />
  )
}
