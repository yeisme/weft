import type { ReactNode } from 'react'
import { AlertTriangle } from 'lucide-react'
import { useCraftT } from '../../i18n/m18CraftCopy'
import { EmptyState } from './EmptyState'
import { Skeleton } from './Skeleton'

export interface AsyncStateProps {
  isLoading: boolean
  error?: unknown
  onRetry?: () => void
  children: ReactNode
  skeleton?: ReactNode
  className?: string
}

export function AsyncState({
  isLoading,
  error,
  onRetry,
  children,
  skeleton,
  className = '',
}: AsyncStateProps) {
  const t = useCraftT()

  if (isLoading) {
    return (
      <div aria-busy="true" className={`min-h-32 ${className}`} data-testid="async-state-loading">
        {skeleton ?? (
          <div className="space-y-3 rounded-[var(--radius-card)] bg-[var(--bg-surface)] p-4">
            <Skeleton shape="line" w="35%" h={14} />
            <Skeleton shape="line" lines={3} h={11} />
            <Skeleton shape="block" h={88} />
          </div>
        )}
      </div>
    )
  }

  if (error) {
    return (
      <EmptyState
        variant="error"
        testId="async-state-error"
        className={className}
        icon={<AlertTriangle className="h-4 w-4" />}
        title={t('errorTitle')}
        body={t('errorBody')}
        action={onRetry ? { label: t('retry'), onClick: onRetry, variant: 'secondary' } : undefined}
      />
    )
  }

  return <>{children}</>
}
