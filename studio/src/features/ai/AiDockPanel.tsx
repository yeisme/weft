import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Loader2, MessageSquare, Play, Sparkles, Square } from 'lucide-react'
import {
  acpQueryKeys,
  cancelAgentSession,
  listAgentSessions,
} from '../../api/endpoints/acp'
import { applySkillProposal, listSkills, runSkill } from '../../api/endpoints/ai'
import { getAsset } from '../../api/endpoints/vault'
import type { SkillRunDTO } from '../../api/types.gen'
import { HeadlessTermIcon } from '../../components/icons/WeftIcons'
import { WeftMarkdown } from '../../components/markdown/WeftMarkdown'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { localizeSkillMeta, useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore, type AiDockTab } from '../../state/ui'
import { AgentThreadView } from './AgentThreadView'
import { formatSessionStatus, sessionStatusTone } from './agentLabels'

interface AiDockPanelProps {
  activeQuery?: string
  selectedAssetId: string | null
}

export function AiDockPanel({ activeQuery, selectedAssetId }: AiDockPanelProps) {
  const { locale, t } = useI18n()
  const qc = useQueryClient()
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const setUndoBanner = useUIStore((s) => s.setUndoBanner)
  const pushToast = useUIStore((s) => s.pushToast)
  const aiDockTab = useUIStore((s) => s.aiDockTab)
  const setAiDockTab = useUIStore((s) => s.setAiDockTab)
  const setActiveSessionId = useUIStore((s) => s.setActiveSessionId)

  const [selectedSlug, setSelectedSlug] = useState('distill-sparks')
  const [prompt, setPrompt] = useState('')
  const [running, setRunning] = useState(false)
  const [lastRun, setLastRun] = useState<SkillRunDTO | null>(null)
  const [applyingId, setApplyingId] = useState<string | null>(null)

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

  const sessionsQuery = useQuery({
    queryKey: acpQueryKeys.sessions,
    queryFn: ({ signal }) => listAgentSessions({ limit: 20 }, signal),
    staleTime: 10_000,
    retry: false,
  })

  const skills = skillsQuery.data?.items ?? []
  const currentSkill = skills.find((s) => s.slug === selectedSlug) ?? skills[0]
  const activeSlug = currentSkill?.slug ?? selectedSlug
  const currentSkillMeta = currentSkill ? localizeSkillMeta(currentSkill, t) : null

  const sessions = sessionsQuery.data?.items ?? []
  const runningJobCount = sessions.filter((s) => s.status === 'running').length

  const tabOptions = useMemo(
    () =>
      [
        {
          value: 'thread' as AiDockTab,
          label: t('dock.tabThread'),
          icon: <MessageSquare className="h-3 w-3" />,
          testId: 'ai-dock-tab-thread',
        },
        {
          value: 'skills' as AiDockTab,
          label: t('dock.tabSkills'),
          icon: <Sparkles className="h-3 w-3" />,
          testId: 'ai-dock-tab-skills',
        },
        {
          value: 'jobs' as AiDockTab,
          label: t('dock.tabJobs'),
          icon: <HeadlessTermIcon size={12} />,
          count: runningJobCount > 0 ? runningJobCount : undefined,
          testId: 'ai-dock-tab-jobs',
        },
      ] as const,
    [runningJobCount, t],
  )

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
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    } finally {
      setRunning(false)
    }
  }

  const handleApplyProposal = async (runId: string, proposalId: string) => {
    if (daemonReadonly || applyingId) return
    setApplyingId(proposalId)
    try {
      const res = await applySkillProposal(runId, proposalId)
      setLastRun(res.run)
      void qc.invalidateQueries({ queryKey: queryKeys.skillRunsAll })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultFacets })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultCollectionsAll })
      void qc.invalidateQueries({ queryKey: queryKeys.tags })
      void qc.invalidateQueries({ queryKey: queryKeys.projectsAll })
      void qc.invalidateQueries({ queryKey: queryKeys.changes })
      void qc.invalidateQueries({ queryKey: queryKeys.insights })
      pushToast({ tone: 'success', title: res.message || t('common.applied') })
      if (res.change_id) {
        setUndoBanner({ changeId: res.change_id, summary: res.message || t('common.applied') })
      }
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    } finally {
      setApplyingId(null)
    }
  }

  const assetDisplayTitle = selectedAssetId
    ? selectedAssetQuery.data?.title?.trim() || selectedAssetId
    : null

  return (
    <div data-testid="ai-dock-panel" className="flex h-full flex-col overflow-hidden text-xs">
      {/* Compact 3-tab SegmentedPill: Thread / Skills / Jobs */}
      <div className="flex shrink-0 items-center justify-center border-b border-[var(--line)] bg-[var(--bg-canvas)]/40 px-2.5 py-2">
        <SegmentedPill
          value={aiDockTab}
          onChange={setAiDockTab}
          options={tabOptions}
          size="xs"
          ariaLabel={t('inspector.ai')}
        />
      </div>

      {aiDockTab === 'thread' ? (
        <div className="min-h-0 flex-1 overflow-hidden">
          <AgentThreadView activeQuery={activeQuery} selectedAssetId={selectedAssetId} />
        </div>
      ) : aiDockTab === 'jobs' ? (
        <div data-testid="ai-dock-jobs" className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
          {sessions.length === 0 ? (
            <div className="py-10 text-center text-[11px] text-[var(--ink-3)]">
              {t('dock.emptyJobs')}
            </div>
          ) : (
            sessions.map((sess) => (
              <div
                key={sess.id}
                className="space-y-2 rounded-[12px] border border-[var(--line)] bg-[var(--bg-surface)] p-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate font-medium text-[var(--ink)]">
                      {sess.title || sess.agent_slug}
                    </div>
                    <div className="mt-0.5 text-[10px] text-[var(--ink-3)]">
                      {sess.agent_slug}
                      {sess.headless ? ` · ${t('agentBar.backgroundRun')}` : ''}
                    </div>
                  </div>
                  <Badge tone={sessionStatusTone(sess.status)}>
                    {formatSessionStatus(sess.status, t)}
                  </Badge>
                </div>
                <div className="flex items-center justify-end gap-1">
                  {sess.status === 'running' && !daemonReadonly && (
                    <Button
                      size="xs"
                      variant="danger"
                      onClick={async () => {
                        try {
                          await cancelAgentSession(sess.id)
                          void qc.invalidateQueries({ queryKey: acpQueryKeys.sessions })
                        } catch (err) {
                          pushToast({
                            tone: 'error',
                            title: err instanceof Error ? err.message : String(err),
                          })
                        }
                      }}
                    >
                      <Square className="h-2.5 w-2.5" />
                      <span>{t('dock.cancelRun')}</span>
                    </Button>
                  )}
                  <Button
                    size="xs"
                    variant="secondary"
                    onClick={() => {
                      setActiveSessionId(sess.id)
                      setAiDockTab('thread')
                    }}
                  >
                    {t('dock.viewThread')}
                  </Button>
                </div>
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <form onSubmit={(e) => void handleRun(e)} className="space-y-2 border-b border-[var(--line)] p-3">
            <div>
              <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-[var(--ink-3)]">
                {t('ai.selectSkill')}
              </label>
              <CustomSelect
                value={activeSlug}
                onChange={setSelectedSlug}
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

            <div className="truncate text-[11px] text-[var(--ink-3)]">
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
              className="w-full resize-none rounded-[10px] border border-[var(--line)] bg-[var(--bg-surface)] p-2.5 text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--line-strong)] focus:outline-none"
            />

            <Button type="submit" variant="primary" size="sm" disabled={daemonReadonly || running} className="w-full">
              {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3 w-3" />}
              <span>{running ? t('ai.running') : t('ai.runSkill')}</span>
            </Button>
          </form>

          {/* Live Output & Approve-Before-Apply Diff Cards */}
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
            {lastRun ? (
              <>
                <div className="flex items-center justify-between text-[10px] text-[var(--ink-3)]">
                  <Badge tone={lastRun.mode === 'live_llm' ? 'signal' : 'neutral'}>
                    {lastRun.mode === 'live_llm' ? t('ai.modeLive') : t('ai.modeOffline')}
                  </Badge>
                  <span className="font-mono tabular-nums">{lastRun.duration_ms}ms</span>
                </div>

                {lastRun.response_markdown && (
                  <div className="rounded-[12px] border border-[var(--line)] bg-[var(--bg-surface)] p-3">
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
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-3)]">
                      {t('ai.proposals')}
                    </div>
                    {(lastRun.proposals ?? []).map((prop) => (
                      <div
                        key={prop.id}
                        data-testid={`proposal-card-${prop.id}`}
                        className="space-y-2 rounded-[12px] border border-[var(--line)] bg-[var(--bg-surface)] p-3"
                      >
                        <div className="font-medium text-[var(--ink)]">{prop.title}</div>
                        {prop.summary && <p className="text-[11px] text-[var(--ink-2)]">{prop.summary}</p>}
                        {(prop.before_text || prop.after_text) && (
                          <div className="space-y-1 font-mono text-[10px]">
                            {prop.before_text && (
                              <div className="rounded-[6px] bg-[var(--danger-bg)] px-2 py-1 text-[var(--danger)]">
                                - {prop.before_text}
                              </div>
                            )}
                            {prop.after_text && (
                              <div className="rounded-[6px] bg-[var(--ok-bg)] px-2 py-1 text-[var(--ok)]">
                                + {prop.after_text}
                              </div>
                            )}
                          </div>
                        )}
                        <div className="flex justify-end">
                          {prop.applied ? (
                            <Badge tone="ok">
                              <Check className="h-3 w-3" />
                              {t('common.applied')}
                            </Badge>
                          ) : (
                            <Button
                              size="xs"
                              variant="primary"
                              disabled={daemonReadonly || applyingId === prop.id}
                              onClick={() => void handleApplyProposal(lastRun.id, prop.id)}
                            >
                              {t('ai.approveAndApply')}
                            </Button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <div className="py-8 text-center text-[11px] leading-relaxed text-[var(--ink-3)]">
                {currentSkillMeta?.description || t('ai.promptPlaceholder')}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
