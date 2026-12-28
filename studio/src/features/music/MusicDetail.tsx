import { Play, Shuffle } from 'lucide-react'
import { PageFrame } from '../../components/ui/PageFrame'
import { useMusicMobileT, type MusicMobileT } from '../../i18n/m17MusicMobileCopy'
import { useAudioPlayerStore } from '../../state/audioPlayerStore'
import { useEntityMenu } from './musicActs'
import { MusicCoverArt } from './MusicCoverArt'
import { wholeMinutes } from './musicFormat'
import { entityTracks, groupByDisc, type MusicEntity, type TrackIndex } from './musicLibrary'
import { TrackTable } from './TrackTable'
import { useMusicName } from './trackWords'

const WAY = { album: 'albums', artist: 'artists', playlist: 'playlists' } as const

/** What stands under the cover: whose it is, from when, how much of it. */
function facts(entity: MusicEntity, minutes: number, count: number, t: MusicMobileT, named: (name: string) => string): string[] {
  const about = entity.kind === 'album' ? [named(entity.item.artist), entity.item.year > 0 ? String(entity.item.year) : '']
    : entity.kind === 'artist' ? [t('albumCount', { count: entity.item.album_count })] : [entity.item.description.trim()]
  return [...about, [t('trackCount', { count }), minutes > 0 && t('minutes', { count: minutes })].filter(Boolean).join(' · ')].filter(Boolean)
}

/** An album, somebody's songs or a playlist: its cover in the column of names, its songs beside it. */
export function MusicDetail({ entity, index, onBack }: { entity: MusicEntity; index: TrackIndex; onBack: () => void }) {
  const t = useMusicMobileT()
  const named = useMusicName()
  const itemsOf = useEntityMenu(index)
  const { item } = entity
  const tracks = entityTracks(entity, index)
  const discs = entity.kind === 'album' ? groupByDisc(tracks) : [{ disc: 0, tracks }]
  const play = (shuffle: boolean) => useAudioPlayerStore.getState().playQueue([...tracks], 0, shuffle)
  return (
    <PageFrame testId="music-page" title={named(item.name)} way={[{ id: 'music', label: t(WAY[entity.kind]), onClick: onBack }]} menu={itemsOf(entity).filter(({ id }) => id !== 'play')} menuLabel={named(item.name)}
      main={{ label: t('play'), icon: <Play size={14} fill="currentColor" />, disabled: !tracks.length, onClick: () => play(false), testId: 'hero-play' }}
      actions={<button type="button" className="weft-tool" data-testid="hero-shuffle" aria-label={t('shuffle')} disabled={!tracks.length} onClick={() => play(true)}><Shuffle size={16} strokeWidth={1.8} /><span>{t('shuffle')}</span></button>}>
      <section className="weft-sleeve" data-testid="music-detail">
        <header>
          <MusicCoverArt coverUrl={item.cover_url} accentColor={item.accent_color} seed={item.id} peaks={tracks[0]?.waveform_peaks} size="lg" loading="eager" className="weft-sleeve-cover" />
          <div>{facts(entity, wholeMinutes(tracks.reduce((sum, track) => sum + track.duration_ms, 0)), tracks.length, t, named).map((fact, i) => <p key={i}>{fact}</p>)}</div>
        </header>
        <div className="min-w-0">
          {discs.length ? discs.map((group) => (
            <div key={group.disc} data-testid={group.disc > 0 ? `disc-group-${group.disc}` : undefined}>
              {group.disc > 0 && <h2 className="weft-disc-name">{t('disc', { n: group.disc })}</h2>}
              <TrackTable tracks={group.tracks} numbering={entity.kind === 'album' ? 'track' : 'index'} plain={entity.kind === 'album'} />
            </div>
          )) : <TrackTable tracks={[]} />}
        </div>
      </section>
    </PageFrame>
  )
}
