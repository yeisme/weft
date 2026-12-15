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
import { useI18nStore } from '../../i18n'
import { useProtoPlaybookT, type ProtoPlaybookKey } from '../../i18n/protoPlaybookCopy'
import { useUIStore } from '../../state/ui'
import { DistillInboxPanel } from './DistillInboxPanel'
import { PatternCardList } from './PatternCardList'
import { PromptRecipeList } from './PromptRecipeList'
import { SynthesisBriefModal } from './SynthesisBriefModal'
import { TasteMemoryPanel } from './TasteMemoryPanel'

const NAMESPACE_CHIPS: ReadonlyArray<{ prefix: string; labelKey: ProtoPlaybookKey }> = [
  { prefix: '', labelKey: 'pb.allNamespaces' },
  { prefix: 'feature:', labelKey: 'pb.nsFeature' },
  { prefix: 'pattern:', labelKey: 'pb.nsPattern' },
  { prefix: 'component:', labelKey: 'pb.nsComponent' },
  { prefix: 'style:', labelKey: 'pb.nsStyle' },
  { prefix: 'domain:', labelKey: 'pb.nsDomain' },
  { prefix: 'platform:', labelKey: 'pb.nsPlatform' },
]

export function PlaybookPage() {
  const t = useProtoPlaybookT()
  const locale = useI18nStore((s) => s.locale)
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
      toolbar={
        <div className="flex w-full flex-col gap-2">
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
              <div className="relative flex items-center">
                <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[var(--ink-3)]" />
                <input
                  type="text"
                  data-testid="pb-search-input"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={locale === 'zh-CN' ? '搜索功能卡、提示词或标签…' : 'Search patterns, prompts, tags…'}
                  className="h-8 w-56 rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] pl-8 pr-2.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--line-strong)]"
                />
              </div>
            )}
          </div>

          {(tab === 'patterns' || tab === 'prompts') && (
            <div className="flex flex-wrap items-center gap-1.5">
              {NAMESPACE_CHIPS.map((ns) => {
                const active = nsPrefix === ns.prefix && !tagFilter
                return (
                  <button
                    key={ns.prefix || 'all'}
                    type="button"
                    data-testid={`pb-ns-${ns.prefix || 'all'}`}
                    onClick={() => {
                      setNsPrefix(ns.prefix)
                      setTagFilter('')
                    }}
                    className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors duration-[var(--dur-micro)] cursor-pointer ${
                      active
                        ? 'border-[var(--signal-border)] bg-[var(--signal-bg)] text-[var(--signal)]'
                        : 'border-[var(--line)] bg-[var(--bg-surface)] text-[var(--ink-2)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {t(ns.labelKey)}
                  </button>
                )
              })}
              {tagFilter && (
                <button
                  type="button"
                  onClick={() => setTagFilter('')}
                  className="rounded-full border border-[var(--signal-border)] bg-[var(--signal-bg)] px-2.5 py-0.5 font-mono text-[11px] text-[var(--signal)] cursor-pointer"
                >
                  {tagFilter} ×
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
