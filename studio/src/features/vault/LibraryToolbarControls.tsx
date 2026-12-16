import { Clock, Eye, EyeOff, Keyboard, Layers, LayoutGrid, Table2 } from 'lucide-react'
import { useI18nStore } from '../../i18n'
import { useM20VaultT } from '../../i18n/m20VaultCopy'

export type LibraryLayoutMode = 'gallery' | 'deck' | 'ledger' | 'timeline'

const LAYOUT_MODES: readonly {
  id: LibraryLayoutMode
  zh: string
  en: string
  Icon: typeof LayoutGrid
}[] = [
  { id: 'gallery', zh: '视觉墙', en: 'Wall', Icon: LayoutGrid },
  { id: 'deck', zh: '卡组', en: 'Deck', Icon: Layers },
  { id: 'ledger', zh: '台账', en: 'Ledger', Icon: Table2 },
  { id: 'timeline', zh: '时间流', en: 'Timeline', Icon: Clock },
]

interface LibraryToolbarControlsProps {
  layoutMode: LibraryLayoutMode
  onChangeLayoutMode: (mode: LibraryLayoutMode) => void
  frameless: boolean
  onToggleFrameless: () => void
  kbdHintOpen: boolean
  onToggleKbdHint: () => void
}

export function LibraryToolbarControls({
  layoutMode,
  onChangeLayoutMode,
  frameless,
  onToggleFrameless,
  kbdHintOpen,
  onToggleKbdHint,
}: LibraryToolbarControlsProps) {
  const v = useM20VaultT()
  const locale = useI18nStore((s) => s.locale)
  const zh = locale === 'zh-CN'

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <div
        role="group"
        aria-label={zh ? '资产与媒体视图方案' : 'Asset & Media View Mode'}
        data-testid="library-layout-group"
        className="inline-flex h-7 items-center rounded-full border border-[var(--line)] bg-[var(--bg-surface)] p-0.5"
      >
        {LAYOUT_MODES.map(({ id, zh: zhLabel, en: enLabel, Icon }) => {
          const active = layoutMode === id
          return (
            <button
              key={id}
              type="button"
              data-testid={`layout-btn-${id}`}
              aria-pressed={active}
              onClick={() => onChangeLayoutMode(id)}
              className={`inline-flex h-6 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[10.5px] font-medium transition-colors ${
                active
                  ? 'bg-[var(--ink)] text-[var(--accent-fg)]'
                  : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
              }`}
            >
              <Icon className="h-3 w-3" />
              <span>{zh ? zhLabel : enLabel}</span>
            </button>
          )
        })}
      </div>

      {layoutMode === 'gallery' && (
        <button
          type="button"
          data-testid="library-frameless-toggle"
          aria-pressed={frameless}
          aria-label={v('density.captionsAria')}
          onClick={onToggleFrameless}
          className={`inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[10.5px] font-medium transition-colors ${
            frameless
              ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--accent-fg)]'
              : 'border-[var(--line)] bg-[var(--bg-surface)] text-[var(--ink-2)] hover:text-[var(--ink)]'
          }`}
        >
          {frameless ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
          <span>{frameless ? v('density.captionsHide') : v('density.captionsShow')}</span>
        </button>
      )}

      <button
        type="button"
        data-testid="vault-kbd-hint-toggle"
        aria-pressed={kbdHintOpen}
        aria-label={v('kbd.toggleHint')}
        title={v('kbd.toggleHint')}
        onClick={onToggleKbdHint}
        className={`inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2 text-[10.5px] font-medium transition-colors ${
          kbdHintOpen
            ? 'border-[var(--line-strong)] bg-[var(--bg-active)] text-[var(--ink)]'
            : 'border-[var(--line)] bg-[var(--bg-surface)] text-[var(--ink-3)] hover:text-[var(--ink)]'
        }`}
      >
        <Keyboard className="h-3 w-3" />
        <span className="font-mono text-[10px]">?</span>
      </button>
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
