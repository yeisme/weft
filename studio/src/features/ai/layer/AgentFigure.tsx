import { useId } from 'react'
import type { AcpAgentDTO } from '../../../api/endpoints/acp'
import type { FigureState } from './agentNow'
import './figure.css'

/** Every Agent has its own yarn. */
const YARN: Record<string, string> = {
  'weft-byok': '#4c6385', claude: '#cc6a41', codex: '#12805f', gemini: '#6b59d3', opencode: '#475066', pi: '#b1478a', antigravity: '#0f86a0',
}
const SPARE = ['#4c6385', '#cc6a41', '#12805f', '#6b59d3', '#b1478a', '#0f86a0', '#8a6a1c'] as const

export function yarnOf(agent?: Pick<AcpAgentDTO, 'id' | 'slug' | 'kind'>): string {
  if (!agent || agent.kind === 'byok') return YARN['weft-byok']
  const slug = (agent.slug || agent.id).toLowerCase()
  const known = Object.keys(YARN).find((name) => slug.includes(name))
  if (known) return YARN[known]
  let n = 0
  for (const ch of slug) n = (n * 31 + ch.charCodeAt(0)) >>> 0
  return SPARE[n % SPARE.length]
}

/**
 * A small ball of yarn with two eyes. One shape for everything an Agent can be doing: where it looks and what the loose
 * thread does says which. The words beside it say the same, so nobody has to learn it.
 */
export function AgentFigure({ state, yarn, size = 28 }: { state: FigureState; yarn?: string; size?: number }) {
  const clip = useId()
  return (
    <span className="agent-figure" data-state={state} style={{ width: size, height: size, '--yarn': yarn ?? YARN['weft-byok'] } as React.CSSProperties} aria-hidden="true">
      <svg viewBox="0 0 32 32" fill="none">
        <path className="figure-tail" d="M22.6 24.9c1.9 3.2 5.2 3.9 7.6 1.6" />
        <g className="figure-ball">
          <clipPath id={clip}><circle cx="15" cy="15" r="12.6" /></clipPath>
          <circle cx="15" cy="15" r="12.6" fill="var(--yarn)" />
          <g clipPath={`url(#${clip})`} className="figure-wraps">
            <path d="M1.5 12.5C8 4.6 19.5 2.4 28.8 7.4" />
            <path d="M1.2 18.4C9.6 11 20.8 9.4 30 13.6" />
            <path d="M4 26.2c5.4-6.6 15.4-10.2 25-7.6" />
            <path d="M22.4 1.6c4.2 7.6 3.6 18.8-1.8 27.4" />
          </g>
          {state === 'done' ? (
            <g className="figure-smile"><path d="M8.9 16.3c1-2.5 3.6-2.5 4.6 0" /><path d="M16.5 16.3c1-2.5 3.6-2.5 4.6 0" /></g>
          ) : (
            <g className="figure-eyes"><rect x="9.7" y="12" width="3" height="5.6" rx="1.5" /><rect x="17.3" y="12" width="3" height="5.6" rx="1.5" /></g>
          )}
        </g>
      </svg>
      {(state === 'waiting' || state === 'error') && <i className="figure-mark">{state === 'waiting' ? '?' : '!'}</i>}
    </span>
  )
}
