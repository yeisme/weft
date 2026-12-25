import {
  useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState,
  type KeyboardEvent as ReactKeyboardEvent, type RefObject,
} from 'react'
import { QueryClient, QueryClientContext, useQuery } from '@tanstack/react-query'
import { classifyLiveBlock } from '../../components/markdown/liveBlockLayout'
import {
  insertSourceBlockAfter, replaceSourceBlock, splitMarkdownIntoSourceBlocks, type SourceBlock,
} from '../../components/markdown/liveMarkdownBlocks'
import type { RichCaret } from '../../components/markdown/LiveRichBlock'
import { startsDisplayMath } from '../../components/markdown/mathSyntax'
import { isRichDraft, scanInlineFormats } from '../../components/markdown/richBlockModel'
import { localizeSmartFolderName, useI18n, type StudioLocale } from '../../i18n'
import {
  AGENT_MENTION_EXTRAS_KEY, computeTriggerPortalPos, detectComposerTrigger, entityKey,
  fetchExtraMentionOptions, filterAndRankMentions, findInlineMentionRanges, inlineLabel,
  isBareComposerTrigger, isEntityMentionedInline, labelForInsertion, mergeEntities,
  removeEntityToken, resolveAtomicMentionDeletion, splitEntityText,
  type AttachedEntity, type ComposerMentionOption, type ComposerMentionTab, type TriggerPortalPos,
} from './agentEntities'
import {
  buildAgentSlashItems, useAgentMentionCandidates, useAgentSlashSkills,
  type AgentComposerTrigger, type AgentSlashItem, type MarkdownBlockInsertKind,
} from './agentMentionData'
import { hasInlineHighlights } from './ComposerInlineMirror'
import { mentionTabs, useMentionLabels } from './ComposerMentionList'
import { useComposerHistory } from './useComposerHistory'
import { useVaultMentionSearch } from './useVaultMentionSearch'

export type ComposerBlockKind = ReturnType<typeof classifyLiveBlock>

export interface ComposerBlock extends SourceBlock {
  kind: ComposerBlockKind
  richEditable: boolean
}

const LINE_BLOCK_RE =
  /^[ \t]*(?:#{1,4}[ \t]+|```|>[ \t]?|[-*+][ \t]+|\d+\.[ \t]+|(?:---+|___+|\*\*\*+)[ \t]*$)/

function isTableSeparatorLine(line: string): boolean {
  const cells = line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim())
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c))
}

/**
 * Returns true whenever `text` contains block-level or inline Markdown formatting that should
 * promote the composer from a compact plain chat pill into live WYSIWYG block mode.
 * Plain text and inline `@Entity` tokens return false so single-line prompts stay featherweight.
 */
export function hasRichMarkdown(text: string): boolean {
  if (!text) return false
  const normalized = text.replace(/\r\n/g, '\n')
  const lines = normalized.split('\n')
  for (let i = 0; i < lines.length; i += 1) {
    if (LINE_BLOCK_RE.test(lines[i])) return true
    if (startsDisplayMath(lines, i)) return true
    if (lines[i].includes('|') && i + 1 < lines.length && isTableSeparatorLine(lines[i + 1])) return true
  }
  if (splitMarkdownIntoSourceBlocks(normalized).length > 1) return true
  return scanInlineFormats(normalized).length > 0
}

export function parseComposerBlocks(markdown: string): ComposerBlock[] {
  return splitMarkdownIntoSourceBlocks(markdown).map((blk) => ({
    ...blk,
    kind: classifyLiveBlock(blk.raw),
    richEditable: isRichDraft(blk.raw),
  }))
}

export function findBlockIndexAtOffset(
  markdown: string,
  blocks: readonly ComposerBlock[],
  offset: number,
): number {
  if (blocks.length === 0) return -1
  const lines = markdown.replace(/\r\n/g, '\n').split('\n')
  const lineStarts: number[] = []
  let pos = 0
  for (const line of lines) {
    lineStarts.push(pos)
    pos += line.length + 1
  }
  for (let i = 0; i < blocks.length; i += 1) {
    const blk = blocks[i]
    const start = lineStarts[blk.startLine] ?? 0
    const endLineStart = lineStarts[blk.endLine] ?? start
    const end = endLineStart + (lines[blk.endLine]?.length ?? 0)
    if (offset <= end) return i
  }
  return blocks.length - 1
}

