import { useEffect, useRef, useState } from 'react'
import { Check, FunctionSquare, LayoutDashboard, Shapes, SlidersHorizontal, X } from 'lucide-react'
import { Tooltip } from '../../components/ui/Tooltip'
import { useI18n, type StudioLocale } from '../../i18n'
import { m18AgentCopy, translateAgentCopy, type M18AgentKey } from '../../i18n/m18AgentCopy'

export type AgentOutputFormat = 'svg' | 'card' | 'math'

export interface OutputFormatSpec {
  id: AgentOutputFormat
  Icon: typeof Shapes
  labelKey: M18AgentKey
  promptKey: M18AgentKey
}

export const OUTPUT_FORMAT_SPECS: readonly OutputFormatSpec[] = [
  { id: 'svg', Icon: Shapes, labelKey: 'presetSvgLabel', promptKey: 'presetSvgPrompt' },
  { id: 'card', Icon: LayoutDashboard, labelKey: 'presetCardLabel', promptKey: 'presetCardPrompt' },
  { id: 'math', Icon: FunctionSquare, labelKey: 'presetMathLabel', promptKey: 'presetMathPrompt' },
] as const

export function getOutputFormatSpec(format: AgentOutputFormat): OutputFormatSpec {
  return OUTPUT_FORMAT_SPECS.find((item) => item.id === format) ?? OUTPUT_FORMAT_SPECS[0]
}

export function getOutputFormatLabel(format: AgentOutputFormat, locale: StudioLocale): string {
  return translateAgentCopy(locale, getOutputFormatSpec(format).labelKey)
}

export function getOutputFormatInstruction(format: AgentOutputFormat, locale: StudioLocale): string {
  return translateAgentCopy(locale, getOutputFormatSpec(format).promptKey)
}

/**
 * Appends the hidden format schema instruction to the outgoing API prompt without polluting
 * the user's visible composer input.
 */
export function appendOutputFormatInstruction(
  prompt: string,
  format: AgentOutputFormat | null | undefined,
  locale: StudioLocale,
): string {
  if (!format) return prompt
  const instruction = getOutputFormatInstruction(format, locale)
  const clean = prompt.trim()
  if (!clean) return instruction
  if (clean.includes(instruction)) return clean
  return `${clean}\n\n${instruction}`
}

/**
 * Splits a persisted user message into clean user text plus any appended structured output
 * format badge, so the thread bubble never echoes raw schema instructions back to the user.
 */
export function splitUserPromptOutputFormat(markdown: string): {
  body: string
  format: AgentOutputFormat | null
} {
  const trimmed = markdown.trim()
  if (!trimmed) return { body: markdown, format: null }
  for (const spec of OUTPUT_FORMAT_SPECS) {
    for (const loc of ['zh-CN', 'en'] as const) {
      const suffix = m18AgentCopy[loc][spec.promptKey]
      if (trimmed === suffix) return { body: '', format: spec.id }
      for (const sep of ['\n\n', '\n']) {
        if (trimmed.endsWith(sep + suffix)) {
          return {
            body: trimmed.slice(0, trimmed.length - suffix.length - sep.length).trimEnd(),
            format: spec.id,
          }
        }
      }
    }
  }
  return { body: markdown, format: null }
}

export function OutputFormatChip({
  format,
  disabled = false,
  onRemove,
}: {
  format: AgentOutputFormat
  disabled?: boolean
  onRemove?: () => void
}) {
  const { locale, t } = useI18n()
  const { Icon } = getOutputFormatSpec(format)
  const label = getOutputFormatLabel(format, locale)
  const prefix = locale === 'zh-CN' ? '格式：' : 'Format: '
  return (
    <span
      data-testid={`output-format-chip-${format}`}
      className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--signal-border)] bg-[var(--signal-bg)] py-0.5 pl-2 pr-1 text-[11px] font-medium text-[var(--signal)]"
    >
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>{prefix}{label}</span>
      {onRemove && (
        <button
          type="button"
          disabled={disabled}
          data-testid={`output-format-chip-remove-${format}`}
          aria-label={`${t('common.remove')} ${label}`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={onRemove}
          className="cursor-pointer rounded-full p-0.5 text-[var(--signal)]/80 hover:bg-[var(--bg-hover)] hover:text-[var(--signal)] disabled:opacity-40"
        >
          <X className="h-2.5 w-2.5" />
        </button>
      )}
    </span>
  )
}

