import { mapSources } from '../../components/markdown/uiSource'
import type { WorkspaceReferenceDTO } from '../../api/endpoints/acp'
import { listPrototypes } from '../../api/endpoints/prototypes'
import { listCollections } from '../../api/endpoints/vault'
import {
  formatAgentMentionInsertion,
  type AgentComposerTrigger,
  type AgentMentionItem,
  type AgentMentionKind,
} from './agentMentionData'

export type AttachedEntitySubtype = 'folder' | 'prototype'

export type AttachedEntity = Pick<
  AgentMentionItem,
  'kind' | 'id' | 'title' | 'thumbUrl' | 'subtitle' | 'mediaKind' | 'sourceType' | 'tagValue'
> & {
  entityType?: AttachedEntitySubtype
  inlineLabel?: string
}

export interface ComposerMentionOption extends AgentMentionItem {
  entityType?: AttachedEntitySubtype
  inlineLabel?: string
}

export interface InlineMentionRange {
  start: number
  end: number
  token: string
  entity: AttachedEntity
}

export const AGENT_MENTION_EXTRAS_KEY = ['agent', 'mention-extras'] as const
const ASCII_WORD_CHAR_RE = /[A-Za-z0-9_]/u

export function entityKey(entity: Pick<AttachedEntity, 'kind' | 'id' | 'entityType'>): string {
  return `${entity.entityType ?? entity.kind}:${entity.id}`
}

export function mergeEntities(current: AttachedEntity[], added: AttachedEntity[]): AttachedEntity[] {
  const result = [...current]
  for (const entity of added) {
    const key = entityKey(entity)
    const exists = result.some(
      (item) =>
        entityKey(item) === key ||
        (item.kind === entity.kind && item.id === entity.id && !item.entityType && !entity.entityType),
    )
    if (!exists) result.push(entity)
  }
  return result
}

export function isBareComposerTrigger(text: string): boolean {
  return /^[@＠/／]$/u.test(text.trim())
}

