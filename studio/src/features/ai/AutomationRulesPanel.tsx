import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, FlaskConical, Plus, RefreshCw, Trash2 } from 'lucide-react'
import {
  createEngineRule,
  deleteEngineRule,
  engineQueryKeys,
  listEngineRules,
  listEngineRuns,
  reloadEngine,
  testEngineRule,
  updateEngineRule,
  type AutomationRuleDTO,
  type DryRunRuleResponse,
} from '../../api/endpoints/engine'
import { formatActionError } from '../../api/errorMessage'
import { EngineBoltIcon } from '../../components/icons/WeftIcons'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { LiveEventFeedCard } from './LiveEventFeedCard'
import { RuleCreateModal } from './RuleCreateModal'
import {
  formatActionKind,
  formatPlannedRuleAction,
  formatRuleRunStatus,
  formatTriggerEvent,
  localizeRuleMeta,
  ruleRunStatusTone,
  type M14RuleActionKind,
  type M14RuleTriggerEvent,
} from './agentLabels'

function describeActionTarget(rule: AutomationRuleDTO): string {
  const cfg = rule.action_config ?? {}
  if (typeof cfg.skill_slug === 'string' && cfg.skill_slug) return cfg.skill_slug
  if (typeof cfg.agent_slug === 'string' && cfg.agent_slug) return cfg.agent_slug
  if (typeof cfg.target_locale === 'string' && cfg.target_locale) return cfg.target_locale
  if (typeof cfg.board_id === 'string' && cfg.board_id) return cfg.board_id
  if (typeof cfg.title === 'string' && cfg.title) return cfg.title
  if (typeof cfg.title_prefix === 'string' && cfg.title_prefix) return cfg.title_prefix
  if (Array.isArray(cfg.tags) && cfg.tags.length > 0) return cfg.tags.map(String).join(', ')
  return ''
}

function buildActionConfig(kind: M14RuleActionKind, target: string): Record<string, unknown> {
  const clean = target.trim()
  if (kind === 'add_canvas_node') return { board_id: clean || 'default' }
  if (kind === 'create_task') return clean ? { title: clean } : {}
  if (!clean) return {}
  if (kind === 'run_skill') return { skill_slug: clean }
  if (kind === 'run_agent') return { agent_slug: clean }
  if (kind === 'auto_translate') return { target_locale: clean }
  return {
    tags: clean
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  }
}