export function OutputFormatBadge({ format }: { format: AgentOutputFormat }) {
  const { locale } = useI18n()
  const { Icon } = getOutputFormatSpec(format)
  const label = getOutputFormatLabel(format, locale)
  const prefix = locale === 'zh-CN' ? '格式：' : 'Format: '
  return (
    <span
      data-testid={`user-msg-format-${format}`}
      className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-[var(--bg-surface)] px-2 py-0.5 text-[10px] font-medium text-[var(--ink-2)]"
    >
      <Icon className="h-2.5 w-2.5 shrink-0 text-[var(--signal)]" aria-hidden="true" />
      <span>{prefix}{label}</span>
    </span>
  )
}

export function OutputFormatPicker({
  value,
  onChange,
  disabled = false,
  testIdPrefix,
}: {
  value: AgentOutputFormat | null
  onChange: (next: AgentOutputFormat | null) => void
  disabled?: boolean
  testIdPrefix: 'drawer' | 'floating'
}) {
  const { locale } = useI18n()
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const isZh = locale === 'zh-CN'
  const activeSpec = value ? getOutputFormatSpec(value) : null
  const ActiveIcon = activeSpec ? activeSpec.Icon : SlidersHorizontal
  const btnLabel = isZh ? '输出格式' : 'Output format'

  useEffect(() => {
    if (!open) return
    const menu = menuRef.current
    const options = menu?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')
    const selected = menu?.querySelector<HTMLButtonElement>('[aria-checked="true"]') ?? options?.[0]
    selected?.focus({ preventScroll: true })
    const onDown = (e: Event) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        setOpen(false)
        triggerRef.current?.focus()
        return
      }
      if (!options?.length || !menu?.contains(e.target as Node)) return
      const index = Array.from(options).indexOf(document.activeElement as HTMLButtonElement)
      const count = options.length
      const next = e.key === 'ArrowDown' ? (index + 1) % count
        : e.key === 'ArrowUp' ? (index - 1 + count) % count
          : e.key === 'Home' ? 0 : e.key === 'End' ? count - 1 : -1
      if (next >= 0) {
        e.preventDefault()
        options[next]?.focus()
      }
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey, true)
    document.addEventListener('focusin', onDown)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey, true)
      document.removeEventListener('focusin', onDown)
    }
  }, [open])

  return (
    <div ref={wrapRef} className="relative shrink-0">
      <Tooltip label={btnLabel}>
        <button
          type="button"
          disabled={disabled}
          data-testid={`${testIdPrefix}-format-btn`}
          aria-label={btnLabel}
          aria-expanded={open}
          aria-haspopup="menu"
          ref={triggerRef}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setOpen((v) => !v)}
          className={`flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors disabled:opacity-35 ${
            value
              ? 'bg-[var(--signal-bg)] text-[var(--signal)]'
              : 'text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
          }`}
        >
          <ActiveIcon className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </Tooltip>
      {open && (
        <div
          role="menu"
          ref={menuRef}
          aria-label={btnLabel}
          data-popover-open="true"
          data-testid={`${testIdPrefix}-format-menu`}
          className={`weft-popover-enter weft-popover absolute bottom-[calc(100%+8px)] z-[var(--z-popover)] min-w-[148px] rounded-[var(--radius-card)] p-1 ${testIdPrefix === 'drawer' ? 'left-1/2 -translate-x-1/2' : 'right-0'}`}
        >
          <div className="px-2 py-1 text-[10px] font-medium text-[var(--ink-3)]">
            {btnLabel}
          </div>
          {OUTPUT_FORMAT_SPECS.map(({ id, Icon }) => {
            const selected = value === id
            const label = getOutputFormatLabel(id, locale)
            return (
              <button
                key={id}
                type="button"
                role="menuitemradio"
                aria-checked={selected}
                data-testid={`${testIdPrefix}-format-option-${id}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onChange(selected ? null : id)
                  setOpen(false)
                }}
                className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-[var(--radius-control-sm)] px-2 py-1.5 text-left text-[11px] transition-colors ${
                  selected
                    ? 'bg-[var(--bg-active)] font-medium text-[var(--ink)]'
                    : 'text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
                }`}
              >
                <span className="flex items-center gap-1.5">
                  <Icon className={`h-3.5 w-3.5 ${selected ? 'text-[var(--signal)]' : 'text-[var(--ink-3)]'}`} aria-hidden="true" />
                  <span>{label}</span>
                </span>
                {selected && <Check className="h-3 w-3 text-[var(--signal)]" aria-hidden="true" />}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
