import { useDeskCopy } from '../../i18n/playbookDeskCopy'
import { useCopyText } from './SheetActions'
import { patternText } from './patternText'
import type { PatternCardDTO } from '../../api/endpoints/playbook'
import { CardTitle, Tags, RemoveCard, type ListingActions, type ListProps } from './CardParts'

const SHOWN_STEPS = 3

export function PatternCardList({
  items,
  route,
  compact,
  remove,
  pending,
}: ListProps & ListingActions & { items: PatternCardDTO[] }) {
  const copy = useCopyText()
  const t = useDeskCopy()
  return (
    <>
      {items.map((card) => (
        <article
          key={card.id}
          data-testid={'pb-pattern-card-' + card.slug}
          className={'at-card relative min-w-0 ' + (compact ? 'space-y-1 px-3.5 py-3' : 'at-fold space-y-2 p-4')}
          data-selected={route.item === card.slug}
        >
          <CardTitle card={card} route={route} compact={compact} />
          <p className={(compact ? 'truncate text-xs' : 'text-sm') + ' text-[var(--ink-2)]'}>{card.summary || card.user_flow?.[0]}</p>
          {!compact && (
            <>
              <ol data-testid={'pb-pattern-flow-' + card.slug} className="space-y-1 text-sm">
                {card.user_flow?.slice(0, SHOWN_STEPS).map((step, i) => (
                  <li key={i}>
                    {i + 1}. {step}
                  </li>
                ))}
                {(card.user_flow?.length ?? 0) > SHOWN_STEPS && <li className="at-caption">…</li>}
              </ol>
              <Tags card={card} route={route} />
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  className="relative text-xs hover:underline max-md:min-h-11"
                  onClick={() => copy(patternText(card, t))}
                >
                  {t('prd')}
                </button>
                <RemoveCard card={card} remove={remove} pending={pending} />
              </div>
            </>
          )}
        </article>
      ))}
    </>
  )
}
