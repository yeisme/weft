import { useState } from 'react'
import { useI18n } from '../../../i18n'
import { useGalleryT } from '../../../i18n/m18GalleryCopy'
import './place.css'

const POINTS = 'M8 1.35 10 5.5l4.55.6-3.35 3.15.85 4.5L8 11.55l-4.05 2.2.85-4.5L1.45 6.1 6 5.5Z'

/** Five stars. A press on the last one that is lit takes the rating away. */
export function Stars({ value, readOnly = false, onRate }: { value: number; readOnly?: boolean; onRate: (rating: number) => void }) {
  const g = useGalleryT()
  const zh = useI18n().locale === 'zh-CN'
  const [over, setOver] = useState(0)
  const lit = over || value
  return (
    <div role="group" aria-label={g('inspector.rating')} className="weft-stars" onPointerLeave={() => setOver(0)}>
      {[1, 2, 3, 4, 5].map((star) => (
        <button key={star} type="button" disabled={readOnly} aria-pressed={star <= value} aria-label={g('inspector.rate', { rating: star })} title={star === value ? (zh ? '再点一次取消' : 'Press again to clear') : undefined}
          data-lit={star <= lit || undefined} onPointerEnter={(e) => e.pointerType === 'mouse' && !readOnly && setOver(star)} onClick={() => { setOver(0); onRate(value === star ? 0 : star) }}>
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d={POINTS} strokeLinejoin="round" /></svg>
        </button>
      ))}
    </div>
  )
}
