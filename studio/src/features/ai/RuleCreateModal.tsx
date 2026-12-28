import { useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { createEngineRule, engineQueryKeys } from '../../api/endpoints/engine'
import { formatActionError } from '../../api/errorMessage'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { Field, Input } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { agentName, formatActionKind, type M14RuleActionKind, type M14RuleTriggerEvent } from './agentLabels'
import { eventWords } from './ruleWords'
import { useWorkNames } from './useWorkNames'

const EVENTS: readonly M14RuleTriggerEvent[] = ['vault.asset', 'creator.tags', 'creator.project', 'research.digest', 'creator.task', 'canvas.updated']
const ACTIONS: readonly M14RuleActionKind[] = ['run_skill', 'run_agent', 'auto_translate', 'add_tags', 'add_canvas_node', 'create_task']

/** What each kind of action needs to be told. */
const TARGET: Record<M14RuleActionKind, { zh: string; en: string; example: [string, string] }> = {
  run_skill: { zh: '哪个技能', en: 'Which skill', example: ['auto-tagger', 'auto-tagger'] },
  run_agent: { zh: '哪个 Agent', en: 'Which Agent', example: ['weft-byok', 'weft-byok'] },
  auto_translate: { zh: '翻成什么语言', en: 'Into which language', example: ['en 或 zh-CN', 'en or zh-CN'] },
  add_tags: { zh: '加哪些标签', en: 'Which tags', example: ['用逗号隔开', 'separated by commas'] },
  add_canvas_node: { zh: '哪块画布', en: 'Which board', example: ['留空就是主画布', 'empty for the main board'] },
  create_task: { zh: '任务叫什么', en: 'Name of the task', example: ['比如：回头看一下', 'such as: have a second look'] },
}

function buildActionConfig(kind: M14RuleActionKind, target: string): Record<string, unknown> {
  const clean = target.trim()
  if (kind === 'add_canvas_node') return { board_id: clean || 'default' }
  if (kind === 'create_task') return clean ? { title: clean } : {}
  if (!clean) return {}
  if (kind === 'run_skill') return { skill_slug: clean }
  if (kind === 'run_agent') return { agent_slug: clean }
  if (kind === 'auto_translate') return { target_locale: clean }
  return { tags: clean.split(',').map((s) => s.trim()).filter(Boolean) }
}

export function RuleCreateModal({ onClose }: { onClose: () => void }) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const { skills, agents, names } = useWorkNames()
  const [name, setName] = useState('')
  const [event, setEvent] = useState<M14RuleTriggerEvent>('vault.asset')
  const [filter, setFilter] = useState('')
  const [action, setAction] = useState<M14RuleActionKind>('run_skill')
  const [target, setTarget] = useState('')
  const [creating, setCreating] = useState(false)

  // Skills and agents are chosen from those there are. Without a list, the short id is typed.
  const choices = action === 'run_skill' ? skills.map((skill) => ({ value: skill.slug, label: names.skill(skill.slug) }))
    : action === 'run_agent' ? agents.map((agent) => ({ value: agent.slug, label: agentName(agent) }))
    : []
  const fallback = action === 'run_skill' ? 'auto-tagger' : action === 'run_agent' ? 'weft-byok' : ''
  const chosen = choices.length ? target || (choices.some((c) => c.value === fallback) ? fallback : choices[0].value) : target || (action === 'run_skill' ? fallback : '')
  const label = TARGET[action][zh ? 'zh' : 'en']
  const when = zh ? '触发事件' : 'When'
  const then = zh ? '执行动作' : 'Then'
  const only = zh ? '筛选条件' : 'Only if it matches'

  const create = async (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim() || creating) return
    setCreating(true)
    try {
      await createEngineRule({ name: name.trim(), trigger_event: event, filter_query: filter.trim(), action_kind: action, action_config: buildActionConfig(action, chosen), enabled: true })
      void qc.invalidateQueries({ queryKey: engineQueryKeys.rules })
      pushToast({ tone: 'success', title: t('rules.createdToast') })
      onClose()
    } catch (err) {
      setCreating(false)
      pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
    }
  }

  return (
    <Modal open onClose={onClose} title={t('rules.newRule')} widthClass="max-w-md">
      <form onSubmit={(e) => void create(e)} className="grid gap-4">
        <Field label={t('rules.fieldName')}><Input required autoFocus value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field as="div" label={when}>
            <CustomSelect value={event} onChange={(v) => setEvent(v as M14RuleTriggerEvent)} ariaLabel={when} dataTestId="rule-trigger-select" className="w-full"
              options={EVENTS.map((value) => ({ value, label: eventWords(value, t, zh) }))} />
          </Field>
          <Field as="div" label={then}>
            <CustomSelect value={action} onChange={(v) => { setAction(v as M14RuleActionKind); setTarget('') }} ariaLabel={then} dataTestId="rule-action-select" className="w-full"
              options={ACTIONS.map((value) => ({ value, label: formatActionKind(value, t) }))} />
          </Field>
        </div>
        <Field label={only} hint={zh ? '写法和搜索框一样。留空就是全部。' : 'Written like a search. Empty means everything.'}>
          <Input mono aria-label={only} value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="source:web -has:tag" />
        </Field>
        {choices.length ? (
          <Field as="div" label={label}>
            <CustomSelect value={chosen} onChange={setTarget} ariaLabel={label} dataTestId="rule-target-select" className="w-full" options={choices} />
          </Field>
        ) : (
          <Field label={label}><Input mono value={target} onChange={(e) => setTarget(e.target.value)} placeholder={TARGET[action].example[zh ? 0 : 1]} /></Field>
        )}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" variant="primary" loading={creating}>{t('common.create')}</Button>
        </div>
      </form>
    </Modal>
  )
}