function tagId(item: AttachedEntity): string {
  return (item.tagValue || item.id).trim().replace(/^#/, '').trim()
}

function formatAttachedEntityRef(item: AttachedEntity): string {
  const safeTitle = item.title.replace(/[\r\n[\]]+/g, ' ').trim() || item.id
  if (item.kind === 'tag') {
    const id = tagId(item)
    if (!id) return ''
    const encoded = encodeURIComponent(id).replaceAll('(', '%28').replaceAll(')', '%29')
    return `@[${safeTitle}](weft://tag/${encoded})`
  }
  if (item.entityType === 'folder') {
    return `@[${safeTitle}](weft://collection/${item.id})`
  }
  if (item.entityType === 'prototype') {
    return `@[${safeTitle}](weft://prototype/${item.id})`
  }
  return formatAgentMentionInsertion(item).trim()
}

export function inlineLabel(item: AttachedEntity) {
  return (item.inlineLabel ?? item.title).trim()
}

// Identical titles must remain individually editable even across different object types.
export function labelForInsertion(item: ComposerMentionOption, entities: AttachedEntity[], type: string): AttachedEntity {
  const existing = entities.find((e) => entityKey(e) === entityKey(item))
  if (existing) return existing
  const used = new Set(entities.map(inlineLabel))
  if (!used.has(inlineLabel(item))) return item
  let label = `${type}·${item.title}`
  for (let i = 2; used.has(label); i++) label = `${type} ${i}·${item.title}`
  return { ...item, inlineLabel: label }
}

export function entityPrompt(text: string, entities: AttachedEntity[]): string {
  const inline = new Set<string>()
  let offset = 0
  let prompt = ''
  for (const { entity, start, end } of findInlineMentionRanges(text, entities)) {
    inline.add(entityKey(entity))
    prompt += text.slice(offset, start) + formatAttachedEntityRef(entity)
    offset = end
  }
  const extra = entities.filter((e) => !inline.has(entityKey(e)))
  return [(prompt + text.slice(offset)).trim(), extra.map(formatAttachedEntityRef).join(' ')].filter(Boolean).join('\n\n')
}

export function workspaceReferences(entities: AttachedEntity[], prompt: string): WorkspaceReferenceDTO[] {
  const refs: WorkspaceReferenceDTO[] = []
  for (const item of mergeEntities([], entities)) {
    const kind = item.entityType ?? item.kind
    if (kind === 'asset') continue
    const id = kind === 'tag' ? tagId(item) : item.id
    if (!id || !prompt.includes(formatAttachedEntityRef(item))) continue
    if (!refs.some((ref) => ref.kind === kind && ref.id === id)) refs.push({ kind, id })
  }
  return refs
}

export function comparisonAssets(entities: AttachedEntity[], id?: string | null, title?: string) {
  const explicit = entities.filter(e => e.kind === 'asset' && !e.entityType)
  return id && !explicit.some(item => item.id === id)
    ? [...explicit, { id, title: title || id }]
    : explicit
}

export function assetIds(entities: AttachedEntity[], selected?: string | null): string[] {
  return [
    ...new Set([
      ...entities.filter((e) => e.kind === 'asset' && !e.entityType).map((e) => e.id),
      ...(selected ? [selected] : []),
    ]),
  ]
}

function normalizeParsedRef(rawKind: string, id: string, title?: string): AttachedEntity {
  if (rawKind === 'tag') {
    let decoded = id
    try { decoded = decodeURIComponent(id) } catch { /* Preserve malformed pasted text as a literal tag. */ }
    return { kind: 'tag', id: decoded, title: title ?? decoded }
  }
  if (rawKind === 'folder' || rawKind === 'collection') {
    return {
      kind: 'topic',
      entityType: 'folder',
      sourceType: 'folder',
      id,
      title: title ?? id,
    }
  }
  if (rawKind === 'prototype') {
    return {
      kind: 'project',
      entityType: 'prototype',
      sourceType: 'prototype',
      mediaKind: 'interactive',
      id,
      title: title ?? id,
    }
  }
  return { kind: rawKind as AgentMentionKind, id, title: title ?? id }
}

export function splitEntityText(text: string): Array<string | AttachedEntity> {
  const parts: Array<string | AttachedEntity> = []
  const refs =
    /(?:@\[([^\]\n]+)\]\(weft:\/\/(asset|task|topic|module|project|tag|folder|collection|prototype)\/([^\s)]+)\)|weft:\/\/(asset|task|topic|module|project|tag|folder|collection|prototype)\/([\w.%-]+))/gu
  let end = 0
  for (const match of text.matchAll(refs)) {
    parts.push(text.slice(end, match.index))
    const rawKind = match[2] ?? match[4]
    const id = match[3] ?? match[5]
    parts.push(normalizeParsedRef(rawKind, id, match[1]))
    end = match.index + match[0].length
  }
  parts.push(text.slice(end))
  return parts
}

