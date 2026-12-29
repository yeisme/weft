import { useRef, type KeyboardEvent, type ReactNode } from 'react'
import { Check } from 'lucide-react'
import { Choice } from '../../components/page/PageBar'
import { Part, SetRow } from '../../components/page/Part'
import { Switch } from '../../components/ui/Switch'
import { useI18n, type TranslationKey } from '../../i18n'
import { useShellT } from '../../i18n/m18ShellCopy'
import { useM20ShellAiT } from '../../i18n/m20ShellAiCopy'
import { FONT_STACKS, STUDIO_THEMES, useUIStore, type FontPairing, type StudioTheme } from '../../state/ui'
import { SettingsSection } from './SettingsSection'

/** One of a few that can be seen before it is chosen. The arrow keys go from one to the next, as in any group of radio buttons. */
function Samples<T extends string>({ label, value, options, onChange, testId, children }: {
  label: string
  value: T
  options: readonly { id: T; name: string }[]
  onChange: (id: T) => void
  testId: string
  children: (id: T) => ReactNode
}) {
  const group = useRef<HTMLDivElement>(null)
  const onKeyDown = (e: KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
    if (!step) return
    e.preventDefault()
    const next = (options.findIndex((option) => option.id === value) + step + options.length) % options.length
    onChange(options[next].id)
    group.current?.querySelectorAll<HTMLElement>('[role="radio"]')[next]?.focus()
  }
  return (
    <div ref={group} role="radiogroup" aria-label={label} className="weft-samples" data-testid={testId} onKeyDown={onKeyDown}>
      {options.map(({ id, name }) => (
        <button key={id} type="button" role="radio" aria-checked={id === value} tabIndex={id === value ? 0 : -1} data-testid={`${testId}-${id}`} className="weft-sample" onClick={() => onChange(id)}>
          {children(id)}
          <span className="weft-sample-name">{name}{id === value && <Check size={13} strokeWidth={2.4} aria-hidden="true" />}</span>
        </button>
      ))}
    </div>
  )
}

/** Weft in the colours of a theme, as small as a stamp: the side bar, a line of controls and a few pictures. */
function ThemePicture({ theme }: { theme: StudioTheme }) {
  return (
    <span className="weft-theme" data-theme={theme} aria-hidden="true">
      <span className="weft-theme-rail"><i /><i /><i /></span>
      <span className="weft-theme-page"><b /><span><i /><i /><i /><i /><i /><i /></span></span>
    </span>
  )
}

const FONTS: readonly { id: FontPairing; key: 'fontSans' | 'fontSerif' | 'fontSystem' }[] = [{ id: 'sans', key: 'fontSans' }, { id: 'serif', key: 'fontSerif' }, { id: 'system', key: 'fontSystem' }]

export function AppearanceSettings() {
  const { locale, t, toggleLocale } = useI18n()
  const zh = locale === 'zh-CN'
  const st = useShellT()
  const mt = useM20ShellAiT()
  const theme = useUIStore((s) => s.theme)
  const setTheme = useUIStore((s) => s.setTheme)
  const fontPairing = useUIStore((s) => s.fontPairing)
  const setFontPairing = useUIStore((s) => s.setFontPairing)
  const reducedMotion = useUIStore((s) => s.reducedMotion)
  const setReducedMotion = useUIStore((s) => s.setReducedMotion)

  return (
    <SettingsSection id="appearance">
      <Part name={zh ? '主题' : 'Theme'} testId="settings-theme">
        <Samples label={t('theme.selectorTitle')} value={theme} onChange={setTheme} testId="theme-option" options={STUDIO_THEMES.map((id) => ({ id, name: t(`theme.${id}` as TranslationKey) }))}>
          {(id) => <ThemePicture theme={id} />}
        </Samples>
      </Part>
      <Part name={zh ? '文字' : 'Type'} note={zh ? '这里选界面字体。正文默认用无衬线，在文档的「外观」里可以单独调整。' : 'Choose the interface font. Documents default to sans serif. Use Appearance in a document to change its typeface.'}>
        <Samples label={mt('appearanceTypography')} value={fontPairing} onChange={setFontPairing} testId="font-pairing" options={FONTS.map(({ id, key }) => ({ id, name: mt(key) }))}>
          {(id) => (
            <span className="weft-letters" data-face={id} style={{ fontFamily: FONT_STACKS[id] }} aria-hidden="true">
              {id === 'system' ? 'Aa 09' : zh ? '字 Aa' : 'Aa Gg'}
            </span>
          )}
        </Samples>
      </Part>
      <Part name={zh ? '语言与动画' : 'Language and motion'}>
        <SetRow name={st('language')}>
          <Choice label={st('language')} value={locale} onChange={() => toggleLocale()} options={[{ value: 'zh-CN', label: '中文', testId: 'language-zh' }, { value: 'en', label: 'English', testId: 'language-en' }]} />
        </SetRow>
        <SetRow name={mt('reducedMotionLabel')} help={zh ? '页面切换和悬停时不再有动画。系统里关了动画，这里会自动跟着关。' : 'No animation when pages change or the pointer moves. Follows your system when it is switched off there.'}>
          <Switch checked={reducedMotion} ariaLabel={mt('reducedMotionLabel')} dataTestId="reduced-motion-toggle" onCheckedChange={setReducedMotion} />
        </SetRow>
      </Part>
    </SettingsSection>
  )
}
