import { useI18n } from '../../i18n'
import { useM18SpacesT } from '../../i18n/m18SpacesCopy'
import { findPaperSwatch, getSwatchLabel, PAPER_SWATCHES } from '../../design/swatches'

export interface TagPalettePickerProps {
  value?: string
  onChange: (hex: string) => void
  locale?: 'zh-CN' | 'en'
  compact?: boolean
  testIdPrefix?: string
}

export function TagPalettePicker({
  value = '',
  onChange,
  locale,
  compact = false,
  testIdPrefix = 'tag-palette',
}: TagPalettePickerProps) {
  const spt = useM18SpacesT()
  const { locale: activeLocale } = useI18n()
  const resolvedLocale = locale ?? activeLocale
  const normalized = value.trim()
  const known = findPaperSwatch(normalized)
  const isCustom = Boolean(normalized) && !known

  const dot = compact ? 'h-4 w-4' : 'h-4 w-4 md:h-5 md:w-5'
  const selectedRing = 'ring-2 ring-[var(--focus-ring)] ring-offset-1 ring-offset-[var(--bg-surface)]'

  return (
    <div
      role="radiogroup"
      aria-label={spt('tagPaletteAria')}
      className={`flex flex-wrap items-center ${compact ? 'max-w-[152px] gap-1' : 'gap-1.5'}`}
    >
      {PAPER_SWATCHES.map((swatch) => {
        const selected = normalized.toLowerCase() === swatch.hex.toLowerCase()
        return (
          <button
            key={swatch.id}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={spt('tagColorAria', { name: getSwatchLabel(swatch.hex, resolvedLocale) })}
            data-testid={`${testIdPrefix}-${swatch.id}`}
            onClick={() => onChange(swatch.hex)}
            style={{ backgroundColor: swatch.hex }}
            className={`${dot} shrink-0 rounded-full transition-shadow duration-[var(--dur-micro)] cursor-pointer ${
              selected ? selectedRing : ''
            }`}
          />
        )
      })}

      {isCustom && (
        <button
          type="button"
          role="radio"
          aria-checked
          aria-label={spt('tagColorAria', { name: normalized })}
          data-testid={`${testIdPrefix}-custom`}
          onClick={() => onChange(normalized)}
          style={{ backgroundColor: normalized }}
          className={`${dot} shrink-0 rounded-full ${selectedRing}`}
        />
      )}

      <button
        type="button"
        role="radio"
        aria-checked={!normalized}
        aria-label={spt('tagColorNone')}
        title={spt('tagColorNone')}
        data-testid={`${testIdPrefix}-none`}
        onClick={() => onChange('')}
        className={`${dot} relative shrink-0 rounded-full border border-[var(--line-strong)] bg-[var(--bg-surface)] cursor-pointer ${
          normalized ? '' : selectedRing
        }`}
      >
        <span className="absolute inset-[3px] rounded-full border-t border-[var(--line-strong)]" />
      </button>
    </div>
  )
}