export function AutomationRulesPanel() {
  const { t } = useI18n()
  const qc = useQueryClient()
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const pushToast = useUIStore((s) => s.pushToast)

  const [modalOpen, setModalOpen] = useState(false)
  const [name, setName] = useState('')
  const [triggerEvent, setTriggerEvent] = useState<M14RuleTriggerEvent>('vault.asset')
  const [filterQuery, setFilterQuery] = useState('')
  const [actionKind, setActionKind] = useState<M14RuleActionKind>('run_skill')
  const [actionTarget, setActionTarget] = useState('auto-tagger')
  const [creating, setCreating] = useState(false)
  const [reloading, setReloading] = useState(false)
  const [testingId, setTestingId] = useState<string | null>(null)
  const [dryRuns, setDryRuns] = useState<Record<string, DryRunRuleResponse>>({})

  const rulesQuery = useQuery({
    queryKey: engineQueryKeys.rules,
    queryFn: ({ signal }) => listEngineRules(signal),
    staleTime: 15_000,
    retry: false,
  })

  const runsQuery = useQuery({
    queryKey: engineQueryKeys.runs,
    queryFn: ({ signal }) => listEngineRuns({ limit: 20 }, signal),
    staleTime: 10_000,
    retry: false,
  })

  const rules = rulesQuery.data?.items ?? []
  const runs = runsQuery.data?.items ?? []

  const handleReload = async () => {
    if (reloading) return
    setReloading(true)
    try {
      const res = await reloadEngine()
      void qc.invalidateQueries({ queryKey: engineQueryKeys.rules })
      pushToast({
        tone: 'success',
        title: t('rules.reloadedToast', {
          rules: res.rules_loaded ?? 0,
          skills: res.skills_loaded ?? 0,
        }),
      })
    } catch (err) {
      pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
    } finally {
      setReloading(false)
    }
  }

  const handleDryRun = async (rule: AutomationRuleDTO) => {
    setTestingId(rule.id)
    try {
      const res = await testEngineRule(rule.id)
      setDryRuns((prev) => ({ ...prev, [rule.id]: res }))
    } catch (err) {
      pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
    } finally {
      setTestingId(null)
    }
  }

  const handleToggle = async (rule: AutomationRuleDTO) => {
    if (daemonReadonly) return
    try {
      await updateEngineRule(rule.id, { enabled: !rule.enabled })
      void qc.invalidateQueries({ queryKey: engineQueryKeys.rules })
    } catch (err) {
      pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
    }
  }

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim() || daemonReadonly || creating) return
    setCreating(true)
    try {
      await createEngineRule({
        name: name.trim(),
        trigger_event: triggerEvent,
        filter_query: filterQuery.trim(),
        action_kind: actionKind,
        action_config: buildActionConfig(actionKind, actionTarget),
        enabled: true,
      })
      setName('')
      setFilterQuery('')
      setModalOpen(false)
      void qc.invalidateQueries({ queryKey: engineQueryKeys.rules })
      pushToast({ tone: 'success', title: t('rules.createdToast') })
    } catch (err) {
      pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
    } finally {
      setCreating(false)
    }
  }

  return (
    <div data-testid="automation-rules-panel" className="l8-ai-module space-y-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="font-semibold text-[var(--ink)]">{t('rules.title')}</div>
          <p className="mt-0.5 text-[11px] text-[var(--ink-2)]">{t('rules.subtitle')}</p>
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            size="sm"
            variant="secondary"
            disabled={reloading}
            data-testid="engine-reload-btn"
            onClick={() => void handleReload()}
          >
            <RefreshCw className={`h-3 w-3 ${reloading ? 'animate-spin' : ''}`} />
            <span>{t('rules.reloadLocal')}</span>
          </Button>
          {!daemonReadonly && (
            <Button
              size="sm"
              variant="primary"
              data-testid="add-rule-btn"
              onClick={() => setModalOpen(true)}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t('rules.newRule')}</span>
            </Button>
          )}
        </div>
      </div>

      <div className="space-y-2.5">
        {rulesQuery.isError ? (
          <EmptyState
            variant="error"
            testId="automation-rules-query-error"
            title={t('ai.dataUnavailable')}
            action={{ label: t('ai.retryData'), onClick: () => void rulesQuery.refetch() }}
          />
        ) : rules.length === 0 ? (
          <div className="rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)] p-6 text-center text-xs text-[var(--ink-3)]">
            {t('rules.noRules')}
          </div>
        ) : (
          rules.map((rule) => {
            const dry = dryRuns[rule.id]
            const target = describeActionTarget(rule)
            const meta = localizeRuleMeta(rule, t)
            const sourceBadge = rule.source_file
              ? t('rules.sourceFile')
              : rule.builtin
                ? t('rules.sourceBuiltin')
                : t('rules.sourceCustom')
            return (
              <div
                key={rule.id}
                data-testid={`rule-card-${rule.slug}`}
                className="space-y-2.5 rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)] p-4 transition-colors hover:border-[var(--line-strong)]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className={`h-[7px] w-[7px] shrink-0 rounded-full ${
                        rule.enabled ? 'bg-[var(--ok)]' : 'bg-[var(--ink-3)]/40'
                      }`}
                    />
                    <EngineBoltIcon size={14} className="shrink-0 text-[var(--ink-2)]" />
                    <span className="truncate font-semibold text-[var(--ink)]">{meta.name}</span>
                    <Badge tone="neutral">{sourceBadge}</Badge>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <Button
                      size="xs"
                      variant="secondary"
                      disabled={testingId === rule.id}
                      data-testid={`rule-test-${rule.slug}`}
                      onClick={() => void handleDryRun(rule)}
                    >
                      <FlaskConical className="h-3 w-3" />
                      <span>{t('rules.dryRun')}</span>
                    </Button>
                    {!daemonReadonly && (
                      <>
                        <Button
                          size="xs"
                          variant={rule.enabled ? 'secondary' : 'primary'}
                          onClick={() => void handleToggle(rule)}
                        >
                          {rule.enabled ? t('agentMgr.disable') : t('agentMgr.enable')}
                        </Button>
                        {!rule.builtin && (
                          <button
                            type="button"
                            aria-label={t('common.delete')}
                            onClick={async () => {
                              try {
                                await deleteEngineRule(rule.id)
                                void qc.invalidateQueries({ queryKey: engineQueryKeys.rules })
                                pushToast({ tone: 'success', title: t('rules.deletedToast') })
                              } catch (err) {
                                pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
                              }
                            }}
                            className="rounded-[7px] p-1 text-[var(--ink-3)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger)] cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 rounded-[10px] border border-[var(--line)] bg-[var(--bg-canvas)] px-3 py-2 text-[11px] text-[var(--ink-2)]">
                  <span>{t('rules.whenLabel')}</span>
                  <span className="font-medium text-[var(--ink)]">
                    {formatTriggerEvent(rule.trigger_event, t)}
                  </span>
                  <span>{t('rules.andMatchLabel')}</span>
                  <code className="rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--signal)]">
                    {rule.filter_query || t('rules.allItems')}
                  </code>
                  <ArrowRight className="h-3 w-3 text-[var(--ink-3)]" />
                  <span>{t('rules.thenLabel')}</span>
                  <span className="font-medium text-[var(--ink)]">
                    {formatActionKind(rule.action_kind, t)}
                    {target ? ` (${target})` : ''}
                  </span>
                </div>

                <div className="text-[11px] text-[var(--ink-3)] tabular-nums">
                  {t('rules.runCountMeta', { count: rule.run_count })}
                  {meta.description ? ` · ${meta.description}` : ''}
                </div>

                {dry && (
                  <div
                    data-testid={`rule-dryrun-result-${rule.slug}`}
                    className="rounded-[9px] border border-[var(--signal-border)] bg-[var(--signal-bg)] px-3 py-1.5 text-[11px] text-[var(--signal)] tabular-nums"
                  >
                    {t('rules.dryRunResult', {
                      count: dry.matched_count,
                      action: formatPlannedRuleAction(rule, dry.planned_action, target, t),
                    })}
                  </div>
                )}
              </div>
            )
          })
        )}
      </div>

      {/* Side-by-side Live Event Feed + Recent Rule Runs: each card needs ~320px. Leaf container, so
          the modal below (rendered at the root) is untouched. */}
      <div className="@container">
        <div className="grid grid-cols-1 gap-4 @2xl:grid-cols-2">
          <LiveEventFeedCard />

          <div className="rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)]">
            <div className="border-b border-[var(--line)] px-4 py-2.5 text-xs font-semibold text-[var(--ink)]">
              {t('rules.recentRuns')}
            </div>
            {runsQuery.isError ? (
              <EmptyState
                variant="error"
                testId="automation-runs-query-error"
                title={t('ai.dataUnavailable')}
                action={{ label: t('ai.retryData'), onClick: () => void runsQuery.refetch() }}
              />
            ) : runs.length === 0 ? (
              <div className="p-4 text-[11px] text-[var(--ink-3)]">{t('rules.noRuns')}</div>
            ) : (
              <div className="max-h-72 divide-y divide-[var(--line)] overflow-y-auto">
                {runs.map((run) => {
                  const matchedRule = rules.find((r) => r.id === run.rule_id)
                  const displayRuleName = matchedRule
                    ? localizeRuleMeta(matchedRule, t).name
                    : run.rule_name
                  return (
                    <div key={run.id} className="flex items-center justify-between gap-3 px-4 py-2">
                      <div className="min-w-0">
                        <div className="truncate font-medium text-[var(--ink)]">
                          {displayRuleName}
                        </div>
                        <div className="truncate text-[11px] text-[var(--ink-3)]">
                          {formatTriggerEvent(run.trigger_event, t)}
                          {run.summary ? ` · ${run.summary}` : ''}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <Badge tone={ruleRunStatusTone(run.status)}>
                          {formatRuleRunStatus(run.status, t)}
                        </Badge>
                        {run.duration_ms !== undefined && (
                          <span className="font-mono text-[10px] tabular-nums text-[var(--ink-3)]">
                            {run.duration_ms}ms
                          </span>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      <RuleCreateModal
        open={modalOpen}
        name={name}
        triggerEvent={triggerEvent}
        filterQuery={filterQuery}
        actionKind={actionKind}
        actionTarget={actionTarget}
        creating={creating}
        onNameChange={setName}
        onEventChange={setTriggerEvent}
        onFilterChange={setFilterQuery}
        onActionChange={setActionKind}
        onTargetChange={setActionTarget}
        onClose={() => setModalOpen(false)}
        onSubmit={(e) => void handleCreate(e)}
      />
    </div>
  )
}
