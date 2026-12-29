import type { ProjectRevisionDTO } from '../../api/endpoints/changes'
import { parseMarkdownBlocks } from '../../components/markdown/markdownBlocks'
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

function versionsBack(distance: number, zh: boolean) {
  if (distance === 1) return zh ? '上一版' : 'Previous version'
  return zh ? `往前 ${distance} 版` : `${distance} versions back`
}

// The global toast may remain on screen after the writer has left the document.
export function restoredVersion(when: string | undefined, distance: number, zh: boolean): string {
  if (!when) return zh ? '已回到最早的版本' : 'Back to the oldest version'
  if (!distance) return zh ? `已回到 ${when} 的版本` : `Back to the version of ${when}`
  if (zh) return distance === 1 ? `已回到上一版 · ${when}` : `已恢复 ${distance} 版前的内容 · ${when}`
  return distance === 1 ? `Restored previous version · ${when}` : `Restored from ${distance} versions back · ${when}`
}

// A cue is only for ambiguous times inside the drawer. Never excerpt prose or
// links. Bound parsing even when an import adds many revisions of a long book.
function shortHeading({ title, doc }: RevisionSnapshot): string {
  const opening = doc.slice(0, 2048).split('<!--', 1)[0]
  for (const block of parseMarkdownBlocks(opening)) {
    if (block.type !== 'heading' || block.text.trim() === title.trim()) continue
    return /^[\p{L}\p{M}\p{N} ·—-]{1,22}$/u.test(block.text) ? block.text : ''
  }
  return ''
}

/** Current and oldest already have distinct labels. Resolve only collisions in a displayed minute. */
export function versionCues(versions: readonly Version[], zh: boolean): string[] {
  const groups = new Map<number, number[]>()
  const cues = versions.map(() => '')
  versions.forEach((version, index) => {
    if (!version.made) return
    const minute = Math.floor(Date.parse(version.made.created_at) / 60000)
    if (!Number.isFinite(minute)) return
    const group = groups.get(minute)
    if (group) group.push(index)
    else groups.set(minute, [index])
  })
  for (const group of groups.values()) {
    if (group.length < 2) continue
    const headings = group.map(i => shortHeading(versions[i].state))
    group.forEach((index, i) => {
      if (index === 0) return
      const text = headings[i]
      cues[index] = text && headings.indexOf(text) === headings.lastIndexOf(text) ? text : versionsBack(index, zh)
    })
  }
  return cues
}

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
