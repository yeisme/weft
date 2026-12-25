import { useEffect, useState } from 'react'
import { Play } from 'lucide-react'
import { labelFor } from '../../../formats/registry'
import { useI18nStore } from '../../../i18n'
import { formatTimeSeconds } from '../media/mediaKind'
import { cssUrl, objectPicture, useHoverPosition, useTouched, vars, viewUrl, type ObjectProps } from './objectMedia'
import { objectText, pictureAspect } from './objectKind'

function Picture({ asset, height, className = 'obj-fill' }: ObjectProps & { className?: string }) {
  return (
    <img className={className} src={objectPicture(asset, height)} alt="" loading="lazy" decoding="async" draggable={false}
      style={pictureAspect(asset) <= 0.43 ? { objectPosition: 'top' } : undefined} />
  )
}

/** A photograph is the tile. Nothing around it. */
export function PhotoObject(props: ObjectProps) {
  return <div className="obj-face obj-picture"><Picture {...props} /></div>
}

/** Vector art keeps its own edges, so it stands on a plain ground with room around it. */
export function VectorObject(props: ObjectProps) {
  return <div className="obj-face obj-ground obj-vector"><Picture {...props} className="obj-fit" /></div>
}

/** A design file is its picture, with the number of layers it still has. */
export function DesignObject(props: ObjectProps) {
  const zh = useI18nStore((s) => s.locale) === 'zh-CN'
  const layers = props.asset.blob?.facts?.layers?.length ?? 0
  return (
    <div className="obj-face obj-picture">
      <Picture {...props} />
      <span className="obj-tag">{[labelFor(props.asset.blob?.format), layers > 0 && (zh ? `${layers} 层` : `${layers} layers`)].filter(Boolean).join(' · ')}</span>
    </div>
  )
}

const FRAMES = 10

/** A film plays under the pointer: moving along the tile runs through it from the first to the last frame. */
export function VideoObject({ asset, height }: ObjectProps) {
  const strip = viewUrl(asset, 'strip')
  const seconds = (asset.blob?.duration_ms ?? 0) / 1000
  const { touched, onPointerEnter } = useTouched()
  const hover = useHoverPosition((el, x) => {
    el.dataset.scrub = 'true'
    el.style.setProperty('--at', String(x))
    el.style.setProperty('--frame', `${(Math.min(FRAMES - 1, Math.floor(x * FRAMES)) / (FRAMES - 1)) * 100}%`)
    const time = el.querySelector<HTMLElement>('[data-film-time]')
    if (time) time.textContent = formatTimeSeconds(seconds * x)
  }, (el) => {
    delete el.dataset.scrub
    const time = el.querySelector<HTMLElement>('[data-film-time]')
    if (time) time.textContent = formatTimeSeconds(seconds)
  })
  return (
    <div className="obj-face obj-picture obj-video" onPointerEnter={onPointerEnter} {...(strip && seconds > 0 ? hover : {})}>
      <Picture asset={asset} height={height} />
      {touched && strip && <i className="obj-frames" style={vars({ '--strip': cssUrl(strip) })} />}
      {seconds > 0 && <span className="obj-tag"><Play className="h-2.5 w-2.5 fill-current" aria-hidden="true" /><span data-film-time="">{formatTimeSeconds(seconds)}</span></span>}
      <i className="obj-line" />
    </div>
  )
}

const VIEWS = 24

/** A model turns with the pointer. */
export function ModelObject({ asset, height }: ObjectProps) {
  const turn = viewUrl(asset, 'turntable')
  const { touched, onPointerEnter } = useTouched()
  const [ready, setReady] = useState(false)
  useEffect(() => {
    if (!touched || !turn) return
    const image = new Image()
    image.onload = () => setReady(true)
    image.src = turn
    return () => { image.onload = null }
  }, [touched, turn])
  const hover = useHoverPosition((el, x) => {
    const view = (Math.round(x * VIEWS) + VIEWS) % VIEWS
    el.style.setProperty('--view', `${((view % 6) / 5) * 100}% ${(Math.floor(view / 6) / 3) * 100}%`)
    el.dataset.turning = 'true'
  }, (el) => { delete el.dataset.turning })
  return (
    <div className="obj-face obj-ground obj-model" onPointerEnter={onPointerEnter} {...(ready ? hover : {})} style={vars({ '--sheet-turn': cssUrl(turn) })}>
      <Picture asset={asset} height={height} className="obj-fit" />
      {ready && <i className="obj-turn" />}
    </div>
  )
}

/** A document is its first page. Hovering pulls the next one out from behind it. */
export function BookObject({ asset, height }: ObjectProps) {
  const zh = useI18nStore((s) => s.locale) === 'zh-CN'
  const pages = asset.blob?.facts?.pages ?? 0
  const text = objectText(asset)
  return (
    <div className="obj-face obj-ground obj-book" style={vars({ '--page': pictureAspect(asset, 0.72) })}>
      <div className="obj-page" data-back="" aria-hidden="true">{text}</div>
      <div className="obj-page"><Picture asset={asset} height={height} /></div>
      {pages > 0 && <span className="obj-tag">{zh ? `${pages} 页` : `${pages} pp.`}</span>}
    </div>
  )
}

/** A deck is its first slide, with the next ones looking out above it. */
export function SlidesObject({ asset, height }: ObjectProps) {
  const zh = useI18nStore((s) => s.locale) === 'zh-CN'
  const slides = asset.blob?.facts?.slides ?? 0
  return (
    <div className="obj-face obj-ground obj-slides" style={vars({ '--page': pictureAspect(asset, 16 / 9) })}>
      <i className="obj-page" data-back="2" />
      <i className="obj-page" data-back="1" />
      <div className="obj-page"><Picture asset={asset} height={height} /></div>
      {slides > 0 && <span className="obj-tag">{zh ? `${slides} 张` : `${slides} slides`}</span>}
    </div>
  )
}