function escapeRegExp(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function stripToken(input: string, pattern: RegExp): string {
  const next = input.replace(pattern, (_match, lead: string, _core: string, trail: string) =>
    lead && trail ? ' ' : '',
  )
  if (!next.includes('\n') && next.trim() === '') return ''
  return next
}

/**
 * Returns true when the entity is already visibly rendered inline as `@Title` inside `value`,
 * so hovering attachment pills don't render a duplicate copy of the exact same entity.
 */
export function isEntityMentionedInline(value: string, entity: AttachedEntity): boolean {
  const title = inlineLabel(entity)
  if (!value || !title) return false
  const escTitle = escapeRegExp(title)
  return new RegExp(`(?<![a-zA-Z0-9_])@${escTitle}(?![A-Za-z0-9_\\u4e00-\\u9fff])`, 'u').test(value)
}

/**
 * Locates non-overlapping inline `@Title` token ranges for all attached entities,
 * matching longest titles first so atomic Backspace/Delete/Selection edits stay synchronized.
 */
export function findInlineMentionRanges(
  value: string,
  entities: readonly AttachedEntity[],
): InlineMentionRange[] {
  if (!value || entities.length === 0) return []
  const ordered = [...entities]
    .filter((ent) => inlineLabel(ent) !== '')
    .sort((a, b) => inlineLabel(b).length - inlineLabel(a).length)
  if (ordered.length === 0) return []

  const ranges: InlineMentionRange[] = []
  const overlapsExisting = (start: number, end: number) =>
    ranges.some((r) => start < r.end && end > r.start)

  for (const entity of ordered) {
    const token = `@${inlineLabel(entity)}`
    const re = new RegExp(`(?<![a-zA-Z0-9_])${escapeRegExp(token)}(?![A-Za-z0-9_\\u4e00-\\u9fff])`, 'gu')
    for (const match of value.matchAll(re)) {
      const start = match.index ?? -1
      if (start < 0) continue
      const end = start + match[0].length
      if (overlapsExisting(start, end)) continue
      ranges.push({ start, end, token: match[0], entity })
    }
  }

  return ranges.sort((a, b) => a.start - b.start)
}

/**
 * Cleanly removes an entity's inline `@Title` mention (and any legacy `[[weft:...]]` / `weft://`
 * references for the same entity), collapsing accidental double spaces without corrupting newlines.
 */
export function removeEntityToken(value: string, entity: AttachedEntity): string {
  if (!value) return value
  let next = value
  const kinds: string[] = [entity.kind]
  if (entity.entityType === 'folder') kinds.push('folder', 'collection')
  if (entity.entityType === 'prototype') kinds.push('prototype')
  const kindPattern = kinds.map(escapeRegExp).join('|')
  const escId = escapeRegExp(entity.id)

  if (escId) {
    next = stripToken(
      next,
      new RegExp(`([ \\t]?)(\\[\\[weft:(?:(?:${kindPattern})[/:])?${escId}(?:[|#][^\\]]*)?\\]\\])([ \\t]?)`, 'gu'),
    )
    next = stripToken(
      next,
      new RegExp(`([ \\t]?)(@\\[[^\\]\\n]*\\]\\(weft:\\/\\/(?:${kindPattern})\\/${escId}\\))([ \\t]?)`, 'gu'),
    )
    next = stripToken(
      next,
      new RegExp(`([ \\t]?)(weft:\\/\\/(?:${kindPattern})\\/${escId})(?![A-Za-z0-9_.-])([ \\t]?)`, 'gu'),
    )
  }

  const title = inlineLabel(entity)
  if (title) {
    const escTitle = escapeRegExp(title)
    next = stripToken(
      next,
      new RegExp(`([ \\t]?)((?<![a-zA-Z0-9_])@${escTitle})(?![A-Za-z0-9_\\u4e00-\\u9fff])([ \\t]?)`, 'gu'),
    )
  }

  return next
}

/**
 * Detects `@` mention or `/` slash triggers at `caret`.
 * Allows `@` at line start, after whitespace, after CJK characters, or after punctuation,
 * while ignoring email-like ASCII tokens such as `user@example.com`.
 */
export function detectComposerTrigger(value: string, caret: number): AgentComposerTrigger | null {
  const safeCaret = Math.max(0, Math.min(caret, value.length))
  const lineStart = value.lastIndexOf('\n', safeCaret - 1) + 1
  const before = value.slice(lineStart, safeCaret)

  const slashMatch = /(?:^|\s)[/／]([^\s/／]{0,32})$/.exec(before)
  if (slashMatch) {
    const query = slashMatch[1] ?? ''
    return { mode: 'slash', start: safeCaret - query.length - 1, end: safeCaret, query }
  }

  const atRel = Math.max(before.lastIndexOf('@'), before.lastIndexOf('＠'))
  if (atRel === -1) return null
  const atAbs = lineStart + atRel
  const prevChar = atAbs > 0 ? value[atAbs - 1] : ''
  if (prevChar !== '' && ASCII_WORD_CHAR_RE.test(prevChar)) return null
  const query = before.slice(atRel + 1)
  if (query.length > 48 || /[\s[\]()]/.test(query)) return null
  return { mode: 'mention', start: atAbs, end: safeCaret, query }
}

function subsequenceScore(target: string, query: string): number {
  let qi = 0
  let streak = 0
  let bonus = 0
  for (let i = 0; i < target.length && qi < query.length; i += 1) {
    if (target[i] === query[qi]) {
      streak += 1
      bonus += streak * 3 + (i === 0 || /[\s/_-]/.test(target[i - 1]) ? 8 : 0)
      qi += 1
    } else {
      streak = 0
    }
  }
  return qi === query.length ? 180 + bonus - Math.min(60, target.length - query.length) : 0
}

export function fuzzyScoreMention(item: ComposerMentionOption, rawQuery: string): number {
  const q = rawQuery.trim().toLowerCase()
  if (!q) return 1
  const title = item.title.toLowerCase()
  const sub = (item.subtitle ?? '').toLowerCase()
  const tag = (item.tagValue ?? '').toLowerCase()
  const id = item.id.toLowerCase()
  const kindStr = (item.entityType ?? item.kind).toLowerCase()
  if (title === q) return 1000
  if (title.startsWith(q)) return 760 - Math.min(40, title.length - q.length)
  const titleIdx = title.indexOf(q)
  if (titleIdx >= 0) {
    const atBoundary = titleIdx === 0 || /[\s/_-]/.test(title[titleIdx - 1])
    return (atBoundary ? 600 : 520) - Math.min(40, titleIdx)
  }
  if (tag.includes(q) || sub.includes(q) || id.includes(q) || kindStr.includes(q)) return 320
  const haystack = `${title} ${sub} ${tag} ${id} ${kindStr}`
  const tokens = q.split(/[\s_-]+/).filter(Boolean)
  if (tokens.length > 1 && tokens.every((tok) => haystack.includes(tok))) return 260
  return subsequenceScore(title, q)
}

export async function fetchExtraMentionOptions(
  signal?: AbortSignal,
) {
  const [collections, designs] = await Promise.allSettled([
    listCollections(undefined, signal), listPrototypes(undefined, signal),
  ])
  const collectionsRes = collections.status === 'fulfilled' ? collections.value : { items: [] }
  const prototypesRes = designs.status === 'fulfilled' ? designs.value : { items: [] }
  const folders: ComposerMentionOption[] = (collectionsRes.items ?? [])
    .filter((c) => Boolean(c?.id && typeof c.name === 'string' && c.name.trim()))
    .map((c) => ({
      kind: 'topic',
      entityType: 'folder',
      sourceType: 'folder',
      id: c.id,
      title: c.name.trim(),
      status: c.kind,
      color: c.color,
    }))
  const prototypes: ComposerMentionOption[] = (prototypesRes.items ?? [])
    .filter((p) =>
      Boolean(
        p?.id &&
          typeof p.title === 'string' &&
          p.title.trim() &&
          (p.slug || p.device_type || p.artifact_kind || Array.isArray(p.screens)),
      ),
    )
    .map((p) => ({
      kind: 'project',
      entityType: 'prototype',
      sourceType: 'prototype',
      mediaKind: 'interactive',
      id: p.id,
      title: p.title.trim(),
      subtitle: p.summary?.trim() || undefined,
    }))
  return {
    items: [...folders, ...prototypes],
    folderError: collections.status === 'rejected',
    prototypeError: designs.status === 'rejected',
  }
}

export type ComposerMentionTab =
  | 'all'
  | 'asset'
  | 'project'
  | 'task'
  | 'topic'
  | 'module'
  | 'folder'
  | 'prototype'
  | 'tag'

export interface TriggerPortalPos {
  left: number
  width: number
  top?: number
  bottom?: number
  maxHeight?: number
  resolvedPlacement: 'top' | 'bottom'
}

export function filterAndRankMentions(
  baseMentions: readonly AgentMentionItem[],
  extraMentions: readonly ComposerMentionOption[],
  activeTab: ComposerMentionTab,
  query: string,
): ComposerMentionOption[] {
  const seen = new Set<string>()
  const merged: ComposerMentionOption[] = []
  const combined: ComposerMentionOption[] = [...baseMentions, ...extraMentions]
  for (const item of combined) {
    const k = entityKey(item)
    if (seen.has(k)) continue
    seen.add(k)
    if (activeTab === 'folder' && item.entityType !== 'folder') continue
    if (activeTab === 'prototype' && item.entityType !== 'prototype') continue
    if (activeTab !== 'all' && activeTab !== 'folder' && activeTab !== 'prototype') {
      if (item.entityType || item.kind !== activeTab) continue
    }
    merged.push(item)
  }
  return merged
    .map((item, idx) => ({ item, idx, score: fuzzyScoreMention(item, query) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.idx - b.idx)
    .map((entry) => entry.item)
}

export function computeTriggerPortalPos(
  targetEl: HTMLElement,
  mode: 'mention' | 'slash',
  placement: 'top' | 'bottom',
): TriggerPortalPos | null {
  if (typeof targetEl.getBoundingClientRect !== 'function') return null
  const rect = targetEl.getBoundingClientRect()
  const viewport = window.visualViewport
  const vw = viewport?.width || window.innerWidth || 1280
  const vh = viewport?.height || window.innerHeight || 800
  const vx = viewport?.offsetLeft ?? 0
  const vy = viewport?.offsetTop ?? 0
  const hasBox = rect.width > 0 && rect.height > 0
  const width = Math.max(0, Math.min(vw - 16, mode === 'slash' ? 640 : 480, hasBox ? rect.width : 380))
  const left = Math.max(vx + 8, Math.min(rect.left, vx + vw - width - 8))
  if (!hasBox) return { left, width, bottom: 72, resolvedPlacement: placement }
  const island = targetEl.querySelector<HTMLElement>('[data-testid$="-entity-island"]')?.getBoundingClientRect()
  const top = island?.height ? Math.min(rect.top, island.top) : rect.top
  const edgeTop = Math.min(top, vy + vh)
  const edgeBottom = Math.max(rect.bottom, vy)
  const above = edgeTop - vy - 16
  const below = vy + vh - edgeBottom - 16
  const useTop = placement === 'top' ? above >= 300 || above >= below : below < 300 && above > below
  return useTop
    ? { left, width, bottom: window.innerHeight - edgeTop + 8, maxHeight: Math.max(0, above), resolvedPlacement: 'top' }
    : { left, width, top: edgeBottom + 8, maxHeight: Math.max(0, below), resolvedPlacement: 'bottom' }
}

export interface AtomicMentionDeletion {
  nextValue: string
  nextCaret: number
  nextEntities: AttachedEntity[]
}

/**
 * Computes atomic Backspace / Delete synchronization when the user deletes inside,
 * immediately after, immediately before, or across an inline `@Title` mention token.
 */
export function resolveAtomicMentionDeletion(
  value: string,
  entities: readonly AttachedEntity[],
  key: 'Backspace' | 'Delete',
  selectionStart: number,
  selectionEnd: number,
): AtomicMentionDeletion | null {
  if (!value || entities.length === 0) return null
  const ranges = findInlineMentionRanges(value, entities)
  if (ranges.length === 0) return null

  let delStart: number | null = null
  let delEnd: number | null = null
  let touched: AttachedEntity[] = []

  if (selectionStart !== selectionEnd) {
    const overlapped = ranges.filter((r) => r.start < selectionEnd && r.end > selectionStart)
    if (overlapped.length === 0) return null
    delStart = Math.min(selectionStart, overlapped[0].start)
    delEnd = Math.max(selectionEnd, overlapped[overlapped.length - 1].end)
    touched = overlapped.map((r) => r.entity)
  } else if (key === 'Backspace' && selectionStart > 0) {
    const hit = ranges.find(
      (r) =>
        (selectionStart > r.start && selectionStart <= r.end) ||
        (selectionStart === r.end + 1 && value[r.end] === ' '),
    )
    if (!hit) return null
    delStart = hit.start
    delEnd = selectionStart === hit.end + 1 ? hit.end + 1 : hit.end
    touched = [hit.entity]
  } else if (key === 'Delete' && selectionStart < value.length) {
    const hit = ranges.find((r) => selectionStart >= r.start && selectionStart < r.end)
    if (!hit) return null
    delStart = hit.start
    delEnd = value[hit.end] === ' ' ? hit.end + 1 : hit.end
    touched = [hit.entity]
  }

  if (delStart === null || delEnd === null) return null
  const nextValue = value.slice(0, delStart) + value.slice(delEnd)
  const dropKeys = new Set(
    touched.filter((ent) => !isEntityMentionedInline(nextValue, ent)).map((ent) => entityKey(ent)),
  )
  const nextEntities =
    dropKeys.size > 0
      ? entities.filter((ent) => !dropKeys.has(entityKey(ent)))
      : [...entities]
  return { nextValue, nextCaret: delStart, nextEntities }
}

export function cleanAgentMarkdown(text: string): string {
  // Separate declared UI and code before legacy HTML cleanup, including partially streamed tags.
  if (!text.includes('<')) return text
  return mapSources(text, (_source, raw) => raw, cleanLegacyExcerpt)
}

function cleanLegacyExcerpt(text: string) {
  return text
    .split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`)/g)
    .map((part, i) => {
      if (i % 2 || !/<\/?[a-z][\w-]*(?:\s[^>]*|\/?)>/i.test(part)) return part
      const template = document.createElement('template')
      template.innerHTML = part.replace(/<(?:br\s*\/?|\/(?:p|div|li|h[1-6]|tr))>/gi, '$&\n')
      template.content
        .querySelectorAll('script, style, iframe, template, head')
        .forEach((node) => node.remove())
      return template.content.textContent ?? ''
    })
    .join('')
}
