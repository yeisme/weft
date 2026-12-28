import { Ellipsis, FlaskConical } from 'lucide-react'
import type { AutomationRuleDTO, DryRunRuleResponse } from '../../api/endpoints/engine'
import { Switch } from '../../components/ui/Switch'
import { useI18n } from '../../i18n'
import { ago } from '../../i18n/ago'
import { localizeRuleMeta } from './agentLabels'
import { actionWords, ruleTarget, sayTarget, whenWords, type WorkNames } from './ruleWords'
import './agentPages.css'

/** A rule reads as a sentence. Trying it says below the line what it would do now. */
export function RuleLine({ rule, names, dryRun, testing, readOnly, onTest, onToggle, onMenu, keepPlace }: {
  rule: AutomationRuleDTO
  names: WorkNames
  dryRun?: DryRunRuleResponse
  testing: boolean
  readOnly: boolean
  onTest: () => void
  onToggle: () => void
  /** Only rules of one's own can be deleted. */
  onMenu?: (at: { x: number; y: number }) => void
  /** Others in the list have a menu: its place stays empty here, so that the buttons stand one under the other. */
  keepPlace?: boolean
}) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const meta = localizeRuleMeta(rule, t)
  // What the daemon plans names the target where the rule itself leaves it to the default.
  const raw = ruleTarget(rule) || /^\w+\((.+)\)$/.exec(dryRun?.planned_action ?? '')?.[1] || ''
  const target = sayTarget(rule.action_kind, raw, names, zh)
  const event = whenWords(rule.trigger_event, t, zh)
  const action = actionWords(rule.action_kind, t, zh)
  const does = `${zh ? action : action.toLowerCase()}${target ? (zh ? `（${target}）` : ` (${target})`) : ''}`
  const word = rule.source_file ? (zh ? '本地文件' : 'From a file') : rule.builtin ? t('ai.builtin') : ''
  const times = !rule.run_count ? (zh ? '还没触发过' : 'never ran') : zh ? `已触发 ${rule.run_count} 次` : `ran ${rule.run_count === 1 ? 'once' : `${rule.run_count} times`}`
  const last = ago(rule.last_run_at, zh)

  return (
    <>
      <div className="weft-line" data-tall="" data-testid={`rule-card-${rule.slug}`} onContextMenu={(e) => { if (onMenu) { e.preventDefault(); onMenu({ x: e.clientX, y: e.clientY }) } }}>
        <div className="weft-line-words">
          <b>{meta.name}{word && <em title={rule.source_file}>{word}</em>}</b>
          <small data-wrap="" className="text-[var(--ink-2)]">
            {zh ? '当 ' : 'When '}{event}
            {rule.filter_query && <>{zh ? '，满足 ' : ', matching '}<code className="font-mono text-[var(--ink)]">{rule.filter_query}</code></>}
            {zh ? '，就 ' : ', then '}{does}
          </small>
          <small data-wrap="">{[times, last && (zh ? `上次 ${last}` : `last ran ${last}`), meta.description].filter(Boolean).join(' · ')}</small>
        </div>
        <div className="weft-line-acts" data-on={testing || undefined}>
          <button type="button" className="weft-tool" data-testid={`rule-test-${rule.slug}`} disabled={testing} aria-label={`${zh ? '试一下' : 'Try'} · ${meta.name}`} title={zh ? '试一下' : 'Try'} onClick={onTest}>
            <FlaskConical size={14} /><span className="@max-[520px]:sr-only">{testing ? (zh ? '在试…' : 'Trying…') : zh ? '试一下' : 'Try'}</span>
          </button>
          {onMenu && (
            <button type="button" className="weft-icon-btn" data-testid={`rule-more-${rule.slug}`} aria-haspopup="menu" aria-label={`${zh ? '更多' : 'More'} · ${meta.name}`}
              onClick={(e) => { const box = e.currentTarget.getBoundingClientRect(); onMenu({ x: box.right - 208, y: box.bottom + 4 }) }}><Ellipsis size={16} /></button>
          )}
          {!onMenu && keepPlace && <span className="weft-icon-btn invisible" aria-hidden="true" />}
        </div>
        <Switch checked={rule.enabled} disabled={readOnly} ariaLabel={`${rule.enabled ? t('agentMgr.disable') : t('agentMgr.enable')} · ${meta.name}`} onCheckedChange={onToggle} />
      </div>
      {dryRun && (
        <div className="weft-unfold" role="status" data-testid={`rule-dryrun-result-${rule.slug}`}>
          <p className="text-[13px] leading-5 text-[var(--ink-2)] tabular-nums">
            {zh ? `现在有 ${dryRun.matched_count} 项符合。会做的是：${does}。` : `${dryRun.matched_count} ${dryRun.matched_count === 1 ? 'item matches' : 'items match'} right now. It would ${does}.`}
          </p>
        </div>
      )}
    </>
  )
}
