import type { AgentProviderKind } from '../../api/types.gen'

/**
 * Offline fallbacks for the model menu and model selects. They are hints shown when a live
 * catalogue is unavailable (no key yet, provider without `/models`, agent that does not report
 * models) — never a gate: the saved default model is always listed first and any model ID can
 * still be typed. Keep every ID in this one file so it is easy to refresh.
 *
 * Only IDs that are known to be stable are listed. OpenAI, Gemini and OpenAI-compatible endpoints
 * have no preset on purpose: their live catalogue is the source of truth.
 */
export const PROVIDER_MODEL_PRESETS: Record<AgentProviderKind, readonly string[]> = {
  anthropic: ['claude-fable-5-2', 'claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'],
  openai: [],
  gemini: [],
  openai_compatible: [],
}

export function providerModelPresets(kind: AgentProviderKind | undefined): readonly string[] {
  return kind ? PROVIDER_MODEL_PRESETS[kind] ?? [] : []
}

/** `claude` and `codex` are the only headless CLIs Weft can pass `--model` to. */
export function cliExecutable(command: string): string {
  return (command.trim().split(/[/\\]/).pop() ?? '').replace(/\.exe$/i, '').toLowerCase()
}

/** Aliases the Claude Code CLI resolves itself; Codex takes whatever its own config accepts. */
export function cliModelPresets(command: string): readonly string[] {
  return cliExecutable(command) === 'claude' ? ['opus', 'sonnet', 'haiku'] : []
}
