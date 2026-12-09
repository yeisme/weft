import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import {
  AtSign,
  CheckSquare,
  Hammer,
  Hash,
  Layers,
  LayoutGrid,
  Slash,
  Sparkles,
} from 'lucide-react'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { useI18n } from '../../i18n'
import {
  buildAgentSlashItems,
  detectAgentTrigger,
  useAgentMentionCandidates,
  useAgentSlashSkills,
  type AgentComposerTrigger,
  type AgentMentionItem,
  type AgentMentionKind,
  type AgentMentionTab,
  type AgentSlashItem,
} from './agentMentionData'

export interface AgentMentionPopoverProps {
  textareaRef: RefObject<HTMLTextAreaElement | null>
  value: string
  onChange: (nextValue: string) => void
  placement?: 'top' | 'bottom'
  disabled?: boolean
  skillsOnly?: boolean
  onSelectMention?: (item: AgentMentionItem) => void
  onSelectSlash?: (item: AgentSlashItem, remainingText?: string) => void
  onOpenChange?: (open: boolean) => void
}

function renderKindIcon(kind: AgentMentionKind) {
  switch (kind) {
    case 'task':
      return <CheckSquare className="h-3.5 w-3.5 text-[var(--ok)]" />
    case 'topic':
      return <LayoutGrid className="h-3.5 w-3.5 text-[var(--star)]" />
    case 'module':
      return <Layers className="h-3.5 w-3.5 text-[var(--ink-2)]" />
    case 'project':
      return <Hammer className="h-3.5 w-3.5 text-[var(--signal)]" />
    case 'tag':
      return <Hash className="h-3.5 w-3.5 text-[var(--ink-3)]" />
    default:
      return <Layers className="h-3.5 w-3.5 text-[var(--ink-2)]" />
  }
}

