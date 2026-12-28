import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Maximize2 } from 'lucide-react'
import type { AssetDTO } from '../../../api/types.gen'
import { useI18n } from '../../../i18n'
import { pictureUrl } from '../media/mediaKind'
import { objectKind, objectRatio } from './objectKind'
import { vars } from './objectMedia'
import { ObjectThing } from './ObjectThing'
import './inspector.css'

/** The thing itself, on a stand at the top of the panel. */
export function ObjectStand({ asset, onOpen }: { asset: AssetDTO; onOpen?: () => void }) {
  const { t } = useI18n()
  const stand = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(300)
  useLayoutEffect(() => {
    const el = stand.current
    if (!el) return
    const measure = () => setWidth(el.clientWidth || 300)
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    return () => watch.disconnect()
  }, [])
  const kind = objectKind(asset)
  const ratio = objectRatio(asset, kind)
  const height = Math.min(260, width / ratio)
  return (
    <div ref={stand} className="insp-stand">
      <div className="obj" data-object={kind} style={{ ...vars({ '--h': `${height}px` }), width: height * ratio }}>
        <div className="obj-body"><ObjectThing asset={asset} kind={kind} height={height} /></div>
        {onOpen && <button type="button" className="obj-hit" aria-label={`${t('inspector.openLightbox')} · ${asset.title}`} onClick={onOpen} />}
      </div>
      {onOpen && <Maximize2 className="insp-stand-open" aria-hidden="true" />}
    </div>
  )
}

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))

/** How much of the picture is closest to each of its colours, in percent. */
export function useShares(asset: AssetDTO, palette: readonly string[]): number[] | null {
  const [found, setFound] = useState<{ of: string; shares: number[] }>()
  const url = pictureUrl(asset)
  const key = palette.join()
  useEffect(() => {
    if (!url || !key) return
    const image = new Image()
    image.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 40
      const pen = canvas.getContext('2d', { willReadFrequently: true })
      if (!pen) return
      pen.drawImage(image, 0, 0, 40, 40)
      const colors = key.split(',').map(channels)
      const count = colors.map(() => 0)
      const data = pen.getImageData(0, 0, 40, 40).data
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] < 128) continue
        let best = 0
        let close = Infinity
        colors.forEach(([r, g, b], n) => {
          const d = (data[i] - r) ** 2 * 2 + (data[i + 1] - g) ** 2 * 4 + (data[i + 2] - b) ** 2 * 3
          if (d < close) { close = d; best = n }
        })
        count[best]++
      }
      const total = count.reduce((a, b) => a + b, 0)
      if (total) setFound({ of: url + key, shares: count.map((n) => Math.round((n / total) * 100)) })
    }
    image.src = url
    return () => { image.onload = null }
  }, [key, url])
  // Never the numbers of the picture before.
  return found && found.of === url + key ? found.shares : null
}
