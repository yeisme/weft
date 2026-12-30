import { useQuery } from '@tanstack/react-query'
import { request } from '../../api/client'
import { openReviews, type Review } from '../../api/endpoints/eval'
import { useI18n } from '../../i18n'

export function ReviewHistory({ target }: { target: string }) {
  const zh = useI18n().locale === 'zh-CN'
  const query = useQuery({
    queryKey: ['target-reviews', target],
    queryFn: ({ signal }) => request<{ items: Review[] }>('/api/v1/eval/runs?target_id=' + encodeURIComponent(target), { signal }),
    retry: false,
  })
  const items = query.data?.items ?? []
  if (!items.length) return null
  return (
    <details className="mt-3 border-t border-[var(--line)] py-2 text-sm">
      <summary className="cursor-pointer py-2">{zh ? '最近评审与快照' : 'Reviews and snapshots'}</summary>
      {items.slice(0, 5).map((c) => (
        <button key={c.id} type="button" className="weft-tool w-full" onClick={() => openReviews(c.id)}>
          {c.tier} · {new Date(c.created_at).toLocaleDateString()} ·{' '}
          {c.can_rollback ? (zh ? '对比与撤回' : 'Compare and undo') : zh ? '查看' : 'View'}
        </button>
      ))}
    </details>
  )
}
