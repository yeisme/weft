import {TemplatePicker} from '../playbook/TemplatePicker'
import type {WorkspaceTemplate} from '../../api/endpoints/templates'
import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { acpQueryKeys, listAcpAgents } from '../../api/endpoints/acp'
import { createResearchWatch, deleteResearchWatch, researchQueryKeys, updateResearchWatch, type ResearchSchedule, type ResearchTargetKind, type ResearchWatchDTO } from '../../api/endpoints/research'
import { formatActionError } from '../../api/errorMessage'
import { Choice } from '../../components/page/PageBar'
import { Say } from '../../components/page/Part'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { FormSheet } from '../../components/ui/FormSheet'
import { Field, Input, Textarea } from '../../components/ui/Input'
import { Switch } from '../../components/ui/Switch'
import { useI18n } from '../../i18n'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { useUIStore } from '../../state/ui'
import { agentName } from '../ai/agentLabels'

export interface ResearchWatchModalProps {
  targetKind: ResearchTargetKind
  targetId: string
  defaultName?: string
  defaultUrls?: string[]
  watch?: ResearchWatchDTO | null
  readOnly?: boolean
  onClose: () => void
}

const list = (raw: string, between: RegExp) => [...new Set(raw.split(between).map((part) => part.trim()).filter(Boolean))]

/** Pages that are read again from time to time: which, what for, how often, and by whom. */
export function ResearchWatchModal({ targetKind, targetId, defaultName = '', defaultUrls = [], watch = null, readOnly = false, onClose }: ResearchWatchModalProps) {
  const { t, locale } = useI18n()
  const [template,setTemplate]=useState<WorkspaceTemplate>()
  const zh = locale === 'zh-CN'
  const { st } = useM13SpatialT()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const [name, setName] = useState(watch?.name ?? defaultName)
  const [urls, setUrls] = useState((watch?.urls ?? defaultUrls).join('\n'))
  const [keywords, setKeywords] = useState((watch?.keywords ?? []).join(', '))
  const [prompt, setPrompt] = useState(watch?.prompt ?? '')
  const [schedule, setSchedule] = useState<ResearchSchedule>(watch?.schedule ?? 'daily')
  const [picked, setPicked] = useState(watch?.agent_id || '')
  const [enabled, setEnabled] = useState(watch?.enabled ?? true)
  const agents = useQuery({ queryKey: acpQueryKeys.agents, queryFn: ({ signal }) => listAcpAgents(signal), staleTime: 30_000, retry: false })
  const options = useMemo(() => (agents.data?.items ?? []).filter((agent) => agent.enabled).map((agent) => ({ value: agent.slug || agent.id, label: agentName(agent) })), [agents.data?.items])
  const agent = picked || options[0]?.value || ''
  const known = !agents.isError && options.some((option) => option.value === agent)

  const refresh = () => Promise.all([researchQueryKeys.watchesAll, researchQueryKeys.digestsAll].map((queryKey) => qc.invalidateQueries({ queryKey })))
  // It stands in the list, or is gone from it. Only what went wrong needs a word.
  const tell = async (act: Promise<unknown>) => {
    try {
      await act
      void refresh()
    } catch (err) {
      pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
      return false
    }
  }
  const save = () => {
    const payload = { name: name.trim(), urls: list(urls, /\r?\n/), keywords: list(keywords, /[,，]+/), prompt: prompt.trim(), schedule, agent_id: agent, enabled }
    return tell(watch ? updateResearchWatch(watch.id, payload) : createResearchWatch({ target_kind: targetKind, target_id: targetId, ...payload }))
  }

  return (
    <FormSheet testId="research-watch" title={st('research.createWatch')} yes={watch ? t('common.save') : zh ? '开始' : 'Start'} ready={Boolean(name.trim() && known)} readOnly={readOnly} widthClass="max-w-lg" onClose={onClose} onSubmit={save}
      remove={watch ? { ask: zh ? `不再看「${watch.name}」？` : `Stop watching “${watch.name}”?`, body: zh ? '这个计划会删掉，不能撤销。' : 'The plan is deleted. This cannot be undone.', onYes: () => tell(deleteResearchWatch(watch.id)) } : undefined}>
      {!watch&&!readOnly&&<TemplatePicker kind="research" value={template} onPick={t=>{setTemplate(t);setPrompt(t?.payload.extract_prompt??'');setSchedule(t?.payload.schedule??'daily');setUrls((t?.payload.seed_urls??defaultUrls).join('\n'));setEnabled(!t)}}/>}
      {agents.isError && <Say tone="warn" testId="research-watch-agents-query-error" role="status">{zh ? '现在读不到 Agent 的名单，所以还不能保存。' : 'The list of Agents cannot be read right now, so this cannot be saved yet.'} <button type="button" className="underline underline-offset-2" onClick={() => void agents.refetch()}>{t('ai.retryData')}</button></Say>}
      <Field label={st('research.fieldName')}><Input autoFocus required disabled={readOnly} data-testid="research-watch-name-input" value={name} onChange={(e) => setName(e.target.value)} placeholder={st('research.fieldNamePlaceholder')} /></Field>
      <Field label={st('research.fieldUrls')}><Textarea rows={2} disabled={readOnly} data-testid="research-watch-urls-input" value={urls} onChange={(e) => setUrls(e.target.value)} placeholder={st('research.fieldUrlsPlaceholder')} className="resize-none" /></Field>
      <Field label={st('research.fieldPrompt')}><Textarea rows={2} disabled={readOnly} data-testid="research-watch-prompt-input" value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder={st('research.fieldPromptPlaceholder')} className="resize-none" /></Field>
      <Field label={st('research.fieldKeywords')}><Input disabled={readOnly} data-testid="research-watch-keywords-input" value={keywords} onChange={(e) => setKeywords(e.target.value)} placeholder={st('research.fieldKeywordsPlaceholder')} /></Field>
      <Field as="div" label={st('research.fieldSchedule')}>
        <Choice<ResearchSchedule> label={st('research.fieldSchedule')} value={schedule} onChange={setSchedule} options={[
          { value: 'manual', label: st('research.scheduleManual'), testId: 'watch-schedule-manual' }, { value: '6h', label: st('research.schedule6h'), testId: 'watch-schedule-6h' },
          { value: 'daily', label: st('research.scheduleDaily'), testId: 'watch-schedule-daily' }, { value: 'weekly', label: st('research.scheduleWeekly'), testId: 'watch-schedule-weekly' },
        ]} />
      </Field>
      <Field as="div" label={st('research.fieldAgent')}><CustomSelect value={agent} onChange={setPicked} options={options} disabled={readOnly} ariaLabel={st('research.fieldAgent')} dataTestId="research-watch-agent-select" className="w-full" /></Field>
      {schedule !== 'manual' && <Switch layout="row" disabled={readOnly} checked={enabled} onCheckedChange={setEnabled} dataTestId="research-watch-enabled-toggle" label={st('research.fieldEnabled')} />}
    </FormSheet>
  )
}
