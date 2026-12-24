import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Pause, Play } from 'lucide-react'
import { audioLibraryQuery } from '../../../api/endpoints/audio'
import { labelFor } from '../../../formats/registry'
import { useI18nStore } from '../../../i18n'
import { useLibraryCraftT } from '../../../i18n/libraryCraftCopy'
import { useAudioPlayerStore } from '../../../state/audioPlayerStore'
import { deterministicPeaks, resamplePeaks, trackFromAsset } from '../../music/audioPeaks'
import { fileSize } from '../FileCard'
import { formatDurationMs, pictureUrl } from '../media/mediaKind'
import { cssUrl, objectPicture, paperTint, useHoverPosition, useTouched, vars, viewUrl, type ObjectProps } from './objectMedia'
import { objectText } from './objectKind'

const BARS = 44

/** Sound is a record in its sleeve. A recording without a cover carries its own waveform. */
export function SleeveObject({ asset, height }: ObjectProps) {
  const { lct } = useLibraryCraftT()
  const cover = pictureUrl(asset) ? objectPicture(asset, height) : ''
  const { data: found } = useQuery({
    ...audioLibraryQuery, retry: false, select: (library) => library.tracks?.find((t) => t.asset_id === asset.id),
  })
  const track = found ?? trackFromAsset(asset)
  const playing = useAudioPlayerStore((s) => s.playing && s.currentTrack()?.asset_id === asset.id)
  const peaks = cover ? [] : resamplePeaks(track.waveform_peaks, BARS) ?? deterministicPeaks(asset.blob_sha256 || asset.id, BARS)
  return (
    <div className="contents" data-playing={playing || undefined}>
      <div className="obj-disc" style={vars({ '--label': asset.blob?.palette?.[1] ?? asset.blob?.palette?.[0] ?? '#b8553a' })} />
      <div className="obj-sleeve obj-face">
        {cover ? <img className="obj-art" src={cover} alt="" loading="lazy" decoding="async" draggable={false} /> : (
          <div className="obj-sleeve-plain" style={vars({ '--tint': paperTint(asset.id) })}>
            <b className="line-clamp-2">{asset.title}</b>
            <svg viewBox={`0 0 ${BARS * 4 - 1.6} 40`} preserveAspectRatio="none" aria-hidden="true">
              {peaks.map((p, i) => <rect key={i} x={i * 4} y={20 - p * 19} width="2.4" height={p * 38} rx="1.2" />)}
            </svg>
            <p><span>{labelFor(asset.blob?.format)}</span><span>{formatDurationMs(asset.blob?.duration_ms || track.duration_ms)}</span></p>
          </div>
        )}
      </div>
      <button type="button" className="obj-play" data-weft-no-drag="true" aria-pressed={playing}
        aria-label={playing ? lct('card.pauseAudio') : lct('card.playAudio')}
        onClick={(e) => {
          e.stopPropagation()
          const player = useAudioPlayerStore.getState()
          if (player.currentTrack()?.asset_id === asset.id) player.togglePlay()
          else player.playTrack(track)
        }}
        onDoubleClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
        {playing ? <Pause className="h-4 w-4 fill-current" /> : <Play className="h-4 w-4 translate-x-px fill-current" />}
      </button>
    </div>
  )
}

/** A typeface is a foundry specimen. Moving along a variable font changes its weight. */
export function SpecimenObject({ asset, height }: ObjectProps) {
  const zh = useI18nStore((s) => s.locale) === 'zh-CN'
  const facts = asset.blob?.facts
  const weight = facts?.axes?.find((axis) => axis.tag === 'wght')
  const { touched, onPointerEnter } = useTouched()
  const [family, setFamily] = useState('')
  const source = weight ? asset.display_url : undefined
  useEffect(() => {
    if (!touched || !source || typeof FontFace === 'undefined') return
    let live = true
    const name = `weft-${asset.id}`
    const face = new FontFace(name, cssUrl(source), weight ? { weight: `${weight.min} ${weight.max}` } : {})
    face.load().then(() => { if (live) { document.fonts.add(face); setFamily(name) } }, () => { /* the printed specimen stays */ })
    return () => { live = false; document.fonts.delete(face) }
  }, [asset.id, source, touched, weight])
  const hover = useHoverPosition(
    (el, x) => { if (weight) el.style.setProperty('--wght', String(Math.round(weight.min + x * (weight.max - weight.min)))) },
    (el) => { el.style.removeProperty('--wght') },
  )
  const styles = facts?.faces ?? 1
  return (
    <div className="obj-specimen obj-face" onPointerEnter={onPointerEnter} {...(weight ? hover : {})}
      style={vars({ '--tint': paperTint(facts?.font_family ?? asset.title) })}>
      <img src={objectPicture(asset, height)} alt="" loading="lazy" decoding="async" draggable={false} />
      {family && <div className="obj-specimen-live" style={{ fontFamily: `"${family}"`, fontWeight: 'var(--wght, 400)' }}>Aa</div>}
      <footer>
        <span>{weight ? (zh ? '可变字体' : 'Variable') : zh ? `${styles} 款` : `${styles} ${styles > 1 ? 'styles' : 'style'}`}</span>
        <span>{facts?.glyphs ? `${facts.glyphs.toLocaleString()} ${zh ? '字形' : 'glyphs'}` : labelFor(asset.blob?.format)}</span>
      </footer>
    </div>
  )
}

