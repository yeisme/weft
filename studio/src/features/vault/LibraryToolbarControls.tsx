import { useRef, useState } from 'react'
import { Layers, LayoutGrid, List, Rows3, SlidersHorizontal, Table2 } from 'lucide-react'
import { TopDisplayPopover } from '../../app/TopDisplayPopover'
import { LibraryZoomSlider } from '../../app/TopLibraryControls'
import { Tooltip } from '../../components/ui/Tooltip'
import { useI18nStore } from '../../i18n'
import { useShellT } from '../../i18n/m18ShellCopy'
import { useM20VaultT } from '../../i18n/m20VaultCopy'
import type { LibraryViewMode } from '../../state/ui'

const PRIMARY_VIEWS: readonly {
  id: Exclude<LibraryViewMode, 'timeline'>
  zh: string
  en: string
  Icon: typeof LayoutGrid
}[] = [
  { id: 'justified', zh: '画廊', en: 'Wall', Icon: Rows3 },
  { id: 'grid', zh: '网格', en: 'Grid', Icon: LayoutGrid },
  { id: 'deck', zh: '叠卡', en: 'Deck', Icon: Layers },
  { id: 'list', zh: '列表', en: 'List', Icon: List },
  { id: 'ledger', zh: '台账', en: 'Ledger', Icon: Table2 },
]

export interface LibraryToolbarControlsProps {
  viewMode: LibraryViewMode
  onChangeViewMode: (mode: LibraryViewMode) => void
  frameless: boolean
  onToggleFrameless: () => void
  kbdHintOpen: boolean
  onToggleKbdHint: () => void
}

export function LibraryToolbarControls({
  viewMode,
  onChangeViewMode,
  frameless,
  onToggleFrameless,
  kbdHintOpen,
  onToggleKbdHint,
}: LibraryToolbarControlsProps) {
  const locale = useI18nStore((s) => s.locale)
  const st = useShellT()
  const zh = locale === 'zh-CN'
  const displayBtnRef = useRef<HTMLButtonElement>(null)
  const [displayOpen, setDisplayOpen] = useState(false)

  const isVisualView = viewMode === 'justified' || viewMode === 'grid' || viewMode === 'deck'

  const toggleDisplay = () => {
    const next = !displayOpen
    if (next && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('weft:close-popovers', { detail: { except: 'display' } }))
    }
    setDisplayOpen(next)
  }

  return (
    <div className="library-view-controls flex shrink-0 items-center gap-1.5">
      <div
        role="group"
        aria-label={zh ? '素材视图模式' : 'Library view mode'}
        data-testid="library-layout-group"
        className="inline-flex h-[30px] items-center rounded-[9px] bg-[var(--bg-well)] p-0.5"
      >
        {PRIMARY_VIEWS.map(({ id, zh: zhLabel, en: enLabel, Icon }) => {
          const active = viewMode === id || (id === 'ledger' && viewMode === 'timeline')
          const label = zh ? zhLabel : enLabel
          return (
            <Tooltip key={id} label={label} side="bottom">
              <button
                type="button"
                data-testid={`layout-btn-${id}`}
                aria-label={label}
                aria-pressed={active}
                onClick={() => onChangeViewMode(id)}
                className={`inline-flex h-6 cursor-pointer items-center gap-1 rounded-[6px] px-2 text-[11.5px] font-medium transition-colors ${
                  active
                    ? 'bg-[var(--bg-elevated)] text-[var(--ink)] shadow-[var(--shadow-card)]'
                    : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span>{label}</span>
              </button>
            </Tooltip>
          )
        })}
      </div>

      {isVisualView && <LibraryZoomSlider />}

      <div className="relative">
        <Tooltip label={st('displayButton')} side="bottom">
          <button
            ref={displayBtnRef}
            type="button"
            data-testid="top-display-btn"
            aria-label={st('displayButton')}
            aria-haspopup="dialog"
            aria-expanded={displayOpen}
            onClick={toggleDisplay}
            className={`library-display-btn inline-flex h-[30px] cursor-pointer items-center gap-1.5 rounded-[7px] px-2 text-[11.5px] font-medium transition-colors ${
              displayOpen
                ? 'bg-[var(--bg-active)] text-[var(--ink)]'
                : 'text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
            <span>{st('displayButton')}</span>
          </button>
        </Tooltip>

        <TopDisplayPopover
          open={displayOpen}
          anchorRef={displayBtnRef}
          onClose={() => setDisplayOpen(false)}
          frameless={frameless}
          onToggleFrameless={onToggleFrameless}
          kbdHintOpen={kbdHintOpen}
          onToggleKbdHint={onToggleKbdHint}
        />
      </div>
    </div>
  )
}

export function VaultKeyboardHintBar() {
  const v = useM20VaultT()
  const items = [
    ['j / k', v('kbd.moveFocus')],
    ['Space', v('kbd.preview')],
    ['1–5', v('kbd.rate')],
    ['x', v('kbd.toggleSelect')],
    ['/', v('kbd.focusSearch')],
  ] as const

  return (
    <div
      data-testid="vault-kbd-hint-pill"
      className="mx-5 mt-1.5 flex flex-wrap items-center gap-2 rounded-[10px] border border-[var(--line)] bg-[var(--bg-surface)] px-3 py-1.5 text-[10.5px] text-[var(--ink-2)]"
    >
      {items.map(([keycap, label]) => (
        <span key={keycap} className="inline-flex items-center gap-1">
          <kbd className="rounded-[4px] border border-[var(--line-strong)] bg-[var(--bg-canvas)] px-1.5 py-0.5 font-mono text-[9.5px] font-medium text-[var(--ink)]">
            {keycap}
          </kbd>
          <span>{label}</span>
        </span>
      ))}
    </div>
  )
}
