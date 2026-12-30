import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronLeft, Loader2, Play, Sparkles } from 'lucide-react'
import { acpQueryKeys, listAcpAgents } from '../../api/endpoints/acp'
import { listSkills, runSkill } from '../../api/endpoints/ai'
import { formatActionError } from '../../api/errorMessage'
import { getAsset } from '../../api/endpoints/vault'
import type { SkillRunDTO } from '../../api/types.gen'
import { WeftMarkdown } from '../../components/markdown/WeftMarkdown'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { EmptyState } from '../../components/ui/EmptyState'
import { localizeSkillMeta, useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { useProposals } from './layer/useProposals'
import { AgentThreadView } from './AgentThreadView'
import { AgentActivity } from './layer/AgentActivity'
import { stepTime } from './AgentStepLine'
import { ProposalBatchGroup } from './ProposalDiffCard'
import './agentWork.css'

interface AiDockPanelProps {
  activeQuery?: string
  selectedAssetId: string | null
}

export function AiDockPanel({ activeQuery, selectedAssetId }: AiDockPanelProps) {
  const { locale, t } = useI18n()
  const qc = useQueryClient()
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const pushToast = useUIStore((s) => s.pushToast)
  const aiDockTab = useUIStore((s) => s.aiDockTab)
  const setAiDockTab = useUIStore((s) => s.setAiDockTab)

  const [selectedSlug, setSelectedSlug] = useState('distill-sparks')
  const [prompt, setPrompt] = useState('')
  const [running, setRunning] = useState(false)
  const [lastRun, setLastRun] = useState<SkillRunDTO | null>(null)
  const { apply: handleApplyBatch, applyingId } = useProposals(null, (run) => {
    setLastRun((current) => current?.id === run.id ? run : current)
  })

  const selectedAssetQuery = useQuery({
    queryKey: selectedAssetId ? queryKeys.vaultAsset(selectedAssetId) : ['vaultAsset', 'none'],
    queryFn: ({ signal }) => getAsset(selectedAssetId!, signal),
    enabled: Boolean(selectedAssetId) && aiDockTab === 'skills',
    staleTime: 60_000,
    retry: false,
  })

  const skillsQuery = useQuery({
    queryKey: queryKeys.skills,
    queryFn: ({ signal }) => listSkills(signal),
    staleTime: 30_000,
  })

  const agentsQuery = useQuery({ queryKey: acpQueryKeys.agents, queryFn: ({ signal }) => listAcpAgents(signal), staleTime: 20_000, retry: false })

  const skills = skillsQuery.data?.items ?? []
  const currentSkill = skills.find((s) => s.slug === selectedSlug) ?? skills[0]
  const activeSlug = currentSkill?.slug ?? selectedSlug
  const currentSkillMeta = currentSkill ? localizeSkillMeta(currentSkill, t) : null

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault()
    if (daemonReadonly || running) return
    setRunning(true)
    try {
      const res = await runSkill(activeSlug, {
        prompt: prompt.trim() || undefined,
        query: activeQuery || undefined,
        asset_ids: selectedAssetId ? [selectedAssetId] : undefined,
        locale,
      })
      setLastRun(res)
      void qc.invalidateQueries({ queryKey: queryKeys.skillRunsAll })
    } catch (err) {
      pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
    } finally {
      setRunning(false)
    }
  }

  const assetDisplayTitle = selectedAssetId
    ? selectedAssetQuery.data?.title?.trim() || selectedAssetId
    : null

  return (
    <div data-testid="ai-dock-panel" className="weft-agent-dock flex h-full min-w-0 flex-col overflow-hidden text-xs">
      {aiDockTab !== 'thread' && (
        <header className="agent-head">
          <button type="button" className="weft-tool" data-testid="ai-dock-back" onClick={() => setAiDockTab('thread')}>
            <ChevronLeft size={16} /><span>{aiDockTab === 'jobs' ? (locale === 'zh-CN' ? '在做和做过的事' : 'What is going on') : t('dock.tabSkills')}</span>
          </button>
        </header>
      )}

      {aiDockTab === 'thread' ? (
        <div className="min-h-0 flex-1 overflow-hidden">
          <AgentThreadView activeQuery={activeQuery} />
        </div>
      ) : aiDockTab === 'jobs' ? (
        <AgentActivity agents={agentsQuery.data?.items ?? []} onOpen={() => setAiDockTab('thread')} />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {skillsQuery.isError && (
            <div
              data-testid="ai-dock-skills-query-error"
              role="status"
              className="flex items-center gap-2 border-b border-[var(--line)] px-3 py-2 text-[12px] text-[var(--danger)]"
            >
              <span className="min-w-0 flex-1">{t('ai.dataUnavailable')}</span>
              <button
                type="button"
                className="font-medium underline underline-offset-2 cursor-pointer"
                onClick={() => void skillsQuery.refetch()}
              >
                {t('ai.retryData')}
              </button>
            </div>
          )}
          <form
            onSubmit={(e) => void handleRun(e)}
            className="space-y-2.5 border-b border-[var(--line)] p-3"
          >
            <div>
              <label className="mb-1.5 block text-[12px] font-medium text-[var(--ink-2)]">
                {t('ai.selectSkill')}
              </label>
              <CustomSelect
                value={activeSlug}
                onChange={setSelectedSlug}
                disabled={skillsQuery.isError}
                ariaLabel={t('ai.selectSkill')}
                variant="compact"
                options={
                  skills.length > 0
                    ? skills.map((s) => {
                        const meta = localizeSkillMeta(s, t)
                        return { value: s.slug, label: meta.name, description: meta.description }
                      })
                    : [{ value: 'distill-sparks', label: t('skill.distillSparks.name') }]
                }
              />
            </div>

            <div className="truncate text-[12px] text-[var(--ink-3)]">
              {t('ai.contextLabel')}:{' '}
              {assetDisplayTitle
                ? t('ai.contextSelectedAsset', { title: assetDisplayTitle })
                : activeQuery
                  ? t('ai.contextActiveQuery', { query: activeQuery })
                  : t('ai.contextWorkspace')}
            </div>

            <textarea
              rows={3}
              disabled={daemonReadonly}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={t('ai.promptPlaceholder')}
              className="weft-field w-full resize-none rounded-[var(--radius-control)] p-2.5 text-[13px] leading-5 outline-none placeholder:text-[var(--ink-3)]"
            />

            <Button
              type="submit"
              // While changes wait for an answer, answering them is the one thing to do here.
              variant={lastRun?.proposals?.some((p) => !p.applied) ? 'secondary' : 'primary'}
              size="sm"
              disabled={daemonReadonly || skillsQuery.isError || running}
              className="w-full"
            >
              {running ? (
                <Loader2 className="h-3.5 w-3.5 motion-safe:animate-spin" />
              ) : (
                <Play className="h-3 w-3" />
              )}
              <span>{running ? t('ai.running') : t('ai.runSkill')}</span>
            </Button>
          </form>

          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
            {lastRun ? (
              <>
                <div className="flex items-center justify-between gap-2 text-[12px] text-[var(--ink-3)]">
                  <span>{lastRun.mode === 'live_llm' ? t('ai.modeLive') : t('ai.modeOffline')}</span>
                  <span className="tabular-nums">{stepTime(lastRun.duration_ms)}</span>
                </div>

                {lastRun.response_markdown && (
                  // A skill's answer is a reply of the Agent, and is set like one.
                  <div className="agent-turn">
                    <WeftMarkdown
                      content={lastRun.response_markdown}
                      compact
                      showToolbar={false}
                      hideMeta
                    />
                  </div>
                )}

                {(lastRun.proposals ?? []).length > 0 && (
                  <div className="space-y-2">
                    <div className="text-[12px] font-semibold text-[var(--ink-3)]">
                      {locale === 'zh-CN' ? '它想改的地方' : 'Changes it proposes'}
                    </div>
                    <ProposalBatchGroup
                      proposals={lastRun.proposals ?? []}
                      daemonReadonly={daemonReadonly}
                      applyingId={applyingId}
                      onApplyBatch={(ids) => void handleApplyBatch(lastRun.id, ids)}
                    />
                  </div>
                )}
              </>
            ) : (
              <EmptyState
                icon={<Sparkles className="h-4 w-4" />}
                title={currentSkillMeta?.name || t('dock.tabSkills')}
                body={currentSkillMeta?.description || t('ai.promptPlaceholder')}
              />
            )}
          </div>
        </div>
      )}
    </div>
  )
}
