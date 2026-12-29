import type { ProjectRevisionDTO } from '../../api/endpoints/changes'
import { day } from '../../i18n/ago'
import { diffLines } from './revisionDiff'
import type { RevisionSnapshot } from './useProjectDocUndo'

/**
 * A state the document was in. The server writes a record when the document is about to change, holding what was there until
 * then. So the record that says when and why a state came to be is the one that holds the state before it.
 */
export interface Version {
  key: string
  /** The record that holds this state. The one on screen has none. */
  id?: string
  state: RevisionSnapshot
  /** Taken as this state was made: its time and reason are this state's, its content is what was there before. */
  made?: ProjectRevisionDTO
}

const stateOf = (record: ProjectRevisionDTO): RevisionSnapshot => ({ title: record.title, summary: record.summary, doc: record.markdown_doc })

/** The document on screen and every state before it, the newest first. `records` come the newest first too. */
export function versionsOf(records: readonly ProjectRevisionDTO[], current: RevisionSnapshot): Version[] {
  if (records.length === 0) return []
  return [
    { key: 'current', state: current, made: records[0] },
    ...records.map((record, i) => ({ key: record.id, id: record.id, state: stateOf(record), made: records[i + 1] })),
  ]
}

export const sameState = (a: RevisionSnapshot, b: RevisionSnapshot) => a.title === b.title && a.summary === b.summary && a.doc === b.doc

const startOfDay = (time: number) => new Date(time).setHours(0, 0, 0, 0)

/** Today and yesterday by name, and always the time: saves come minutes apart. */
export function whenWords(iso: string, zh: boolean, now = Date.now()): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  const time = date.toLocaleTimeString(zh ? 'zh-CN' : 'en', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  const days = Math.round((startOfDay(now) - startOfDay(date.getTime())) / 86_400_000)
  if (days === 0) return zh ? `今天 ${time}` : `Today ${time}`
  if (days === 1) return zh ? `昨天 ${time}` : `Yesterday ${time}`
  return `${day(iso, zh, now)} ${time}`
}

/** What the service calls its own reasons. Anything else was written by an Agent about its change. */
const CODES = new Set(['', 'edit', 'manual', 'autosave', 'auto', 'agent', 'agent_edit', 'skill'])

export function whyWords(made: Pick<ProjectRevisionDTO, 'reason' | 'actor'>, zh: boolean): string {
  const reason = made.reason.trim()
  const key = reason.toLowerCase()
  if (key === 'before_restore' || key === 'restore') return zh ? '回到了旧版本' : 'Went back to an earlier one'
  if (key.startsWith('proposal:')) {
    const name = reason.slice('proposal:'.length).trim()
    if (!name) return zh ? '接受了 Agent 的提议' : 'Accepted a proposal from the Agent'
    return zh ? `接受了 Agent 的提议「${name}」` : `Accepted “${name}” from the Agent`
  }
  if (made.actor && made.actor !== 'user') {
    if (CODES.has(key) || /^[\w.-]+$/.test(reason)) return zh ? 'Agent 改的' : 'Changed by the Agent'
    return zh ? `Agent：${reason}` : `Agent: ${reason}`
  }
  return zh ? '你改的' : 'Your edit'
}

/** How much changed from one state to the next, one clause each. Blank lines do not count. */
export function sizeWords(before: RevisionSnapshot, after: RevisionSnapshot, zh: boolean): string[] {
  const parts: string[] = []
  if (before.title !== after.title) parts.push(zh ? '改了标题' : 'title changed')
  if (before.summary !== after.summary) parts.push(zh ? '改了摘要' : 'summary changed')
  if (before.doc !== after.doc) {
    const { lines, truncated } = diffLines(before.doc, after.doc, false)
    const written = lines.filter((line) => line.text.trim() !== '')
    const added = written.filter((line) => line.kind === 'added')
    const removed = written.filter((line) => line.kind === 'removed')
    // A line taken away with another put in its place is one line changed.
    const changed = added.filter((line) => line.paired).length
    const counts = [
      changed > 0 && (zh ? `改了 ${changed} 行` : `${changed} ${changed === 1 ? 'line' : 'lines'} changed`),
      added.length > changed && (zh ? `加了 ${added.length - changed} 行` : `${added.length - changed} added`),
      removed.length > changed && (zh ? `删了 ${removed.length - changed} 行` : `${removed.length - changed} removed`),
    ].filter((part): part is string => Boolean(part))
    if (truncated) parts.push(zh ? '改动很多' : 'many changes')
    else parts.push(...(counts.length > 0 ? counts : [zh ? '只动了空行' : 'blank lines only']))
  }
  return parts
}
