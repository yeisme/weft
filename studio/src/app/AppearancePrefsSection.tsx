import { useM20ShellAiT } from '../i18n/m20ShellAiCopy'
import { useUIStore, type FontPairing } from '../state/ui'

const FONT_OPTIONS: readonly { id: FontPairing; key: 'fontSans' | 'fontSerif' | 'fontSystem' }[] = [
  { id: 'sans', key: 'fontSans' },
  { id: 'serif', key: 'fontSerif' },
  { id: 'system', key: 'fontSystem' },
]

export function AppearancePrefsSection() {
  const t = useM20ShellAiT()
  const fontPairing = useUIStore((s) => s.fontPairing)
  const setFontPairing = useUIStore((s) => s.setFontPairing)
  const reducedMotion = useUIStore((s) => s.reducedMotion)
  const setReducedMotion = useUIStore((s) => s.setReducedMotion)

  return (
    <div
      data-testid="appearance-prefs-section"
      data-font-pairing={fontPairing}
      data-reduced-motion={reducedMotion ? 'true' : 'false'}
      className="mt-2.5 space-y-2 border-t border-[var(--line)] pt-2"
    >
      <div>
        <div className="mb-1 px-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--ink-3)]">
          {t('appearanceTypography')}
        </div>
        <div className="grid grid-cols-3 gap-1">
          {FONT_OPTIONS.map((opt) => {
            const active = fontPairing === opt.id
            return (
              <button
                key={opt.id}
                type="button"
                data-testid={`font-pairing-${opt.id}`}
                aria-pressed={active}
                onClick={() => setFontPairing(opt.id)}
                className={`h-7 rounded-[var(--radius-control-sm,8px)] px-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--bg-active)] text-[var(--ink)]'
                    : 'text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
                }`}
              >
                {t(opt.key)}
              </button>
            )
          })}
        </div>
      </div>

      <div className="flex items-center justify-between px-1">
        <span className="text-[11px] text-[var(--ink-2)]">{t('reducedMotionLabel')}</span>
        <button
          type="button"
          role="switch"
          aria-checked={reducedMotion}
          data-testid="reduced-motion-toggle"
          onClick={() => setReducedMotion(!reducedMotion)}
          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
            reducedMotion
              ? 'border-[var(--accent)] bg-[var(--accent)]'
              : 'border-[var(--line-strong)] bg-[var(--bg-well)]'
          }`}
        >
          <span
            className={`inline-block h-3.5 w-3.5 rounded-full bg-[var(--bg-surface)] shadow-xs transition-transform ${
              reducedMotion ? 'translate-x-4' : 'translate-x-0.5'
            }`}
          />
        </button>
      </div>
    </div>
  )
}
