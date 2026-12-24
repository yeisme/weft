import type { PatternCardDTO, PromptRecipeDTO } from '../../api/endpoints/playbook'
import { useDeskCopy } from '../../i18n/playbookDeskCopy'
import type { Card, ListProps, ListingActions } from './CardParts'

import { PatternCardList } from './PatternCardList'
import { PromptRecipeList } from './PromptRecipeList'
import { Button } from '../../components/ui/Button'
import { Plus } from 'lucide-react'

export function PlaybookList({
  route,
  compact,
  items,
  onNew,
  remove,
  pending,
}: ListProps & ListingActions & { items: Card[]; onNew: () => void }) {
  const t = useDeskCopy()
  const prompt = route.drawer === 'prompts'
  const filtered = route.search || route.tag || route.ns
  return (
    <div
      className="min-w-0 space-y-3 [overflow-wrap:anywhere]"
      data-testid={'playbook-' + route.drawer + '-panel'}
    >
      <div className="flex items-center gap-2">
        <Button
          size="sm"
          className="max-md:h-11"
          data-testid={prompt ? 'pb-new-prompt-btn' : 'pb-new-pattern-btn'}
          onClick={onNew}
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          {t(prompt ? 'newPrompt' : 'newPattern')}
        </Button>
        <span className="flex-1" />
        {!compact && items.length > 0 && (
          <span className="at-caption flex items-center gap-1.5 max-md:hidden">
            <kbd className="weft-kbd">↑↓</kbd> {t('move')} <kbd className="weft-kbd">Enter</kbd> {t('open')}{' '}
            <kbd className="weft-kbd">/</kbd> {t('find')}
          </span>
        )}
      </div>
      {!items.length ? (
        <div className="py-8 text-sm">
          {t(filtered ? 'noMatches' : prompt ? 'emptyPrompts' : 'emptyPatterns')}
          {filtered && (
            <Button size="sm" className="ml-2 max-md:h-11" onClick={() => route.filter({ q: '', ns: '', tag: '' })}>
              {t('clear')}
            </Button>
          )}
        </div>
      ) : (
        <div className={compact ? 'space-y-2' : 'grid gap-3 @min-[620px]:grid-cols-2'}>
          {prompt ? (
            <PromptRecipeList
              items={items as PromptRecipeDTO[]}
              route={route}
              compact={compact}
              remove={remove}
              pending={pending}
            />
          ) : (
            <PatternCardList
              items={items as PatternCardDTO[]}
              route={route}
              compact={compact}
              remove={remove}
              pending={pending}
            />
          )}
        </div>
      )}
    </div>
  )
}
