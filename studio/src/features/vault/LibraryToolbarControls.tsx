import { Eye, EyeOff, Keyboard } from 'lucide-react'
import { useM20VaultT } from '../../i18n/m20VaultCopy'
import { getTileDensity, useLibraryZoomStore, type TileDensity } from '../../state/libraryZoom'

const DENSITY_PRESETS: readonly { id: TileDensity; px: number }[] = [
  { id: 'compact', px: 144 },
  { id: 'standard', px: 236 },
  { id: 'hero', px: 328 },
]

interface LibraryToolbarControlsProps {
  frameless: boolean
  onToggleFrameless: () => void
  kbdHintOpen: boolean
  onToggleKbdHint: () => void
}

export function LibraryToolbarControls({
  frameless,
  onToggleFrameless,
  kbdHintOpen,
  onToggleKbdHint,
}: LibraryToolbarControlsProps) {
  const v = useM20VaultT()
  const tileSizePx = useLibraryZoomStore((s) => s.tileSizePx)
  const setTileSizePx = useLibraryZoomStore((s) => s.setTileSizePx)
  const activeDensity = getTileDensity(tileSizePx)

  const labelFor = (d: TileDensity) =>
    d === 'compact'
      ? v('density.compact')
      : d === 'hero'
        ? v('density.spacious')
        : v('density.comfortable')

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <div
        role="group"
        aria-label={v('density.label')}
        data-testid="library-density-group"
        className="inline-flex h-7 items-center rounded-full border border-[var(--line)] bg-[var(--bg-surface)] p-0.5"
      >
        {DENSITY_PRESETS.map((preset) => {
          const active = activeDensity === preset.id
          return (
            <button
              key={preset.id}
              type="button"
              data-testid={`density-btn-${preset.id}`}
              aria-pressed={active}
              onClick={() => setTileSizePx(preset.px)}
              className={`h-6 cursor-pointer rounded-full px-2.5 text-[10.5px] font-medium transition-colors ${
                active
                  ? 'bg-[var(--ink)] text-[var(--accent-fg)]'
                  : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
              }`}
            >
              {labelFor(preset.id)}
            </button>
          )
        })}
      </div>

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
