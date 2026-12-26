import { hashKey, type QueryClient, type QueryKey } from '@tanstack/react-query'

const FIRST_PAUSE_MS = 300
const LONGEST_PAUSE_MS = 3_000
const pauses = new WeakMap<QueryClient, Map<string, { again: boolean }>>()

/**
 * Asks for something again because the daemon says that it changed.
 *
 * An import brings one event for every file, and a page that comes back gets all it missed at once. The first event
 * asks right away; what follows is gathered, and the pauses grow for as long as more keeps coming.
 */
export function refreshSoon(qc: QueryClient, queryKey: QueryKey, pause = FIRST_PAUSE_MS): void {
  const waiting = pauses.get(qc) ?? new Map<string, { again: boolean }>()
  pauses.set(qc, waiting)
  const id = hashKey(queryKey)
  const known = waiting.get(id)
  if (known) {
    known.again = true
    return
  }
  const turn = { again: false }
  waiting.set(id, turn)
  void qc.invalidateQueries({ queryKey })
  setTimeout(() => {
    waiting.delete(id)
    if (turn.again) refreshSoon(qc, queryKey, Math.min(pause * 2, LONGEST_PAUSE_MS))
  }, pause)
}
