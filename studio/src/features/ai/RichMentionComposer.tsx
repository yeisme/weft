import { useEffect, useMemo, useState, type RefObject, type TextareaHTMLAttributes } from 'react'
import { CheckSquare, File, Folder, Hash, Layers, LayoutGrid, X } from 'lucide-react'
import { useI18n } from '../../i18n'
import { AgentMentionPopover } from './AgentMentionPopover'
import type { AgentSlashItem } from './agentMentionData'
import { mergeEntities, splitEntityText, type AttachedEntity } from './agentEntities'
import { ContextBudgetMeter } from './ContextBudgetMeter'

const icons = { asset: File, task: CheckSquare, tag: Hash, project: Folder, module: Layers, topic: LayoutGrid }

export function EntityPill({ entity, onRemove }: { entity: AttachedEntity; onRemove?: () => void }) {
  const { t } = useI18n()
  const Icon = icons[entity.kind]
  const [failed, setFailed] = useState(false)
  return (
    <span title={entity.subtitle || entity.title} className="inline-flex max-w-full items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--bg-well)] px-2 py-0.5 align-middle text-[11px] text-[var(--ink)]">
      {entity.thumbUrl && !failed ? (
        <img src={entity.thumbUrl} alt="" onError={() => setFailed(true)} className="h-4 w-4 shrink-0 rounded object-cover" />
      ) : <Icon aria-hidden className="h-3 w-3 shrink-0 text-[var(--ink-2)]" />}
      <span className="truncate">{entity.title}</span>
      {onRemove && (
        <button type="button" aria-label={`${t('common.remove')} ${entity.title}`} onClick={onRemove} className="shrink-0 rounded-full p-0.5 hover:bg-[var(--bg-hover)]">
          <X className="h-3 w-3" />
        </button>
      )}
    </span>
  )
}

interface Props extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange' | 'onSubmit'> {
  value: string
  onChange: (value: string) => void
  entities: AttachedEntity[]
  onEntities: (entities: AttachedEntity[]) => void
  textareaRef: RefObject<HTMLTextAreaElement | null>
  onSubmit: () => void
  onOpenChange?: (open: boolean) => void
  onSelectSlash: (item: AgentSlashItem, remainingText?: string) => void
  skillsOnly?: boolean
  testId: string
  onRemoveContext?: () => void
  showBudget?: boolean
}

function extractReferences(value: string) {
  const parts = splitEntityText(value)
  const refs = parts.filter((p): p is AttachedEntity => typeof p !== 'string')
  return { refs, text: parts.filter((p) => typeof p === 'string').join('') }
}

export function RichMentionComposer({
  value, onChange, entities, onEntities, textareaRef, onSubmit, onOpenChange, onSelectSlash,
  skillsOnly, testId, onRemoveContext, showBudget = true, onKeyDown, disabled, ...textareaProps
}: Props) {
  const [open, setOpen] = useState(false)
  const normalized = useMemo(() => extractReferences(value), [value])
  // External context actions can also prefill a legacy reference.
  useEffect(() => {
    if (!normalized.refs.length) return
    onEntities(mergeEntities(entities, normalized.refs))
    onChange(normalized.text)
  }, [entities, normalized, onChange, onEntities])

  function change(next: string) {
    const { text, refs } = extractReferences(next)
    if (refs.length) onEntities(mergeEntities(entities, refs))
    onChange(text)
  }
  return (
    <div className="relative min-w-0 flex-1">
      <AgentMentionPopover
        textareaRef={textareaRef} value={normalized.text} onChange={onChange} disabled={disabled}
        onSelectMention={(item) => onEntities(mergeEntities(entities, [item]))}
        skillsOnly={skillsOnly} onSelectSlash={onSelectSlash}
        onOpenChange={(next) => { setOpen(next); onOpenChange?.(next) }}
      />
      {entities.length > 0 && (
        <div className="mb-1 flex max-h-20 flex-wrap gap-1 overflow-y-auto">
          {entities.map((item, index) => (
            <EntityPill key={`${item.kind}:${item.id}`} entity={item} onRemove={disabled ? undefined : () => onEntities(entities.filter((_, i) => i !== index))} />
          ))}
        </div>
      )}
      <textarea
        {...textareaProps} ref={textareaRef} value={normalized.text} disabled={disabled} data-testid={testId}
        onChange={(e) => change(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return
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
      />
      {showBudget && <ContextBudgetMeter text={normalized.text} entitiesCount={entities.length} />}
    </div>
  )
}
