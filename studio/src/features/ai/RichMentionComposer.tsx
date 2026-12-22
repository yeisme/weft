import { useCallback, useContext, useEffect, useMemo, useRef, useState, type RefObject, type TextareaHTMLAttributes } from 'react'
import { UNSAFE_NavigationContext } from 'react-router-dom'
import { Folder, Layers, X } from 'lucide-react'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { renderEntityFallbackIcon } from './AgentMentionResults'
import type { AgentSlashItem } from './agentMentionData'
import {
  detectComposerTrigger,
  entityKey, isBareComposerTrigger, isEntityMentionedInline,
  mergeEntities,
  removeEntityToken,
  resolveAtomicMentionDeletion,
  splitEntityText,
  type AttachedEntity,
} from './agentEntities'
import { ComposerInlineMirror, hasInlineHighlights } from './ComposerInlineMirror'
import { ContextBudgetMeter } from './ContextBudgetMeter'
import {
  computeChipPreviewPos,
  EntityChipPreviewCard,
  jumpToEntity,
  type EntityChipPreviewPos,
} from './EntityChipPreview'
import { ComposerTriggerPopover } from './FloatingAgentPickers'
import { useComposerHistory } from './useComposerHistory'

const CHIP_HOVER_DELAY_MS = 220

export function EntityPill({ entity, onRemove }: { entity: AttachedEntity; onRemove?: () => void }) {
  const { locale, t } = useI18n()
  const navCtx = useContext(UNSAFE_NavigationContext)
  const [failed, setFailed] = useState(false)
  const [previewPos, setPreviewPos] = useState<EntityChipPreviewPos | null>(null)
  const pillRef = useRef<HTMLSpanElement>(null)
  const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const useThumb =
    Boolean(entity.thumbUrl) &&
    !failed &&
    !entity.entityType &&
    (entity.mediaKind === 'image' || !entity.mediaKind)

  const clearPreview = () => {
    if (hoverTimerRef.current !== null) { clearTimeout(hoverTimerRef.current); hoverTimerRef.current = null }
    setPreviewPos(null)
  }

  useEffect(() => clearPreview, [])

  const schedulePreview = () => {
    if (hoverTimerRef.current !== null) clearTimeout(hoverTimerRef.current)
    hoverTimerRef.current = setTimeout(() => {
      hoverTimerRef.current = null
      if (pillRef.current) setPreviewPos(computeChipPreviewPos(pillRef.current))
    }, CHIP_HOVER_DELAY_MS)
  }

  const handleJump = () => {
    clearPreview()
    const navigate = navCtx?.navigator ? (to: string) => navCtx.navigator.push(to) : undefined
    if (entity.entityType === 'prototype' || entity.entityType === 'folder') {
      navigate?.(
        entity.entityType === 'prototype'
          ? `/prototypes/${encodeURIComponent(entity.id)}`
          : `/library?collection=${encodeURIComponent(entity.id)}`,
      )
      useUIStore.getState().pushToast({ tone: 'info', title: locale === 'zh-CN' ? `已定位：${entity.title}` : `Located: ${entity.title}` })
      return
    }
    jumpToEntity(entity, { locale, navigate })
  }

  const fallbackIcon =
    entity.entityType === 'folder' ? <Folder className="h-3.5 w-3.5 text-[var(--star)]" />
      : entity.entityType === 'prototype' ? <Layers className="h-3.5 w-3.5 text-[var(--syn-fn)]" />
        : renderEntityFallbackIcon(entity)

  return (
    <span
      ref={pillRef}
      data-entity-kind={entity.entityType || entity.mediaKind || entity.kind}
      data-testid={`entity-pill-${entity.entityType ?? entity.kind}-${entity.id}`}
      className={`inline-flex max-w-[180px] shrink-0 items-center gap-0.5 rounded-full border border-[var(--line)] bg-[var(--bg-surface)] py-0.5 pl-2 align-middle text-[10.5px] text-[var(--ink)] shadow-xs transition-colors hover:border-[var(--line-strong)] hover:bg-[var(--bg-elevated)] ${
        onRemove ? 'pr-1' : 'pr-2'
      }`}
    >
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onMouseEnter={schedulePreview}
        onMouseLeave={clearPreview}
        onClick={handleJump}
        className="flex min-w-0 cursor-pointer items-center gap-1 text-left"
      >
        {useThumb ? (
          <img src={entity.thumbUrl} alt="" onError={() => setFailed(true)} className="h-3.5 w-3.5 shrink-0 rounded object-cover" />
        ) : (
          <span className="flex shrink-0 items-center">{fallbackIcon}</span>
        )}
        <span className="truncate">{entity.title}</span>
      </button>
      {onRemove && (
        <button
          type="button"
          aria-label={`${t('common.remove')} ${entity.title}`}
          onMouseDown={(e) => e.preventDefault()}
          onMouseEnter={clearPreview}
          onClick={(e) => { e.stopPropagation(); clearPreview(); onRemove() }}
          className="shrink-0 cursor-pointer rounded-full p-0.5 text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]"
        >
          <X className="h-2.5 w-2.5" />
        </button>
      )}
      {previewPos && <EntityChipPreviewCard entity={entity} pos={previewPos} locale={locale} thumbFailed={failed} />}
    </span>
  )
}

