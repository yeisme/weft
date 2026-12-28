import { findPaperSwatch, getSwatchLabel, PAPER_SWATCHES } from '../../design/swatches'
import { useI18n } from '../../i18n'

export interface TagPalettePickerProps {
  value?: string
  onChange: (hex: string) => void
  /** Offers to have no colour at all. */
  none?: boolean
  testIdPrefix?: string
}

/** The twelve colours of things, and the one it has when that is another one. */
export function TagPalettePicker({ value = '', onChange, none = true, testIdPrefix = 'tag-palette' }: TagPalettePickerProps) {
  const { locale } = useI18n()
  const zh = locale === 'zh-CN'
  const now = value.trim().toLowerCase()
  const other = now && !findPaperSwatch(now) ? [{ id: 'custom', hex: value.trim(), label: value.trim() }] : []
  const colors = [...PAPER_SWATCHES.map((swatch) => ({ id: swatch.id, hex: swatch.hex, label: getSwatchLabel(swatch.hex, locale) })), ...other]
  return (
    <div role="radiogroup" aria-label={zh ? '颜色' : 'Colour'} className="-ml-1 flex flex-wrap items-center gap-0.5">
      {colors.map(({ id, hex, label }) => (
        <button key={id} type="button" role="radio" aria-checked={hex.toLowerCase() === now} aria-label={label} title={label} data-testid={`${testIdPrefix}-${id}`} className="weft-dot-pick" style={{ color: hex }} onClick={() => onChange(hex)} />
      ))}
      {none && <button type="button" role="radio" aria-checked={!now} aria-label={zh ? '没有颜色' : 'No colour'} title={zh ? '没有颜色' : 'No colour'} data-testid={`${testIdPrefix}-none`} className="weft-dot-pick" data-plain="" onClick={() => onChange('')} />}
    </div>
  )
}
