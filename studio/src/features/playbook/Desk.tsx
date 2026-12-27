import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { getPatternCard, getPromptRecipe } from '../../api/endpoints/playbook'
import { AsyncState } from '../../components/ui/AsyncState'
import { PageFrame } from '../../components/ui/PageFrame'
import { useI18nStore } from '../../i18n'
import { useDeskCopy } from '../../i18n/playbookDeskCopy'
import { CardForm } from './CardForm'
import { CardIndex } from './CardIndex'
import { isPrompt, type Card, type CardActs } from './CardParts'
import { GatherModal } from './GatherModal'
import { PatternSheet } from './PatternSheet'
import { useCards } from './playbookPlaces'
import { PromptSheet } from './PromptSheet'
import { SuggestModal } from './SuggestModal'
import { useCardActions, UndoToast } from './useCardActions'
import { usePlaybookKeys } from './usePlaybookKeys'
import type { DeskRoute } from './usePlaybookRoute'

/** The cards of one kind: the list, one of them open, or one being written. */
export function Desk({ route }: { route: DeskRoute }) {
  const t = useDeskCopy()
  const locale = useI18nStore((s) => s.locale)
  const prompt = route.drawer === 'prompts'
  const [editing, setEditing] = useState<Card | 'new' | null>(null)
  const [dialog, setDialog] = useState<'suggest' | 'gather' | null>(null)
  const list = useCards(route.drawer, route.tag, route.search)
  const items = list.data?.items ?? []
  const listed = items.find((card) => card.slug === route.item)
  // A card that is not on the list is asked for by its name. One made from a screen is asked for again: only then does it say which prototype that is.
  const detail = useQuery<Card>({
    queryKey: [`playbook-${route.drawer}`, 'detail', route.item, locale],
    enabled: Boolean(route.item) && !list.isPending && (!listed || ('source_screen_id' in listed && Boolean(listed.source_screen_id))),
    queryFn: ({ signal }) => (prompt ? getPromptRecipe(route.item, locale, signal) : getPatternCard(route.item, locale, signal)),
    retry: false,
  })
  const card = !route.item ? undefined
    : listed && 'source_screen_id' in listed && listed.source_screen_id ? { ...listed, source_prototype_id: detail.data && 'source_prototype_id' in detail.data ? detail.data.source_prototype_id : undefined }
    : listed ?? (detail.isError ? undefined : detail.data)
  const { mutation, undoId } = useCardActions((result, kind) => {
    setEditing(null)
    if (kind === 'delete') route.close()
    else if (kind === 'save' && route.item !== result.slug) route.open(result.slug)
  })
  const edit = (chosen: Card | 'new') => { mutation.reset(); setEditing(chosen) }
  const acts: CardActs = { edit, reset: (chosen) => mutation.mutate({ kind: 'reset', card: chosen }), remove: (chosen) => mutation.mutate({ kind: 'delete', card: chosen }) }

  const shown = route.ns ? items.filter((item) => item.tags?.some((tag) => tag.startsWith(route.ns.endsWith(':') ? route.ns : `${route.ns}:`))) : items
  const slugs = shown.map((item) => item.slug)
  usePlaybookKeys(route, slugs, card?.slug ?? '', Boolean(editing || dialog), (slug) => {
    const chosen = items.find((item) => item.slug === slug) ?? card
    if (chosen) edit(chosen)
  })
  const missing = Boolean(route.item) && detail.isError && 'status' in detail.error && detail.error.status === 404

  const view = () => {
    if (editing) return (
      <CardForm card={editing === 'new' ? undefined : editing} prompt={prompt} cancel={() => setEditing(null)} pending={mutation.isPending} error={mutation.isError}
        save={(input) => mutation.mutate({ kind: 'save', input, card: editing === 'new' ? undefined : editing })} />
    )
    if (card) {
      const page = { route, slugs, acts }
      return isPrompt(card) ? <PromptSheet key={card.id + locale} card={card} {...page} /> : <PatternSheet key={card.id + locale} card={card} {...page} />
    }
    if (route.item && !missing && !list.isError) return (
      <PageFrame testId="playbook-page" title={t(route.drawer)}><AsyncState isLoading={!detail.isError} error={detail.error} onRetry={() => void detail.refetch()}>{null}</AsyncState></PageFrame>
    )
    return (
      <CardIndex route={route} items={shown} all={items} loading={list.isPending} error={list.isError ? list.error : undefined} retry={() => void list.refetch()} missing={missing} acts={acts}
        onNew={() => edit('new')} onSuggest={() => setDialog('suggest')} onGather={() => setDialog('gather')} />
    )
  }
  return (
    <>
      {view()}
      {dialog === 'suggest' && <SuggestModal onClose={() => setDialog(null)} onMade={() => { setDialog(null); route.switchDrawer('inbox') }} />}
      {dialog === 'gather' && <GatherModal tag={route.tag} onClose={() => setDialog(null)} />}
      {undoId && <UndoToast key={undoId} id={undoId} />}
    </>
  )
}
