import type { ReactNode, RefObject } from 'react'
import { Star } from 'lucide-react'
import type { AssetStage, SourceType } from '../../api/types.gen'
import { Popover } from '../../components/ui/Popover'
import { useI18n } from '../../i18n'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { useGalleryT } from '../../i18n/m18GalleryCopy'
import { LibraryColorFilter } from './LibraryColorFilter'
import { hasQueryPredicate, parseQueryTokens, toggleQueryPredicate } from './querySyntax'

export interface LibraryFilterPopoverProps {
  open: boolean
  anchorRef: RefObject<HTMLButtonElement | null>
  query: string
  activeCount: number
  onChangeQuery: (nextQ: string) => void
  onReset: () => void
  onClose: () => void
}

const STAGES: readonly AssetStage[] = ['spark', 'curated', 'building', 'realized', 'monetized']
const SOURCES: readonly SourceType[] = ['local', 'web', 'ai_chat', 'cli']
/** The type of file is chosen in the bar itself, the order under "display". Everything else is chosen here. */
const FIELDS = new Set(['stage', 'source', 'rating', 'color'])
const isMine = (token: ReturnType<typeof parseQueryTokens>[number]) => token.isPredicate && FIELDS.has(token.field)

export const countActiveLibraryFilters = (query: string): number => parseQueryTokens(query).filter(isMine).length

export function clearLibraryFilterPredicates(query: string): string {
  return parseQueryTokens(query).filter((token) => !isMine(token)).map((token) => token.raw).join(' ').trim()
}

function Section({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="text-[12px] leading-4 font-medium text-[var(--ink-3)]">{label}</h3>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </section>
  )
}

export function LibraryFilterPopover({ open, anchorRef, query, activeCount, onChangeQuery, onReset, onClose }: LibraryFilterPopoverProps) {
  const { t } = useI18n()
  const { st } = useM13SpatialT()
  const g = useGalleryT()
  const chip = (field: string, value: string, label: ReactNode, testId: string) => (
    <button key={value} type="button" data-testid={testId} aria-pressed={hasQueryPredicate(query, field, value)}
      onClick={() => onChangeQuery(toggleQueryPredicate(query, field, value))} className="weft-chip">{label}</button>
  )
  return (
    <Popover open={open} anchorRef={anchorRef} onClose={onClose} name="filter" label={st('filter.popoverAria')} width={344} testId="library-filter-popover" className="p-4">
      <div className="space-y-4">
        <Section label={g('ribbon.toggle')}><LibraryColorFilter query={query} onChangeQuery={onChangeQuery} /></Section>
        <Section label={st('filter.stage')}>{STAGES.map((stage) => chip('stage', stage, t(`stage.${stage}` as const), `filter-stage-${stage}`))}</Section>
        <Section label={st('filter.source')}>{SOURCES.map((source) => chip('source', source, t(`source.${source}` as const), `filter-source-${source}`))}</Section>
        <Section label={st('filter.rating')}>
          {chip('rating', '>=4', <><Star className="h-3.5 w-3.5 fill-current text-[var(--star)]" />{st('filter.rating4Plus')}</>, 'filter-rating-4plus')}
        </Section>
        <div className="flex items-center justify-between border-t border-[var(--line)] pt-3">
          <span data-testid="filter-popover-active-badge" className="text-[12px] text-[var(--ink-3)] tabular-nums">
            {activeCount > 0 ? st('filter.activeCount', { count: activeCount }) : st('filter.title')}
          </span>
          <button type="button" data-testid="filter-popover-reset" disabled={activeCount === 0} onClick={onReset}
            className="weft-tool -mr-2 disabled:pointer-events-none disabled:opacity-40">{st('filter.reset')}</button>
        </div>
      </div>
    </Popover>
  )
}
