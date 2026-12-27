import { Copy, Pencil, RotateCcw, Trash2 } from 'lucide-react'
import { Kinds } from '../../components/page/PageBar'
import { useIsMobile } from '../../app/useIsMobile'
import type { PatternCardDTO, PromptRecipeDTO } from '../../api/endpoints/playbook'
import type { ContextMenuItem } from '../../components/ui/ContextMenu'
import { useI18nStore } from '../../i18n'
import { categoryName, useDeskCopy } from '../../i18n/playbookDeskCopy'
import { useProtoPlaybookT } from '../../i18n/protoPlaybookCopy'
import { DRAWERS, useTagWords } from './playbookPlaces'
import { usePlaybookRoute } from './usePlaybookRoute'

export type Card = PatternCardDTO | PromptRecipeDTO
export const isPrompt = (card: Card): card is PromptRecipeDTO => 'template_body' in card

/** The tags of a card as words. Each leads to every card that has it. */
export function Tags({ card, onPick }: { card: Card; onPick: (tag: string) => void }) {
  const word = useTagWords()
  if (!card.tags?.length) return null
  return (
    <p className="weft-words" data-testid={`pb-${isPrompt(card) ? 'prompt' : 'pattern'}-tags-${card.slug}`}>
      {card.tags.map((tag) => <button key={tag} type="button" title={tag} data-tag={tag} onClick={() => onPick(tag)}>{word(tag)}</button>)}
    </p>
  )
}

/** One quiet line: rating, category, uses, where the card comes from. */
export function useFacts() {
  const t = useDeskCopy()
  const pb = useProtoPlaybookT()
  const zh = useI18nStore((s) => s.locale === 'zh-CN')
  return (card: Card) => [
    isPrompt(card) && categoryName(card.category, zh),
    card.rating > 0 && `★ ${card.rating}`,
    card.use_count > 0 && pb('pb.useCount', { count: card.use_count }),
    card.builtin && t(card.modified ? 'modified' : 'builtin'),
  ].filter(Boolean).join(' · ')
}

export interface CardActs {
  edit: (card: Card) => void
  reset: (card: Card) => void
  remove: (card: Card) => void
}

/** What can be done with a card itself, the same in the list and behind its name. */
export function useCardMenu(acts: CardActs, onCopy?: (card: Card) => void) {
  const t = useDeskCopy()
  return (card: Card): ContextMenuItem[] => [
    { id: 'edit', label: t('edit'), icon: <Pencil size={16} />, shortcut: 'E', onSelect: () => acts.edit(card) },
    ...(onCopy ? [{ id: 'copy', label: t(isPrompt(card) ? 'copy' : 'prd'), icon: <Copy size={16} />, onSelect: () => onCopy(card) }] : []),
    ...(card.builtin && card.modified ? [{ id: 'reset', label: t('reset'), icon: <RotateCcw size={16} />, onSelect: () => acts.reset(card) }] : []),
    { id: 'line', divider: true },
    { id: 'delete', label: t('remove'), icon: <Trash2 size={16} />, danger: true, onSelect: () => acts.remove(card) },
  ]
}

/** On a phone the side bar is put away, so the four kinds stand on the line of the page. Elsewhere it holds what the page has of its own. */
export function PlaybookBar({ children }: { children?: React.ReactNode }) {
  const t = useDeskCopy()
  const route = usePlaybookRoute()
  if (!useIsMobile()) return children
  return <Kinds label={t('kinds')} value={route.drawer} onChange={route.switchDrawer} options={DRAWERS.map(({ id }) => ({ value: id, label: t(id), testId: `pb-tab-${id}` }))} />
}