const VIEWS = 24

/** A model stands on a turntable. Moving the pointer along turns both. */
export function TurntableObject({ asset, height }: ObjectProps) {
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
    el.style.setProperty('--turn', `${x * 360}deg`)
    el.style.setProperty('--view', `${((view % 6) / 5) * 100}% ${(Math.floor(view / 6) / 3) * 100}%`)
    el.dataset.turning = 'true'
  }, (el) => {
    el.style.setProperty('--turn', '0deg')
    delete el.dataset.turning
  })
  return (
    <div className="obj-stage obj-face" onPointerEnter={onPointerEnter} {...(ready ? hover : {})} style={vars({ '--sheet-turn': cssUrl(turn) })}>
      <i className="obj-plate-base" />
      <i className="obj-plate-3d" />
      <img className="obj-model" src={objectPicture(asset, height)} alt="" loading="lazy" decoding="async" draggable={false} />
      {ready && <i className="obj-turn" style={{ backgroundPosition: 'var(--view, 0 0)' }} />}
    </div>
  )
}

/** A PDF or a book is a booklet, as thick as it is long. Hovering lifts the cover. */
export function BookletObject({ asset, height }: ObjectProps) {
  const pages = asset.blob?.facts?.pages ?? 12
  const thick = Math.max(2, Math.min(height * 0.045, 1.5 + Math.log2(1 + pages) * height * 0.0055))
  return (
    <div className="obj-booklet" style={vars({ '--thick': `${thick}px` })}>
      <div className="obj-block obj-face" />
      <div className="obj-under" aria-hidden="true">{objectText(asset)}</div>
      <div className="obj-cover">
        <img className="obj-art" src={objectPicture(asset, height)} alt="" loading="lazy" decoding="async" draggable={false} />
      </div>
    </div>
  )
}

/** A deck is a short stack of slides. */
export function SlidesObject({ asset, height }: ObjectProps) {
  return (
    <>
      <i className="obj-slide obj-face" data-back="2" />
      <i className="obj-slide obj-face" data-back="1" />
      <div className="obj-slide obj-face">
        <img className="obj-art" src={objectPicture(asset, height)} alt="" loading="lazy" decoding="async" draggable={false} />
      </div>
    </>
  )
}

const BOARDS = ['#b9aa8c', '#a8a59a', '#9fa9a6', '#b5a08f'] as const

/** Everything Weft keeps without being able to look inside: an archive box with a label and the format stamped on it. */
export function BoxObject({ asset }: ObjectProps) {
  const zh = useI18nStore((s) => s.locale) === 'zh-CN'
  const name = asset.original_name || asset.title
  const ext = /\.([a-z0-9]{1,6})$/i.exec(name)?.[1]
  const entries = asset.blob?.facts?.entries
  const board = BOARDS[(asset.id.charCodeAt(asset.id.length - 1) + asset.id.charCodeAt(asset.id.length - 2)) % BOARDS.length]
  return (
    <div className="obj-box" style={vars({ '--board': board })}>
      <i className="obj-box-lid" />
      <div className="obj-box-front obj-face" />
      <div className="obj-box-label">
        <b>{name}</b>
        <span>{[fileSize(asset.blob?.size ?? 0), entries ? (zh ? `${entries} 个文件` : `${entries} files`) : ''].filter(Boolean).join(' · ')}</span>
      </div>
      <i className="obj-box-hole" />
      <span className="obj-stamp">{(ext ?? labelFor(asset.blob?.format)).toUpperCase()}</span>
    </div>
  )
}

/** A palette is a fan of paint cards. */
export function PaletteFan({ colors }: { colors: readonly string[] }) {
  return (
    <div className="obj-fan" style={vars({ '--n': colors.length })}>
      {colors.map((c, i) => <span key={c} data-hex={c.toUpperCase()} style={vars({ '--i': i, '--c': c })} />)}
    </div>
  )
}
