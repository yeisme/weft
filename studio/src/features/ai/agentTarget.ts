import type { AcpAgentDTO } from '../../api/endpoints/acp'

/** What a prompt is sent to: an agent, and for BYOK agents a provider, plus an optional model. */
export type AgentTarget = { agent_id: string; provider_id?: string; model?: string }
export type HistoryDecision = 'continue' | 'fresh' | 'cancel'
export const targetKey = (id: string | null) => ['agentTarget', id] as const

/** Which agents accept a model override (mirrors the daemon's `headlessModelArgs` / ACP negotiation). */
export function supportsModel(kind: AcpAgentDTO['kind'], command: string) {
  return kind === 'byok' || kind === 'acp_stdio' ||
    (kind === 'headless_cli' && /^(codex|claude)(\.exe)?$/i.test(command.trim().split(/[/\\]/).pop() ?? ''))
}
