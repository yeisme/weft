import { formatActionError } from '../api/errorMessage'
import { StepGone } from './undoStore'

/** What to say when a step could not be taken back or done again. */
export function undoTrouble(err: unknown, fallback: string) {
  return err instanceof StepGone ? { tone: 'info' as const, title: err.message } : { tone: 'error' as const, ...formatActionError(err, fallback) }
}
