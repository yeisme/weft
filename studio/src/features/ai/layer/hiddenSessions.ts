const HIDDEN_SESSIONS_KEY = 'weft-hidden-agent-sessions'
/** Conversations that were taken off the list before Weft could delete them. They stay off it. */
export function readHiddenSessions(): string[] {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(HIDDEN_SESSIONS_KEY) : null
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : []
  } catch { return [] }
}
