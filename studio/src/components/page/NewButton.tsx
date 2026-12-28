import { useRef, useState, type ReactNode } from 'react'
import { ChevronDown, Plus } from 'lucide-react'
import { formatShortcutCombo, formatShortcutKeys, usePlatformInfo } from '../../app/platform'
import { useI18n } from '../../i18n'
import { ContextMenu, type ContextMenuItem } from '../ui/ContextMenu'
import { Tooltip } from '../ui/Tooltip'
import { NEW_THINGS, useMakeNew } from './newThings'

export interface PageMain {
  label: string
  onClick: () => void
  /** The keys that do the same, such as ['mod', 'N']. */
  keys?: string[]
  testId?: string
  /** For what does not make something new. */
  icon?: ReactNode
  disabled?: boolean
}

/** The one filled button of the window: makes what the page is about. Everything else that can be made is behind the arrow. */
export function NewButton({ label, onClick, keys, testId, icon, disabled }: PageMain) {
  const zh = useI18n().locale === 'zh-CN'
  const { platform } = usePlatformInfo()
  const make = useMakeNew()
  const more = useRef<HTMLButtonElement>(null)
  const [at, setAt] = useState<{ x: number; y: number } | null>(null)
  const others = zh ? '新建别的' : 'Make something else'
  const items = NEW_THINGS.flatMap(({ id, name, Icon, keys: combo }): ContextMenuItem[] => [
    { id, label: zh ? name.zh : name.en, icon: <Icon size={16} />, shortcut: combo && formatShortcutCombo(combo, platform), onSelect: () => make(id) },
    ...(id === 'local' ? [{ id: 'line', divider: true }] : []),
  ])
  return (
    <span className="weft-new">
      <Tooltip label={label} keys={keys && formatShortcutKeys(keys, platform)} side="bottom">
        <button type="button" data-testid={testId} aria-label={label} disabled={disabled} onClick={onClick} className="at-ink">{icon ?? <Plus className="h-4 w-4" strokeWidth={2} />}<span>{label}</span></button>
      </Tooltip>
      <button ref={more} type="button" data-testid="top-new-more" aria-label={others} aria-haspopup="menu" aria-expanded={Boolean(at)} className="at-ink"
        onClick={() => { const box = more.current!.getBoundingClientRect(); setAt(at ? null : { x: box.right - 232, y: box.bottom + 6 }) }}>
        <ChevronDown className="h-3.5 w-3.5" strokeWidth={2} />
      </button>
      <ContextMenu open={Boolean(at)} x={at?.x ?? 0} y={at?.y ?? 0} items={items} onClose={() => setAt(null)} anchorRef={more} ariaLabel={others} testId="top-new-menu" />
    </span>
  )
}
