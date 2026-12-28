import { useState, type ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { useI18n } from '../../i18n'

/** The newest of a long list, and the way to the rest. */
export function Shortened<T>({ items, first, children }: { items: readonly T[]; first: number; children: (item: T) => ReactNode }) {
  const [all, setAll] = useState(false)
  const zh = useI18n().locale === 'zh-CN'
  return (
    <>
      {(all ? items : items.slice(0, first)).map((item) => children(item))}
      {items.length > first && (
        <button type="button" className="weft-more" aria-expanded={all} onClick={() => setAll((now) => !now)}>
          <span>{all ? (zh ? '收起' : 'Show fewer') : zh ? `看全部 ${items.length} 条` : `Show all ${items.length}`}</span>
          <ChevronRight size={13} strokeWidth={2.2} aria-hidden="true" />
        </button>
      )}
    </>
  )
}
