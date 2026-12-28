import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight, Send } from 'lucide-react'
import { listShareSeries } from '../../api/endpoints/shareExports'
import { Sheet } from '../../components/page/Part'
import { AsyncState } from '../../components/ui/AsyncState'
import { EmptyState } from '../../components/ui/EmptyState'
import { useI18n } from '../../i18n'
import './delivery.css'
import { SeriesDetail } from './SeriesDetail'
import { shareKeys, shortDay, visibilityName } from './shareWords'

/** Everything that went out: a line each, which opens into its versions and the people who have a code. */
export function SentPanel({ readOnly, onShowWorks }: { readOnly: boolean; onShowWorks: () => void }) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const series = useQuery({ queryKey: shareKeys.series, queryFn: listShareSeries })
  const [open, setOpen] = useState('')
  const items = series.data?.items ?? []

  return (
    <AsyncState isLoading={series.isPending} error={series.isError ? series.error : undefined} onRetry={() => void series.refetch()}>
      {items.length === 0 ? (
        <EmptyState testId="sent-empty" icon={<Send size={28} strokeWidth={1.6} />} title={zh ? '还没有发出去过' : 'Nothing has been sent yet'}
          body={zh ? '在「作品」里点「导出」，发出去的每一份都记在这里。' : 'Export a work, and every share that goes out is noted here.'}
          action={{ label: zh ? '去看作品' : 'See the works', onClick: onShowWorks }} />
      ) : (
        <Sheet testId="sent-list">
          {items.map((item) => {
            const shown = open === item.id
            return (
              <div key={item.id} className="weft-sent" data-testid={`sent-${item.id}`}>
                <div className="weft-line" data-tall="">
                  <div className="weft-line-words">
                    <button type="button" className="weft-line-reach" aria-expanded={shown} onClick={() => setOpen(shown ? '' : item.id)}>{item.title}</button>
                    <small>{[visibilityName(t, item.visibility), item.latest_version ? `v${item.latest_version}` : zh ? '还没有版本' : 'no version yet', shortDay(item.updated_at, zh)].filter(Boolean).join(' · ')}</small>
                  </div>
                  <ChevronRight size={15} aria-hidden="true" className={`flex-none text-[var(--ink-3)] ${shown ? 'rotate-90' : ''}`} />
                </div>
                {shown && <div className="weft-sent-open"><SeriesDetail seriesId={item.id} visibility={item.visibility} readOnly={readOnly} /></div>}
              </div>
            )
          })}
        </Sheet>
      )}
    </AsyncState>
  )
}
