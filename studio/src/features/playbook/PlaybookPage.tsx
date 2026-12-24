import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Search, Sparkles, Wand2 } from 'lucide-react'
import {
  listDistillInbox,
  listPatternCards,
  listPromptRecipes,
  playbookQueryKeys,
  reversePrompt,
} from '../../api/endpoints/playbook'
import { Button } from '../../components/ui/Button'
import { PageFrame } from '../../components/ui/PageFrame'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { useI18n, useI18nStore } from '../../i18n'
import { useProtoPlaybookT } from '../../i18n/protoPlaybookCopy'
import { useUIStore } from '../../state/ui'
import { DistillInboxPanel } from './DistillInboxPanel'
import { Desk, Status } from './Desk'
import type { Card } from './CardParts'
import { usePlaybookRoute } from './usePlaybookRoute'
import { useDeskCopy } from '../../i18n/playbookDeskCopy'
import { SynthesisBriefModal } from './SynthesisBriefModal'
import { TasteMemoryPanel } from './TasteMemoryPanel'

const NAMESPACE_TABS: ReadonlyArray<{ prefix: string; zh: string; en: string }> = [
  { prefix: '', zh: '全部维度', en: 'All' },
  { prefix: 'feature:', zh: '功能', en: 'Feature' },
  { prefix: 'pattern:', zh: '模式', en: 'Pattern' },
  { prefix: 'component:', zh: '组件', en: 'Component' },
  { prefix: 'style:', zh: '风格', en: 'Style' },
  { prefix: 'domain:', zh: '行业', en: 'Domain' },
  { prefix: 'platform:', zh: '端型', en: 'Platform' },
]

