import { FunctionSquare, LayoutDashboard, Shapes, X } from 'lucide-react'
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
      className="weft-context-chip inline-flex shrink-0 items-center gap-1.5 pl-2 pr-1 text-[12px]"
    >
      <Icon className="h-3.5 w-3.5 shrink-0 text-[var(--ink-3)]" aria-hidden="true" />
      <span>{prefix}{label}</span>
      {onRemove && (
        <button
          type="button"
          disabled={disabled}
          data-testid={`output-format-chip-remove-${format}`}
          aria-label={`${t('common.remove')} ${label}`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={onRemove}
          className="cursor-pointer rounded-full p-1 text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] disabled:opacity-40"
        >
          <X className="h-3 w-3" aria-hidden="true" />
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
      className="mt-1 inline-flex items-center gap-1.5 text-[12px] leading-[18px] text-[var(--ink-3)]"
    >
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>{prefix}{label}</span>
    </span>
  )
}
