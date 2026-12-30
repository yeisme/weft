import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { getTaxonomyOverview, listDistillInbox, listPatternCards, listPromptRecipes, listTasteRules, playbookQueryKeys } from '../../api/endpoints/playbook'
import { BoardIcon, PatternIcon, PromptIcon, TasteIcon, TrayIcon } from '../../components/icons/places'
import { useI18nStore } from '../../i18n'
import type { Card } from './CardParts'

export type Drawer = 'patterns' | 'prompts' | 'taste' | 'inbox' | 'templates'

/** The things the playbook holds. */
export const DRAWERS = [
  { id: 'patterns', Icon: PatternIcon },
  { id: 'prompts', Icon: PromptIcon },
  { id: 'taste', Icon: TasteIcon },
  { id: 'inbox', Icon: TrayIcon },
  {id:'templates',Icon:BoardIcon},
] as const satisfies readonly { id: Drawer; Icon: typeof PatternIcon }[]

export function playbookUrl(drawer: Drawer, item = '') {
  const params = new URLSearchParams(drawer === 'patterns' ? {} : { drawer })
  if (item) params.set('item', item)
  const query = params.toString()
  return query ? `/playbook?${query}` : '/playbook'
}

/** The cards of one kind, found by the server where there is something to find. */
export function useCards(drawer: Drawer, tag = '', words = '') {
  const locale = useI18nStore((s) => s.locale)
  const params = { locale, tag: tag || undefined, q: words || undefined }
  return useQuery<{ items: Card[]; total: number }>({
    queryKey: drawer === 'prompts' ? playbookQueryKeys.prompts('', tag, words, locale) : playbookQueryKeys.patterns(tag, words, locale),
    queryFn: ({ signal }) => (drawer === 'prompts' ? listPromptRecipes(params, signal) : listPatternCards(params, signal)),
    placeholderData: keepPreviousData,
  })
}

export function useTasteRules() {
  const locale = useI18nStore((s) => s.locale)
  return useQuery({ queryKey: [...playbookQueryKeys.taste, locale], queryFn: ({ signal }) => listTasteRules(signal, locale) })
}

export const useSuggestions = () => useQuery({ queryKey: playbookQueryKeys.inbox('pending'), queryFn: ({ signal }) => listDistillInbox('pending', signal) })

/** Tags are kept as `feature:pricing`. Where the vocabulary has a word for it in the language of the reader, that is what is shown. */
export function useTagWords() {
  const locale = useI18nStore((s) => s.locale)
  const { data } = useQuery({ queryKey: playbookQueryKeys.taxonomy, queryFn: ({ signal }) => getTaxonomyOverview(signal), staleTime: Infinity, enabled: locale === 'zh-CN' })
  return (tag: string) => (locale === 'zh-CN' && data?.aliases?.find((alias) => alias.locale === locale && alias.canonical_key === tag)?.alias_key) || tag.slice(tag.indexOf(':') + 1).replaceAll('-', ' ')
}