function formatPreviewRef(entity: AttachedEntity): string {
  const safeTitle = entity.title.replace(/[\r\n[\]]+/g, ' ').trim() || entity.id
  if (entity.kind === 'tag') {
    const id = (entity.tagValue || entity.id).trim().replace(/^#/, '').trim()
    const encoded = encodeURIComponent(id).replaceAll('(', '%28').replaceAll(')', '%29')
    return `@[${safeTitle}](weft://tag/${encoded})`
  }
  if (entity.entityType === 'folder') return `@[${safeTitle}](weft://topic/${entity.id})`
  if (entity.entityType === 'prototype') return `@[${safeTitle}](weft://prototype/${entity.id})`
  return `@[${safeTitle}](weft://${entity.kind}/${entity.id})`
}

/**
 * Turns inline `@Title` tokens into canonical `weft://` refs strictly for read-only `<WeftMarkdown>`
 * block previews so rendered blocks display atomic entity chips without mutating the user's draft.
 */
export function decorateMentionsForPreview(
  markdown: string,
  entities: readonly AttachedEntity[],
): string {
  if (!markdown || entities.length === 0) return markdown
  return markdown
    .split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`)/g)
    .map((part, idx) => {
      if (idx % 2 === 1) return part
      const ranges = findInlineMentionRanges(part, entities)
      if (ranges.length === 0) return part
      let out = ''
      let cursor = 0
      for (const r of ranges) {
        out += part.slice(cursor, r.start) + formatPreviewRef(r.entity)
        cursor = r.end
      }
      return out + part.slice(cursor)
    })
    .join('')
}

export function getMarkdownBlockTemplate(
  kind: MarkdownBlockInsertKind,
  locale: StudioLocale,
): { snippet: string; caretOffset: number } {
  const isZh = locale === 'zh-CN'
  switch (kind) {
    case 'code':
      return { snippet: '```ts\n\n```', caretOffset: 6 }
    case 'checklist':
      return { snippet: '- [ ] ', caretOffset: 6 }
    case 'table':
      return isZh
        ? { snippet: '| 列 1 | 列 2 |\n| --- | --- |\n|  |  |', caretOffset: 2 }
        : { snippet: '| Col 1 | Col 2 |\n| --- | --- |\n|  |  |', caretOffset: 2 }
    case 'math':
      return { snippet: '$$\n\n$$', caretOffset: 3 }
    case 'quote':
      return { snippet: '> ', caretOffset: 2 }
    case 'divider':
      return { snippet: '---', caretOffset: 3 }
  }
}

export function insertMarkdownBlockAt(
  value: string,
  start: number,
  end: number,
  kind: MarkdownBlockInsertKind,
  locale: StudioLocale,
): { nextValue: string; nextCaret: number } {
  const { snippet, caretOffset } = getMarkdownBlockTemplate(kind, locale)
  const before = value.slice(0, start)
  const after = value.slice(end)
  const trimmedBefore = before.replace(/[ \t]+$/, '')
  const needLeadSep =
    trimmedBefore.length > 0
      ? trimmedBefore.endsWith('\n\n') ? '' : trimmedBefore.endsWith('\n') ? '\n' : '\n\n'
      : ''
  const trimmedAfter = after.replace(/^[ \t]+/, '')
  const needTrailSep =
    trimmedAfter.length > 0
      ? trimmedAfter.startsWith('\n\n') ? '' : trimmedAfter.startsWith('\n') ? '\n' : '\n\n'
      : kind === 'divider' ? '\n\n' : ''
  const head = trimmedBefore + needLeadSep
  const nextValue = head + snippet + needTrailSep + trimmedAfter
  const nextCaret =
    kind === 'divider' && trimmedAfter.length === 0
      ? head.length + snippet.length + needTrailSep.length
      : head.length + caretOffset
  return { nextValue, nextCaret }
}

/** Toggles inline bold (`**`) or italic (`*`) around the selection (or inserts balanced markers). */
export function toggleInlineFormat(
  value: string,
  start: number,
  end: number,
  marker: '**' | '*',
): { nextValue: string; selectionStart: number; selectionEnd: number } {
  const safeStart = Math.max(0, Math.min(start, value.length))
  const safeEnd = Math.max(safeStart, Math.min(end, value.length))
  const mLen = marker.length
  if (safeStart === safeEnd) {
    return {
      nextValue: value.slice(0, safeStart) + marker + marker + value.slice(safeEnd),
      selectionStart: safeStart + mLen,
      selectionEnd: safeStart + mLen,
    }
  }
  const selected = value.slice(safeStart, safeEnd)
  const surrounded =
    safeStart >= mLen &&
    value.slice(safeStart - mLen, safeStart) === marker &&
    value.slice(safeEnd, safeEnd + mLen) === marker
  if (surrounded) {
    return {
      nextValue: value.slice(0, safeStart - mLen) + selected + value.slice(safeEnd + mLen),
      selectionStart: safeStart - mLen,
      selectionEnd: safeEnd - mLen,
    }
  }
  if (selected.length >= mLen * 2 && selected.startsWith(marker) && selected.endsWith(marker)) {
    const inner = selected.slice(mLen, selected.length - mLen)
    return {
      nextValue: value.slice(0, safeStart) + inner + value.slice(safeEnd),
      selectionStart: safeStart,
      selectionEnd: safeStart + inner.length,
    }
  }
  return {
    nextValue: value.slice(0, safeStart) + marker + selected + marker + value.slice(safeEnd),
    selectionStart: safeStart + mLen,
    selectionEnd: safeEnd + mLen,
  }
}

export type ChatEnterDecision =
  | { type: 'submit' }
  | { type: 'edit'; nextValue: string; nextCaret: number }

function isInsideFencedCode(lines: readonly string[], lineIdx: number): boolean {
  let open = false
  for (let i = 0; i < lineIdx; i += 1) if (/^[ \t]*```/.test(lines[i])) open = !open
  if (/^[ \t]*```/.test(lines[lineIdx])) return !open
  return open
}

function isInsideDisplayMath(lines: readonly string[], lineIdx: number): boolean {
  let open = false
  for (let i = 0; i < lineIdx; i += 1) if (lines[i].trim() === '$$') open = !open
  if (lines[lineIdx].trim() === '$$') return !open
  return open
}

export function resolveChatEnter(value: string, start: number, end: number): ChatEnterDecision {
  const safeStart = Math.max(0, Math.min(start, value.length))
  const safeEnd = Math.max(safeStart, Math.min(end, value.length))
  const normalized = value.replace(/\r\n/g, '\n')
  const before = normalized.slice(0, safeStart)
  const after = normalized.slice(safeEnd)
  const lines = normalized.split('\n')
  const lineIdx = before.split('\n').length - 1
  const lineStart = before.lastIndexOf('\n') + 1
  const lineEndRel = normalized.indexOf('\n', safeStart)
  const lineEnd = lineEndRel === -1 ? normalized.length : lineEndRel
  const currentLine = normalized.slice(lineStart, lineEnd)

  if (isInsideFencedCode(lines, lineIdx)) {
    const insert = `\n${/^[ \t]*/.exec(currentLine)?.[0] ?? ''}`
    return { type: 'edit', nextValue: before + insert + after, nextCaret: safeStart + insert.length }
  }
  if (isInsideDisplayMath(lines, lineIdx)) {
    return { type: 'edit', nextValue: `${before}\n${after}`, nextCaret: safeStart + 1 }
  }
  if (
    currentLine.trimStart().startsWith('|') &&
    ((lineIdx > 0 && lines[lineIdx - 1].trimStart().startsWith('|')) ||
      (lineIdx + 1 < lines.length && isTableSeparatorLine(lines[lineIdx + 1])))
  ) {
    const cells = currentLine.trim().replace(/^\|/, '').replace(/\|$/, '').split('|')
    if (cells.every((c) => c.trim() === '')) {
      return { type: 'edit', nextValue: normalized.slice(0, lineStart) + after.replace(/^\n?/, ''), nextCaret: lineStart }
    }
    return { type: 'edit', nextValue: `${before}\n| ${after}`, nextCaret: safeStart + 3 }
  }

  const taskMatch = /^([ \t]*)([-*+])[ \t]+\[[ xX]\][ \t]+(.*)$/.exec(currentLine)
  if (taskMatch) {
    const [, indent, bullet, body] = taskMatch
    if (body.trim() === '') return { type: 'edit', nextValue: normalized.slice(0, lineStart) + normalized.slice(lineEnd), nextCaret: lineStart }
    const insert = `\n${indent}${bullet} [ ] `
    return { type: 'edit', nextValue: before + insert + after, nextCaret: safeStart + insert.length }
  }
  const ulMatch = /^([ \t]*)([-*+])[ \t]+(.*)$/.exec(currentLine)
  if (ulMatch) {
    const [, indent, bullet, body] = ulMatch
    if (body.trim() === '') return { type: 'edit', nextValue: normalized.slice(0, lineStart) + normalized.slice(lineEnd), nextCaret: lineStart }
    const insert = `\n${indent}${bullet} `
    return { type: 'edit', nextValue: before + insert + after, nextCaret: safeStart + insert.length }
  }
  const olMatch = /^([ \t]*)(\d+)\.[ \t]+(.*)$/.exec(currentLine)
  if (olMatch) {
    const [, indent, num, body] = olMatch
    if (body.trim() === '') return { type: 'edit', nextValue: normalized.slice(0, lineStart) + normalized.slice(lineEnd), nextCaret: lineStart }
    const insert = `\n${indent}${Number(num) + 1}. `
    return { type: 'edit', nextValue: before + insert + after, nextCaret: safeStart + insert.length }
  }
  return { type: 'submit' }
}

export interface GroupedSlashResults {
  agentItems: AgentSlashItem[]
  markdownItems: AgentSlashItem[]
  flatItems: AgentSlashItem[]
}

export function groupSlashItems(
  allItems: readonly AgentSlashItem[],
  query: string,
  recentIds: readonly string[],
  skillsOnly = false,
): GroupedSlashResults {
  const q = query.trim().toLowerCase()
  const matches = allItems.filter(
    (item) =>
      (!skillsOnly || Boolean(item.skillSlug)) &&
      [item.id, item.command, item.label, item.description].some((s) => s.toLowerCase().includes(q)),
  )
  const agentItems = matches.filter((item) => item.category !== 'markdown')
  const markdownItems = skillsOnly ? [] : matches.filter((item) => item.category === 'markdown')
  if (!q && recentIds.length > 0) {
    const rank = (item: AgentSlashItem) => (recentIds.includes(item.id) ? recentIds.indexOf(item.id) : recentIds.length)
    agentItems.sort((a, b) => rank(a) - rank(b))
  }
  return { agentItems, markdownItems, flatItems: [...agentItems, ...markdownItems] }
}

const FALLBACK_QC = new QueryClient()
const recentCommands = new WeakMap<QueryClient, string[]>()

export function extractInlineEntityRefs(value: string) {
  const parts = splitEntityText(value)
  const refs = parts.filter((p): p is AttachedEntity => typeof p !== 'string')
  return { refs, text: parts.filter((p) => typeof p === 'string').join('') }
}

export interface ComposerPopoverConfig {
  targetRef: RefObject<HTMLElement | null>
  reopenSourceRef?: RefObject<HTMLElement | null>
  anchorRef?: RefObject<HTMLElement | null>
  slot?: HTMLElement | null
  value: string
  entities: AttachedEntity[]
  caretPos?: number
  onCaret: (next: number) => void
  onChange: (nextValue: string, nextCaret?: number) => void
  composing: boolean
  disabled?: boolean
  skillsOnly?: boolean
  reopenKey?: number
  onSelectMention: (items: AttachedEntity[]) => void
  onSelectSlash: (item: AgentSlashItem, remainingText?: string, range?: { start: number; end: number }) => void
  onOpenChange: (open: boolean) => void
}

export function useComposerTriggerGate({
  targetRef, reopenSourceRef, value, entities, caretPos, onCaret, disabled, reopenKey, onOpenChange,
}: ComposerPopoverConfig) {
  // Words that were there before anybody typed, like a kept draft, open nothing by themselves.
  const [dismissed, setDismissed] = useState<{ value: string; reopenKey?: number } | null>(value ? { value, reopenKey } : null)
  if (dismissed && dismissed.value !== value) setDismissed(null)
  const trigger = useMemo(() => {
    if (disabled || (dismissed?.value === value && dismissed.reopenKey === reopenKey)) return null
    const caret = caretPos ?? value.length
    if (caret < 0) return null
    const match = detectComposerTrigger(value, caret)
    if (match && findInlineMentionRanges(value, entities).some((r) => match.start >= r.start && match.start < r.end)) return null
    return match
  }, [caretPos, disabled, dismissed, entities, reopenKey, value])

  useLayoutEffect(() => { onOpenChange(Boolean(trigger)) }, [trigger, onOpenChange])

  useEffect(() => {
    const els = [targetRef.current, reopenSourceRef?.current].filter((n, i, a): n is HTMLElement => Boolean(n) && a.indexOf(n) === i)
    if (!els.length || disabled) return
    const reopen = (event: Event) => {
      setDismissed(null)
      const detail = (event as CustomEvent<{ pos?: number }>).detail
      const host = targetRef.current as HTMLTextAreaElement | null
      onCaret(detail?.pos ?? (host && host.selectionStart === host.selectionEnd ? host.selectionStart ?? value.length : -1))
    }
    for (const el of els) { el.addEventListener('focus', reopen); el.addEventListener('weft:reopen-trigger', reopen) }
    return () => {
      for (const el of els) { el.removeEventListener('focus', reopen); el.removeEventListener('weft:reopen-trigger', reopen) }
    }
  }, [disabled, onCaret, reopenSourceRef, targetRef, value.length])

  const dismiss = useCallback(() => setDismissed({ value, reopenKey }), [reopenKey, value])
  return { trigger, dismiss }
}

export function useComposerPopoverPanel(
  props: ComposerPopoverConfig & {
    trigger: AgentComposerTrigger
    dismiss: () => void
    popoverRef: RefObject<HTMLDivElement | null>
  },
) {
  const { targetRef, anchorRef, popoverRef, value, trigger, entities, composing, skillsOnly, onChange, onSelectMention, onSelectSlash, dismiss } = props
  const { locale, t } = useI18n()
  const labels = useMentionLabels()
  const listId = useId()
  const [position, setPosition] = useState<TriggerPortalPos | null>(null)
  const [tab, setTab] = useState<ComposerMentionTab>('all')
  const [batch, setBatch] = useState<ComposerMentionOption[] | null>(null)
  const { mode, query } = trigger
  const [selection, setSelection] = useState({ query, index: 0 })
  const select = (index: number) => setSelection({ query, index })
  if (selection.query !== query) select(0)
  const changeTab = (next: ComposerMentionTab) => { setTab(next); select(0) }
  const mention = mode === 'mention'
  const ctxQc = useContext(QueryClientContext)
  const base = useAgentMentionCandidates(mention)
  const search = useVaultMentionSearch(mention && !composing && (tab === 'all' || tab === 'asset') ? query : '', base.items, FALLBACK_QC)
  const extras = useQuery({
    queryKey: AGENT_MENTION_EXTRAS_KEY,
    queryFn: ({ signal }) => fetchExtraMentionOptions(signal),
    enabled: mention && Boolean(ctxQc), staleTime: 20_000, retry: false,
  }, ctxQc ?? FALLBACK_QC)
  const skills = useAgentSlashSkills(!mention)
  const extraItems = useMemo(() => (extras.data?.items ?? []).map((item) =>
    item.entityType === 'folder' && item.status === 'smart'
      ? { ...item, title: localizeSmartFolderName({ id: item.id, name: item.title }, t) }
      : item), [extras.data, t])
  const extraError = Boolean(((tab === 'all' || tab === 'folder') && extras.data?.folderError) ||
    ((tab === 'all' || tab === 'prototype') && extras.data?.prototypeError))
  const options = useMemo(() => {
    if (!mention) return []
    const matches = filterAndRankMentions(base.items, extraItems, tab, query)
    if (!search.items?.length) return matches
    const seen = new Set(matches.map(entityKey))
    return [...matches, ...search.items.filter((item) => !seen.has(entityKey(item)))]
  }, [base.items, extraItems, mention, query, search.items, tab])
  const [recent] = useState(() => recentCommands.get(ctxQc ?? FALLBACK_QC) ?? [])
  const groupedSlash = useMemo(
    () => (mention ? { agentItems: [], markdownItems: [], flatItems: [] } : groupSlashItems(buildAgentSlashItems(skills.items, t), query, recent, skillsOnly)),
    [mention, query, recent, skills.items, skillsOnly, t],
  )
  const commands = groupedSlash.flatItems
  const count = mention ? options.length : commands.length
  const index = selection.query === query && count ? Math.min(selection.index, count - 1) : 0

  const insertMentions = (items: ComposerMentionOption[]) => {
    if (!items.length) return
    const refs: AttachedEntity[] = []
    for (const item of items) refs.push(labelForInsertion(item, [...entities, ...refs], labels[item.entityType ?? item.kind]))
    const after = value.slice(trigger.end)
    const tokens = refs.map((item) => `@${inlineLabel(item)}`).join(' ')
    const next = value.slice(0, trigger.start) + tokens + (after.startsWith(' ') ? '' : ' ') + after
    onChange(next, trigger.start + tokens.length + 1)
    onSelectMention(refs)
  }
  const chooseMention = (item: ComposerMentionOption) => {
    if (!batch) return insertMentions([item])
    const remaining = batch.filter((ref) => entityKey(ref) !== entityKey(item))
    setBatch(remaining.length === batch.length ? [...batch, item] : remaining)
  }
  const applySlash = (item: AgentSlashItem) => {
    if (item.category !== 'markdown') recentCommands.set(ctxQc ?? FALLBACK_QC, [item.id, ...recent.filter((id) => id !== item.id)].slice(0, 3))
    if (item.markdownBlock) { onSelectSlash(item, value, { start: trigger.start, end: trigger.end }); return }
    const stripped = (value.slice(0, trigger.start) + value.slice(trigger.end)).trimStart()
    onChange(stripped, stripped.length)
    onSelectSlash(item, stripped, { start: trigger.start, end: trigger.end })
    requestAnimationFrame(() => targetRef.current?.focus())
  }

  useLayoutEffect(() => {
    const el = targetRef.current
    if (!el) return
    el.setAttribute('aria-controls', listId)
    el.setAttribute('aria-autocomplete', 'list')
    if (count && position) {
      const activeId = `${listId}-${index}`
      el.setAttribute('aria-activedescendant', activeId)
      document.getElementById(activeId)?.scrollIntoView?.({ block: 'nearest' })
    }
    return () => { el.removeAttribute('aria-controls'); el.removeAttribute('aria-autocomplete'); el.removeAttribute('aria-activedescendant') }
  }, [count, index, listId, position, query, tab, targetRef])

  useLayoutEffect(() => {
    const el = targetRef.current
    if (!el) return
    const keyDown = (e: KeyboardEvent) => {
      if (composing || e.isComposing || e.keyCode === 229 || e.shiftKey || e.altKey) return
      const mod = e.metaKey || e.ctrlKey
      if (mod && (e.key !== 'Enter' || !mention)) return
      if (e.key === 'Escape') dismiss()
      else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && count) select((index + (e.key === 'ArrowDown' ? 1 : -1) + count) % count)
      else if (mention && !query && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        const next = mentionTabs.indexOf(tab) + (e.key === 'ArrowRight' ? 1 : -1)
        changeTab(mentionTabs[(next + mentionTabs.length) % mentionTabs.length])
      } else if (mod && batch) insertMentions(batch)
      else if (mod && options[index]) setBatch([options[index]])
      else if ((e.key === 'Enter' || e.key === 'Tab') && count) {
        if (mention) chooseMention(options[index])
        else applySlash(commands[index])
      } else if (e.key !== 'Enter') return
      e.preventDefault(); e.stopPropagation()
    }
    const outside = (event: Event) => {
      const target = event.target
      if (!(target instanceof Element) || target === el || popoverRef.current?.contains(target) || target.closest('[data-agent-trigger-btn="true"]')) return
      dismiss()
    }
    el.addEventListener('keydown', keyDown, true)
    document.addEventListener('pointerdown', outside)
    document.addEventListener('mousedown', outside)
    document.addEventListener('focusin', outside)
    return () => {
      el.removeEventListener('keydown', keyDown, true)
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('mousedown', outside)
      document.removeEventListener('focusin', outside)
    }
  })

  useLayoutEffect(() => {
    const anchor = anchorRef?.current ?? targetRef.current
    if (!anchor) return
    const sync = () => setPosition(computeTriggerPortalPos(anchor, mode, 'top'))
    const scroll = (event: Event) => { if (event.target instanceof Node && popoverRef.current?.contains(event.target)) return; sync() }
    sync()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(sync) : undefined
    ro?.observe(anchor)
    window.addEventListener('resize', sync); window.addEventListener('scroll', scroll, true)
    window.visualViewport?.addEventListener('resize', sync); window.visualViewport?.addEventListener('scroll', sync)
    return () => {
      ro?.disconnect(); window.removeEventListener('resize', sync); window.removeEventListener('scroll', scroll, true)
      window.visualViewport?.removeEventListener('resize', sync); window.visualViewport?.removeEventListener('scroll', sync)
    }
  }, [anchorRef, mode, popoverRef, targetRef])

  return {
    locale, t, listId, position, tab, changeTab, batch, setBatch,
    mention, query, base, search, extras, extraError, skills, options, recent,
    groupedSlash, commands, index, select, insertMentions, chooseMention, applySlash,
  }
}

export interface ComposerControllerInput {
  value: string
  onChange: (value: string) => void
  entities: AttachedEntity[]
  onEntities: (entities: AttachedEntity[]) => void
  textareaRef: RefObject<HTMLTextAreaElement | null>
  richSurfaceRef: RefObject<HTMLElement | null>
  blockTextareaRef: RefObject<HTMLTextAreaElement | null>
  onSubmit: () => void
  onOpenChange?: (open: boolean) => void
  onMultilineChange?: (multiline: boolean) => void
  onSelectSlash: (item: AgentSlashItem, remainingText?: string) => void
  onRemoveContext?: () => void
  onKeyDown?: (e: ReactKeyboardEvent<HTMLTextAreaElement>) => void
  variant: 'drawer' | 'floating'
}

export function useAgentComposerController({
  value, onChange, entities, onEntities, textareaRef, richSurfaceRef, blockTextareaRef, onSubmit,
  onOpenChange, onMultilineChange, onSelectSlash, onRemoveContext, onKeyDown, variant,
}: ComposerControllerInput) {
  const { locale } = useI18n()
  const [popoverOpen, setPopoverOpen] = useState(false)
  const [composing, setComposing] = useState(false)
  const [surfaceMode, setSurfaceMode] = useState<'rich' | 'source'>('rich')
  const [isFocused, setIsFocused] = useState(false)
  const [scrollTop, setScrollTop] = useState(0)
  const [caretPos, setCaretPos] = useState<number | undefined>(undefined)
  const [activeBlockIdx, setActiveBlockIdx] = useState<number | null>(null)
  const [activeCaret, setActiveCaret] = useState<RichCaret>('end')
  const [newBlockAfter, setNewBlockAfter] = useState<number | null>(null)
  const [newBlockDraft, setNewBlockDraft] = useState('')
  const lastMultilineRef = useRef<boolean | null>(null)
  const onMultilineChangeRef = useRef(onMultilineChange)
  const normalized = useMemo(() => extractInlineEntityRefs(value), [value])
  const blocks = useMemo(() => parseComposerBlocks(normalized.text), [normalized.text])
  const isRichContent = useMemo(() => hasRichMarkdown(normalized.text), [normalized.text])
  const richActive = surfaceMode === 'rich' && !composing && isRichContent && blocks.length > 0
  const inlineActive = useMemo(() => hasInlineHighlights(normalized.text, entities), [normalized.text, entities])
  const maxHeightPx = variant === 'floating' ? 180 : 240

  const updateOpen = useCallback((next: boolean) => { setPopoverOpen(next); onOpenChange?.(next) }, [onOpenChange])
  const history = useComposerHistory(normalized.text, entities, (snap) => {
    onChange(snap.value); onEntities(snap.entities); setCaretPos(undefined); setNewBlockAfter(null)
  }, composing)

  useEffect(() => { onMultilineChangeRef.current = onMultilineChange }, [onMultilineChange])
  useEffect(() => {
    if (!normalized.refs.length) return
    onEntities(mergeEntities(entities, normalized.refs)); onChange(normalized.text)
  }, [entities, normalized, onChange, onEntities])

  const resizeTextarea = useCallback((element: HTMLTextAreaElement) => {
    const scroll = element.scrollTop
    element.style.height = '24px'
    const sh = element.scrollHeight
    element.style.height = `${Math.min(maxHeightPx, Math.max(24, sh))}px`
    if (scroll) element.scrollTop = scroll
    const isMulti = sh > 36 || element.value.includes('\n') || isRichContent
    if (isMulti !== lastMultilineRef.current) { lastMultilineRef.current = isMulti; onMultilineChangeRef.current?.(isMulti) }
  }, [isRichContent, maxHeightPx])

  useEffect(() => {
    const el = textareaRef.current
    if (el && !richActive) resizeTextarea(el)
    else {
      const isMulti = isRichContent || normalized.text.includes('\n')
      if (isMulti !== lastMultilineRef.current) { lastMultilineRef.current = isMulti; onMultilineChangeRef.current?.(isMulti) }
    }
  }, [isRichContent, normalized.text, resizeTextarea, richActive, textareaRef])

  useEffect(() => {
    const el = textareaRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => { if (!richActive) resizeTextarea(el) })
    ro.observe(el)
    return () => ro.disconnect()
  }, [resizeTextarea, richActive, textareaRef])

  const effectiveNewBlockAfter = normalized.text ? newBlockAfter : null
  const effectiveActiveBlockIdx = normalized.text ? activeBlockIdx : null
  const editingIdx = richActive
    ? effectiveNewBlockAfter !== null ? null
      : effectiveActiveBlockIdx !== null && effectiveActiveBlockIdx < blocks.length ? effectiveActiveBlockIdx
        : isFocused ? blocks.length - 1 : null
    : null
  const activeBlock: ComposerBlock | null = editingIdx !== null ? blocks[editingIdx] ?? null : null
  const activePopoverTargetKind: 'rich' | 'block' | 'textarea' = richActive
    ? effectiveNewBlockAfter !== null || activeBlock?.richEditable ? 'rich'
      : activeBlock ? 'block' : 'textarea'
    : 'textarea'
  const activeSurfaceText = richActive ? (effectiveNewBlockAfter !== null ? newBlockDraft : activeBlock?.raw ?? '') : normalized.text

  const commitText = (next: string, nextCaret?: number, inputType?: string) => {
    const { text, refs } = extractInlineEntityRefs(next)
    const current = inputType && !composing
      ? entities.filter((e) => !isEntityMentionedInline(normalized.text, e) || isEntityMentionedInline(text, e))
      : entities
    if (refs.length || current.length !== entities.length) onEntities(mergeEntities(current, refs))
    if (refs.length && nextCaret !== undefined) {
      const pos = extractInlineEntityRefs(next.slice(0, nextCaret)).text.length
      setCaretPos(pos); requestAnimationFrame(() => textareaRef.current?.setSelectionRange(pos, pos))
    } else setCaretPos(nextCaret)
    // Typed text is already in the focused field with its caret. Setting the caret again a frame later would
    // undo an arrow key pressed in between, so only text that Weft puts there needs it.
    const field = textareaRef.current
    const typed = field !== null && field === document.activeElement && field.value === text
    onChange(text)
    if (nextCaret !== undefined && !typed && !hasRichMarkdown(text)) {
      requestAnimationFrame(() => {
        const el = textareaRef.current
        if (el && el.value === text) { el.focus(); el.setSelectionRange(nextCaret, nextCaret) }
      })
    }
  }

  const updateActiveBlock = (nextRaw: string, nextCaret?: number) => {
    if (effectiveNewBlockAfter !== null) {
      if (!nextRaw) { setNewBlockDraft(''); return }
      const nextDoc = insertSourceBlockAfter(normalized.text, effectiveNewBlockAfter, nextRaw)
      setNewBlockAfter(null); setNewBlockDraft(''); setActiveBlockIdx(effectiveNewBlockAfter + 1)
      if (nextCaret !== undefined) setActiveCaret({ start: nextCaret, end: nextCaret })
      commitText(nextDoc, nextCaret); return
    }
    if (!activeBlock) { commitText(nextRaw, nextCaret); return }
    const nextDoc = replaceSourceBlock(normalized.text, activeBlock, nextRaw)
    if (nextCaret !== undefined) setActiveCaret({ start: nextCaret, end: nextCaret })
    commitText(nextDoc, nextCaret)
  }

  const handleSlashSelect = (item: AgentSlashItem, remainingText?: string, range?: { start: number; end: number }) => {
    if (!item.markdownBlock) { onSelectSlash(item, remainingText); return }
    const inserted = insertMarkdownBlockAt(activeSurfaceText, range?.start ?? activeSurfaceText.length, range?.end ?? activeSurfaceText.length, item.markdownBlock, locale)
    setSurfaceMode('rich'); setIsFocused(true)
    if (richActive) { updateActiveBlock(inserted.nextValue, inserted.nextCaret); return }
    const nextBlocks = parseComposerBlocks(inserted.nextValue)
    const targetIdx = findBlockIndexAtOffset(inserted.nextValue, nextBlocks, inserted.nextCaret)
    setActiveBlockIdx(targetIdx >= 0 ? targetIdx : null)
    setActiveCaret({ start: inserted.nextCaret, end: inserted.nextCaret })
    commitText(inserted.nextValue, inserted.nextCaret)
  }

  const toggleSurfaceMode = () => {
    const nextMode = surfaceMode === 'rich' ? 'source' : 'rich'
    setSurfaceMode(nextMode); setNewBlockAfter(null)
    requestAnimationFrame(() => (nextMode === 'source' ? textareaRef.current?.focus() : richSurfaceRef.current?.focus()))
  }

  const handleRichKeyDown = (e: ReactKeyboardEvent<HTMLElement>) => {
    if (e.defaultPrevented || composing || e.nativeEvent.isComposing || e.keyCode === 229) return
    const mod = e.metaKey || e.ctrlKey
    if (mod && e.key === 'Enter' && !popoverOpen) { e.preventDefault(); if (!isBareComposerTrigger(normalized.text)) onSubmit(); return }
    if (mod && !e.altKey && e.key.toLowerCase() === 'e') { e.preventDefault(); toggleSurfaceMode(); return }
    if (mod && !e.altKey && (e.key.toLowerCase() === 'b' || e.key.toLowerCase() === 'i')) {
      e.preventDefault()
      const el = (activePopoverTargetKind === 'rich' ? richSurfaceRef.current : activePopoverTargetKind === 'block' ? blockTextareaRef.current : textareaRef.current) as HTMLTextAreaElement | null
      const res = toggleInlineFormat(activeSurfaceText, el?.selectionStart ?? activeSurfaceText.length, el?.selectionEnd ?? activeSurfaceText.length, e.key.toLowerCase() === 'b' ? '**' : '*')
      updateActiveBlock(res.nextValue, res.selectionEnd); return
    }
    if (mod && !e.altKey && e.key.toLowerCase() === 'z' && (e.shiftKey ? history.redo() : history.undo())) { e.preventDefault(); return }
    if (e.key === 'Escape' && !popoverOpen) {
      e.preventDefault(); setActiveBlockIdx(null); setNewBlockAfter(null); setIsFocused(false)
      onKeyDown?.(e as unknown as ReactKeyboardEvent<HTMLTextAreaElement>)
    }
  }

  const handleTextareaKeyDown = (e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (e.defaultPrevented || composing || e.nativeEvent.isComposing || e.keyCode === 229) return
    const mod = e.metaKey || e.ctrlKey
    if (mod && e.key === 'Enter' && !popoverOpen) { e.preventDefault(); if (!isBareComposerTrigger(e.currentTarget.value)) onSubmit(); return }
    if (mod && !e.altKey && e.key.toLowerCase() === 'e') { e.preventDefault(); toggleSurfaceMode(); return }
    if (mod && !e.altKey && (e.key.toLowerCase() === 'b' || e.key.toLowerCase() === 'i')) {
      e.preventDefault()
      const res = toggleInlineFormat(normalized.text, e.currentTarget.selectionStart, e.currentTarget.selectionEnd, e.key.toLowerCase() === 'b' ? '**' : '*')
      onChange(res.nextValue)
      requestAnimationFrame(() => { textareaRef.current?.focus(); textareaRef.current?.setSelectionRange(res.selectionStart, res.selectionEnd) })
      return
    }
    if (mod && !e.altKey && e.key.toLowerCase() === 'z' && (e.shiftKey ? history.redo() : history.undo())) { e.preventDefault(); return }
    const { selectionStart, selectionEnd } = e.currentTarget
    if (e.key === 'Backspace' || e.key === 'Delete') {
      const atomic = resolveAtomicMentionDeletion(normalized.text, entities, e.key, selectionStart, selectionEnd)
      if (atomic) {
        e.preventDefault(); onChange(atomic.nextValue); setCaretPos(atomic.nextCaret)
        if (atomic.nextEntities.length !== entities.length) onEntities(atomic.nextEntities)
        requestAnimationFrame(() => textareaRef.current?.setSelectionRange(atomic.nextCaret, atomic.nextCaret))
        return
      }
    }
    if (e.key === 'Backspace' && selectionStart === 0 && selectionEnd === 0 && (entities.length || (!normalized.text && onRemoveContext))) {
      e.preventDefault()
      if (entities.length) {
        const removed = entities[entities.length - 1]
        if (isEntityMentionedInline(normalized.text, removed)) return
        onChange(removeEntityToken(normalized.text, removed)); onEntities(entities.slice(0, -1))
      } else onRemoveContext?.()
      return
    }
    if (!popoverOpen && e.key === 'Enter' && !e.shiftKey && !mod && !e.altKey) {
      e.preventDefault()
      const decision = resolveChatEnter(e.currentTarget.value, selectionStart, selectionEnd)
      if (decision.type === 'edit') commitText(decision.nextValue, decision.nextCaret)
      else if (!isBareComposerTrigger(e.currentTarget.value)) onSubmit()
      return
    }
    if (!popoverOpen) onKeyDown?.(e)
  }

  const navigateBlock = (dir: 'up' | 'down'): boolean => {
    if (effectiveNewBlockAfter !== null) {
      if (dir === 'up') { setNewBlockAfter(null); setActiveBlockIdx(effectiveNewBlockAfter); setActiveCaret('end'); return true }
      return false
    }
    if (editingIdx === null) return false
    const nextIdx = editingIdx + (dir === 'up' ? -1 : 1)
    if (nextIdx < 0) return false
    if (nextIdx >= blocks.length) {
      if (dir === 'down' && !blocks[editingIdx].richEditable) { setNewBlockAfter(editingIdx); setNewBlockDraft(''); setActiveBlockIdx(null); return true }
      return false
    }
    setActiveBlockIdx(nextIdx); setActiveCaret(dir === 'up' ? 'end' : 'start'); return true
  }

  return {
    locale, popoverOpen, updateOpen, composing, setComposing, surfaceMode, isFocused, setIsFocused,
    scrollTop, setScrollTop, caretPos, setCaretPos, setActiveBlockIdx, activeCaret, setActiveCaret,
    newBlockAfter: effectiveNewBlockAfter, setNewBlockAfter, newBlockDraft, setNewBlockDraft,
    normalized, blocks, isRichContent, richActive, inlineActive, editingIdx, activePopoverTargetKind,
    activeSurfaceText, resizeTextarea, commitText, updateActiveBlock, handleSlashSelect,
    toggleSurfaceMode, handleRichKeyDown, handleTextareaKeyDown, navigateBlock,
  }
}
