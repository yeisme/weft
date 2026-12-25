import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Pause, Play } from 'lucide-react'
import { audioLibraryQuery } from '../../../api/endpoints/audio'
import { labelFor } from '../../../formats/registry'
import { useI18nStore } from '../../../i18n'
import { useLibraryCraftT } from '../../../i18n/libraryCraftCopy'
import { useAudioPlayerStore } from '../../../state/audioPlayerStore'
import { deterministicPeaks, resamplePeaks, trackFromAsset } from '../../music/audioPeaks'
import { formatDurationMs, pictureUrl } from '../media/mediaKind'
import { cssUrl, objectPicture, useHoverPosition, useTouched, vars, type ObjectProps } from './objectMedia'

const BARS = 48

/** Sound is its waveform, or its cover when it has one. One click plays it; the bars fill as it goes on. */
export function AudioObject({ asset, height }: ObjectProps) {
  const { lct } = useLibraryCraftT()
  const cover = pictureUrl(asset) ? objectPicture(asset, height) : ''
  const { data: found } = useQuery({
    ...audioLibraryQuery, retry: false, select: (library) => library.tracks?.find((t) => t.asset_id === asset.id),
  })
  const track = found ?? trackFromAsset(asset)
  const mine = useAudioPlayerStore((s) => s.currentTrack()?.asset_id === asset.id)
  const playing = useAudioPlayerStore((s) => s.playing && s.currentTrack()?.asset_id === asset.id)
  const heard = useAudioPlayerStore((s) => (s.currentTrack()?.asset_id === asset.id && s.durationSec > 0 ? s.currentTimeSec / s.durationSec : 0))
  const peaks = cover ? [] : resamplePeaks(track.waveform_peaks, BARS) ?? deterministicPeaks(asset.blob_sha256 || asset.id, BARS)
  const length = formatDurationMs(asset.blob?.duration_ms || track.duration_ms)
  return (
    <div className={`obj-face obj-audio ${cover ? 'obj-picture' : 'obj-ground'}`} data-playing={playing || undefined} data-mine={mine || undefined}>
      {cover ? <img className="obj-fill" src={cover} alt="" loading="lazy" decoding="async" draggable={false} /> : (
        <>
          <b className="line-clamp-1">{asset.title}</b>
          <svg viewBox={`0 0 ${BARS * 4 - 1.6} 40`} preserveAspectRatio="none" aria-hidden="true">
            {peaks.map((p, i) => <rect key={i} data-heard={(i + 0.5) / BARS <= heard || undefined} x={i * 4} y={20 - p * 19} width="2.4" height={Math.max(1.6, p * 38)} rx="1.2" />)}
          </svg>
          <p><span>{labelFor(asset.blob?.format)}</span>{length !== '—' && <span>{length}</span>}</p>
        </>
      )}
      <button type="button" className="obj-play" data-weft-no-drag="true" aria-pressed={playing}
        aria-label={playing ? lct('card.pauseAudio') : lct('card.playAudio')}
        onClick={(e) => {
          e.stopPropagation()
          const player = useAudioPlayerStore.getState()
          if (player.currentTrack()?.asset_id === asset.id) player.togglePlay()
          else player.playTrack(track)
        }}
        onDoubleClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
        {playing ? <Pause className="h-3.5 w-3.5 fill-current" /> : <Play className="h-3.5 w-3.5 translate-x-px fill-current" />}
      </button>
    </div>
  )
}

/** A typeface shows itself. Moving along a variable font changes its weight. */
export function FontObject({ asset, height }: ObjectProps) {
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
    face.load().then(() => { if (live) { document.fonts.add(face); setFamily(name) } }, () => { /* the picture of it stays */ })
    return () => { live = false; document.fonts.delete(face) }
  }, [asset.id, source, touched, weight])
  const hover = useHoverPosition(
    (el, x) => { if (weight) el.style.setProperty('--wght', String(Math.round(weight.min + x * (weight.max - weight.min)))) },
    (el) => { el.style.removeProperty('--wght') },
  )
  const styles = facts?.faces ?? 1
  return (
    <div className="obj-face obj-ground obj-font" onPointerEnter={onPointerEnter} {...(weight ? hover : {})}>
      <img className="obj-fill" src={objectPicture(asset, height)} alt="" loading="lazy" decoding="async" draggable={false} />
      {family && <div className="obj-font-live" style={{ fontFamily: `"${family}"`, fontWeight: 'var(--wght, 400)' }}>Aa</div>}
      <span className="obj-tag">{weight ? (zh ? '可变字体' : 'Variable') : zh ? `${styles} 款` : `${styles} ${styles > 1 ? 'styles' : 'style'}`}</span>
    </div>
  )
}

/** The colours of a palette, side by side. A colour shows its number under the pointer. */
export function PaletteObject({ colors }: { colors: readonly string[] }) {
  return (
    <div className="obj-face obj-palette">
      {colors.map((c) => <span key={c} data-hex={c.toUpperCase()} style={vars({ '--c': c })} />)}
    </div>
  )
}
