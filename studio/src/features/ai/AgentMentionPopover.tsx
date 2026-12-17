import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { useI18n } from '../../i18n'
import { AgentMentionResults } from './AgentMentionResults'
import {
  buildAgentSlashItems,
  detectAgentTrigger,
  useAgentMentionCandidates,
  useAgentSlashSkills,
  type AgentComposerTrigger,
  type AgentMentionItem,
  type AgentMentionTab,
  type AgentSlashItem,
} from './agentMentionData'

export interface AgentMentionPopoverProps {
  textareaRef: RefObject<HTMLTextAreaElement | null>
  anchorRef?: RefObject<HTMLElement | null>
  value: string
  onChange: (nextValue: string) => void
  placement?: 'top' | 'bottom'
  disabled?: boolean
  skillsOnly?: boolean
  reopenKey?: number
  triggerBtnSelector?: string
  onSelectMention?: (item: AgentMentionItem) => void
  onSelectSlash?: (item: AgentSlashItem, remainingText?: string) => void
  onOpenChange?: (open: boolean) => void
}

export function AgentMentionPopover({
  textareaRef,
  anchorRef,
  value,
  onChange,
  placement = 'top',
  disabled = false,
  skillsOnly = false,
  reopenKey = 0,
  triggerBtnSelector = '[data-agent-trigger-btn="true"]',
  onSelectMention,
  onSelectSlash,
  onOpenChange,
}: AgentMentionPopoverProps) {
  const { t } = useI18n()
  const popoverRef = useRef<HTMLDivElement>(null)
  const valueRef = useRef(value)
  const reopenKeyRef = useRef(reopenKey)
  const onChangeRef = useRef(onChange)
  const onSelectMentionRef = useRef(onSelectMention)
  const onSelectSlashRef = useRef(onSelectSlash)
  const onOpenChangeRef = useRef(onOpenChange)

  const [caretOverride, setCaretOverride] = useState<{ val: string; pos: number } | null>(null)
  const [dismissedState, setDismissedState] = useState<{ val: string; nonce: number } | null>(null)
  const [activeTab, setActiveTab] = useState<AgentMentionTab>('all')
  const [activeIndex, setActiveIndex] = useState(0)
  const [portalPos, setPortalPos] = useState<{
    left: number
    width: number
    top?: number
    bottom?: number
    resolvedPlacement: 'top' | 'bottom'
  }>({ left: 16, width: 380, bottom: 72, resolvedPlacement: placement })

  useEffect(() => {
    valueRef.current = value
    reopenKeyRef.current = reopenKey
    onChangeRef.current = onChange
    onSelectMentionRef.current = onSelectMention
    onSelectSlashRef.current = onSelectSlash
    onOpenChangeRef.current = onOpenChange
  }, [onChange, onOpenChange, onSelectMention, onSelectSlash, reopenKey, value])

  const caretPos = caretOverride && caretOverride.val === value ? caretOverride.pos : value.length

  const isDismissed =
    dismissedState !== null &&
    dismissedState.val === value &&
    dismissedState.nonce === reopenKey

  const trigger: AgentComposerTrigger | null = useMemo(() => {
    if (disabled || isDismissed) return null
    return detectAgentTrigger(value, caretPos)
  }, [caretPos, disabled, isDismissed, value])

  const isOpen = trigger !== null

  useEffect(() => {
    onOpenChangeRef.current?.(isOpen)
  }, [isOpen])

  const {
    items: mentionItems,
    loading: mentionLoading,
    error: mentionError,
    retry: retryMentions,
  } = useAgentMentionCandidates(isOpen && trigger?.mode === 'mention')
  const {
    items: rawSkills,
    error: skillsError,
    retry: retrySkills,
  } = useAgentSlashSkills(isOpen && trigger?.mode === 'slash')
  const allSlashItems = useMemo(
    () => buildAgentSlashItems(rawSkills, t).filter((item) => !skillsOnly || item.skillSlug),
    [rawSkills, t, skillsOnly],
  )

  const filteredMentions = useMemo(() => {
    if (trigger?.mode !== 'mention') return []
    const q = trigger.query.trim().toLowerCase()
    return mentionItems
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
      .slice(0, 16)
  }, [activeTab, mentionItems, trigger])

  const filteredSlash = useMemo(() => {
    if (trigger?.mode !== 'slash') return []
    const q = trigger.query.trim().toLowerCase()
    if (!q) return allSlashItems
    return allSlashItems.filter(
      (item) =>
        item.id.toLowerCase().includes(q) ||
        item.command.toLowerCase().includes(q) ||
        item.label.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q),
    )
  }, [allSlashItems, trigger])

  const itemCount = trigger?.mode === 'slash' ? filteredSlash.length : filteredMentions.length
  const safeIndex = itemCount > 0 ? Math.min(activeIndex, itemCount - 1) : 0

  const closePopover = useCallback(() => {
    setDismissedState({ val: valueRef.current, nonce: reopenKeyRef.current })
  }, [])

  const applyMention = useCallback(
    (item: AgentMentionItem, current: AgentComposerTrigger) => {
      const curVal = valueRef.current
      const inlineToken = `@${item.title} `
      const nextVal = curVal.slice(0, current.start) + inlineToken + curVal.slice(current.end)
      const nextCaret = current.start + inlineToken.length
      setDismissedState(null)
      setCaretOverride({ val: nextVal, pos: nextCaret })
      onChangeRef.current(nextVal)
      onSelectMentionRef.current?.(item)
      requestAnimationFrame(() => {
        const el = textareaRef.current
        if (!el) return
        el.focus()
        el.setSelectionRange(nextCaret, nextCaret)
      })
    },
    [textareaRef],
  )

  const applySlash = useCallback(
    (item: AgentSlashItem, current: AgentComposerTrigger) => {
      const curVal = valueRef.current
      const stripped = (curVal.slice(0, current.start) + curVal.slice(current.end)).trimStart()
      setDismissedState(null)
      setCaretOverride({ val: stripped, pos: stripped.length })
      onChangeRef.current(stripped)
      onSelectSlashRef.current?.(item, stripped)
      requestAnimationFrame(() => {
        textareaRef.current?.focus()
      })
    },
    [textareaRef],
  )

  const latestRef = useRef({
    trigger,
    safeIndex,
    filteredMentions,
    filteredSlash,
    applyMention,
    applySlash,
    closePopover,
  })
  useEffect(() => {
    latestRef.current = {
      trigger,
      safeIndex,
      filteredMentions,
      filteredSlash,
      applyMention,
      applySlash,
      closePopover,
    }
  }, [applyMention, applySlash, closePopover, filteredMentions, filteredSlash, safeIndex, trigger])

  useEffect(() => {
    const el = textareaRef.current
    if (!el || disabled) return
    const syncCaret = () =>
      setCaretOverride({ val: el.value, pos: el.selectionStart ?? el.value.length })
    const onKeyDown = (e: KeyboardEvent) => {
      const st = latestRef.current
      if (!st.trigger || e.isComposing || e.keyCode === 229) return
      const count =
        st.trigger.mode === 'slash' ? st.filteredSlash.length : st.filteredMentions.length
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        st.closePopover()
      } else if (e.key === 'ArrowDown' && count > 0) {
        e.preventDefault()
        e.stopPropagation()
        setActiveIndex((prev) => (prev + 1) % count)
      } else if (e.key === 'ArrowUp' && count > 0) {
        e.preventDefault()
        e.stopPropagation()
        setActiveIndex((prev) => (prev - 1 + count) % count)
      } else if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && st.trigger.mode === 'mention' && st.trigger.query === '') {
        const tabs: AgentMentionTab[] = ['all', 'asset', 'task', 'topic', 'project', 'tag']
        e.preventDefault()
        e.stopPropagation()
        setActiveTab((prev) => {
          const idx = tabs.indexOf(prev)
          const delta = e.key === 'ArrowRight' ? 1 : -1
          return tabs[(idx + delta + tabs.length) % tabs.length]
        })
        setActiveIndex(0)
      } else if ((e.key === 'Enter' || e.key === 'Tab') && count > 0) {
        e.preventDefault()
        e.stopPropagation()
        if (st.trigger.mode === 'slash') {
          const item = st.filteredSlash[st.safeIndex]
          if (item) st.applySlash(item, st.trigger)
        } else {
          const item = st.filteredMentions[st.safeIndex]
          if (item) st.applyMention(item, st.trigger)
        }
      }
    }
    const onReopen = (evt?: Event) => {
      setDismissedState(null)
      const detail = (evt as CustomEvent<{ val?: string; pos?: number }> | undefined)?.detail
      if (detail && typeof detail.val === 'string' && typeof detail.pos === 'number') {
        setCaretOverride({ val: detail.val, pos: detail.pos })
      } else {
        syncCaret()
      }
    }
    el.addEventListener('click', syncCaret)
    el.addEventListener('keyup', syncCaret)
    el.addEventListener('focus', onReopen)
    el.addEventListener('weft:reopen-trigger', onReopen)
    el.addEventListener('keydown', onKeyDown, true)
    return () => {
      el.removeEventListener('click', syncCaret)
      el.removeEventListener('keyup', syncCaret)
      el.removeEventListener('focus', onReopen)
      el.removeEventListener('weft:reopen-trigger', onReopen)
      el.removeEventListener('keydown', onKeyDown, true)
    }
  }, [disabled, textareaRef])

  useEffect(() => {
    if (!isOpen) return
    const onDown = (e: MouseEvent) => {
      const target = e.target as Element | null
      if (!target) return
      if (
        popoverRef.current?.contains(target) ||
        textareaRef.current?.contains(target) ||
        (triggerBtnSelector && Boolean(target.closest(triggerBtnSelector)))
      ) {
        return
      }
      closePopover()
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [closePopover, isOpen, textareaRef, triggerBtnSelector])

  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return
    const targetEl = anchorRef?.current ?? textareaRef.current
    if (!targetEl) return
    const syncPos = () => {
      if (typeof targetEl.getBoundingClientRect !== 'function') return
      const rect = targetEl.getBoundingClientRect()
      const vw = window.innerWidth || 1280
      const vh = window.innerHeight || 800
      const hasBox = rect.width > 0 && rect.height > 0
      const maxViewportW = Math.max(220, vw - 16)
      const isSlashWide = trigger?.mode === 'slash' && vw >= 768
      const desiredW = isSlashWide ? Math.min(640, maxViewportW) : Math.min(480, Math.max(Math.min(180, maxViewportW), rect.width), maxViewportW)
      const width = hasBox ? desiredW : Math.min(isSlashWide ? 600 : 380, maxViewportW)
      const rawLeft = hasBox ? Math.min(rect.left, Math.max(rect.left, rect.right - width)) : 16
      const left = Math.max(8, Math.min(rawLeft, Math.max(8, vw - width - 8)))
      const canPlaceTop = !hasBox || rect.top >= 240
      const resolvedPlacement: 'top' | 'bottom' =
        placement === 'top' ? (canPlaceTop ? 'top' : 'bottom') : 'bottom'

      if (resolvedPlacement === 'top') {
        const bottom = hasBox ? Math.max(8, vh - rect.top + 8) : 72
        setPortalPos({ left, width, bottom, resolvedPlacement })
      } else {
        const top = hasBox ? Math.min(rect.bottom + 8, Math.max(8, vh - 260)) : 72
        setPortalPos({ left, width, top, resolvedPlacement })
      }
    }
    syncPos()
    let ro: ResizeObserver | undefined
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(syncPos)
      ro.observe(targetEl)
    }
    window.addEventListener('resize', syncPos)
    window.addEventListener('scroll', syncPos, true)
    return () => {
      ro?.disconnect()
      window.removeEventListener('resize', syncPos)
      window.removeEventListener('scroll', syncPos, true)
    }
  }, [anchorRef, isOpen, placement, textareaRef, trigger?.mode, value])

  if (!isOpen || !trigger) return null

  const popoverNode = (
    <div
      ref={popoverRef}
      role="listbox"
      data-testid="agent-mention-popover"
      data-mode={trigger.mode}
      data-placement={portalPos.resolvedPlacement}
      data-popover-open="true"
      onMouseDown={(e) => e.preventDefault()}
      style={{
        left: portalPos.left,
        width: portalPos.width,
        top: portalPos.top,
        bottom: portalPos.bottom,
      }}
      className="fixed z-[var(--z-popover)] rounded-[14px] border border-[var(--line-strong)] bg-[var(--bg-surface)] p-2 text-xs shadow-[var(--shadow-float)]"
    >
      <AgentMentionResults
        trigger={trigger}
        t={t}
        activeTab={activeTab}
        onTabChange={(next) => {
          setActiveTab(next)
          setActiveIndex(0)
        }}
        safeIndex={safeIndex}
        mentionItems={filteredMentions}
        mentionLoading={mentionLoading}
        mentionError={mentionError}
        retryMentions={retryMentions}
        slashItems={filteredSlash}
        skillsError={skillsError}
        retrySkills={retrySkills}
        applyMention={applyMention}
        applySlash={applySlash}
        onHover={setActiveIndex}
      />

      <div className="mt-1.5 border-t border-[var(--line)] px-1.5 pt-1 text-[10px] text-[var(--ink-3)]">
        {t('agentBar.kbdHint')}
      </div>
    </div>
  )

  return typeof document !== 'undefined' ? createPortal(popoverNode, document.body) : popoverNode
}
