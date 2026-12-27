import { stripMarkdownToPlainText } from '../components/markdown/markdownBlocks'
import { MusicCoverArt } from '../features/music/MusicCoverArt'
import { trackArtist } from '../features/music/trackWords'
import { formatReadableSnippet } from '../features/search/searchMetaFormat'
import { formatDurationMs } from '../features/vault/media/mediaKind'
import { labelFacts } from '../features/vault/objects/objectFacts'
import { objectKind, objectText, speaksForItself } from '../features/vault/objects/objectKind'
import { ObjectLook } from '../features/vault/objects/ObjectLook'
import { useI18n } from '../i18n'
import type { CommandItem } from './commandPaletteItems'

const ROOM = 228

/** The chosen one as it looks, so that nobody has to open it to know whether it is the one. */
export function CommandPalettePreview({ item }: { item?: CommandItem }) {
  const zh = useI18n().locale === 'zh-CN'
  // It leads somewhere else, so there is nothing to show. The column stays, or the list would jump.
  if (!item || item.section === 'everywhere') return <aside className="weft-palette-look" />
  const { asset, track, project, Sign, color } = item
  const facts = asset ? labelFacts(asset, zh)
    : track ? [trackArtist(track), formatDurationMs(track.duration_ms)].filter(Boolean).join(' · ')
      : item.hint
  // A tile already shows the beginning of a text, so only what was said about it is added.
  const words = asset ? asset.note || asset.summary || (speaksForItself(objectKind(asset)) ? '' : objectText(asset))
    : project ? project.summary || stripMarkdownToPlainText(project.markdown_doc.slice(0, 1200))
      : item.about && formatReadableSnippet(item.about)
  return (
    <aside data-testid="command-palette-preview" className="weft-palette-look">
      {asset ? <ObjectLook asset={asset} room={ROOM} tallest={210} className="weft-palette-thing" />
        : track ? <div className="weft-palette-thing" data-square=""><MusicCoverArt coverUrl={track.cover_url} accentColor={track.accent_color} seed={track.asset_id} peaks={track.waveform_peaks} /></div>
          : Sign && <Sign size={30} {...(color && { color })} />}
      <strong>{item.label}</strong>
      {facts && <small>{facts}</small>}
      {words && <p>{words}</p>}
    </aside>
  )
}
