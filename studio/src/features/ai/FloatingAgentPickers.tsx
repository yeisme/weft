import { useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { QueryClient, QueryClientContext, useQuery } from '@tanstack/react-query'
import { localizeSmartFolderName, useI18n } from '../../i18n'
import {
  AGENT_MENTION_EXTRAS_KEY, computeTriggerPortalPos, detectComposerTrigger, entityKey,
  fetchExtraMentionOptions, filterAndRankMentions, findInlineMentionRanges, inlineLabel, labelForInsertion,
  type AttachedEntity, type ComposerMentionOption, type ComposerMentionTab, type TriggerPortalPos,
} from './agentEntities'
import { AgentMentionResults } from './AgentMentionResults'
import { ComposerMentionList, mentionTabs, useMentionLabels } from './ComposerMentionList'
import {
  buildAgentSlashItems, useAgentMentionCandidates, useAgentSlashSkills,
  type AgentComposerTrigger, type AgentSlashItem,
} from './agentMentionData'
import { useVaultMentionSearch } from './useVaultMentionSearch'
import './composer.css'

const FALLBACK_QC = new QueryClient()
const recentCommands = new WeakMap<QueryClient, string[]>()

interface Props {
  textareaRef: RefObject<HTMLTextAreaElement | null>
  anchorRef?: RefObject<HTMLElement | null>
  value: string
  entities: AttachedEntity[]
  caretPos?: number
  onCaret: (next: number) => void
  onChange: (nextValue: string) => void
  composing: boolean
  disabled?: boolean
  skillsOnly?: boolean
  reopenKey?: number
  onSelectMention: (items: AttachedEntity[]) => void
  onSelectSlash: (item: AgentSlashItem, remainingText?: string) => void
  onOpenChange: (open: boolean) => void
}

export function ComposerTriggerPopover(props: Props) {
  const { textareaRef, value, entities, caretPos, onCaret, disabled, reopenKey, onOpenChange } = props
  const [dismissed, setDismissed] = useState<{ value: string; reopenKey?: number } | null>(null)
  // Escape suppresses the current edit only. Retyping the same query starts a new search.
  if (dismissed && dismissed.value !== value) setDismissed(null)
  const trigger = useMemo(() => {
    if (disabled || (dismissed?.value === value && dismissed.reopenKey === reopenKey)) return null
    const caret = caretPos ?? value.length
    if (caret < 0) return null
    const match = detectComposerTrigger(value, caret)
    if (match && findInlineMentionRanges(value, entities).some((r) => match.start >= r.start && match.start < r.end)) return null
    return match
  }, [caretPos, disabled, dismissed, entities, reopenKey, value])

  const open = Boolean(trigger)
  useLayoutEffect(() => { onOpenChange(open) }, [open, onOpenChange])

  useEffect(() => {
    const el = textareaRef.current
    if (!el || disabled) return
    const reopen = (event: Event) => {
      setDismissed(null)
      const detail = (event as CustomEvent<{ pos: number }>).detail
      onCaret(detail?.pos ?? (el.selectionStart === el.selectionEnd ? el.selectionStart : -1))
    }
    el.addEventListener('focus', reopen)
    el.addEventListener('weft:reopen-trigger', reopen)
    return () => {
      el.removeEventListener('focus', reopen)
      el.removeEventListener('weft:reopen-trigger', reopen)
    }
  }, [disabled, onCaret, textareaRef])

  return trigger ? (
    <PickerPanel {...props} key={`${trigger.mode}-${trigger.start}`} trigger={trigger}
      dismiss={() => setDismissed({ value, reopenKey })} />
  ) : null
}

function PickerPanel({
  textareaRef, anchorRef, value, trigger, entities, composing, skillsOnly, onChange, onSelectMention, onSelectSlash, dismiss,
}: Props & { trigger: AgentComposerTrigger; dismiss: () => void }) {
  const { locale, t } = useI18n()
  const labels = useMentionLabels()
  const listId = useId()
  const popoverRef = useRef<HTMLDivElement>(null)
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
  const search = useVaultMentionSearch(
    mention && !composing && (tab === 'all' || tab === 'asset') ? query : '', base.items, FALLBACK_QC,
  )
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
    // Keep the highlighted local results stable while the full-text index catches up.
    const seen = new Set(matches.map(entityKey))
    return [...matches, ...search.items.filter((item) => !seen.has(entityKey(item)))]
  }, [base.items, extraItems, mention, query, search.items, tab])
  const [recent] = useState(() => recentCommands.get(ctxQc ?? FALLBACK_QC) ?? [])
  const commands = useMemo(() => {
    if (mention) return []
    const q = query.toLowerCase()
    const matches = buildAgentSlashItems(skills.items, t).filter((item) =>
      (!skillsOnly || item.skillSlug) && [item.id, item.command, item.label, item.description].some((s) => s.toLowerCase().includes(q)))
    if (q || !recent.length) return matches
    const rank = (item: AgentSlashItem) => recent.includes(item.id) ? recent.indexOf(item.id) : recent.length
    return matches.sort((a, b) => rank(a) - rank(b))
  }, [mention, query, recent, skills.items, skillsOnly, t])
  const count = mention ? options.length : commands.length
  const index = selection.query === query && count ? Math.min(selection.index, count - 1) : 0

  const insert = (items: ComposerMentionOption[]) => {
    if (!items.length) return
    const refs: AttachedEntity[] = []
    for (const item of items) {
      refs.push(labelForInsertion(item, [...entities, ...refs], labels[item.entityType ?? item.kind]))
    }
    const after = value.slice(trigger.end)
    const tokens = refs.map((item) => `@${inlineLabel(item)}`).join(' ')
    const next = value.slice(0, trigger.start) + tokens + (after.startsWith(' ') ? '' : ' ') + after
    const caret = trigger.start + tokens.length + 1
    onChange(next)
    onSelectMention(refs)
    requestAnimationFrame(() => {
      const el = textareaRef.current
      if (el?.value !== next) return
      el.focus()
      el.setSelectionRange(caret, caret)
    })
  }
  const choose = (item: ComposerMentionOption) => {
    if (!batch) return insert([item])
    const remaining = batch.filter((ref) => entityKey(ref) !== entityKey(item))
    setBatch(remaining.length === batch.length ? [...batch, item] : remaining)
  }
  const applySlash = (item: AgentSlashItem) => {
    recentCommands.set(ctxQc ?? FALLBACK_QC, [item.id, ...recent.filter((id) => id !== item.id)].slice(0, 3))
    const stripped = (value.slice(0, trigger.start) + value.slice(trigger.end)).trimStart()
    onChange(stripped)
    onSelectSlash(item, stripped)
    requestAnimationFrame(() => textareaRef.current?.focus())
  }

  useLayoutEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.setAttribute('aria-controls', listId)
    el.setAttribute('aria-autocomplete', 'list')
    if (count && position) {
      const activeId = `${listId}-${index}`
      el.setAttribute('aria-activedescendant', activeId)
      document.getElementById(activeId)?.scrollIntoView?.({ block: 'nearest' })
    }
    return () => {
      el.removeAttribute('aria-controls')
      el.removeAttribute('aria-autocomplete')
      el.removeAttribute('aria-activedescendant')
    }
  }, [count, index, listId, position, query, tab, textareaRef])

  useLayoutEffect(() => {
    const el = textareaRef.current
    if (!el) return
    const keyDown = (e: KeyboardEvent) => {
      if (composing || e.isComposing || e.keyCode === 229 || e.shiftKey || e.altKey) return
      const mod = e.metaKey || e.ctrlKey
      if (mod && (e.key !== 'Enter' || !mention)) return
      if (e.key === 'Escape') dismiss()
      else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && count) {
        select((index + (e.key === 'ArrowDown' ? 1 : -1) + count) % count)
      } else if (mention && !query && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        const next = mentionTabs.indexOf(tab) + (e.key === 'ArrowRight' ? 1 : -1)
        changeTab(mentionTabs[(next + mentionTabs.length) % mentionTabs.length])
      } else if (mod && batch) insert(batch)
      else if (mod && options[index]) setBatch([options[index]])
      else if ((e.key === 'Enter' || e.key === 'Tab') && count) {
        if (mention) choose(options[index])
        else applySlash(commands[index])
      } else if (e.key !== 'Enter') return
      e.preventDefault()
      e.stopPropagation()
    }
    const outside = (event: Event) => {
      const target = event.target
      if (!(target instanceof Element) || target === el || popoverRef.current?.contains(target) ||
        target.closest('[data-agent-trigger-btn="true"]')) return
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
    const anchor = anchorRef?.current ?? textareaRef.current
    if (!anchor) return
    const sync = () => setPosition(computeTriggerPortalPos(anchor, mode, 'top'))
    const scroll = (event: Event) => {
      if (event.target instanceof Node && popoverRef.current?.contains(event.target)) return
      sync()
    }
    sync()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(sync) : undefined
    ro?.observe(anchor)
    window.addEventListener('resize', sync)
    window.addEventListener('scroll', scroll, true)
    window.visualViewport?.addEventListener('resize', sync)
    window.visualViewport?.addEventListener('scroll', sync)
    return () => {
      ro?.disconnect()
      window.removeEventListener('resize', sync)
      window.removeEventListener('scroll', scroll, true)
      window.visualViewport?.removeEventListener('resize', sync)
      window.visualViewport?.removeEventListener('scroll', sync)
    }
  }, [anchorRef, mode, textareaRef])

  if (!position) return null
  const { resolvedPlacement, ...style } = position
  return createPortal(
    <div ref={popoverRef} lang={locale} data-testid="agent-mention-popover" data-mode={mode} data-side={resolvedPlacement}
      data-placement={resolvedPlacement} data-popover-open="true" onMouseDown={(e) => e.preventDefault()}
      style={style} className="weft-picker weft-popover-enter fixed z-[var(--z-popover)]">
      {mention ? (
        <ComposerMentionList id={listId} activeTab={tab} changeTab={changeTab} items={options} query={query}
          loading={base.loading || extras.isLoading || search.pending} error={base.error || extras.isError || extraError || search.error}
          retry={() => { base.retry(); void extras.refetch(); search.retry() }} activeIndex={index} hover={select}
          choose={choose} batch={batch} toggleBatch={() => setBatch(batch ? null : [])} commit={() => insert(batch ?? [])} />
      ) : (
        <>
          <AgentMentionResults
            listId={listId} trigger={trigger} t={t} activeTab="all" onTabChange={() => undefined}
            safeIndex={index} mentionItems={[]} mentionLoading={false} mentionError={false} retryMentions={base.retry}
            slashItems={commands} recentIds={query ? [] : recent} wide={position.width >= 520} skillsError={skills.error} retrySkills={skills.retry}
            applyMention={() => undefined} applySlash={applySlash} onHover={select}
          />
          <div className="weft-mention-footer"><span>{t('agentBar.kbdHint')}</span></div>
        </>
      )}
    </div>, document.body,
  )
}