export function AgentMentionPopover({
  textareaRef,
  value,
  onChange,
  placement = 'top',
  disabled = false,
  skillsOnly = false,
  onSelectMention,
  onSelectSlash,
  onOpenChange,
}: AgentMentionPopoverProps) {
  const { t } = useI18n()
  const popoverRef = useRef<HTMLDivElement>(null)
  const valueRef = useRef(value)
  const onChangeRef = useRef(onChange)
  const onSelectMentionRef = useRef(onSelectMention)
  const onSelectSlashRef = useRef(onSelectSlash)
  const onOpenChangeRef = useRef(onOpenChange)

  const [caretOverride, setCaretOverride] = useState<{ val: string; pos: number } | null>(null)
  const [dismissedVal, setDismissedVal] = useState<string | null>(null)
  const [activeTab, setActiveTab] = useState<AgentMentionTab>('all')
  const [activeIndex, setActiveIndex] = useState(0)

  useEffect(() => {
    valueRef.current = value
    onChangeRef.current = onChange
    onSelectMentionRef.current = onSelectMention
    onSelectSlashRef.current = onSelectSlash
    onOpenChangeRef.current = onOpenChange
  }, [onChange, onOpenChange, onSelectMention, onSelectSlash, value])

  const caretPos =
    caretOverride && caretOverride.val === value ? caretOverride.pos : value.length

  const trigger: AgentComposerTrigger | null = useMemo(() => {
    if (disabled || dismissedVal === value) return null
    return detectAgentTrigger(value, caretPos)
  }, [caretPos, disabled, dismissedVal, value])

  const isOpen = trigger !== null

  useEffect(() => {
    onOpenChangeRef.current?.(isOpen)
  }, [isOpen])

  const { items: mentionItems, loading: mentionLoading } = useAgentMentionCandidates(
    isOpen && trigger?.mode === 'mention',
  )
  const rawSkills = useAgentSlashSkills(isOpen && trigger?.mode === 'slash')
  const allSlashItems = useMemo(() => buildAgentSlashItems(rawSkills, t).filter((item) => !skillsOnly || item.skillSlug), [rawSkills, t, skillsOnly])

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

  const itemCount =
    trigger?.mode === 'slash' ? filteredSlash.length : filteredMentions.length
  const safeIndex = itemCount > 0 ? Math.min(activeIndex, itemCount - 1) : 0

  const closePopover = useCallback(() => {
    setDismissedVal(valueRef.current)
  }, [])

  const applyMention = useCallback(
    (item: AgentMentionItem, current: AgentComposerTrigger) => {
      const curVal = valueRef.current
      const nextVal = curVal.slice(0, current.start) + curVal.slice(current.end)
      const nextCaret = current.start
      setDismissedVal(null)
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
      setDismissedVal(null)
      setCaretOverride({ val: stripped, pos: stripped.length })
      onChangeRef.current(stripped)
      onSelectSlashRef.current?.(item, stripped)
      requestAnimationFrame(() => {
        textareaRef.current?.focus()
      })
    },
    [textareaRef],
  )

  const latestRef = useRef({ trigger, safeIndex, filteredMentions, filteredSlash, applyMention, applySlash, closePopover })
  useEffect(() => {
    latestRef.current = { trigger, safeIndex, filteredMentions, filteredSlash, applyMention, applySlash, closePopover }
  }, [applyMention, applySlash, closePopover, filteredMentions, filteredSlash, safeIndex, trigger])

  useEffect(() => {
    const el = textareaRef.current
    if (!el || disabled) return
    const syncCaret = () => setCaretOverride({ val: el.value, pos: el.selectionStart ?? el.value.length })
    const onKeyDown = (e: KeyboardEvent) => {
      const st = latestRef.current
      if (!st.trigger || e.isComposing || e.keyCode === 229) return
      const count = st.trigger.mode === 'slash' ? st.filteredSlash.length : st.filteredMentions.length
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
    el.addEventListener('click', syncCaret)
    el.addEventListener('keyup', syncCaret)
    el.addEventListener('keydown', onKeyDown, true)
    return () => {
      el.removeEventListener('click', syncCaret)
      el.removeEventListener('keyup', syncCaret)
      el.removeEventListener('keydown', onKeyDown, true)
    }
  }, [disabled, textareaRef])

  useEffect(() => {
    if (!isOpen) return
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (!popoverRef.current?.contains(target) && !textareaRef.current?.contains(target)) {
        closePopover()
      }
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [closePopover, isOpen, textareaRef])

  if (!isOpen || !trigger) return null

  const positionCls = placement === 'top' ? 'bottom-full mb-2' : 'top-full mt-2'

  return (
    <div
      ref={popoverRef}
      role="listbox"
      data-testid="agent-mention-popover"
      data-mode={trigger.mode}
      data-placement={placement}
      data-popover-open="true"
      onMouseDown={(e) => e.preventDefault()}
      className={`absolute left-0 right-0 z-[80] rounded-[14px] border border-[var(--line-strong)] bg-[var(--bg-surface)] p-2 text-xs shadow-[var(--shadow-float)] ${positionCls}`}
    >
      {trigger.mode === 'mention' ? (
        <>
          <div className="mb-1.5 flex items-center gap-1 px-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-3)]">
            <AtSign className="h-3 w-3" />
            <span>{t('agentBar.mentionTitle')}</span>
          </div>
          <div className="mb-1.5 overflow-x-auto pb-0.5">
            <SegmentedPill
              size="xs"
              value={activeTab}
              onChange={(next) => {
                setActiveTab(next)
                setActiveIndex(0)
              }}
              ariaLabel={t('agentBar.mentionTitle')}
              options={[
                { value: 'all', label: t('agentBar.mentionTabAll') },
                { value: 'asset', label: t('agentBar.mentionTabAsset') },
                { value: 'task', label: t('agentBar.mentionTabTask') },
                { value: 'topic', label: t('agentBar.mentionTabTopic') },
                { value: 'module', label: t('agentBar.mentionTabModule') },
                { value: 'project', label: t('agentBar.mentionTabProject') },
                { value: 'tag', label: t('agentBar.mentionTabTag') },
              ]}
            />
          </div>
          <div className="max-h-52 space-y-0.5 overflow-y-auto pr-0.5">
            {mentionLoading && filteredMentions.length === 0 ? (
              <div className="py-4 text-center text-[11px] text-[var(--ink-3)]">
                {t('common.loading')}
              </div>
            ) : filteredMentions.length === 0 ? (
              <div className="py-4 text-center text-[11px] text-[var(--ink-3)]">
                {t('agentBar.noMatches')}
              </div>
            ) : (
              filteredMentions.map((item, idx) => (
                <button
                  key={`${item.kind}:${item.id}`}
                  type="button"
                  role="option"
                  aria-selected={idx === safeIndex}
                  data-testid={`agent-mention-option-${item.kind}-${item.id}`}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => applyMention(item, trigger)}
                  className={`flex w-full items-center gap-2 rounded-[9px] px-2 py-1.5 text-left transition-colors cursor-pointer ${
                    idx === safeIndex
                      ? 'bg-[var(--bg-active)] text-[var(--ink)]'
                      : 'text-[var(--ink-2)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] border border-[var(--line)] bg-[var(--bg-canvas)]">
                    {renderKindIcon(item.kind)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-[var(--ink)]">
                      {item.title}
                    </span>
                    {item.subtitle && (
                      <span className="block truncate text-[10px] text-[var(--ink-3)]">
                        {item.subtitle}
                      </span>
                    )}
                  </span>
                </button>
              ))
            )}
          </div>
        </>
      ) : (
        <>
          <div className="mb-1.5 flex items-center gap-1 px-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-3)]">
            <Slash className="h-3 w-3" />
            <span>{t('agentBar.slashTitle')}</span>
          </div>
          <div className="max-h-56 space-y-0.5 overflow-y-auto pr-0.5">
            {filteredSlash.length === 0 ? (
              <div className="py-4 text-center text-[11px] text-[var(--ink-3)]">
                {t('agentBar.noMatches')}
              </div>
            ) : (
              filteredSlash.map((item, idx) => (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  aria-selected={idx === safeIndex}
                  data-testid={`agent-slash-option-${item.id}`}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => applySlash(item, trigger)}
                  className={`flex w-full items-center justify-between gap-2 rounded-[9px] px-2 py-1.5 text-left transition-colors cursor-pointer ${
                    idx === safeIndex
                      ? 'bg-[var(--bg-active)] text-[var(--ink)]'
                      : 'text-[var(--ink-2)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] border border-[var(--line)] bg-[var(--bg-canvas)] text-[var(--ink-2)]">
                      {item.isSkill ? (
                        <Sparkles className="h-3 w-3" />
                      ) : (
                        <Slash className="h-3 w-3" />
                      )}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-[var(--ink)]">
                        {item.label}
                      </span>
                      {item.description && (
                        <span className="block truncate text-[10px] text-[var(--ink-3)]">
                          {item.description}
                        </span>
                      )}
                    </span>
                  </span>
                  <span className="shrink-0 font-mono text-[10px] text-[var(--ink-3)]">
                    {item.command}
                  </span>
                </button>
              ))
            )}
          </div>
        </>
      )}

      <div className="mt-1.5 border-t border-[var(--line)] px-1.5 pt-1 text-[10px] text-[var(--ink-3)]">
        {t('agentBar.kbdHint')}
      </div>
    </div>
  )
}
