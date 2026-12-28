import { useQuery } from '@tanstack/react-query'
import { engineQueryKeys, listEngineRuns, type AutomationRuleDTO, type AutomationRunDTO } from '../../api/endpoints/engine'
import { Part } from '../../components/page/Part'
import { useI18n } from '../../i18n'
import { ago } from '../../i18n/ago'
import { formatRuleRunStatus, localizeRuleMeta } from './agentLabels'
import { LiveEventFeedCard } from './LiveEventFeedCard'
import { PartLoading, QueryError } from './PartStates'
import { eventWords, sayRunSummary, type WorkNames } from './ruleWords'
import { took } from './runWords'
import { Shortened } from './Shortened'
import './agentPages.css'

const DONE = new Set(['ok', 'completed', 'success'])

/** What the rules did lately, and what happens right now. */
export function RuleActivity({ rules, names }: { rules: readonly AutomationRuleDTO[]; names: WorkNames }) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const query = useQuery({ queryKey: engineQueryKeys.runs, queryFn: ({ signal }) => listEngineRuns({ limit: 20 }, signal), staleTime: 10_000, retry: false })
  const runs = query.data?.items ?? []

  const ruleName = (id?: string, name?: string) => {
    const rule = rules.find((r) => r.id === id)
    return rule ? localizeRuleMeta(rule, t).name : name
  }
  const state = (run: AutomationRunDTO) => (DONE.has(run.status) ? '' : run.status === 'proposed' ? (zh ? '等你确认' : 'Waiting for you') : formatRuleRunStatus(run.status, t))

  return (
    <Part name={zh ? '发生过的' : 'What happened'}>
      <div className="weft-minor-head"><h3>{zh ? '规则跑过的' : 'Rules that ran'}</h3></div>
      {query.isError ? <QueryError testId="automation-runs-query-error" onRetry={() => void query.refetch()} />
        : query.isPending ? <PartLoading />
        : !runs.length ? <p className="weft-part-none">{zh ? '还没有规则跑过。' : 'No rule has run yet.'}</p>
        : (
          <Shortened items={runs} first={6}>
            {(run) => (
              <div key={run.id} className="weft-line" data-tall="" data-still="">
                <div className="weft-line-words">
                  <b>{ruleName(run.rule_id, run.rule_name)}{state(run) && <em data-tone={run.status === 'error' || run.status === 'failed' ? 'bad' : undefined}>{state(run)}</em>}</b>
                  <small data-wrap="">{[eventWords(run.trigger_event, t, zh), sayRunSummary(run.summary, zh, names)].filter(Boolean).join(' · ')}</small>
                </div>
                <div className="weft-line-facts">
                  {run.duration_ms !== undefined && <span>{took(run.duration_ms, zh)}</span>}
                  <span>{ago(run.created_at, zh)}</span>
                </div>
              </div>
            )}
          </Shortened>
        )}
      <LiveEventFeedCard names={names} ruleName={ruleName} />
    </Part>
  )
}
