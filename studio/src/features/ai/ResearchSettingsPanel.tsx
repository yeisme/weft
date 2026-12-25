import { useMutation, useQueryClient } from '@tanstack/react-query'
import { researchRunKeys, saveResearchSettings, type ResearchAgentChoice, type ResearchLimits, type ResearchSettings } from '../../api/endpoints/researchRuns'
import { formatActionError } from '../../api/errorMessage'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { Switch } from '../../components/ui/Switch'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { useResearchSettings } from './layer/useStartResearch'

const LIMITS: { key: keyof ResearchLimits; zh: string; en: string; unit: [string, string]; choices: number[] }[] = [
  { key: 'max_pages', zh: '最多读', en: 'Pages at most', unit: ['页', 'pages'], choices: [4, 8, 12, 20, 40] },
  { key: 'max_searches', zh: '最多搜', en: 'Searches at most', unit: ['次', 'searches'], choices: [0, 3, 6, 12] },
  { key: 'max_minutes', zh: '最多用', en: 'Time at most', unit: ['分钟', 'minutes'], choices: [5, 10, 20, 30] },
]

const WHY_NOT: Record<NonNullable<ResearchAgentChoice['reason']>, [string, string]> = {
  has_tools: ['关不掉它自己的工具，不适合读外面的网页', 'Its own tools cannot be switched off'],
  no_provider: ['还没有能用的模型', 'No model is set up'],
  not_installed: ['没有安装', 'Not installed'],
}
const SEARCH: Record<ResearchAgentChoice['search'], [string, string]> = {
  own: ['能自己搜索', 'can search by itself'],
  mcp: ['用接入的搜索服务', 'searches with a connected service'],
  none: ['不能搜索，只顺着链接读', 'cannot search, follows links only'],
}

/** What happens to a link by itself, who reads it, and how much that may cost. */
export function ResearchSettingsPanel() {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const w = (words: [string, string]) => words[zh ? 0 : 1]
  const qc = useQueryClient()
  const readonly = useUIStore((s) => s.daemonReadonly)
  const { data, isPending, isError, refetch } = useResearchSettings()
  const save = useMutation({
    mutationFn: saveResearchSettings,
    onSuccess: (next) => qc.setQueryData(researchRunKeys.settings, next),
    onError: (err) => useUIStore.getState().pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) }),
  })
  const change = (part: Partial<ResearchSettings>) => {
    if (!data) return
    const { effective: _effective, choices: _choices, ...now } = { ...data, ...part }
    save.mutate(now)
  }
  if (isPending) return <div className="h-40 animate-pulse rounded-[var(--radius-card)] bg-[var(--bg-well)] motion-reduce:animate-none" aria-busy="true" />
  if (isError || !data) return <p role="status" className="text-[13px] text-[var(--ink-2)]">{t('ai.dataUnavailable')} <button type="button" className="cursor-pointer text-[var(--signal)]" onClick={() => void refetch()}>{t('ai.retryData')}</button></p>

  const off = readonly || save.isPending
  const now = data.effective
  const row = 'flex min-h-11 items-center justify-between gap-4'
  return (
    <section id="research" data-testid="research-settings" className="max-w-[640px] text-[13px] leading-5 text-[var(--ink)]">
      <h2 className="at-title">{zh ? '链接调研' : 'Link research'}</h2>
      <p className="mt-1 mb-3 text-[var(--ink-2)]">{zh ? '贴了链接，Agent 去读它和它指向的内容，把报告挂在链接下面。标签和文件夹只提建议，你点了才生效。' : 'Paste a link and the Agent reads it and what it points to. The report goes under the link; tags and folders are only suggested.'}</p>
      <div className="divide-y divide-[var(--line)]">
        <div className={row}>
          <span>{zh ? '贴了链接就自动去读' : 'Read links as soon as they are pasted'}</span>
          <Switch checked={data.auto} disabled={off} ariaLabel={zh ? '贴了链接就自动去读' : 'Read links as soon as they are pasted'} onCheckedChange={(auto) => change({ auto })} />
        </div>
        <div className={row}>
          <span>{zh ? '谁来读' : 'Who reads'}<em className="block text-[12px] leading-[18px] text-[var(--ink-3)] not-italic">{now.usable ? w(SEARCH[now.search]) : now.reason ? w(WHY_NOT[now.reason]) : ''}</em></span>
          <CustomSelect value={data.agent_id} disabled={off} onChange={(agent_id) => change({ agent_id, provider_id: '', model: '' })} className="w-56" ariaLabel={zh ? '谁来读' : 'Who reads'}
            options={[
              { value: '', label: zh ? `自动选（现在是 ${now.name}）` : `Automatic (now ${now.name})` },
              ...data.choices.map((choice) => ({ value: choice.agent_id, label: choice.name, disabled: !choice.usable, description: choice.usable ? undefined : choice.reason && w(WHY_NOT[choice.reason]) })),
            ]} />
        </div>
        {LIMITS.map(({ key, zh: cn, en, unit, choices }) => {
          const value = data.limits[key]
          return (
            <div key={key} className={row}>
              <span>{zh ? cn : en}</span>
              <CustomSelect value={String(value)} disabled={off} onChange={(next) => change({ limits: { ...data.limits, [key]: Number(next) } })} className="w-36" ariaLabel={zh ? cn : en}
                options={[...new Set([...choices, value])].sort((a, b) => a - b).map((n) => ({ value: String(n), label: n === 0 ? (zh ? '不搜索' : 'No search') : `${n} ${w(unit)}` }))} />
            </div>
          )
        })}
      </div>
      <p className="mt-3 text-[12px] leading-[18px] text-[var(--ink-3)]">{zh ? '用的是你自己接入的模型额度，到上限就停，已经读到的照样写进报告。' : 'It uses the quota of your own model and stops at these limits. What was read by then still goes into the report.'}</p>
    </section>
  )
}
