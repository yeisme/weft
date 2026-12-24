import type { PromptRecipeDTO } from '../../api/endpoints/playbook'
import { useProtoPlaybookT } from '../../i18n/protoPlaybookCopy'
import { CardTitle, Tags, RemoveCard, type ListingActions, type ListProps } from './CardParts'

export function PromptRecipeList({
  items,
  route,
  compact,
  remove,
  pending,
}: ListProps & ListingActions & { items: PromptRecipeDTO[] }) {
  const t = useProtoPlaybookT()
  return (
    <>
      {items.map((card) => (
        <article
          key={card.id}
          data-testid={'pb-prompt-card-' + card.slug}
          className={'at-card relative min-w-0 ' + (compact ? 'space-y-1 px-3.5 py-3' : 'at-fold space-y-2 p-4')}
          data-selected={route.item === card.slug}
        >
          <CardTitle card={card} route={route} compact={compact} />
          <p className={(compact ? 'truncate text-xs' : 'line-clamp-3 text-sm') + ' text-[var(--ink-2)]'}>
            {card.summary || card.template_body}
          </p>
          {!compact && (
            <>
              <span className="at-caption">{t('pb.useCount', { count: card.use_count })}</span>
              <Tags card={card} route={route} />
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  className="relative text-xs hover:underline max-md:min-h-11"
                  onClick={() => route.open(card.slug)}
                >
                  {t('pb.renderPrompt')}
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
