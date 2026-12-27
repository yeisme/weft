import { useRef, useState } from 'react'
import { CheckSquare, ChevronDown, FolderSearch, Globe, Hammer, LayoutGrid, Plus, Upload } from 'lucide-react'
import { formatShortcutCombo, formatShortcutKeys, usePlatformInfo } from '../../app/platform'
import { useI18n } from '../../i18n'
import { useUIStore, type QuickCreateActionId } from '../../state/ui'
import { ContextMenu, type ContextMenuItem } from '../ui/ContextMenu'
import { Tooltip } from '../ui/Tooltip'

export interface PageMain {
  label: string
  onClick: () => void
  /** The keys that do the same, such as ['mod', 'N']. */
  keys?: string[]
  testId?: string
}

const OTHERS: readonly { id: Exclude<QuickCreateActionId, 'menu' | 'local'>; key: 'actionUrl' | 'actionTask' | 'actionTopic' | 'actionProject' | 'actionSmartFolder'; Icon: typeof Globe; keys?: string[] }[] = [
  { id: 'url', key: 'actionUrl', Icon: Globe, keys: ['alt', 'shift', 'U'] },
  { id: 'task', key: 'actionTask', Icon: CheckSquare, keys: ['alt', 'shift', 'T'] },
  { id: 'topic', key: 'actionTopic', Icon: LayoutGrid, keys: ['alt', 'shift', 'P'] },
  { id: 'project', key: 'actionProject', Icon: Hammer, keys: ['alt', 'shift', 'B'] },
  { id: 'smart_folder', key: 'actionSmartFolder', Icon: FolderSearch },
]

/** The one filled button of the window: makes what the page is about. Everything else that can be made is behind the arrow. */
export function NewButton({ label, onClick, keys, testId }: PageMain) {
  const { locale, t } = useI18n()
  const { platform } = usePlatformInfo()
  const openCapture = useUIStore((s) => s.openCaptureModal)
  const openQuick = useUIStore((s) => s.openQuickCreate)
  const more = useRef<HTMLButtonElement>(null)
  const [at, setAt] = useState<{ x: number; y: number } | null>(null)
  const others = locale === 'zh-CN' ? '新建别的' : 'Make something else'
  const items: ContextMenuItem[] = [
    { id: 'local', label: t('query.capture'), icon: <Upload className="h-4 w-4" />, shortcut: formatShortcutCombo(['mod', 'N'], platform), onSelect: () => openCapture('local') },
    { id: 'line', divider: true },
    ...OTHERS.map(({ id, key, Icon, keys: combo }) => ({
      id, label: t(`quickCreate.${key}`), icon: <Icon className="h-4 w-4" />, shortcut: combo && formatShortcutCombo(combo, platform), onSelect: () => openQuick(id),
    })),
  ]
  return (
    <span className="weft-new">
      <Tooltip label={label} keys={keys && formatShortcutKeys(keys, platform)} side="bottom">
        <button type="button" data-testid={testId} aria-label={label} onClick={onClick} className="at-ink"><Plus className="h-4 w-4" strokeWidth={2} /><span>{label}</span></button>
      </Tooltip>
      <button ref={more} type="button" data-testid="top-new-more" aria-label={others} aria-haspopup="menu" aria-expanded={Boolean(at)} className="at-ink"
        onClick={() => { const box = more.current!.getBoundingClientRect(); setAt(at ? null : { x: box.right - 232, y: box.bottom + 6 }) }}>
        <ChevronDown className="h-3.5 w-3.5" strokeWidth={2} />
      </button>
      <ContextMenu open={Boolean(at)} x={at?.x ?? 0} y={at?.y ?? 0} items={items} onClose={() => setAt(null)} anchorRef={more} ariaLabel={others} testId="top-new-menu" />
    </span>
  )
}
