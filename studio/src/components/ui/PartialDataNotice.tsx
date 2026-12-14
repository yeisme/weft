import { AlertTriangle } from 'lucide-react'
import { Button } from './Button'

export interface PartialDataNoticeProps {
  body: string
  retryLabel: string
  onRetry: () => void
  testId: string
}

export function PartialDataNotice({ body, retryLabel, onRetry, testId }: PartialDataNoticeProps) {
  return (
    <div
      data-testid={testId}
      role="status"
      className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[var(--star)]/35 bg-[var(--star-bg)] px-3 py-2.5 text-xs text-[var(--ink-2)]"
    >
      <div className="flex min-w-0 items-start gap-2">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--star)]" aria-hidden="true" />
        <span>{body}</span>
      </div>
      <Button size="xs" variant="secondary" onClick={onRetry}>
        {retryLabel}
      </Button>
    </div>
  )
}
