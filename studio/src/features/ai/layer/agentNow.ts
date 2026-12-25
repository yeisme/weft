import type { ResearchRunEvent, ResearchRun } from '../../../api/endpoints/researchRuns'
import { isAgentRunRunning, type ActiveAgentRun, type AgentRunStep } from '../../../state/agentRunStore'
import { agentPromptLabel } from '../agentPromptLabel'

export type FigureState = 'idle' | 'listening' | 'reading' | 'searching' | 'writing' | 'waiting' | 'done' | 'error'

/** What an Agent is doing, as a figure and in words. */
export interface AgentNow {
  state: FigureState
  words: string
  busy: boolean
  since?: number
}

const SEARCHES = /search|find|query|list|grep|glob|lookup/i
const WRITES = /write|edit|create|apply|tag|update|patch|save|delete|move|insert/i
const READS = /read|get|fetch|open|view|cat|inspect|observe/i
const LIBRARY = /weft|asset|vault|collection|project|canvas/i

function toolWords(step: AgentRunStep, zh: boolean): { state: FigureState; words: string } {
  const tool = step.tool ?? ''
  const label = agentPromptLabel(step.label && step.label !== tool && !step.label.startsWith(tool) ? step.label : '')
  const library = LIBRARY.test(tool)
  if (step.status === 'approval_required') return { state: 'waiting', words: zh ? '等你点头' : 'Waiting for your OK' }
  if (SEARCHES.test(tool)) return { state: 'searching', words: label || (library ? (zh ? '在你的库里找' : 'Searching your library') : zh ? '在找资料' : 'Searching') }
  if (WRITES.test(tool)) return { state: 'writing', words: label || (library ? (zh ? '在整理改动' : 'Preparing changes') : zh ? '在写文件' : 'Writing') }
  if (READS.test(tool)) return { state: 'reading', words: label || (library ? (zh ? '在看你的素材' : 'Looking at your files') : zh ? '在读资料' : 'Reading') }
  return { state: 'reading', words: label || (zh ? '在干活' : 'Working') }
}

/** A run in words. Finished runs say how they ended, for as long as nobody has looked. */
export function runNow(run: ActiveAgentRun | null | undefined, zh: boolean): AgentNow | null {
  if (!run || run.phase === 'idle') return null
  const base = { busy: isAgentRunRunning(run.phase), since: run.startedAt }
  switch (run.phase) {
    case 'context': return { ...base, state: 'reading', words: zh ? '在看你给的内容' : 'Looking at what you gave me' }
    case 'thinking': return { ...base, state: 'reading', words: zh ? '在想怎么做' : 'Thinking it through' }
    case 'tools': {
      const step = [...run.steps].reverse().find((s) => s.status === 'running' || s.status === 'approval_required') ?? run.steps.at(-1)
      return { ...base, ...(step ? toolWords(step, zh) : { state: 'reading' as const, words: zh ? '在干活' : 'Working' }) }
    }
    case 'synthesizing': return { ...base, state: 'writing', words: zh ? '在写回答' : 'Writing the answer' }
    case 'error': return { ...base, state: 'error', words: zh ? '没做完，出错了' : 'It failed' }
    case 'cancelled': return { ...base, state: 'idle', words: zh ? '已停下' : 'Stopped' }
    default: return { ...base, state: 'done', words: zh ? '做完了' : 'Done' }
  }
}

const RESEARCH: Record<string, FigureState> = {
  queued: 'waiting', reading: 'reading', choosing: 'reading', searching: 'searching', writing: 'writing', matching: 'searching', finished: 'done',
}

/** Research says in its own words where it is; Weft writes that line. */
export function researchNow(run: ResearchRun | ResearchRunEvent, zh: boolean): AgentNow {
  const busy = run.status === 'queued' || run.status === 'running'
  const read = run.counts?.read ?? 0
  if (busy) {
    const tail = read > 0 ? (zh ? ` · 已读 ${read} 页` : ` · ${read} pages read`) : ''
    return { busy, state: run.status === 'queued' ? 'idle' : RESEARCH[run.phase] ?? 'reading', words: (run.note || (zh ? '在调研' : 'Researching')) + tail }
  }
  if (run.status === 'failed') return { busy, state: 'error', words: zh ? '调研没做成' : 'The research failed' }
  if (run.status === 'cancelled') return { busy, state: 'idle', words: zh ? '调研已停下' : 'Research stopped' }
  if (run.status === 'interrupted') return { busy, state: 'waiting', words: zh ? '调研被打断了，可以接着做' : 'Research was interrupted' }
  return { busy, state: 'done', words: zh ? `调研好了 · 读了 ${read} 页` : `Research done · ${read} pages` }
}

export function clock(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

export function ago(iso: string | undefined, zh: boolean): string {
  const then = iso ? Date.parse(iso) : NaN
  if (!Number.isFinite(then)) return ''
  const minutes = Math.floor((Date.now() - then) / 60_000)
  if (minutes < 1) return zh ? '刚刚' : 'now'
  if (minutes < 60) return zh ? `${minutes} 分钟前` : `${minutes} min`
  if (minutes < 60 * 24) return zh ? `${Math.floor(minutes / 60)} 小时前` : `${Math.floor(minutes / 60)} h`
  const day = new Date(then)
  return zh ? `${day.getMonth() + 1} 月 ${day.getDate()} 日` : day.toLocaleDateString('en', { month: 'short', day: 'numeric' })
}
