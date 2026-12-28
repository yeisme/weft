import { useRef } from 'react'
import { Play } from 'lucide-react'
import { Plate } from '../../components/page/Plate'
import { useArrowFocus } from '../../components/page/useArrowFocus'
import { ContextMenu, useContextMenu } from '../../components/ui/ContextMenu'
import { useMusicMobileT, type MusicMobileT } from '../../i18n/m17MusicMobileCopy'
import { useAudioPlayerStore } from '../../state/audioPlayerStore'
import { useEntityMenu } from './musicActs'
import { MusicCoverArt } from './MusicCoverArt'
import { entityTracks, type MusicEntity, type TrackIndex } from './musicLibrary'
import { useMusicName } from './trackWords'

export function entityFacts(entity: MusicEntity, t: MusicMobileT, named: (name: string) => string): string {
  if (entity.kind === 'album') return [named(entity.item.artist), entity.item.year > 0 && entity.item.year].filter(Boolean).join(' · ')
  if (entity.kind === 'artist') return `${t('albumCount', { count: entity.item.album_count })} · ${t('trackCount', { count: entity.item.track_count })}`
  return t('trackCount', { count: entity.item.track_count })
}

/** Covers on the wall, each with its name under it. The pointer finds a button that plays it. */
export function MusicWall({ entities, index, onOpen }: { entities: readonly MusicEntity[]; index: TrackIndex; onOpen: (entity: MusicEntity) => void }) {
  const t = useMusicMobileT()
  const named = useMusicName()
  const wall = useRef<HTMLDivElement>(null)
  useArrowFocus(wall)
  const menu = useContextMenu<MusicEntity>()
  const itemsOf = useEntityMenu(index)
  const chosen = menu.menu.data
  return (
    <>
      <div ref={wall} className="weft-wall" data-cols="5" data-testid="music-card-grid">
        {entities.map((entity) => {
          const { item } = entity
          const tracks = entityTracks(entity, index)
          const hires = entity.kind === 'album' && entity.item.is_hires
          return (
            <Plate key={item.id} name={named(item.name)} facts={[entityFacts(entity, t, named), hires && 'Hi-Res'].filter(Boolean).join(' · ')} openTestId={`music-card-${item.id}`} onOpen={() => onOpen(entity)} onMenu={(at) => menu.openAt(at.x, at.y, entity)}
              face={<div className="weft-plate-face" data-shape="square"><MusicCoverArt coverUrl={item.cover_url} accentColor={item.accent_color} seed={item.id} peaks={tracks[0]?.waveform_peaks} className="h-full w-full" /></div>}>
              {tracks.length > 0 && <button type="button" className="weft-plate-play" aria-label={`${t('play')} ${named(item.name)}`} onClick={() => useAudioPlayerStore.getState().playQueue(tracks, 0, false)}><Play size={16} fill="currentColor" /></button>}
            </Plate>
          )
        })}
      </div>
      <ContextMenu open={menu.menu.open} x={menu.menu.x} y={menu.menu.y} onClose={menu.closeMenu} ariaLabel={chosen && named(chosen.item.name)} testId="music-more-menu" items={chosen ? itemsOf(chosen) : []} />
    </>
  )
}
