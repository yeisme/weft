import { useI18n } from '../../i18n'
import { useAgentT } from '../../i18n/m18AgentCopy'
import {
  OUTPUT_FORMAT_SPECS,
  type AgentOutputFormat,
} from './OutputFormatChips'

/**
 * Quiet structured output-format toggle row beneath the empty-thread starter actions.
 * Clicking attaches a removable OutputFormatChip in the composer instead of dumping
 * raw schema prompt instructions into the user's visible input.
 */
export function AgentVisualPresets({
  disabled,
  activeFormat = null,
  onSelectFormat,
  onPick,
}: {
  disabled?: boolean
  activeFormat?: AgentOutputFormat | null
  onSelectFormat?: (format: AgentOutputFormat | null) => void
  onPick?: (prompt: string) => void
}) {
  const { locale } = useI18n()
  const agentT = useAgentT()
  return (
    <div data-testid="agent-visual-presets" className="mt-4 border-t border-[var(--line)] pt-3">
      <div className="mb-1.5 px-1 text-[11px] font-medium text-[var(--ink-3)]">
        {locale === 'zh-CN' ? '输出格式' : 'Output format'}
      </div>
      <div className="weft-preset-options flex flex-wrap items-center gap-1">
        {OUTPUT_FORMAT_SPECS.map(({ id, Icon, labelKey, promptKey }) => {
          const active = activeFormat === id
          return (
            <button
              key={id}
              type="button"
              disabled={disabled}
              aria-pressed={active}
              data-testid={`agent-visual-preset-${id}`}
              onClick={() => {
                if (onSelectFormat) onSelectFormat(active ? null : id)
                else onPick?.(agentT(promptKey))
              }}
              className={`inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-[var(--radius-control-sm)] px-2 text-[11px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] disabled:cursor-not-allowed disabled:opacity-50 ${
                active
                  ? 'bg-[var(--signal-bg)] font-medium text-[var(--signal)]'
                  : 'text-[var(--ink-2)] enabled:hover:bg-[var(--bg-hover)] enabled:hover:text-[var(--ink)]'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{agentT(labelKey)}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
