import { useI18nStore } from '../../../i18n'
import { labelFor } from '../../../formats/registry'
import { formatTimeSeconds } from '../media/mediaKind'
import { cssUrl, objectPicture, useHoverPosition, useTouched, vars, viewUrl, type ObjectProps } from './objectMedia'
import { framesInView, pictureAspect } from './objectKind'

/** A photograph is a print with a narrow white edge. */
export function PrintObject({ asset, height }: ObjectProps) {
  return (
    <div className="obj-print obj-face">
      <div className="obj-print-window">
        <img src={objectPicture(asset, height)} alt="" loading="lazy" decoding="async" draggable={false}
          style={pictureAspect(asset) <= 0.43 ? { objectPosition: 'top' } : undefined} />
      </div>
    </div>
  )
}

/** Vector art lies on squared paper. */
export function DrawingObject({ asset, height }: ObjectProps) {
  return (
    <div className="obj-drawing obj-face">
      <img src={objectPicture(asset, height)} alt="" loading="lazy" decoding="async" draggable={false} />
    </div>
  )
}

const INKS = ['y', 'm', 'c'] as const

/** A design file is artwork on clear film. Hovering slides its cyan, magenta and yellow plates out from behind. */
export function AcetateObject({ asset, height }: ObjectProps) {
  const zh = useI18nStore((s) => s.locale) === 'zh-CN'
  const { touched, onPointerEnter } = useTouched()
  const art = objectPicture(asset, height)
  const layers = asset.blob?.facts?.layers?.length ?? 0
  return (
    <div className="obj-pile" style={vars({ '--art': cssUrl(art) })} onPointerEnter={onPointerEnter}>
      <i className="obj-film-sheet" data-back="2" />
      <i className="obj-film-sheet" data-back="1" />
      {touched && INKS.map((ink) => <i key={ink} className="obj-plate" data-ink={ink} />)}
      <div className="obj-film-top obj-face">
        <div className="obj-art-window">
          <img className="obj-art" src={art} alt="" loading="lazy" decoding="async" draggable={false} />
        </div>
        <div className="obj-film-label">
          <span className="obj-stamp">{labelFor(asset.blob?.format)}{layers > 0 && ` · ${layers}${zh ? ' 层' : layers > 1 ? ' LAYERS' : ' LAYER'}`}</span>
          <i className="obj-mark" />
        </div>
      </div>
    </div>
  )
}

const FRAMES = Array.from({ length: 10 }, (_, i) => i)
/** At rest the window shows the film a third of the way in, where it has usually begun. */
const REST = 0.3

/** A film is a strip of itself. Moving the pointer along pulls it through the gate. */
export function FilmObject({ asset, height }: ObjectProps) {
  const b = asset.blob
  const strip = viewUrl(asset, 'strip')
  const seconds = (b?.duration_ms ?? 0) / 1000
  const frame = pictureAspect(asset, 16 / 9)
  const view = framesInView(frame) / FRAMES.length
  // The ends of the film stop at the edges of the window.
  const place = (x: number) => view / 2 + x * (1 - view)
  const show = (el: HTMLElement, x: number) => {
    el.style.setProperty('--at', String(place(x)))
    const time = el.querySelector<HTMLElement>('[data-film-time]')
    if (time) time.textContent = formatTimeSeconds(seconds * place(x))
  }
  const hover = useHoverPosition((el, x) => show(el, x), (el) => show(el, REST))
  return (
    <div className="obj-film obj-face" {...(strip && seconds > 0 ? hover : {})}
      style={vars({ '--frame': frame, '--strip': cssUrl(strip || objectPicture(asset, height)), '--at': strip ? place(REST) : 0.5 })}>
      <i className="obj-holes" data-side="top" />
      <i className="obj-holes" data-side="bottom" />
      <div className="obj-gate">
        <div className="obj-roll">
          {strip
            ? FRAMES.map((i) => <i key={i} className="obj-frame" style={{ backgroundPosition: `${(i / 9) * 100}% 0` }} />)
            : [0, 1, 2].map((i) => <i key={i} className="obj-frame" style={i === 1 ? { backgroundSize: 'cover', backgroundPosition: 'center' } : { backgroundImage: 'none' }} />)}
        </div>
      </div>
      <div className="obj-edge" data-side="top">
        <span>{asset.title}</span>
        <span data-film-time="">{seconds > 0 ? formatTimeSeconds(seconds * place(REST)) : ''}</span>
      </div>
      <div className="obj-edge" data-side="bottom">
        <span>{[b?.facts?.video_codec, b?.facts?.fps ? `${Math.round(b.facts.fps)}P` : ''].filter(Boolean).join('  ')}</span>
        <span>{seconds > 0 ? formatTimeSeconds(seconds) : ''}</span>
      </div>
    </div>
  )
}
