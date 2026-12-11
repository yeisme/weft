import { FunctionSquare, Shapes, LayoutDashboard } from 'lucide-react'
import { useAgentT, type M18AgentKey } from '../../i18n/m18AgentCopy'

const PRESETS = [
  { id: 'svg', Icon: Shapes, label: 'presetSvgLabel', prompt: 'presetSvgPrompt' },
  { id: 'card', Icon: LayoutDashboard, label: 'presetCardLabel', prompt: 'presetCardPrompt' },
  { id: 'math', Icon: FunctionSquare, label: 'presetMathLabel', prompt: 'presetMathPrompt' },
] as const satisfies ReadonlyArray<{ id: string; Icon: typeof Shapes; label: M18AgentKey; prompt: M18AgentKey }>

/**
 * One quiet row under the empty thread's starter prompts: three chips that drop a format-aware
 * prompt into the composer. The prompt text teaches the agent what this app can draw (a ```svg
 * block, a ```weft-ui card, `$$` LaTeX), which the model would not otherwise know to emit.
 */
export function AgentVisualPresets({ disabled, onPick }: { disabled?: boolean; onPick: (prompt: string) => void }) {
  const agentT = useAgentT()
  return (
    <div data-testid="agent-visual-presets" className="mt-1.5 flex max-w-full flex-wrap justify-center gap-1.5 px-2">
      {PRESETS.map(({ id, Icon, label, prompt }) => (
        <button
          key={id}
          type="button"
          disabled={disabled}
          data-testid={`agent-visual-preset-${id}`}
          title={agentT(prompt)}
          onClick={() => onPick(agentT(prompt))}
          className="inline-flex cursor-pointer items-center gap-1 rounded-full px-2 py-1 text-[11px] text-[var(--ink-3)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Icon className="h-3 w-3" aria-hidden="true" />
          <span>{agentT(label)}</span>
        </button>
      ))}
    </div>
  )
}
