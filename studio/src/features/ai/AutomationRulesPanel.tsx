import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { RefreshCw, Trash2 } from 'lucide-react'
import {
  deleteEngineRule,
  engineQueryKeys,
  listEngineRules,
  reloadEngine,
  testEngineRule,
  updateEngineRule,
  type AutomationRuleDTO,
  type DryRunRuleResponse,
} from '../../api/endpoints/engine'
import { formatActionError } from '../../api/errorMessage'
import { Part } from '../../components/page/Part'
import { Question } from '../../components/page/Question'
import { ContextMenu, useContextMenu } from '../../components/ui/ContextMenu'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { SettingsSection } from '../settings/SettingsSection'
import { localizeRuleMeta } from './agentLabels'
import { PartLoading, QueryError } from './PartStates'
import { RuleActivity } from './RuleActivity'
import { RuleCreateModal } from './RuleCreateModal'
import { RuleLine } from './RuleLine'
import { useWorkNames } from './useWorkNames'

/** When one thing happens, another is done by itself. */
export function AutomationRulesPanel() {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const qc = useQueryClient()
  const readOnly = useUIStore((s) => s.daemonReadonly)
  const pushToast = useUIStore((s) => s.pushToast)
  const [adding, setAdding] = useState(false)
  const [deleting, setDeleting] = useState<AutomationRuleDTO | null>(null)
  const [reloading, setReloading] = useState(false)
  const [testingId, setTestingId] = useState<string | null>(null)
  const [dryRuns, setDryRuns] = useState<Record<string, DryRunRuleResponse>>({})
  const menu = useContextMenu<AutomationRuleDTO>()
  const { names } = useWorkNames()
  const query = useQuery({ queryKey: engineQueryKeys.rules, queryFn: ({ signal }) => listEngineRules(signal), staleTime: 15_000, retry: false })
  const rules = query.data?.items ?? []
  const chosen = menu.menu.data
  const failed = (err: unknown) => pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })

  const reload = async () => {
    if (reloading) return
    setReloading(true)
    try {
      const res = await reloadEngine()
      void qc.invalidateQueries({ queryKey: engineQueryKeys.rules })
      pushToast({ tone: 'success', title: t('rules.reloadedToast', { rules: res.rules_loaded ?? 0, skills: res.skills_loaded ?? 0 }) })
    } catch (err) {
      failed(err)
    } finally {
      setReloading(false)
    }
  }
  const dryRun = async (rule: AutomationRuleDTO) => {
    setTestingId(rule.id)
    try {
      const res = await testEngineRule(rule.id)
      setDryRuns((prev) => ({ ...prev, [rule.id]: res }))
    } catch (err) {
      failed(err)
    } finally {
      setTestingId(null)
    }
  }
  const toggle = async (rule: AutomationRuleDTO) => {
    if (readOnly) return
    try {
      await updateEngineRule(rule.id, { enabled: !rule.enabled })
      void qc.invalidateQueries({ queryKey: engineQueryKeys.rules })
    } catch (err) {
      failed(err)
    }
  }
  const remove = async (id: string) => {
    setDeleting(null)
    try {
      await deleteEngineRule(id)
      void qc.invalidateQueries({ queryKey: engineQueryKeys.rules })
      pushToast({ tone: 'success', title: t('rules.deletedToast') })
    } catch (err) {
      failed(err)
    }
  }

  return (
    <SettingsSection id="rules"
      main={readOnly ? undefined : { label: t('rules.newRule'), onClick: () => setAdding(true), testId: 'add-rule-btn' }}
      actions={
        <button type="button" className="weft-tool" data-testid="engine-reload-btn" aria-label={zh ? '重读文件' : 'Reload files'} disabled={reloading} title={zh ? '重新读一遍本机的规则文件' : 'Read the rule files on this computer again'} onClick={() => void reload()}>
          <RefreshCw size={15} className={reloading ? 'motion-safe:animate-spin' : ''} /><span>{zh ? '重读文件' : 'Reload files'}</span>
        </button>
      }>
      <div data-testid="automation-rules-panel">
        <Part name={zh ? '规则' : 'Rules'} count={rules.length || undefined}>
          {query.isError ? <QueryError testId="automation-rules-query-error" onRetry={() => void query.refetch()} />
            : query.isPending ? <PartLoading />
            : !rules.length ? <p className="weft-part-none">{zh ? '还没有规则。' : 'No rules yet.'}</p>
            : rules.map((rule) => (
              <RuleLine key={rule.id} rule={rule} names={names} dryRun={dryRuns[rule.id]} testing={testingId === rule.id} readOnly={readOnly}
                onTest={() => void dryRun(rule)} onToggle={() => void toggle(rule)}
                onMenu={readOnly || rule.builtin ? undefined : (at) => menu.openAt(at.x, at.y, rule)} keepPlace={!readOnly && rules.some((r) => !r.builtin)} />
            ))}
        </Part>
        <RuleActivity rules={rules} names={names} />
      </div>

      <ContextMenu open={menu.menu.open} x={menu.menu.x} y={menu.menu.y} onClose={menu.closeMenu} ariaLabel={chosen?.name} testId="rule-menu" items={chosen ? [
        { id: 'delete', label: t('common.delete'), icon: <Trash2 size={16} />, danger: true, onSelect: () => setDeleting(chosen) },
      ] : []} />
      {deleting && (
        <Question testId="rule-delete" title={zh ? `删除「${localizeRuleMeta(deleting, t).name}」？` : `Delete “${localizeRuleMeta(deleting, t).name}”?`} yes={t('common.delete')}
          onNo={() => setDeleting(null)} onYes={() => void remove(deleting.id)}
          body={deleting.source_file
            ? (zh ? `它写在规则文件 ${deleting.source_file} 里，重读文件时还会回来。要彻底去掉，请删那个文件。` : `It comes from ${deleting.source_file} and returns when files are read again. Delete that file to remove it for good.`)
            : zh ? '删掉以后，这件事不会再自动做。' : 'It no longer happens by itself.'} />
      )}
      {adding && <RuleCreateModal onClose={() => setAdding(false)} />}
    </SettingsSection>
  )
}
