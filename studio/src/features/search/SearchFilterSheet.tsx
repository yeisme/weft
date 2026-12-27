import { SlidersHorizontal } from 'lucide-react'
import { Choice } from '../../components/page/PageBar'
import { SheetRow, ToolSheet } from '../../components/page/PageTools'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { findPaperSwatch, getSwatchLabel, PAPER_SWATCH_HEXES } from '../../design/swatches'
import { useI18n, type TranslationKey } from '../../i18n'
import { countActiveSearchFilters, EMPTY_SEARCH_FILTERS, type SearchFilterState } from './searchFilters'

const STAGES: readonly [string, TranslationKey][] = [['spark', 'stage.spark'], ['curated', 'stage.curated'], ['building', 'stage.building'], ['realized', 'stage.realized'], ['monetized', 'stage.monetized']]
const MEDIA: readonly [string, TranslationKey][] = [['image', 'media.image'], ['document', 'media.document'], ['video', 'media.video'], ['audio', 'media.audio'], ['interactive', 'media.interactive']]
const SOURCES: readonly [string, TranslationKey][] = [['local', 'source.local'], ['web', 'source.web'], ['ai_chat', 'source.ai_chat'], ['cli', 'source.cli']]

/** Which of them: only what was filed, only pictures, only what has four stars. */
export function SearchFilterSheet({ filters, paletteColors, onChange }: { filters: SearchFilterState; paletteColors?: string[]; onChange: (next: SearchFilterState) => void }) {
  const { t, locale } = useI18n()
  const count = countActiveSearchFilters(filters)
  const colors = paletteColors?.length ? paletteColors.slice(0, 8) : PAPER_SWATCH_HEXES
  const select = (key: 'stage' | 'media_kind' | 'source', label: string, options: readonly [string, TranslationKey][]) => (
    <SheetRow label={label}>
      <CustomSelect className="w-40" ariaLabel={label} dataTestId={`search-filter-${key}`} value={filters[key]} onChange={(value) => onChange({ ...filters, [key]: value })} options={[{ value: '', label: t('search.filterAny') }, ...options.map(([value, name]) => ({ value, label: t(name) }))]} />
    </SheetRow>
  )
  return (
    <ToolSheet name="search-filter" label={t('search.filterBtn')} icon={<SlidersHorizontal className="h-4 w-4" />} count={count} width={320} testId="search-filter-trigger" sheetTestId="search-filter-popover">
      {select('stage', t('search.filterStage'), STAGES)}
      {select('media_kind', t('search.filterMedia'), MEDIA)}
      {select('source', t('search.filterSource'), SOURCES)}
      <SheetRow label={t('search.filterMinRating')}>
        <Choice label={t('search.filterMinRating')} value={String(filters.min_rating)} onChange={(value) => onChange({ ...filters, min_rating: Number(value) })} options={['0', '3', '4', '5'].map((value) => ({ value, label: value === '0' ? t('search.filterAny') : value === '5' ? '★ 5' : `★ ${value}+`, testId: `search-filter-rating-${value}` }))} />
      </SheetRow>
      <SheetRow label={t('search.filterColor')} tall>
        <div className="flex flex-wrap gap-2 py-1">
          {colors.map((hex) => (
            <button key={hex} type="button" className="weft-swatch" data-testid={`search-filter-color-${findPaperSwatch(hex)?.id ?? hex}`} aria-pressed={filters.color === hex} aria-label={getSwatchLabel(hex, locale) || hex} style={{ backgroundColor: hex }} onClick={() => onChange({ ...filters, color: filters.color === hex ? '' : hex })} />
          ))}
        </div>
      </SheetRow>
      {count > 0 && <div className="weft-row-foot"><button type="button" className="weft-tool" data-testid="search-filter-reset" onClick={() => onChange(EMPTY_SEARCH_FILTERS)}>{t('search.filterReset')}</button></div>}
    </ToolSheet>
  )
}
