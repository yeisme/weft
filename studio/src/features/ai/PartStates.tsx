import { AlertTriangle } from 'lucide-react'
import { Say } from '../../components/page/Part'
import { Button } from '../../components/ui/Button'
import { Skeleton } from '../../components/ui/Skeleton'
import { useI18n } from '../../i18n'

/** One part of a page could not be read. The others stay. */
export function QueryError({ testId, onRetry }: { testId: string; onRetry: () => void }) {
  const { t } = useI18n()
  return (
    <div className="py-2.5">
      <Say tone="bad" role="status" testId={testId} icon={<AlertTriangle size={15} aria-hidden="true" />}>
        <span>{t('ai.dataUnavailable')}</span>
        <Button size="xs" onClick={onRetry}>{t('ai.retryData')}</Button>
      </Say>
    </div>
  )
}

export function PartLoading() {
  return <div className="py-3" aria-busy="true"><Skeleton shape="line" lines={3} h={11} /></div>
}
