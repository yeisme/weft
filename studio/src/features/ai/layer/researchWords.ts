import type { ResearchRun, ResearchSource, ResearchSuggestion, WebNotice } from '../../../api/endpoints/researchRuns'

const NOTICE: Record<WebNotice, [string, string]> = {
  login: ['要登录才看得到', 'Needs a sign-in'],
  script: ['靠脚本加载，读不到正文', 'Built by scripts, no text to read'],
  missing: ['页面不在了', 'The page is gone'],
  blocked: ['地址不允许访问', 'This address is not allowed'],
  robots: ['网站不让程序读', 'The site does not allow readers'],
  too_large: ['文件太大', 'Too large'],
  timeout: ['等太久没回应', 'Took too long'],
  unsupported: ['这种格式读不了', 'This format cannot be read'],
  certificate: ['安全证书有问题', 'Its certificate is not valid'],
  unreachable: ['打不开', 'Could not be opened'],
}

/** Why a page is not in the report, in a few words. */
export function noticeWords(notice: string | undefined, zh: boolean): string {
  const words = NOTICE[notice as WebNotice] ?? NOTICE.unreachable
  return words[zh ? 0 : 1]
}

export function sourceName(source: Pick<ResearchSource, 'title' | 'site' | 'url'>): string {
  return source.title.trim() || source.site || source.url
}

function secondsOf(run: ResearchRun): number {
  return Math.round(((run.finished_at ? Date.parse(run.finished_at) : NaN) - Date.parse(run.started_at ?? run.created_at)) / 1000)
}

/** Whether going on could bring more. A page that is gone or wants a sign-in stays that way. */
export function canGoOn(run: ResearchRun): boolean {
  if (run.status !== 'partial') return run.status === 'failed' || run.status === 'interrupted' || run.status === 'cancelled'
  return run.report?.by === 'weft' || secondsOf(run) >= run.limits.max_minutes * 60 - 5
    || run.sources.some((source) => source.status === 'timeout' || source.status === 'unreachable')
}

export function spent(run: ResearchRun, zh: boolean): string {
  const seconds = secondsOf(run)
  const parts = [zh ? `读了 ${run.counts.read} 页` : `${run.counts.read} pages read`]
  if (run.counts.searches > 0) parts.push(zh ? `搜了 ${run.counts.searches} 次` : `${run.counts.searches} searches`)
  if (seconds > 0) parts.push(seconds < 60 ? (zh ? `${seconds} 秒` : `${seconds} s`) : zh ? `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`)
  if (run.agent_name) parts.push(run.agent_name)
  return parts.join(' · ')
}

const APPLY: Record<ResearchSuggestion['kind'], [string, string]> = {
  tags: ['加上', 'Add'],
  folder: ['放进去', 'File it'],
  note: ['写成笔记', 'Write it'],
  save_page: ['存下来', 'Save it'],
  watch: ['每周看一次', 'Check weekly'],
}
export const applyWords = (kind: ResearchSuggestion['kind'], zh: boolean) => APPLY[kind][zh ? 0 : 1]
