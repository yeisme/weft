import type { ReactElement } from 'react'
import { ChevronLeft, ChevronRight, ChevronUp, Pencil, RotateCcw, Trash2 } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { Tooltip } from '../../components/ui/Tooltip'
import { useI18nStore } from '../../i18n'
import { categoryName, useDeskCopy } from '../../i18n/playbookDeskCopy'
import { useProtoPlaybookT } from '../../i18n/protoPlaybookCopy'
import type { Card } from './CardParts'
import type { DeskRoute } from './usePlaybookRoute'

function Tool({ label, keys, danger, disabled, onClick, icon }: {
  label: string
  keys?: string[]
  danger?: boolean
  disabled?: boolean
  onClick: () => void
  icon: ReactElement
}) {
  return (
    <Tooltip label={label} keys={keys} side="bottom">
      <button
        type="button"
        aria-label={label}
        disabled={disabled}
        onClick={onClick}
        className={
          'at-press inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[8px] text-[var(--ink-2)] hover:bg-[var(--bg-hover)] disabled:opacity-40 max-md:h-11 max-md:w-11 ' +
          (danger ? 'hover:text-[var(--danger)]' : 'hover:text-[var(--ink)]')
        }
      >
        {icon}
      </button>
    </Tooltip>
  )
}

/** The way back, the neighbours and what can be done with the card itself. Using it belongs to the sheet below. */
export function SheetBar({ card, rows, route, pending, onEdit, onReset, onRemove }: {
  card: Card
  rows: Card[]
  route: DeskRoute
  pending: boolean
  onEdit: () => void
  onReset: () => void
  onRemove: () => void
}) {
  const t = useDeskCopy()
  const at = rows.findIndex((row) => row.slug === card.slug)
  const step = (by: number) => route.open(rows[(at + by + rows.length) % rows.length].slug)
  return (
    <div className="-mx-2 flex items-center gap-0.5">
      <Tooltip label={t('back')} keys={['Esc']} side="bottom">
        <Button variant="ghost" size="sm" className="max-md:h-11" onClick={route.close}>
          <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
          {t('back')}
        </Button>
      </Tooltip>
      <span className="flex-1" />
      {at >= 0 && rows.length > 1 && (
        <>
          <Tool label={t('previous')} keys={['←']} onClick={() => step(-1)} icon={<ChevronLeft className="h-4 w-4" />} />
          <span className="at-folio">
            {at + 1}/{rows.length}
          </span>
          <Tool label={t('next')} keys={['→']} onClick={() => step(1)} icon={<ChevronRight className="h-4 w-4" />} />
          <span aria-hidden="true" className="mx-1.5 h-4 w-px bg-[var(--line)]" />
        </>
      )}
      <Tool label={t('edit')} keys={['E']} disabled={pending} onClick={onEdit} icon={<Pencil className="h-3.5 w-3.5" />} />
      {card.builtin && card.modified && (
        <Tool label={t('reset')} disabled={pending} onClick={onReset} icon={<RotateCcw className="h-3.5 w-3.5" />} />
      )}
      <Tool label={t('remove')} danger disabled={pending} onClick={onRemove} icon={<Trash2 className="h-3.5 w-3.5" />} />
    </div>
  )
}

/** One quiet line: rating, uses, category, where the card comes from. */
export function SheetFacts({ card }: { card: Card }) {
  const t = useDeskCopy()
  const pb = useProtoPlaybookT()
  const zh = useI18nStore((s) => s.locale === 'zh-CN')
  const facts = [
    card.rating > 0 && '★ ' + card.rating,
    'template_body' in card && categoryName(card.category, zh),
    card.use_count > 0 && pb('pb.useCount', { count: card.use_count }),
    card.builtin && t(card.modified ? 'modified' : 'builtin'),
  ].filter(Boolean)
  return facts.length > 0 ? <p className="at-caption">{facts.join('  ·  ')}</p> : null
}
