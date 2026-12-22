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
import { PatternCardList } from './PatternCardList'
import { PromptRecipeList } from './PromptRecipeList'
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

  const [tab, setTab] = useState<'patterns' | 'prompts' | 'taste' | 'inbox'>('patterns')
  const [nsPrefix, setNsPrefix] = useState('')
  const [tagFilter, setTagFilter] = useState('')
  const [search, setSearch] = useState('')
  const [synthOpen, setSynthOpen] = useState(false)

  const { data: patternsRes } = useQuery({
    queryKey: playbookQueryKeys.patterns(tagFilter, search),
    queryFn: ({ signal }) => listPatternCards({ tag: tagFilter || undefined, q: search || undefined }, signal),
  })
  const { data: promptsRes } = useQuery({
    queryKey: playbookQueryKeys.prompts('', tagFilter, search),
    queryFn: ({ signal }) => listPromptRecipes({ tag: tagFilter || undefined, q: search || undefined }, signal),
  })
  const { data: inboxRes } = useQuery({
    queryKey: playbookQueryKeys.inbox('pending'),
    queryFn: ({ signal }) => listDistillInbox('pending', signal),
  })

  const reverseMut = useMutation({
    mutationFn: () => reversePrompt({ locale }),
    onSuccess: (proposal) => {
      void qc.invalidateQueries({ queryKey: ['playbook-inbox'] })
      setTab('inbox')
      pushToast({ tone: 'success', title: proposal.title })
    },
  })

  const filterByNs = <T extends { tags?: string[] }>(rows: T[]) => {
    if (!nsPrefix) return rows
    return rows.filter((r) => (r.tags ?? []).some((tag) => tag.startsWith(nsPrefix)))
  }

  const patterns = filterByNs(patternsRes?.items ?? [])
  const prompts = filterByNs(promptsRes?.items ?? [])
  const pendingInbox = inboxRes?.items ?? []

  const handleSelectTag = (tag: string) => {
    setTagFilter((prev) => (prev === tag ? '' : tag))
    setNsPrefix('')
  }

  return (
    <PageFrame
      testId="playbook-page"
      kicker={appT('nav.creator')}
      title={t('pb.title')}
      subtitle={t('pb.subtitle')}
      actions={
        <div className="flex items-center gap-2">
          <Button
            size="sm"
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
            variant="primary"
            data-testid="pb-synthesize-btn"
            onClick={() => setSynthOpen(true)}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>{t('pb.synthesizeBtn')}</span>
          </Button>
        </div>
      }
      rule={tab !== 'patterns' && tab !== 'prompts'}
      toolbar={
        <div className="flex w-full flex-col gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <SegmentedPill
              size="sm"
              value={tab}
              onChange={setTab}
              options={[
                { value: 'patterns', label: t('pb.tabPatterns'), count: patterns.length, testId: 'pb-tab-patterns' },
                { value: 'prompts', label: t('pb.tabPrompts'), count: prompts.length, testId: 'pb-tab-prompts' },
                { value: 'taste', label: t('pb.tabTaste'), testId: 'pb-tab-taste' },
                { value: 'inbox', label: t('pb.tabInbox'), count: pendingInbox.length, testId: 'pb-tab-inbox' },
              ]}
            />

            {(tab === 'patterns' || tab === 'prompts') && (
              <div className="relative flex w-full items-center sm:w-56">
                <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[var(--ink-3)]" />
                <input
                  type="text"
                  data-testid="pb-search-input"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={zh ? '搜索功能卡、提示词或标签…' : 'Search patterns, prompts, tags…'}
                  className="weft-field h-8 w-full rounded-[var(--radius-control,10px)] pl-8 pr-2.5 text-xs"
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
                  const active = nsPrefix === ns.prefix && !tagFilter
                  return (
                    <button
                      key={ns.prefix || 'all'}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      data-testid={`pb-ns-${ns.prefix || 'all'}`}
                      onClick={() => {
                        setNsPrefix(ns.prefix)
                        setTagFilter('')
                      }}
                      className={`relative shrink-0 whitespace-nowrap py-2 text-xs transition-colors duration-[var(--dur-micro)] cursor-pointer md:pb-2 md:pt-1 ${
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
                  onClick={() => setTagFilter('')}
                  className="mb-1 inline-flex shrink-0 items-center gap-1 rounded-[var(--radius-chip,6px)] bg-[var(--signal-bg)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--signal)] transition-opacity hover:opacity-85 cursor-pointer"
                >
                  <span>#{tagFilter}</span>
                  <span aria-hidden="true">×</span>
                </button>
              )}
            </div>
          )}
        </div>
      }
    >
      {tab === 'patterns' && <PatternCardList items={patterns} onSelectTag={handleSelectTag} />}
      {tab === 'prompts' && <PromptRecipeList items={prompts} onSelectTag={handleSelectTag} />}
      {tab === 'taste' && <TasteMemoryPanel />}
      {tab === 'inbox' && <DistillInboxPanel items={pendingInbox} />}

      <SynthesisBriefModal
        open={synthOpen}
        initialTag={tagFilter || undefined}
        onClose={() => setSynthOpen(false)}
      />
    </PageFrame>
  )
}
