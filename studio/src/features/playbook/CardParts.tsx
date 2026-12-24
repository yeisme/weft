import { Trash2 } from 'lucide-react'
import { useDeskCopy } from '../../i18n/playbookDeskCopy'
import { Link } from 'react-router-dom'
import type { PatternCardDTO, PromptRecipeDTO } from '../../api/endpoints/playbook'
import { useI18nStore } from '../../i18n'
import type { DeskRoute } from './usePlaybookRoute'
export type Card = PatternCardDTO | PromptRecipeDTO
export type ListProps = { route: DeskRoute; compact: boolean }

export function CardTitle({ card, route, compact }: { card: Card } & ListProps) {
  const zh = useI18nStore((s) => s.locale === 'zh-CN')
  return (
    <div className="flex items-start justify-between gap-2">
      <h3 className={'at-title min-w-0 ' + (compact ? 'line-clamp-2 text-sm [text-wrap:pretty]' : 'text-base')}>
        <Link
          to={route.href(card.slug)}
          replace={compact}
          data-pb-item={card.slug}
          aria-current={route.item === card.slug ? 'page' : undefined}
          data-testid={'template_body' in card ? 'pb-render-open-' + card.slug : undefined}
          className="after:absolute after:inset-0 after:rounded-[var(--radius-card)] focus-visible:after:outline"
        >
          {card.title}
        </Link>
      </h3>
      <span
        className="text-xs shrink-0 text-[var(--ink-2)]"
        aria-label={(zh ? '评分 ' : 'Rating ') + card.rating}
      >
        ★ {card.rating}
      </span>
    </div>
  )
}

export function Tags({ card, route }: { card: Card; route: DeskRoute }) {
  return (
    <div
      data-testid={'pb-' + ('template_body' in card ? 'prompt' : 'pattern') + '-tags-' + card.slug}
      className="flex flex-wrap gap-x-2 text-xs text-[var(--ink-2)]"
    >
      {card.tags?.map((tag, i) => (
        <span className="min-w-0" key={tag}>
          {i > 0 && '· '}
          <button
            className="relative hover:text-[var(--signal)] max-md:min-h-11 max-md:min-w-11"
            onClick={() => route.filter({ tag: route.tag === tag ? '' : tag, ns: '' })}
          >
            #{tag}
          </button>
        </span>
      ))}
    </div>
  )
}

export type ListingActions = { remove: (card: Card) => void; pending: boolean }
export function RemoveCard({ card, remove, pending }: { card: Card } & ListingActions) {
  const t = useDeskCopy()
  return (
    <button
      type="button"
      className="relative inline-flex h-7 w-7 items-center justify-center text-[var(--ink-3)] hover:text-[var(--danger)] max-md:h-11 max-md:w-11"
      aria-label={t('remove') + ' ' + card.title}
      disabled={pending}
      onClick={() => remove(card)}
    >
      <Trash2 className="h-4 w-4" />
    </button>
  )
}
