import { useRef, useState } from 'react'
import { ChevronDown, Clock, Columns2, Layers, LayoutGrid, List, Rows3, Table2, type LucideIcon } from 'lucide-react'
import { ContextMenu, type ContextMenuItem } from '../../components/ui/ContextMenu'
import { useI18nStore } from '../../i18n'
import type { LibraryViewMode } from '../../state/ui'

const VIEWS: readonly { id: LibraryViewMode; zh: string; en: string; Icon: LucideIcon }[] = [
  { id: 'justified', zh: '画廊', en: 'Wall', Icon: Rows3 },
  { id: 'grid', zh: '网格', en: 'Grid', Icon: LayoutGrid },
  { id: 'deck', zh: '叠卡', en: 'Deck', Icon: Layers },
  { id: 'list', zh: '列表', en: 'List', Icon: List },
  { id: 'ledger', zh: '台账', en: 'Ledger', Icon: Table2 },
  { id: 'timeline', zh: '时间流', en: 'Timeline', Icon: Clock },
]

/** Six ways to look at the same files, and the one that puts two of them side by side. */
export function LibraryViewMenu({ value, onChange, onCompare }: {
  value: LibraryViewMode
  onChange: (mode: LibraryViewMode) => void
  onCompare?: () => void
}) {
  const zh = useI18nStore((s) => s.locale) === 'zh-CN'
  const button = useRef<HTMLButtonElement>(null)
  const [at, setAt] = useState<{ x: number; y: number } | null>(null)
  const current = VIEWS.find((view) => view.id === value) ?? VIEWS[0]
  const items: ContextMenuItem[] = VIEWS.map(({ id, zh: cn, en, Icon }) => ({
    id, label: zh ? cn : en, icon: <Icon className="h-4 w-4" />, checked: id === value, onSelect: () => onChange(id),
  }))
  if (onCompare) items.push({ id: 'line', divider: true }, { id: 'compare', label: zh ? '素材对照' : 'Compare assets', icon: <Columns2 className="h-4 w-4" />, onSelect: onCompare })

  const toggle = () => {
    const box = button.current?.getBoundingClientRect()
    if (!at) window.dispatchEvent(new CustomEvent('weft:close-popovers', { detail: { except: 'view' } }))
    setAt(at || !box ? null : { x: box.right - 208, y: box.bottom + 6 })
  }
  return (
    <>
      <button ref={button} type="button" data-testid="library-view-btn" aria-haspopup="menu" aria-expanded={Boolean(at)}
        aria-label={`${zh ? '视图' : 'View'} · ${zh ? current.zh : current.en}`} onClick={toggle} className="weft-tool">
        <current.Icon className="h-4 w-4" /><span>{zh ? current.zh : current.en}</span><ChevronDown className="h-3 w-3 opacity-60" />
      </button>
      <ContextMenu open={Boolean(at)} x={at?.x ?? 0} y={at?.y ?? 0} items={items} onClose={() => setAt(null)} anchorRef={button}
        ariaLabel={zh ? '素材视图' : 'Library view'} testId="library-view-menu" />
    </>
  )
}