export function insertComposerTrigger(
  textareaRef: RefObject<HTMLTextAreaElement | null>,
  value: string,
  onChange: (nextValue: string) => void,
  token: '@' | '/',
) {
  const el = textareaRef.current
  let start = el?.selectionStart ?? value.length
  const end = el ? (el.selectionEnd ?? start) : value.length
  const existing = detectComposerTrigger(value, start)
  const expectedMode = token === '@' ? 'mention' : 'slash'
  if (existing && existing.mode === expectedMode && start === end) {
    el?.dispatchEvent(new CustomEvent('weft:reopen-trigger', { detail: { val: value, pos: start } }))
    el?.focus()
    return
  }
  if (existing?.query === '' && start === end) start = existing.start
  let inserted: string = token
  if (token === '@') {
    const prevChar = start > 0 ? value[start - 1] : ''
    if (prevChar && /[A-Za-z0-9_]/u.test(prevChar)) inserted = ' @'
  } else if (start > 0 && value[start - 1] !== '\n' && value[start - 1] !== ' ') {
    inserted = ' /'
  }
  const nextValue = value.slice(0, start) + inserted + value.slice(end)
  const nextCaret = start + inserted.length
  onChange(nextValue)
  el?.dispatchEvent(new CustomEvent('weft:reopen-trigger', { detail: { val: nextValue, pos: nextCaret } }))
  requestAnimationFrame(() => {
    const node = textareaRef.current
    if (!node) return
    node.focus()
    node.setSelectionRange(nextCaret, nextCaret)
  })
}

interface Props extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange' | 'onSubmit'> {
  value: string
  onChange: (value: string) => void
  entities: AttachedEntity[]
  onEntities: (entities: AttachedEntity[]) => void
  textareaRef: RefObject<HTMLTextAreaElement | null>
  anchorRef?: RefObject<HTMLElement | null>
  reopenKey?: number
  onSubmit: () => void
  onOpenChange?: (open: boolean) => void
  onMultilineChange?: (multiline: boolean) => void
  onSelectSlash: (item: AgentSlashItem, remainingText?: string) => void
  skillsOnly?: boolean
  testId: string
  onRemoveContext?: () => void
  showBudget?: boolean
  hideInlineEntities?: boolean
}

function extractReferences(value: string) {
  const parts = splitEntityText(value)
  const refs = parts.filter((p): p is AttachedEntity => typeof p !== 'string')
  return { refs, text: parts.filter((p) => typeof p === 'string').join('') }
}

