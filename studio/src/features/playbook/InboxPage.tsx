import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Wand2 } from 'lucide-react'
import { approveDistillInbox, dismissDistillInbox, type DistillInboxItemDTO } from '../../api/endpoints/playbook'
import { TrayIcon } from '../../components/icons/places'
import { AsyncState } from '../../components/ui/AsyncState'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { PageFrame } from '../../components/ui/PageFrame'
import { useDeskCopy } from '../../i18n/playbookDeskCopy'
import { useUIStore } from '../../state/ui'
import { PlaybookBar } from './CardParts'
import { useSuggestions } from './playbookPlaces'
import { References } from './SheetActions'
import { SuggestModal } from './SuggestModal'
import { Template } from './Template'
import './readingDesk.css'

const KINDS = { pattern_card: 'kindPattern', prompt_recipe: 'kindPrompt', taste_rule: 'kindRule', tag_normalize: 'kindTag', design_system: 'kindSystem' } as const
const words = (value: unknown) => (typeof value === 'string' ? value : '')
const lines = (value: unknown) => (Array.isArray(value) ? value.filter((line): line is string => typeof line === 'string') : [])

/** What would be kept if it were taken: the steps, the prompt, the rule. */
function Inside({ item }: { item: DistillInboxItemDTO }) {
  const steps = lines(item.payload?.user_flow)
  const body = words(item.payload?.template_body)
  if (steps.length) return <ol className="weft-record-words">{steps.map((step, i) => <li key={i}><b>{i + 1}</b><span>{step}</span></li>)}</ol>
  if (body) return <Template body={body} />
  return <p className="weft-record-words">{words(item.payload?.rule_text)}</p>
}

/** What Weft suggests to keep. Nothing of it is in the playbook before somebody says so. */
export function InboxPage({ onSuggested }: { onSuggested: () => void }) {
  const t = useDeskCopy()
  const readOnly = useUIStore((s) => s.daemonReadonly)
  const qc = useQueryClient()
  const [choosing, setChoosing] = useState(false)
  const query = useSuggestions()
  const [source,setSource]=useState('')
  const origins:Record<string,string>={folder_ingest:'目录监听',research_digest:'链接调研',schedule_curation:'定时体检'}
  const items=(query.data?.items??[]).filter(i=>!source||i.trigger_source===source)
  const answer = useMutation({
    mutationFn: async ({ item, keep }: { item: DistillInboxItemDTO; keep: boolean }) => { if (keep) await approveDistillInbox(item.id); else await dismissDistillInbox(item.id) },
    onSuccess: (_, { item, keep }) => {
      void qc.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith('playbook-') })
      if (keep) useUIStore.getState().pushToast({ tone: 'success', title: `${t('taken')} · ${item.title}` })
    },
    onError: () => useUIStore.getState().pushToast({ tone: 'error', title: t('writeError') }),
  })
  const suggest = { label: t('suggest'), onClick: () => setChoosing(true) }
  const from = (item: DistillInboxItemDTO) => {
    const assets = item.source_refs?.filter((ref) => ref.startsWith('weft://asset/')).map((ref) => ref.slice('weft://asset/'.length)).filter(Boolean) ?? []
    return { assets, words: origins[item.trigger_source] ? origins[item.trigger_source] : item.trigger_source === 'annotation_cluster' ? t('fromNotes') : item.source_refs?.some((ref) => /prototype|screen/.test(ref)) ? t('fromPrototype') : assets.length ? t('fromAssets') : '' }
  }
  return (
    <PageFrame testId="playbook-page" title={t('inbox')} count={items.length} main={readOnly ? undefined : { ...suggest, icon: <Wand2 size={15} strokeWidth={2} />, testId: 'pb-suggest-btn' }}
      toolbar={<PlaybookBar><p className="weft-page-about">{t('inboxAbout')}</p></PlaybookBar>}>
      <div className="flex flex-wrap gap-1">{Object.entries({'':'全部',...origins}).map(([k,v])=><button key={k} className="weft-tool" aria-pressed={source===k} onClick={()=>setSource(k)}>{v}</button>)}</div>
      <AsyncState isLoading={query.isPending} error={query.isError ? query.error : undefined} onRetry={() => void query.refetch()}>
        {!items.length ? (
          <EmptyState testId="pb-inbox-empty" variant="region" icon={<TrayIcon size={30} />} title={t('inboxEmpty')} body={t('inboxEmptyBody')} action={readOnly ? undefined : suggest} />
        ) : (
          <div className="weft-records" data-testid="playbook-inbox-panel">
            {items.map((item) => {
              const source = from(item)
              return (
                <article key={item.id} className="weft-record" data-testid={`pb-inbox-item-${item.id}`}>
                  <div>
                    <h2 className="weft-record-name">{item.title}</h2>
                    <p className="weft-record-facts">{[item.proposal_kind in KINDS && t(KINDS[item.proposal_kind as keyof typeof KINDS]), source.words].filter(Boolean).join(' · ')}</p>
                  </div>
                  <div>
                    {item.trigger_source !== 'reverse_prompt' && item.summary && <p className="weft-record-words">{item.summary}</p>}
                    {source.assets.length > 0 && <References ids={source.assets.slice(0, 4)} />}
                    {!readOnly && (
                      <div className="weft-record-acts">
                        <Button size="sm" data-testid={`pb-inbox-approve-${item.id}`} disabled={answer.isPending} onClick={() => answer.mutate({ item, keep: true })}>{t('take')}</Button>
                        <Button size="sm" variant="ghost" data-testid={`pb-inbox-dismiss-${item.id}`} disabled={answer.isPending} onClick={() => answer.mutate({ item, keep: false })}>{t('leave')}</Button>
                      </div>
                    )}
                  </div>
                  <Inside item={item} />
                </article>
              )
            })}
          </div>
        )}
      </AsyncState>
      {choosing && <SuggestModal onClose={() => setChoosing(false)} onMade={() => { setChoosing(false); onSuggested() }} />}
    </PageFrame>
  )
}