export function PlaybookPage() {
  const t = useProtoPlaybookT()
  const { t: appT } = useI18n()
  const locale = useI18nStore((s) => s.locale)
  const zh = locale === 'zh-CN'
  const pushToast = useUIStore((s) => s.pushToast)
  const qc = useQueryClient()

  const route = usePlaybookRoute()
  const { drawer: tab, search, tag: tagFilter, ns: nsPrefix } = route
  const text = useDeskCopy()
  const [editing, setEditing] = useState<Card | 'new' | null>(null)
  const [synthOpen, setSynthOpen] = useState(false)

  const patternsQuery = useQuery({
    queryKey: playbookQueryKeys.patterns(tagFilter, search, locale),
    queryFn: ({ signal }) =>
      listPatternCards({ locale, tag: tagFilter || undefined, q: search || undefined }, signal),
  })
  const promptsQuery = useQuery({
    queryKey: playbookQueryKeys.prompts('', tagFilter, search, locale),
    queryFn: ({ signal }) =>
      listPromptRecipes({ locale, tag: tagFilter || undefined, q: search || undefined }, signal),
  })
  const inboxQuery = useQuery({
    queryKey: playbookQueryKeys.inbox('pending'),
    queryFn: ({ signal }) => listDistillInbox('pending', signal),
  })

  const reverseMut = useMutation({
    mutationFn: () => reversePrompt({ locale }),
    onError: () => pushToast({ tone: 'error', title: text('writeError') }),
    onSuccess: (proposal) => {
      void qc.invalidateQueries({ queryKey: ['playbook-inbox'] })
      route.switchDrawer('inbox')
      pushToast({ tone: 'success', title: proposal.title })
    },
  })

  const patterns = patternsQuery.data?.items ?? []
  const prompts = promptsQuery.data?.items ?? []
  const pendingInbox = inboxQuery.data?.items ?? []
  const selected = tab === 'prompts' ? promptsQuery : patternsQuery
  // On a phone an open card starts at the top of the screen: the way back is on the card.
  const beforeCard = route.item && (tab === 'patterns' || tab === 'prompts') ? ' max-md:hidden' : ''
  return (
    <PageFrame
      testId="playbook-page"
      kicker={appT('nav.creator')}
      title={t('pb.title')}
      actions={
        !editing && (
          <div className={'flex max-w-full flex-wrap items-center gap-2' + beforeCard}>
            <Button
              size="sm"
              className="max-md:h-11"
              variant="secondary"
              data-testid="pb-reverse-prompt-btn"
              loading={reverseMut.isPending}
              onClick={() => reverseMut.mutate()}
            >
              <Wand2 className="h-3.5 w-3.5" />
              <span>{t('pb.reversePromptBtn')}</span>
            </Button>
            <Button
              size="sm"
              className="max-md:h-11"
              variant="primary"
              data-testid="pb-synthesize-btn"
              onClick={() => setSynthOpen(true)}
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>{t('pb.synthesizeBtn')}</span>
            </Button>
          </div>
        )
      }
      rule={tab !== 'patterns' && tab !== 'prompts'}
      toolbar={
        !editing && (
          <div className={'flex w-full min-w-0 flex-col gap-2.5' + beforeCard}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <SegmentedPill
                size="sm"
                value={tab}
                ariaLabel={t('pb.title')}
                onChange={route.switchDrawer}
                options={[
                  {
                    value: 'patterns',
                    label: text('patterns'),
                    count: patterns.length,
                    testId: 'pb-tab-patterns',
                  },
                  {
                    value: 'prompts',
                    label: text('prompts'),
                    count: prompts.length,
                    testId: 'pb-tab-prompts',
                  },
                  { value: 'taste', label: text('taste'), testId: 'pb-tab-taste' },
                  {
                    value: 'inbox',
                    label: text('inbox'),
                    count: pendingInbox.length,
                    testId: 'pb-tab-inbox',
                  },
                ]}
              />

              {(tab === 'patterns' || tab === 'prompts') && (
                <div className="relative flex w-full items-center max-w-72">
                  <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[var(--ink-3)]" />
                  <input
                    id="pb-search"
                    aria-label={text('search')}
                    type="search"
                    data-testid="pb-search-input"
                    value={search}
                    onChange={(e) => route.filter({ q: e.target.value })}
                    placeholder={zh ? '搜索功能卡、提示词或标签…' : 'Search patterns, prompts, tags…'}
                    className="weft-field h-8 w-full rounded-[var(--radius-control,10px)] pl-8 pr-2.5 text-xs max-md:h-11"
                  />
                </div>
              )}
            </div>

            {(tab === 'patterns' || tab === 'prompts') && (
              <div
                data-testid="pb-namespace-strip"
                className="flex items-center justify-between gap-3 border-b border-[var(--line)]"
              >
                <div
                  role="tablist"
                  aria-label={zh ? '维度筛选' : 'Dimension filter'}
                  className="flex min-w-0 items-center gap-4 overflow-x-auto"
                >
                  {NAMESPACE_TABS.map((ns) => {
                    const active = (nsPrefix === ns.prefix || nsPrefix + ':' === ns.prefix) && !tagFilter
                    return (
                      <button
                        key={ns.prefix || 'all'}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        data-testid={`pb-ns-${ns.prefix || 'all'}`}
                        onClick={() => {
                          route.filter({ ns: ns.prefix, tag: '' })
                        }}
                        className={`relative h-9 shrink-0 max-md:h-11 max-md:min-w-11 whitespace-nowrap text-xs cursor-pointer ${
                          active
                            ? 'font-semibold text-[var(--ink)]'
                            : 'font-normal text-[var(--ink-2)] hover:text-[var(--ink)]'
                        }`}
                      >
                        {zh ? ns.zh : ns.en}
                        {active && (
                          <span
                            aria-hidden="true"
                            className="absolute inset-x-0 bottom-0 h-[1.5px] rounded-full bg-[var(--signal)]"
                          />
                        )}
                      </button>
                    )
                  })}
                </div>

                {tagFilter && (
                  <button
                    type="button"
                    data-testid="pb-active-tag-filter"
                    onClick={() => route.filter({ tag: '' })}
                    aria-label={text('clear') + ' #' + tagFilter}
                    className="inline-flex max-w-[50%] max-md:min-h-11 truncate items-center gap-1 rounded-[var(--radius-chip,6px)] bg-[var(--signal-bg)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--signal)] hover:opacity-85 cursor-pointer"
                  >
                    <span>#{tagFilter}</span>
                    <span aria-hidden="true">×</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )
      }
    >
      {(tab === 'patterns' || tab === 'prompts') && (
        <Desk
          route={route}
          items={selected.data?.items ?? []}
          loading={selected.isPending}
          error={selected.isError}
          retry={() => void selected.refetch()}
          editing={editing}
          setEditing={setEditing}
        />
      )}
      {tab === 'taste' && <TasteMemoryPanel />}
      {tab === 'inbox' &&
        (inboxQuery.isPending ? (
          <Status />
        ) : inboxQuery.isError ? (
          <Status retry={() => void inboxQuery.refetch()} />
        ) : (
          <DistillInboxPanel items={pendingInbox} />
        ))}
      <SynthesisBriefModal
        open={synthOpen}
        initialTag={tagFilter || undefined}
        onClose={() => setSynthOpen(false)}
      />
    </PageFrame>
  )
}
