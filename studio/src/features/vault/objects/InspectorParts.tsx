import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Check, Copy, Maximize2, Search } from 'lucide-react'
import type { AssetDTO } from '../../../api/types.gen'
import { formatActionError } from '../../../api/errorMessage'
import { host } from '../../../host'
import { useI18n } from '../../../i18n'
import { factRows } from '../../../i18n/formatCopy'
import { useUIStore } from '../../../state/ui'
import { fileSize } from '../FileCard'
import { pictureUrl } from '../media/mediaKind'
import { formatName, headFacts } from './objectFacts'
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
  const height = Math.min(178, (width - 56) / ratio)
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
function useShares(asset: AssetDTO, palette: readonly string[]): number[] | null {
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

/** The colours of a picture as overlapping paint chips. A click copies one, the loupe finds more of it. */
export function PaintChips({ asset, onFilterByColor }: { asset: AssetDTO; onFilterByColor?: (hex: string) => void }) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const palette = (asset.blob?.palette ?? []).slice(0, 6)
  const shares = useShares(asset, palette)
  const [copied, setCopied] = useState('')
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(''), 1300)
    return () => clearTimeout(timer)
  }, [copied])
  if (palette.length === 0) return null
  const copy = async (hex: string) => {
    try {
      await host.copyText(hex.toUpperCase())
      setCopied(hex)
    } catch (err) {
      useUIStore.getState().pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
    }
  }
  return (
    <section className="insp-chips" aria-label={zh ? '颜色' : 'Colours'}>
      {palette.map((hex, i) => (
        <span key={hex} className="insp-chip" style={vars({ '--c': hex })}>
          <button type="button" onClick={() => void copy(hex)} aria-label={zh ? `复制 ${hex}` : `Copy ${hex}`}>
            <i>{copied === hex && <Check className="h-3.5 w-3.5" />}</i>
            <b>{hex.slice(1).toUpperCase()}</b>
            <span>{shares ? `${shares[i]}%` : ' '}</span>
          </button>
          {onFilterByColor && (
            <button type="button" className="insp-chip-find" onClick={() => onFilterByColor(hex)} aria-label={zh ? `找相近颜色 ${hex}` : `Find colours like ${hex}`} title={zh ? '找相近颜色' : 'Find similar colours'}>
              <Search className="h-3 w-3" />
            </button>
          )}
        </span>
      ))}
      <span role="status" className="sr-only">{copied ? t('common.copied') : ''}</span>
    </section>
  )
}

/** What the file says about itself, on one card: the telling numbers large, the rest as rows. */
export function PropertyCard({ asset }: { asset: AssetDTO }) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const b = asset.blob
  const head = headFacts(asset, zh)
  const seen = new Set(head.map(([value]) => value.replace(/[^\w.]/g, '')))
  const hidden = zh ? ['首表', '光圈', '快门速度', '感光度', '焦距（毫米）'] : ['First rows', 'Aperture', 'Shutter speed', 'ISO', 'Focal length (mm)']
  const rows = [
    [zh ? '格式' : 'Format', formatName(asset)],
    [zh ? '大小' : 'Size', fileSize(b?.size ?? 0)],
    [zh ? '尺寸' : 'Dimensions', b?.width && b.height ? `${b.width} × ${b.height}` : ''],
    ...factRows(b?.facts, locale).filter(({ label, text }) => !hidden.includes(label) && !seen.has(text.replace(/[^\w.]/g, '')) && !text.includes('\n')).map(({ label, text }) => [label, text]),
    [zh ? '收入时间' : 'Added', asset.created_at.slice(0, 16).replace('T', ' ')],
  ].filter(([, value]) => value)
  const sha = b?.sha256 || asset.blob_sha256
  return (
    <section className="insp-card" data-testid="asset-spec-card">
      {head.length > 0 && <div className="insp-head">{head.slice(0, 4).map(([value, label]) => <p key={label}><b>{value}</b><span>{label}</span></p>)}</div>}
      <dl>{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd title={value}>{value}</dd></div>)}
        {sha && (
          <div>
            <dt>SHA-256</dt>
            <dd><button type="button" data-testid="spec-copy-sha-btn" onClick={() => void host.copyText(sha).then(() => useUIStore.getState().pushToast({ tone: 'success', title: t('common.copied') }))}>
              <code>{sha.slice(0, 8)}…{sha.slice(-6)}</code><Copy className="h-3 w-3" />
            </button></dd>
          </div>
        )}
      </dl>
    </section>
  )
}
