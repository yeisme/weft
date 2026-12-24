import { useQuery } from '@tanstack/react-query'
import { Button } from '../../components/ui/Button'
import { getPatternCard, getPromptRecipe } from '../../api/endpoints/playbook'
import { useDeskCopy } from '../../i18n/playbookDeskCopy'
import { useI18nStore } from '../../i18n'
import { PatternSheet } from './PatternSheet'
import { PromptSheet } from './PromptSheet'
import { PlaybookList } from './PlaybookList'
import { Tags, type Card } from './CardParts'
import { SheetBar, SheetFacts } from './SheetBar'
import { CardForm } from './CardForm'
import { useCardActions, UndoToast } from './useCardActions'
import { usePlaybookKeys } from './usePlaybookKeys'
import type { DeskRoute } from './usePlaybookRoute'

export function Status({ retry }: { retry?: () => void }) {
  const t = useDeskCopy()
  if (retry)
    return (
      <p role="alert">
        {t('loadError')}{' '}
        <Button size="sm" className="max-md:h-11" onClick={retry}>
          {t('retry')}
        </Button>
      </p>
    )
  return (
    <div role="status" aria-busy="true" className="grid gap-3 @min-[620px]:grid-cols-2">
      {[1, 2, 3, 4].map((i) => (
        <div key={i} className="at-card space-y-3 p-4">
          <div className="h-5 w-2/3 bg-[var(--bg-well)]" />
          <div className="h-14 bg-[var(--bg-well)]" />
        </div>
      ))}
    </div>
  )
}
export function Desk({
  route,
  items,
  loading,
  error,
  retry,
  editing,
  setEditing,
}: {
  route: DeskRoute
  items: Card[]
  loading: boolean
  error: boolean
  retry: () => void
  editing: Card | 'new' | null
  setEditing: (value: Card | 'new' | null) => void
}) {
  const t = useDeskCopy()
  const locale = useI18nStore((s) => s.locale)
  const prompt = route.drawer === 'prompts'
  const listed = items.find((c) => c.slug === route.item)
  const detail = useQuery<Card>({
    queryKey: ['playbook-' + route.drawer, 'detail', route.item, locale],
    enabled:
      !!route.item && !loading && (!listed || ('source_screen_id' in listed && !!listed.source_screen_id)),
    queryFn: ({ signal }) =>
      prompt ? getPromptRecipe(route.item, locale, signal) : getPatternCard(route.item, locale, signal),
    retry: false,
  })
  const card = route.item
    ? listed && 'source_screen_id' in listed && listed.source_screen_id
      ? {
          ...listed,
          source_prototype_id:
            detail.data && 'source_prototype_id' in detail.data
              ? detail.data.source_prototype_id
              : undefined,
        }
      : (listed ?? (detail.isError ? undefined : detail.data))
    : undefined
  const active = card?.slug ?? ''
  const { mutation, undoId } = useCardActions((result, kind) => {
    setEditing(null)
    if (kind === 'delete') route.close()
    else if (kind === 'save' && route.item !== result.slug) route.open(result.slug)
  })
  const edit = (slug: string) => {
    const selected = items.find((c) => c.slug === slug) ?? card
    if (selected) {
      mutation.reset()
      setEditing(selected)
      if (slug !== route.item) route.open(slug)
    }
  }
  usePlaybookKeys(route, active, !!editing, edit)
  const missing = detail.isError && 'status' in detail.error && detail.error.status === 404
  const rows = route.ns
    ? items.filter((c) =>
        c.tags?.some((tag) => tag.startsWith(route.ns.endsWith(':') ? route.ns : route.ns + ':')),
      )
    : items
  return (
    <div className="@container">
      {editing ? (
        <div className="at-card mx-auto max-w-3xl p-5 max-md:[&_button]:min-h-11">
          <CardForm
            card={editing === 'new' ? undefined : editing}
            prompt={prompt}
            cancel={() => setEditing(null)}
            pending={mutation.isPending}
            error={mutation.isError}
            save={(input) =>
              mutation.mutate({ kind: 'save', input, card: editing === 'new' ? undefined : editing })
            }
          />
        </div>
      ) : loading || (route.item && !card && detail.isPending) ? (
        <Status />
      ) : error ? (
        <Status retry={retry} />
      ) : (
        <>
          {route.item &&
            !card &&
            (missing ? (
              <p role="status">{t('missing')}</p>
            ) : (
              <Status retry={() => void detail.refetch()} />
            ))}
          <div
            className={card ? 'grid items-start gap-4 @min-[900px]:grid-cols-[16rem_minmax(0,1fr)]' : ''}
          >
            <div className={card ? 'hidden @min-[900px]:block min-w-0' : ''}>
              <PlaybookList
                route={route}
                items={rows}
                pending={mutation.isPending}
                remove={(card) => mutation.mutate({ kind: 'delete', card })}
                compact={!!card}
                onNew={() => {
                  mutation.reset()
                  setEditing('new')
                }}
              />
            </div>
            {card && (
              <article
                tabIndex={-1}
                id="pb-sheet"
                key={card.id + locale}
                className="at-card min-w-0 space-y-5 px-4 pt-3 pb-6 text-sm leading-relaxed outline-none [overflow-wrap:anywhere] @min-[620px]:px-7"
              >
                <SheetBar
                  card={card}
                  rows={rows}
                  route={route}
                  pending={mutation.isPending}
                  onEdit={() => edit(card.slug)}
                  onReset={() => mutation.mutate({ kind: 'reset', card })}
                  onRemove={() => mutation.mutate({ kind: 'delete', card })}
                />
                <header className="space-y-1.5">
                  <h2 className="at-section">{card.title}</h2>
                  {card.summary && (
                    <p className="max-w-[44rem] whitespace-pre-wrap text-[var(--ink-2)]">{card.summary}</p>
                  )}
                  <SheetFacts card={card} />
                </header>
                {'template_body' in card ? <PromptSheet card={card} /> : <PatternSheet card={card} />}
                <Tags route={route} card={card} />
              </article>
            )}
          </div>
        </>
      )}
      {undoId && <UndoToast key={undoId} id={undoId} />}
    </div>
  )
}
