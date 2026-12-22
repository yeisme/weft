import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Check, Play, Plus, RotateCcw, Trash2 } from 'lucide-react'
import {
  applySkillProposal,
  createSkill,
  deleteSkill,
  listSkillRuns,
  listSkills,
  runSkill,
} from '../../api/endpoints/ai'
import { listChanges, undoChange } from '../../api/endpoints/changes'
import { WeftMarkdown } from '../../components/markdown/WeftMarkdown'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { localizeSkillMeta, useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'

export function SkillsPanel() {
  const { locale, t } = useI18n()
  const qc = useQueryClient()
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const setUndoBanner = useUIStore((s) => s.setUndoBanner)
  const pushToast = useUIStore((s) => s.pushToast)

  const [activeSlug, setActiveSlug] = useState<string>('distill-sparks')
  const [prompt, setPrompt] = useState('')
  const [running, setRunning] = useState(false)
  const [newOpen, setNewOpen] = useState(false)
  const [newName, setNewName] = useState('')
  const [newPrompt, setNewPrompt] = useState('')

  const skillsQuery = useQuery({
    queryKey: queryKeys.skills,
    queryFn: ({ signal }) => listSkills(signal),
  })

  const runsQuery = useQuery({
    queryKey: queryKeys.skillRunsAll,
    queryFn: ({ signal }) => listSkillRuns({ limit: 15 }, signal),
  })

  const changesQuery = useQuery({
    queryKey: queryKeys.changes,
    queryFn: ({ signal }) => listChanges(20, signal),
  })

  const skills = skillsQuery.data?.items ?? []
  const runs = runsQuery.data?.items ?? []
  const changes = changesQuery.data?.items ?? []
  const selectedSkill = skills.find((s) => s.slug === activeSlug) ?? skills[0]
  const selectedMeta = selectedSkill ? localizeSkillMeta(selectedSkill, t) : null

  const unavailable = (testId: string, retry: () => void) => (
    <div
      data-testid={testId}
      role="status"
      className="flex items-center gap-2 rounded-[10px] border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-[11px] text-[var(--danger)]"
    >
      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
      <span className="min-w-0 flex-1">{t('ai.dataUnavailable')}</span>
      <Button size="xs" variant="secondary" onClick={retry}>
        {t('ai.retryData')}
      </Button>
    </div>
  )

  const invalidateAfterMutation = () => {
    void qc.invalidateQueries({ queryKey: queryKeys.skillRunsAll })
    void qc.invalidateQueries({ queryKey: queryKeys.changes })
    void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
    void qc.invalidateQueries({ queryKey: queryKeys.vaultFacets })
    void qc.invalidateQueries({ queryKey: queryKeys.vaultCollectionsAll })
    void qc.invalidateQueries({ queryKey: queryKeys.tags })
    void qc.invalidateQueries({ queryKey: queryKeys.projectsAll })
    void qc.invalidateQueries({ queryKey: queryKeys.insights })
  }

  const handleRunSkill = async () => {
    if (!selectedSkill || daemonReadonly || running) return
    setRunning(true)
    try {
      await runSkill(selectedSkill.slug, { prompt: prompt.trim() || undefined, locale })
      setPrompt('')
      void qc.invalidateQueries({ queryKey: queryKeys.skillRunsAll })
      void qc.invalidateQueries({ queryKey: queryKeys.insights })
      pushToast({ tone: 'success', title: selectedMeta?.name || selectedSkill.name })
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    } finally {
      setRunning(false)
    }
  }

  const handleCreateSkill = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newName.trim() || !newPrompt.trim()) return
    try {
      const created = await createSkill({
        name: newName.trim(),
        system_prompt: newPrompt.trim(),
        enabled: true,
      })
      setNewName('')
      setNewPrompt('')
      setNewOpen(false)
      setActiveSlug(created.slug)
      void qc.invalidateQueries({ queryKey: queryKeys.skills })
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    }
  }

  // Leaf container: list + detail go side by side once the column fits 280px + a ~370px detail.
  return (
    <div className="l8-ai-module @container">
      <div className="grid grid-cols-1 gap-5 @2xl:grid-cols-[280px_1fr]">
        {/* Left: Skills List */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-3)]">
              {t('ai.tabSkills')} ({skills.length})
            </span>
            {!daemonReadonly && (
              <Button size="xs" variant="secondary" onClick={() => setNewOpen((v) => !v)}>
                <Plus className="h-3 w-3" />
                <span>{t('ai.newSkill')}</span>
              </Button>
            )}
          </div>

          {newOpen && (
            <form
              onSubmit={(e) => void handleCreateSkill(e)}
              className="space-y-2 rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)] p-3.5 text-xs"
            >
              <input
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder={t('ai.providerName')}
                className="h-8 w-full rounded-[9px] border border-[var(--line)] bg-[var(--bg-canvas)] px-2.5 focus:border-[var(--line-strong)] focus:outline-none"
              />
              <textarea
                required
                rows={3}
                value={newPrompt}
                onChange={(e) => setNewPrompt(e.target.value)}
                placeholder={t('ai.skillPromptPlaceholder')}
                className="w-full rounded-[9px] border border-[var(--line)] bg-[var(--bg-canvas)] p-2.5 text-xs focus:border-[var(--line-strong)] focus:outline-none"
              />
              <div className="flex justify-end gap-1">
                <Button size="xs" variant="ghost" onClick={() => setNewOpen(false)}>
                  {t('common.cancel')}
                </Button>
                <Button size="xs" type="submit" variant="primary">
                  {t('common.create')}
                </Button>
              </div>
            </form>
          )}

          {skillsQuery.isError ? (
            unavailable('skills-query-error', () => void skillsQuery.refetch())
          ) : (
            <div className="divide-y divide-[var(--line)] overflow-hidden rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)]">
              {skills.map((skill) => {
                const meta = localizeSkillMeta(skill, t)
                return (
                  <div
                    key={skill.id}
                    onClick={() => setActiveSlug(skill.slug)}
                    className={`flex items-start justify-between gap-2 px-3 py-2.5 text-xs transition-colors cursor-pointer ${
                      selectedSkill?.slug === skill.slug
                        ? 'bg-[var(--bg-active)]'
                        : 'hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate font-medium text-[var(--ink)]">{meta.name}</span>
                        <Badge tone="neutral">
                          {skill.builtin ? t('ai.builtin') : t('ai.custom')}
                        </Badge>
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-[11px] text-[var(--ink-2)]">
                        {meta.description}
                      </p>
                    </div>
                    {!skill.builtin && !daemonReadonly && (
                      <button
                        type="button"
                        aria-label={`${t('common.delete')} ${meta.name}`}
                        onClick={async (e) => {
                          e.stopPropagation()
                          try {
                            await deleteSkill(skill.id)
                            void qc.invalidateQueries({ queryKey: queryKeys.skills })
                          } catch {
                            pushToast({
                              tone: 'error',
                              title: t('common.actionFailed'),
                            })
                          }
                        }}
                        className="rounded p-1 text-[var(--ink-3)] hover:text-[var(--danger)] cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {/* Right: Runner + Recent Runs + Change Log */}
        <div className="space-y-5">
          {selectedSkill && (
            <div className="space-y-2.5 rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)] p-4 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="font-semibold text-[var(--ink)]">{selectedMeta?.name}</div>
                  <div className="font-mono text-[10px] text-[var(--ink-3)]">
                    {selectedSkill.slug}
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="primary"
                  disabled={daemonReadonly || running}
                  onClick={() => void handleRunSkill()}
                >
                  <Play className="h-3 w-3" />
                  <span>{running ? t('ai.running') : t('ai.runSkill')}</span>
                </Button>
              </div>
              <textarea
                rows={2}
                disabled={daemonReadonly}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder={t('ai.promptPlaceholder')}
                className="w-full rounded-[10px] border border-[var(--line)] bg-[var(--bg-canvas)] p-2.5 text-xs focus:border-[var(--line-strong)] focus:outline-none"
              />
            </div>
          )}

          {/* Recent Skill Runs */}
          <div className="space-y-2.5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-3)]">
              {t('ai.recentRuns')}
            </div>
            {runsQuery.isError
              ? unavailable('skill-runs-query-error', () => void runsQuery.refetch())
              : runs.map((run) => (
                  <div
                    key={run.id}
                    className="space-y-2.5 rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)] p-4 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-medium text-[var(--ink)]">
                        {run.skill_id}
                      </span>
                      <div className="flex items-center gap-2">
                        <Badge tone={run.mode === 'live_llm' ? 'signal' : 'neutral'}>
                          {run.mode === 'live_llm' ? t('ai.modeLive') : t('ai.modeOffline')}
                        </Badge>
                        <span className="font-mono text-[10px] tabular-nums text-[var(--ink-3)]">
                          {run.duration_ms}ms
                        </span>
                      </div>
                    </div>
                    {run.response_markdown && (
                      <WeftMarkdown
                        content={run.response_markdown}
                        compact
                        showToolbar={false}
                        hideMeta
                      />
                    )}
                    {(run.proposals ?? []).map((prop) => (
                      <div
                        key={prop.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[var(--line)] bg-[var(--bg-canvas)] px-3 py-2"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-[var(--ink)]">{prop.title}</div>
                          <div className="text-[11px] text-[var(--ink-2)]">{prop.summary}</div>
                        </div>
                        {prop.applied ? (
                          <Badge tone="ok">
                            <Check className="h-3 w-3" />
                            {t('common.applied')}
                          </Badge>
                        ) : (
                          <Button
                            size="xs"
                            variant="primary"
                            disabled={daemonReadonly}
                            onClick={async () => {
                              try {
                                const res = await applySkillProposal(run.id, prop.id)
                                invalidateAfterMutation()
                                pushToast({
                                  tone: 'success',
                                  title: res.message || t('common.applied'),
                                })
                                if (res.change_id) {
                                  setUndoBanner({ changeId: res.change_id, summary: res.message })
                                }
                              } catch {
                                pushToast({
                                  tone: 'error',
                                  title: t('common.actionFailed'),
                                })
                              }
                            }}
                          >
                            {t('ai.approveAndApply')}
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>
                ))}
          </div>

          {/* Undoable Change Log */}
          <div className="overflow-hidden rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)]">
            <div className="border-b border-[var(--line)] px-4 py-2 text-xs font-semibold text-[var(--ink)]">
              {t('ai.changeLog')}
            </div>
            {changesQuery.isError ? (
              <div className="p-3">
                {unavailable('changes-query-error', () => void changesQuery.refetch())}
              </div>
            ) : changes.length === 0 ? (
              <div className="p-4 text-xs text-[var(--ink-3)]">{t('ai.noChanges')}</div>
            ) : (
              <div className="divide-y divide-[var(--line)] text-xs">
                {changes.map((chg) => (
                  <div key={chg.id} className="flex items-center justify-between gap-2 px-4 py-2">
                    <div className="min-w-0">
                      <div
                        className={`truncate ${chg.undone ? 'line-through text-[var(--ink-3)]' : 'text-[var(--ink)]'}`}
                      >
                        {chg.summary}
                      </div>
                      <div className="font-mono text-[10px] text-[var(--ink-3)]">
                        {chg.actor} · {t('common.itemsCount', { count: chg.affected_count })}
                      </div>
                    </div>
                    {chg.undone ? (
                      <Badge tone="neutral">{t('common.undone')}</Badge>
                    ) : (
                      !daemonReadonly && (
                        <Button
                          size="xs"
                          variant="ghost"
                          onClick={async () => {
                            try {
                              const res = await undoChange(chg.id)
                              invalidateAfterMutation()
                              pushToast({
                                tone: 'success',
                                title: t('library.undoApplied', { count: res.restored_count }),
                              })
                            } catch {
                              pushToast({
                                tone: 'error',
                                title: t('common.actionFailed'),
                              })
                            }
                          }}
                        >
                          <RotateCcw className="h-3 w-3" />
                          <span>{t('common.undo')}</span>
                        </Button>
                      )
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
