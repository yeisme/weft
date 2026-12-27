import { Ellipsis, FileText, Wand2, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { PatternIcon, PromptIcon } from '../../components/icons/places'
import { Kinds } from '../../components/page/PageBar'
import { Say } from '../../components/page/Part'
import { AsyncState } from '../../components/ui/AsyncState'
import { ContextMenu, useContextMenu } from '../../components/ui/ContextMenu'
import { EmptyState } from '../../components/ui/EmptyState'
import { PageFrame } from '../../components/ui/PageFrame'
import { useI18nStore } from '../../i18n'
import { useDeskCopy } from '../../i18n/playbookDeskCopy'
import { useUIStore } from '../../state/ui'
import { PlaybookBar, Tags, isPrompt, useCardMenu, useFacts, type Card, type CardActs } from './CardParts'
import { patternText } from './patternText'
import { useTagWords } from './playbookPlaces'
import { useCopyText } from './SheetActions'
import { Template } from './Template'
import type { DeskRoute } from './usePlaybookRoute'

const STEPS = 3
/** What the tags of a card can be about. */
const ABOUT: readonly { ns: string; zh: string; en: string }[] = [
  { ns: 'feature:', zh: '功能', en: 'Feature' },
  { ns: 'pattern:', zh: '做法', en: 'Pattern' },
  { ns: 'component:', zh: '组件', en: 'Component' },
  { ns: 'style:', zh: '风格', en: 'Style' },
  { ns: 'domain:', zh: '行业', en: 'Field' },
  { ns: 'platform:', zh: '设备', en: 'Device' },
]
const about = (card: Card, ns: string) => card.tags?.some((tag) => tag.startsWith(ns))

export function CardIndex({ route, items: shown, all, loading, error, retry, missing, acts, onNew, onSuggest, onGather }: {
  route: DeskRoute
  items: readonly Card[]
  /** With those that the filter leaves out. */
  all: readonly Card[]
  loading: boolean
  error?: unknown
  retry: () => void
  missing: boolean
  acts: CardActs
  onNew: () => void
  onSuggest: () => void
  onGather: () => void
}) {
  const t = useDeskCopy()
  const zh = useI18nStore((s) => s.locale === 'zh-CN')
  const readOnly = useUIStore((s) => s.daemonReadonly)
  const word = useTagWords()
  const facts = useFacts()
  const copy = useCopyText()
  const menu = useContextMenu<Card>()
  const itemsOf = useCardMenu(acts, (card) => void copy(isPrompt(card) ? card.template_body : patternText(card, t)))
  const prompts = route.drawer === 'prompts'
  const kinds = ABOUT.filter(({ ns }) => all.some((card) => about(card, ns)) || ns.startsWith(route.ns || ' '))
  const filtered = Boolean(route.search || route.tag || route.ns)
  const chosen = menu.menu.data
  const Icon = prompts ? PromptIcon : PatternIcon

  return (
    <PageFrame testId="playbook-page" title={t(route.drawer)} count={shown.length}
      main={readOnly ? undefined : { label: t(prompts ? 'newPrompt' : 'newPattern'), onClick: onNew, testId: prompts ? 'pb-new-prompt-btn' : 'pb-new-pattern-btn' }}
      search={{ value: route.search, onChange: (q) => route.filter({ q }), label: t(prompts ? 'searchPrompts' : 'searchPatterns'), testId: 'pb-search-input' }}
      toolbar={(
        <PlaybookBar>
          {kinds.length > 1 && (
            <div data-testid="pb-namespace-strip" className="contents">
              <Kinds label={t('about')} value={route.tag ? 'tag' : route.ns && !route.ns.endsWith(':') ? `${route.ns}:` : route.ns} onChange={(ns) => route.filter({ ns, tag: '' })}
                options={[{ value: '', label: t('all'), testId: 'pb-ns-all' }, ...kinds.map(({ ns, ...name }) => ({ value: ns, label: zh ? name.zh : name.en, testId: `pb-ns-${ns}` }))]} />
            </div>
          )}
        </PlaybookBar>
      )}
      actions={(
        <>
          {route.tag && (
            <button type="button" className="weft-tool" aria-pressed="true" data-testid="pb-active-tag-filter" aria-label={`${t('clear')} · ${word(route.tag)}`} onClick={() => route.filter({ tag: '' })}>
              <b>{word(route.tag)}</b><X size={14} aria-hidden="true" />
            </button>
          )}
          {!readOnly && <button type="button" className="weft-tool" data-testid="pb-suggest-btn" aria-label={t('suggest')} onClick={onSuggest}><Wand2 size={16} strokeWidth={1.8} /><span>{t('suggest')}</span></button>}
          {!prompts && !readOnly && <button type="button" className="weft-tool" data-testid="pb-synthesize-btn" aria-label={t('gather')} onClick={onGather}><FileText size={16} strokeWidth={1.8} /><span>{t('gather')}</span></button>}
        </>
      )}>
      <AsyncState isLoading={loading} error={error} onRetry={retry}>
        {missing && <div className="py-3"><Say tone="warn" role="status">{t('missing')}</Say></div>}
        {!shown.length ? (
          <EmptyState testId="pb-empty" variant="region" icon={<Icon size={30} />} title={t(filtered ? 'noMatches' : prompts ? 'noPrompts' : 'noPatterns')} body={filtered ? undefined : t(prompts ? 'emptyPrompts' : 'emptyPatterns')}
            action={filtered ? { label: t('clear'), onClick: () => route.filter({ q: '', ns: '', tag: '' }) } : readOnly ? undefined : { label: t(prompts ? 'newPrompt' : 'newPattern'), onClick: onNew }} />
        ) : (
          <div className="weft-records" data-testid={`playbook-${route.drawer}-panel`}>
            {shown.map((card) => (
              <article key={card.id} className="weft-record" data-link="" data-testid={`pb-${isPrompt(card) ? 'prompt' : 'pattern'}-card-${card.slug}`} onContextMenu={readOnly ? undefined : (e) => menu.openMenu(e, card)}>
                <div>
                  <h2 className="weft-record-name"><Link className="weft-line-reach" to={route.href(card.slug)} data-pb-item={card.slug} data-testid={isPrompt(card) ? `pb-render-open-${card.slug}` : undefined}>{card.title}</Link></h2>
                  <p className="weft-record-facts">{facts(card)}</p>
                </div>
                <div>
                  {card.summary && <p className="weft-record-words">{card.summary}</p>}
                  <Tags card={card} onPick={(tag) => route.filter({ tag, ns: '' })} />
                </div>
                {isPrompt(card) ? <Template body={card.template_body} variables={card.variables} /> : (
                  <ol className="weft-record-words" data-testid={`pb-pattern-flow-${card.slug}`}>
                    {card.user_flow?.slice(0, STEPS).map((step, i) => <li key={i}><b>{i + 1}</b><span>{step}</span></li>)}
                    {(card.user_flow?.length ?? 0) > STEPS && <li><b /><span className="text-[var(--ink-3)]">{t('moreSteps').replace('{n}', String(card.user_flow.length - STEPS))}</span></li>}
                  </ol>
                )}
                {!readOnly && (
                  <button type="button" className="weft-icon-btn weft-record-more" aria-haspopup="menu" aria-label={`${t('more')} · ${card.title}`} data-testid={`pb-more-${card.slug}`}
                    onClick={(e) => { const box = e.currentTarget.getBoundingClientRect(); menu.openAt(box.right - 208, box.bottom + 5, card) }}><Ellipsis size={17} /></button>
                )}
              </article>
            ))}
          </div>
        )}
      </AsyncState>
      <ContextMenu open={menu.menu.open} x={menu.menu.x} y={menu.menu.y} onClose={menu.closeMenu} items={chosen ? itemsOf(chosen) : []} ariaLabel={chosen?.title} testId="pb-card-menu" />
    </PageFrame>
  )
}
