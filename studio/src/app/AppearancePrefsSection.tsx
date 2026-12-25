import { SegmentedPill } from '../components/ui/SegmentedPill'
import { Switch } from '../components/ui/Switch'
import { useI18n } from '../i18n'
import { useShellT } from '../i18n/m18ShellCopy'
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

  const { locale, toggleLocale } = useI18n()
  const st = useShellT()
  const row = 'flex min-h-9 items-center justify-between gap-3 px-1 text-[13px] text-[var(--ink)]'

  return (
    <div
      data-testid="appearance-prefs-section"
      data-font-pairing={fontPairing}
      data-reduced-motion={reducedMotion ? 'true' : 'false'}
      className="mt-3 border-t border-[var(--line)] pt-2"
    >
      <div className={row}>
        <span>{st('language')}</span>
        <SegmentedPill size="xs" ariaLabel={st('language')} value={locale} onChange={(next) => { if (next !== locale) toggleLocale() }}
          options={[{ value: 'zh-CN', label: '中文', testId: 'language-zh' }, { value: 'en', label: 'English', testId: 'language-en' }]} />
      </div>
      <div className={row}>
        <span>{t('appearanceTypography')}</span>
        <SegmentedPill size="xs" ariaLabel={t('appearanceTypography')} value={fontPairing} onChange={setFontPairing}
          options={FONT_OPTIONS.map((opt) => ({ value: opt.id, label: t(opt.key), testId: `font-pairing-${opt.id}` }))} />
      </div>
      <div className={row}>
        <span>{t('reducedMotionLabel')}</span>
        <Switch checked={reducedMotion} ariaLabel={t('reducedMotionLabel')} dataTestId="reduced-motion-toggle" onCheckedChange={setReducedMotion} />
      </div>
    </div>
  )
}
