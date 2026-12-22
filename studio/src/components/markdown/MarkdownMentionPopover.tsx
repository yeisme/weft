import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import type { ProjectAssetLinkDTO } from '../../api/types.gen'
import { useMdBuildT } from '../../i18n/mdBuildCopy'
import { MentionPickerBody } from './MentionPickerBody'
import type { SlashCommandItem } from './MarkdownMentionList'
import {
  detectMentionTrigger,
  formatCandidateInsertion,
  measureTextareaCaretCoords,
  useMentionCandidates,
  type MentionCandidate,
  type MentionFilterTab,
  type MentionTrigger,
  type PopoverRect,
} from './mentionSources'
import { useSlashCatalog } from './slashCatalog'

export interface MarkdownMentionPopoverProps {
  textareaRef: RefObject<HTMLTextAreaElement | null>
  value: string
  onChange: (nextValue: string) => void
  projectAssets?: ProjectAssetLinkDTO[]
  enableSlash?: boolean
  disabled?: boolean
  onOpenChange?: (open: boolean) => void
}

export function MarkdownMentionPopover({
  textareaRef,
  value,
  onChange,
  projectAssets,
  enableSlash = true,
  disabled = false,
  onOpenChange,
}: MarkdownMentionPopoverProps) {
  const { mbt } = useMdBuildT()
  const popoverRef = useRef<HTMLDivElement>(null)
  const onOpenChangeRef = useRef(onOpenChange)
  const valueRef = useRef(value)
  const onChangeRef = useRef(onChange)
  const activeTriggerRef = useRef<MentionTrigger | null>(null)

  const [trigger, setTrigger] = useState<MentionTrigger | null>(null)
  const [pos, setPos] = useState<PopoverRect>({ top: 80, left: 24, width: 352 })
  const [activeTab, setActiveTab] = useState<MentionFilterTab>('all')
  const [activeIndex, setActiveIndex] = useState(0)
  const [bookmarkPicking, setBookmarkPicking] = useState(false)
  const slashCatalog = useSlashCatalog()

  useEffect(() => {
    onOpenChangeRef.current = onOpenChange
    valueRef.current = value
    onChangeRef.current = onChange
  }, [onOpenChange, value, onChange])

  const isOpen = !disabled && trigger !== null
  const { candidates, loading } = useMentionCandidates(
    isOpen && trigger?.mode === 'mention',
    projectAssets,
  )

  const closePopover = useCallback(() => {
    activeTriggerRef.current = null
    setTrigger(null)
    setBookmarkPicking(false)
    onOpenChangeRef.current?.(false)
  }, [])

  const filteredSlash = useMemo(
    () => (trigger?.mode === 'slash' ? slashCatalog(trigger.query) : []),
    [slashCatalog, trigger],
  )

  const filteredCandidates = useMemo(() => {
    if (trigger?.mode !== 'mention') return []
    const q = trigger.query.trim().toLowerCase()
    return candidates
      .filter((item) => {
        if (activeTab !== 'all' && item.kind !== activeTab) return false
        if (!q) return true
        return (
          item.title.toLowerCase().includes(q) ||
          (item.subtitle?.toLowerCase().includes(q) ?? false) ||
          (item.tagValue?.toLowerCase().includes(q) ?? false) ||
          item.id.toLowerCase().includes(q)
        )
      })
      .slice(0, 24)
  }, [activeTab, candidates, trigger])

  const itemCount =
    trigger?.mode === 'slash' ? filteredSlash.length : filteredCandidates.length
  const safeActiveIndex = itemCount > 0 ? Math.min(activeIndex, itemCount - 1) : 0

  const applyMentionCandidate = useCallback(
    (candidate: MentionCandidate, currentTrigger: MentionTrigger) => {
      // Single-fire guard: clear synchronously before state flush so rapid Enter + Click cannot double-insert.
      if (!activeTriggerRef.current) return
      activeTriggerRef.current = null
      const liveEl = textareaRef.current
      const currentVal = liveEl ? liveEl.value : valueRef.current
      const safeStart = Math.max(0, Math.min(currentTrigger.start, currentVal.length))
      const safeEnd = Math.max(safeStart, Math.min(currentTrigger.end, currentVal.length))
      const insertion = formatCandidateInsertion(candidate)
      const nextValue =
        currentVal.slice(0, safeStart) +
        insertion +
        currentVal.slice(safeEnd)
      const nextCaret = safeStart + insertion.length
      onChangeRef.current(nextValue)
      setTrigger(null)
      onOpenChangeRef.current?.(false)
      requestAnimationFrame(() => {
        const el = textareaRef.current
        if (!el) return
        el.focus()
        el.setSelectionRange(nextCaret, nextCaret)
      })
    },
    [textareaRef],
  )

  const applySlashCommand = useCallback(
    (cmd: SlashCommandItem, currentTrigger: MentionTrigger) => {
      if (!activeTriggerRef.current) return
      const liveEl = textareaRef.current
      const currentVal = liveEl ? liveEl.value : valueRef.current
      const safeStart = Math.max(0, Math.min(currentTrigger.start, currentVal.length))
      const safeEnd = Math.max(safeStart, Math.min(currentTrigger.end, currentVal.length))
      const result = cmd.run(mbt)
      const nextValue =
        currentVal.slice(0, safeStart) +
        result.snippet +
        currentVal.slice(safeEnd)
      const nextCaret = safeStart + result.caretOffset
      onChangeRef.current(nextValue)

      if (result.switchToMentionAsset) {
        const nextTrigger: MentionTrigger = {
          mode: 'mention',
          start: safeStart,
          end: nextCaret,
          query: '',
        }
        activeTriggerRef.current = nextTrigger
        setActiveTab('asset')
        setActiveIndex(0)
        setTrigger(nextTrigger)
        onOpenChangeRef.current?.(true)
      } else if (result.switchToBookmark) {
        // Replace the `/bookmark` token with `@` so the picker stays anchored to a mention trigger.
        const nextTrigger: MentionTrigger = { mode: 'mention', start: safeStart, end: nextCaret, query: '' }
        activeTriggerRef.current = nextTrigger
        setTrigger(nextTrigger)
        setBookmarkPicking(true)
        onOpenChangeRef.current?.(true)
      } else {
        activeTriggerRef.current = null
        setTrigger(null)
        onOpenChangeRef.current?.(false)
      }

      requestAnimationFrame(() => {
        const el = textareaRef.current
        if (!el) return
        el.focus()
        el.setSelectionRange(nextCaret, nextCaret)
      })
    },
    [mbt, textareaRef],
  )

  const applyBookmark = useCallback(
    (snippet: string, currentTrigger: MentionTrigger) => {
      activeTriggerRef.current = null
      const liveEl = textareaRef.current
      const currentVal = liveEl ? liveEl.value : valueRef.current
      const safeStart = Math.max(0, Math.min(currentTrigger.start, currentVal.length))
      const safeEnd = Math.max(safeStart, Math.min(currentTrigger.end, currentVal.length))
      const insertion = `${snippet}\n`
      const nextCaret = safeStart + insertion.length
      onChangeRef.current(currentVal.slice(0, safeStart) + insertion + currentVal.slice(safeEnd))
      setTrigger(null)
      setBookmarkPicking(false)
      onOpenChangeRef.current?.(false)
      requestAnimationFrame(() => {
        const el = textareaRef.current
        if (!el) return
        el.focus()
        el.setSelectionRange(nextCaret, nextCaret)
      })
    },
    [textareaRef],
  )

  const latestRef = useRef({
    trigger,
    safeActiveIndex,
    filteredSlash,
    filteredCandidates,
    applyMentionCandidate,
    applySlashCommand,
    closePopover,
  })
  useEffect(() => {
    activeTriggerRef.current = trigger
    latestRef.current = {
      trigger,
      safeActiveIndex,
      filteredSlash,
      filteredCandidates,
      applyMentionCandidate,
      applySlashCommand,
      closePopover,
    }
  }, [
    trigger,
    safeActiveIndex,
    filteredSlash,
    filteredCandidates,
    applyMentionCandidate,
    applySlashCommand,
    closePopover,
  ])

  useEffect(() => {
    const el = textareaRef.current
    if (!el || disabled) return

    const syncFromTextarea = () => {
      const caret = el.selectionStart ?? el.value.length
      const next = detectMentionTrigger(el.value, caret, enableSlash)
      const wasOpen = activeTriggerRef.current !== null
      if (!next) {
        if (wasOpen) {
          activeTriggerRef.current = null
          setTrigger(null)
          onOpenChangeRef.current?.(false)
        }
        return
      }
      if (activeTriggerRef.current?.mode !== next.mode) {
        setActiveTab('all')
        setActiveIndex(0)
      }
      activeTriggerRef.current = next
      setTrigger(next)
      setPos(
        measureTextareaCaretCoords(
          el,
          caret,
          next.mode === 'mention' ? 396 : 296,
          next.mode === 'mention' ? 324 : 300,
        ),
      )
      if (!wasOpen) onOpenChangeRef.current?.(true)
    }

    const onKeyDown = (e: KeyboardEvent) => {
      const state = latestRef.current
      const currentTrigger = activeTriggerRef.current
      if (!currentTrigger) return
      const count =
        currentTrigger.mode === 'slash'
          ? state.filteredSlash.length
          : state.filteredCandidates.length

      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        state.closePopover()
        return
      }
      if (e.key === 'ArrowDown' && count > 0) {
        e.preventDefault()
        e.stopPropagation()
        setActiveIndex((prev) => (prev + 1) % count)
        return
      }
      if (e.key === 'ArrowUp' && count > 0) {
        e.preventDefault()
        e.stopPropagation()
        setActiveIndex((prev) => (prev - 1 + count) % count)
        return
      }
      if ((e.key === 'Enter' || e.key === 'Tab') && count > 0) {
        e.preventDefault()
        e.stopPropagation()
        if (currentTrigger.mode === 'slash') {
          const item = state.filteredSlash[state.safeActiveIndex]
          if (item) state.applySlashCommand(item, currentTrigger)
        } else {
          const item = state.filteredCandidates[state.safeActiveIndex]
          if (item) state.applyMentionCandidate(item, currentTrigger)
        }
      }
    }

    const onKeyUp = (e: KeyboardEvent) => {
      if (['ArrowDown', 'ArrowUp', 'Escape', 'Enter', 'Tab'].includes(e.key)) return
      syncFromTextarea()
    }

    el.addEventListener('input', syncFromTextarea)
    el.addEventListener('change', syncFromTextarea)
    el.addEventListener('click', syncFromTextarea)
    el.addEventListener('scroll', syncFromTextarea)
    el.addEventListener('keydown', onKeyDown)
    el.addEventListener('keyup', onKeyUp)

    return () => {
      el.removeEventListener('input', syncFromTextarea)
      el.removeEventListener('change', syncFromTextarea)
      el.removeEventListener('click', syncFromTextarea)
      el.removeEventListener('scroll', syncFromTextarea)
      el.removeEventListener('keydown', onKeyDown)
      el.removeEventListener('keyup', onKeyUp)
    }
  }, [disabled, enableSlash, textareaRef])

  useEffect(() => {
    if (!isOpen) return
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (!popoverRef.current?.contains(target) && !textareaRef.current?.contains(target)) {
        closePopover()
      }
    }
    document.addEventListener('mousedown', onPointerDown)
    return () => document.removeEventListener('mousedown', onPointerDown)
  }, [closePopover, isOpen, textareaRef])

  if (!isOpen || !trigger) return null

  const popoverNode = (
    <div
      ref={popoverRef}
      role="listbox"
      aria-label={trigger.mode === 'slash' ? mbt('slash.title') : mbt('mention.title')}
      data-testid="markdown-mention-popover"
      data-mode={trigger.mode}
      onMouseDown={(e) => e.preventDefault()}
      style={{ top: pos.top, left: pos.left, width: pos.width }}
      className="fixed z-[70] rounded-[14px] border border-[var(--line-strong)] bg-[var(--bg-surface)] p-2 shadow-[var(--shadow-float)]"
    >
      <MentionPickerBody
        mode={trigger.mode}
        bookmarkPicking={bookmarkPicking}
        projectAssets={projectAssets}
        activeTab={activeTab}
        onTabChange={(next) => {
          setActiveTab(next)
          setActiveIndex(0)
        }}
        candidates={filteredCandidates}
        loading={loading}
        slashItems={filteredSlash}
        activeIndex={safeActiveIndex}
        onHoverIndex={setActiveIndex}
        onPickCandidate={(item) => applyMentionCandidate(item, trigger)}
        onPickSlash={(cmd) => applySlashCommand(cmd, trigger)}
        onPickBookmark={(snippet) => applyBookmark(snippet, trigger)}
        onCancelBookmark={closePopover}
      />

      {!(trigger.mode === 'mention' && bookmarkPicking) && (
        <div className="mt-1.5 border-t border-[var(--line)] px-2 pt-1.5 text-[10px] text-[var(--ink-3)]">
          {mbt('mention.kbdHint')}
        </div>
      )}
    </div>
  )

  return typeof document !== 'undefined' ? createPortal(popoverNode, document.body) : popoverNode
}
