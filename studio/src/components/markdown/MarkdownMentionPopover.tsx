import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import type { ProjectAssetLinkDTO } from '../../api/types.gen'
import { useMdBuildT } from '../../i18n/mdBuildCopy'
import { SegmentedPill } from '../ui/SegmentedPill'
import {
  buildSlashCommands,
  MentionCandidateList,
  SlashCommandList,
  type SlashCommandItem,
} from './MarkdownMentionList'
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

  const [trigger, setTrigger] = useState<MentionTrigger | null>(null)
  const [pos, setPos] = useState<PopoverRect>({ top: 80, left: 24, width: 352 })
  const [activeTab, setActiveTab] = useState<MentionFilterTab>('all')
  const [activeIndex, setActiveIndex] = useState(0)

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
    setTrigger(null)
    onOpenChangeRef.current?.(false)
  }, [])

  const slashCommands = useMemo(() => buildSlashCommands(mbt), [mbt])

  const filteredSlash = useMemo(() => {
    if (trigger?.mode !== 'slash') return []
    const q = trigger.query.trim().toLowerCase()
    if (!q) return slashCommands
    return slashCommands.filter(
      (cmd) =>
        cmd.id.includes(q) ||
        cmd.label.toLowerCase().includes(q) ||
        cmd.desc.toLowerCase().includes(q) ||
        cmd.keywords.toLowerCase().includes(q),
    )
  }, [slashCommands, trigger])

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
      const currentVal = valueRef.current
      const insertion = formatCandidateInsertion(candidate)
      const nextValue =
        currentVal.slice(0, currentTrigger.start) +
        insertion +
        currentVal.slice(currentTrigger.end)
      const nextCaret = currentTrigger.start + insertion.length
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
      const currentVal = valueRef.current
      const result = cmd.run(mbt)
      const nextValue =
        currentVal.slice(0, currentTrigger.start) +
        result.snippet +
        currentVal.slice(currentTrigger.end)
      const nextCaret = currentTrigger.start + result.caretOffset
      onChangeRef.current(nextValue)

      if (result.switchToMentionAsset) {
        setActiveTab('asset')
        setActiveIndex(0)
        setTrigger({
          mode: 'mention',
          start: currentTrigger.start,
          end: nextCaret,
          query: '',
        })
        onOpenChangeRef.current?.(true)
      } else {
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
      const wasOpen = latestRef.current.trigger !== null
      if (!next) {
        if (wasOpen) {
          setTrigger(null)
          onOpenChangeRef.current?.(false)
        }
        return
      }
      if (latestRef.current.trigger?.mode !== next.mode) {
        setActiveTab('all')
        setActiveIndex(0)
      }
      setTrigger(next)
      setPos(
        measureTextareaCaretCoords(
          el,
          caret,
          next.mode === 'mention' ? 372 : 296,
          next.mode === 'mention' ? 316 : 300,
        ),
      )
      if (!wasOpen) onOpenChangeRef.current?.(true)
    }

    const onKeyDown = (e: KeyboardEvent) => {
      const state = latestRef.current
      if (!state.trigger) return
      const count =
        state.trigger.mode === 'slash'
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
        if (state.trigger.mode === 'slash') {
          const item = state.filteredSlash[state.safeActiveIndex]
          if (item) state.applySlashCommand(item, state.trigger)
        } else {
          const item = state.filteredCandidates[state.safeActiveIndex]
          if (item) state.applyMentionCandidate(item, state.trigger)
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
      {trigger.mode === 'mention' ? (
        <>
          <div className="mb-2 overflow-x-auto pb-0.5">
            <SegmentedPill
              size="xs"
              value={activeTab}
              onChange={(next) => {
                setActiveTab(next)
                setActiveIndex(0)
              }}
              ariaLabel={mbt('mention.title')}
              options={[
                { value: 'all', label: mbt('mention.tabAll'), testId: 'mention-tab-all' },
                { value: 'asset', label: mbt('mention.tabAsset'), testId: 'mention-tab-asset' },
                { value: 'task', label: mbt('mention.tabTask'), testId: 'mention-tab-task' },
                { value: 'topic', label: mbt('mention.tabTopic'), testId: 'mention-tab-topic' },
                { value: 'module', label: mbt('mention.tabModule'), testId: 'mention-tab-module' },
                { value: 'tag', label: mbt('mention.tabTag'), testId: 'mention-tab-tag' },
              ]}
            />
          </div>
          <MentionCandidateList
            items={filteredCandidates}
            loading={loading}
            activeTab={activeTab}
            activeIndex={safeActiveIndex}
            onHoverIndex={setActiveIndex}
            onSelect={(item) => applyMentionCandidate(item, trigger)}
          />
        </>
      ) : (
        <>
          <div className="mb-1.5 px-2 text-[10px] font-semibold tracking-wide text-[var(--ink-3)]">
            {mbt('slash.title')}
          </div>
          <SlashCommandList
            items={filteredSlash}
            activeIndex={safeActiveIndex}
            onHoverIndex={setActiveIndex}
            onSelect={(cmd) => applySlashCommand(cmd, trigger)}
          />
        </>
      )}

      <div className="mt-1.5 border-t border-[var(--line)] px-2 pt-1.5 text-[10px] text-[var(--ink-3)]">
        {mbt('mention.kbdHint')}
      </div>
    </div>
  )

  return typeof document !== 'undefined' ? createPortal(popoverNode, document.body) : popoverNode
}
