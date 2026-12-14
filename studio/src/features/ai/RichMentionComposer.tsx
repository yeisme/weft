import { useEffect, useMemo, useState, type RefObject, type TextareaHTMLAttributes } from 'react'
import { X } from 'lucide-react'
import { useI18n } from '../../i18n'
import { AgentMentionPopover } from './AgentMentionPopover'
import { renderEntityFallbackIcon } from './AgentMentionResults'
import type { AgentSlashItem } from './agentMentionData'
import { detectAgentTrigger } from './agentMentionData'
import { mergeEntities, splitEntityText, type AttachedEntity } from './agentEntities'
import { ContextBudgetMeter } from './ContextBudgetMeter'

export function EntityPill({ entity, onRemove }: { entity: AttachedEntity; onRemove?: () => void }) {
  const { t } = useI18n()
  const [failed, setFailed] = useState(false)
  const useThumb = Boolean(entity.thumbUrl) && !failed && (entity.mediaKind === 'image' || !entity.mediaKind)
  return (
    <span
      title={entity.subtitle || entity.title}
      className="inline-flex max-w-[180px] shrink-0 items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--bg-well)] px-2 py-0.5 align-middle text-[10.5px] text-[var(--ink)]"
    >
      {useThumb ? (
        <img
          src={entity.thumbUrl}
          alt=""
          onError={() => setFailed(true)}
          className="h-3.5 w-3.5 shrink-0 rounded object-cover"
        />
      ) : (
        <span className="flex shrink-0 items-center">
          {renderEntityFallbackIcon(entity)}
        </span>
      )}
      <span className="truncate">{entity.title}</span>
      {onRemove && (
        <button
          type="button"
          aria-label={`${t('common.remove')} ${entity.title}`}
          onClick={onRemove}
          className="shrink-0 rounded-full p-0.5 text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
        >
          <X className="h-2.5 w-2.5" />
        </button>
      )}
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
  const start = el ? (el.selectionStart ?? value.length) : value.length
  const end = el ? (el.selectionEnd ?? start) : value.length
  const existing = detectAgentTrigger(value, start)
  const expectedMode = token === '@' ? 'mention' : 'slash'
  if (existing && existing.mode === expectedMode && existing.query === '' && start === end) {
    el?.dispatchEvent(new CustomEvent('weft:reopen-trigger'))
    requestAnimationFrame(() => {
      const node = textareaRef.current
      if (!node) return
      node.focus()
      node.setSelectionRange(start, start)
    })
    return
  }
  let inserted: string = token
  if (token === '@') {
    const prevChar = start > 0 ? value[start - 1] : ''
    if (prevChar && !/[\s（(【[：:，,、；;>*-]/u.test(prevChar)) inserted = ` @`
  } else if (start > 0 && value[start - 1] !== '\n' && value[start - 1] !== ' ') {
    inserted = ` /`
  }
  const nextValue = value.slice(0, start) + inserted + value.slice(end)
  const nextCaret = start + inserted.length
  onChange(nextValue)
  el?.dispatchEvent(new CustomEvent('weft:reopen-trigger'))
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
  onSelectSlash: (item: AgentSlashItem, remainingText?: string) => void
  skillsOnly?: boolean
  testId: string
  onRemoveContext?: () => void
  showBudget?: boolean
  /** When true, attached entity pills are rendered externally (e.g. top rail of a two-tier composer). */
  hideInlineEntities?: boolean
  /** Optional inline footer row right below/next to the textarea. */
  showBudgetInline?: boolean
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
  const normalized = useMemo(() => extractReferences(value), [value])

  // External context actions can also prefill a legacy reference.
  useEffect(() => {
    if (!normalized.refs.length) return
    onEntities(mergeEntities(entities, normalized.refs))
    onChange(normalized.text)
  }, [entities, normalized, onChange, onEntities])

  function resizeTextarea(element: HTMLTextAreaElement) {
    element.style.height = '24px'
    element.style.height = `${Math.min(132, Math.max(24, element.scrollHeight))}px`
  }

  function change(next: string) {
    const { text, refs } = extractReferences(next)
    if (refs.length) onEntities(mergeEntities(entities, refs))
    onChange(text)
  }

  useEffect(() => {
    if (textareaRef.current) resizeTextarea(textareaRef.current)
  }, [textareaRef, normalized.text])

  return (
    <div className="relative min-w-0 flex-1">
      <AgentMentionPopover
        textareaRef={textareaRef}
        anchorRef={anchorRef}
        reopenKey={reopenKey}
        value={normalized.text}
        onChange={onChange}
        disabled={disabled}
        onSelectMention={(item) => onEntities(mergeEntities(entities, [item]))}
        skillsOnly={skillsOnly}
        onSelectSlash={onSelectSlash}
        onOpenChange={(next) => {
          setOpen(next)
          onOpenChange?.(next)
        }}
      />
      {!hideInlineEntities && entities.length > 0 && (
        <div className="mb-1 flex max-h-20 flex-wrap gap-1 overflow-y-auto">
          {entities.map((item, index) => (
            <EntityPill
              key={`${item.kind}:${item.id}`}
              entity={item}
              onRemove={disabled ? undefined : () => onEntities(entities.filter((_, i) => i !== index))}
            />
          ))}
        </div>
      )}
      <textarea
        {...textareaProps}
        ref={textareaRef}
        value={normalized.text}
        disabled={disabled}
        data-testid={testId}
        onChange={(e) => {
          resizeTextarea(e.currentTarget)
          change(e.currentTarget.value)
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.keyCode === 229) return
          const { selectionStart, selectionEnd } = e.currentTarget
          if (e.key === 'Backspace' && selectionStart === 0 && selectionEnd === 0 && (entities.length || onRemoveContext)) {
            e.preventDefault()
            if (entities.length) onEntities(entities.slice(0, -1))
            else onRemoveContext?.()
          } else if (!open && e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault()
            onSubmit()
          } else if (!open) onKeyDown?.(e)
        }}
        className={`weft-bare-input ${className}`}
      />
      {showBudget && <ContextBudgetMeter text={normalized.text} entitiesCount={entities.length} />}
    </div>
  )
}
