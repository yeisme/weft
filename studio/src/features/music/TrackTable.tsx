import { useRef, useState, type DragEvent } from 'react'
import { Ellipsis, Music2, Play } from 'lucide-react'
import type { AudioTrackDTO } from '../../api/endpoints/audio'
import { useIsMobile } from '../../app/useIsMobile'
import { useArrowFocus } from '../../components/page/useArrowFocus'
import { ContextMenu, useContextMenu } from '../../components/ui/ContextMenu'
import { EmptyState } from '../../components/ui/EmptyState'
import { useMusicMobileT } from '../../i18n/m17MusicMobileCopy'
import { useM18MusicT } from '../../i18n/m18MusicCopy'
import { useAudioPlayerStore } from '../../state/audioPlayerStore'
import { useTrackActs } from './musicActs'
import { MusicCoverArt } from './MusicCoverArt'
import { roleBadgeKey } from './musicCreatorActions'
import { formatAudioSpec, formatTrackLength } from './musicFormat'
import { classifyTrackRole } from './musicLibrary'
import { formatCodecRate, playHistoryLabels, useMusicMetaT } from './musicMetaCopy'
import { TRACK_DRAG } from './trackDrag'
import { TrackActionsSheet } from './TrackActionsSheet'
import { useMusicName } from './trackWords'

interface TrackTableProps {
  tracks: readonly AudioTrackDTO[]
  /** `track`: an album's own numbers. */
  numbering?: 'index' | 'track'
  /** Under its album a song needs neither the cover nor the name of the album again. */
  plain?: boolean
}

/** Songs as a table: one press plays, everything else is in the menu. What does not fit is left out, the least needed first. */
export function TrackTable({ tracks, numbering = 'index', plain = false }: TrackTableProps) {
  const t = useMusicMobileT()
  const named = useMusicName()
  const m = useM18MusicT()
  const meta = useMusicMetaT()
  const phone = useIsMobile()
  const actsOf = useTrackActs()
  const menu = useContextMenu<AudioTrackDTO>()
  const [held, setHeld] = useState<AudioTrackDTO | null>(null)
  const list = useRef<HTMLUListElement>(null)
  useArrowFocus(list)
  const current = useAudioPlayerStore((s) => s.currentTrack())
  const playing = useAudioPlayerStore((s) => s.playing)
  const chosen = menu.menu.data

  const play = (track: AudioTrackDTO) => {
    const player = useAudioPlayerStore.getState()
    if (player.currentTrack()?.asset_id === track.asset_id) player.togglePlay()
    else player.playTrack(track, [...tracks])
  }
  // Which device a song came from is worth a word only where others came from somewhere else.
  const mixed = tracks.some((track) => !track.synced_devices?.length)
  if (!tracks.length) return <EmptyState icon={<Music2 className="h-6 w-6" strokeWidth={1.6} />} title={t('noTracks')} />

  return (
    <>
      <ul ref={list} data-testid="music-track-list" className="weft-tracks">
        {tracks.map((track, at) => {
          const active = current?.asset_id === track.asset_id
          const role = classifyTrackRole(track)
          const heard = playHistoryLabels(track, meta)
          const codec = formatCodecRate(track)
          const spec = track.is_hires ? formatAudioSpec(track) : ''
          const devices = mixed ? track.synced_devices ?? [] : []
          return (
            <li key={track.asset_id} data-testid={`track-row-${track.asset_id}`} data-active={active ? 'true' : 'false'} data-current={active || undefined} className="weft-line weft-track" draggable={!phone}
              onDragStart={(e: DragEvent) => { e.dataTransfer.effectAllowed = 'copy'; e.dataTransfer.setData(TRACK_DRAG, track.asset_id) }} onContextMenu={phone ? undefined : (e) => menu.openMenu(e, track)}>
              <span className="weft-track-no" aria-hidden="true">
                {active ? <span className="music-equalizer" data-playing={playing ? 'true' : 'false'}><i /><i /><i /></span> : <><b>{numbering === 'track' && track.track_num > 0 ? track.track_num : at + 1}</b><Play size={14} fill="currentColor" /></>}
              </span>
              {!plain && <MusicCoverArt coverUrl={track.cover_url} accentColor={track.accent_color} seed={track.asset_id} peaks={track.waveform_peaks} size="xs" className="weft-track-cover" />}
              <span className="weft-track-name">
                <button type="button" data-stop="" className="weft-line-reach" aria-label={`${active && playing ? t('pause') : t('play')} ${track.title}`} aria-current={active ? 'true' : undefined} onClick={() => play(track)}>{track.title}</button>
                <small>
                  {role !== 'bgm' && <span data-testid="track-role">{m(roleBadgeKey(role))} · </span>}{named(track.artist)}
                  {devices.length > 0 && <span data-testid="sync-indicator"> · {t('synced', { device: devices[0] })}{devices.length > 1 && ` +${devices.length - 1}`}</span>}
                </small>
              </span>
              {!plain && <span className="weft-track-album"><span>{named(track.album || track.album_artist)}</span><small>{[track.genre, track.release_year > 0 && track.release_year].filter(Boolean).join(' · ')}</small></span>}
              <span className="weft-track-heard">{heard.length > 0 && <span data-testid="track-meta">{heard.join(' · ')}</span>}</span>
              <span className="weft-track-format"><span>{codec}</span>{track.is_hires && <small>{['Hi-Res', spec].filter(Boolean).join(' · ')}</small>}</span>
              <span className="weft-track-time">{formatTrackLength(track.duration_ms)}</span>
              <span className="weft-line-acts" data-on={phone || undefined}>
                <button type="button" className="weft-icon-btn" data-size="sm" aria-haspopup={phone ? 'dialog' : 'menu'} aria-label={`${t('trackActions')}: ${track.title}`}
                  onClick={(e) => { if (phone) return setHeld(track); const box = e.currentTarget.getBoundingClientRect(); menu.openAt(box.right - 208, box.bottom + 5, track) }}><Ellipsis size={17} /></button>
              </span>
            </li>
          )
        })}
      </ul>
      <ContextMenu open={menu.menu.open} x={menu.menu.x} y={menu.menu.y} onClose={menu.closeMenu} ariaLabel={chosen?.title} testId="track-menu"
        items={chosen ? actsOf(chosen).map(({ id, label, Icon, run }) => ({ id, label, icon: <Icon size={16} />, onSelect: run })) : []} />
      <TrackActionsSheet track={held} acts={held ? actsOf(held) : []} onClose={() => setHeld(null)} />
    </>
  )
}