export function RichMentionComposer({
  value,
  onChange,
  entities,
  onEntities,
  textareaRef,
  anchorRef,
  reopenKey,
  onSubmit,
  onOpenChange,
  onMultilineChange,
  onSelectSlash,
  skillsOnly,
  testId,
  onRemoveContext,
  showBudget = true,
  hideInlineEntities = false,
  className = '',
  onKeyDown,
  disabled,
  ...textareaProps
}: Props) {
  const [open, setOpen] = useState(false)
  const [composing, setComposing] = useState(false)
  const updateOpen = useCallback((next: boolean) => {
    setOpen(next)
    onOpenChange?.(next)
  }, [onOpenChange])
  function syncSelection(el: HTMLTextAreaElement) {
    setCaretPos(el.selectionStart === el.selectionEnd ? el.selectionStart : -1)
  }
  const [scrollTop, setScrollTop] = useState(0)
  const [caretPos, setCaretPos] = useState<number | undefined>(undefined)
  const lastMultilineRef = useRef<boolean | null>(null)
  const onMultilineChangeRef = useRef(onMultilineChange)
  const normalized = useMemo(() => extractReferences(value), [value])
  const inlineActive = useMemo(() => hasInlineHighlights(normalized.text, entities), [normalized.text, entities])
  const history = useComposerHistory(normalized.text, entities, (snap) => {
    onChange(snap.value)
    onEntities(snap.entities)
    setCaretPos(undefined)
  }, composing)

  useEffect(() => {
    onMultilineChangeRef.current = onMultilineChange
  }, [onMultilineChange])

  useEffect(() => {
    if (!normalized.refs.length) return
    onEntities(mergeEntities(entities, normalized.refs))
    onChange(normalized.text)
  }, [entities, normalized, onChange, onEntities])

  function resizeTextarea(element: HTMLTextAreaElement) {
    const scroll = element.scrollTop
    element.style.height = '24px'
    const sh = element.scrollHeight
    element.style.height = `${Math.min(132, Math.max(24, sh))}px`
    if (scroll) element.scrollTop = scroll
    const isMulti = sh > 36 || element.value.includes('\n')
    if (isMulti !== lastMultilineRef.current) {
      lastMultilineRef.current = isMulti
      onMultilineChangeRef.current?.(isMulti)
    }
  }

  function change(next: string, nextCaret: number, inputType?: string) {
    const { text, refs } = extractReferences(next)
    // Cut, paste-over and soft keyboards can replace a token without a keydown.
    const current = inputType && !composing
      ? entities.filter((e) => !isEntityMentionedInline(normalized.text, e) || isEntityMentionedInline(text, e))
      : entities
    if (refs.length || current.length !== entities.length) onEntities(mergeEntities(current, refs))
    if (refs.length) {
      const pos = extractReferences(next.slice(0, nextCaret)).text.length
      setCaretPos(pos)
      requestAnimationFrame(() => textareaRef.current?.setSelectionRange(pos, pos))
    } else setCaretPos(nextCaret)
    onChange(text)
  }

  useEffect(() => {
    const el = textareaRef.current
    if (el) resizeTextarea(el)
    else {
      const isMulti = normalized.text.includes('\n')
      if (isMulti !== lastMultilineRef.current) {
        lastMultilineRef.current = isMulti
        onMultilineChangeRef.current?.(isMulti)
      }
    }
  }, [textareaRef, normalized.text])

  useEffect(() => {
    const el = textareaRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => resizeTextarea(el))
    ro.observe(el)
    return () => ro.disconnect()
  }, [textareaRef])

  const singleLinePlaceholderGuard =
    normalized.text === '' && textareaProps.rows === 1 ? 'whitespace-nowrap overflow-hidden' : ''

  return (
    <div className="weft-composer relative min-w-0 flex-1">
      <ComposerTriggerPopover
        textareaRef={textareaRef}
        anchorRef={anchorRef}
        reopenKey={reopenKey}
        value={normalized.text}
        caretPos={caretPos}
        composing={composing}
        onChange={(next) => { onChange(next); setCaretPos(undefined) }}
        disabled={disabled}
        entities={entities}
        onCaret={setCaretPos}
        onSelectMention={(items) => onEntities(mergeEntities(entities, items))}
        skillsOnly={skillsOnly}
        onSelectSlash={onSelectSlash}
        onOpenChange={updateOpen}
      />
      {!hideInlineEntities && entities.length > 0 && (
        <div className="mb-1 flex max-h-20 flex-wrap gap-1 overflow-y-auto">
          {entities.map((item, index) => (
            <EntityPill
              key={entityKey(item)}
              entity={item}
              onRemove={
                disabled
                  ? undefined
                  : () => {
                      onChange(removeEntityToken(normalized.text, item))
                      onEntities(entities.filter((_, i) => i !== index))
                    }
              }
            />
          ))}
        </div>
      )}
      <div className="relative">
        {inlineActive && !composing && (
          <ComposerInlineMirror
            value={normalized.text}
            entities={entities}
            scrollTop={scrollTop}
            className={className}
          />
        )}
        <textarea
          aria-label={textareaProps.placeholder}
          {...textareaProps}
          data-mirrored={inlineActive && !composing}
          onCompositionStart={() => setComposing(true)}
          onCompositionEnd={() => setComposing(false)}
          ref={textareaRef}
          value={normalized.text}
          disabled={disabled}
          data-testid={testId}
          onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
          onSelect={(e) => syncSelection(e.currentTarget)}
          onClick={(e) => syncSelection(e.currentTarget)}
          onKeyUp={(e) => syncSelection(e.currentTarget)}
          onChange={(e) => {
            resizeTextarea(e.currentTarget)
            setScrollTop(e.currentTarget.scrollTop)
            change(e.currentTarget.value, e.currentTarget.selectionStart, (e.nativeEvent as InputEvent).inputType)
          }}
          onKeyDown={(e) => {
            if (e.defaultPrevented || composing || e.nativeEvent.isComposing || e.keyCode === 229) return
            if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'z') {
              const handled = e.shiftKey ? history.redo() : history.undo()
              if (handled) { e.preventDefault(); return }
            }
            const { selectionStart, selectionEnd } = e.currentTarget
            if (e.key === 'Backspace' || e.key === 'Delete') {
              const atomic = resolveAtomicMentionDeletion(normalized.text, entities, e.key, selectionStart, selectionEnd)
              if (atomic) {
                e.preventDefault()
                onChange(atomic.nextValue)
                setCaretPos(atomic.nextCaret)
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
                onChange(removeEntityToken(normalized.text, removed))
                onEntities(entities.slice(0, -1))
              } else onRemoveContext?.()
            } else if (!open && e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              if (!isBareComposerTrigger(e.currentTarget.value)) onSubmit()
            } else if (!open) onKeyDown?.(e)
          }}
          className={`weft-bare-input relative z-[1] ${singleLinePlaceholderGuard} ${
            inlineActive && !composing ? 'caret-[var(--ink)] selection:bg-[var(--signal)]/20' : ''
          } ${className}`}
        />
      </div>
      {showBudget && <ContextBudgetMeter text={normalized.text} entitiesCount={entities.length} />}
    </div>
  )
}
