import { Switch } from '../components/ui/Switch'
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
        <Switch
          size="md"
          tone="accent"
          checked={reducedMotion}
          ariaLabel={t('reducedMotionLabel')}
          dataTestId="reduced-motion-toggle"
          onCheckedChange={setReducedMotion}
        />
      </div>
    </div>
  )
}
