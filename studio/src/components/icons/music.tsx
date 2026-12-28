import { BACK, Glyph, MID, type PlaceIconProps } from './places'

const GROUND = 'var(--ground, var(--bg-rail))'

/** What the music library holds: a record in its sleeve, a person, and a list with a note at its end. */
export const AlbumIcon = (props: PlaceIconProps) => (
  <Glyph {...props}>
    <circle cx="12.4" cy="10" r="5.8" opacity={BACK} />
    <rect x="2.4" y="3.6" width="11.6" height="12.8" rx="2.4" />
    <circle cx="8.2" cy="10" r="2.2" fill={GROUND} />
  </Glyph>
)
export const ArtistIcon = (props: PlaceIconProps) => (
  <Glyph {...props}>
    <circle cx="10" cy="6.6" r="3.8" />
    <path d="M3.2 16.3c0-3 3-4.9 6.8-4.9s6.8 1.9 6.8 4.9c0 .7-.5 1.1-1.1 1.1H4.3c-.6 0-1.1-.4-1.1-1.1z" opacity={MID} />
  </Glyph>
)
export const PlaylistIcon = (props: PlaceIconProps) => (
  <Glyph {...props}>
    <path d="M3.2 5h12M3.2 9.4h6.6M3.2 13.8h4.4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" opacity={BACK} />
    <ellipse cx="12.4" cy="15.1" rx="2.5" ry="2" />
    <path d="M13.2 8.7c0-.5.3-.9.8-1l2.2-.5c.6-.1 1.1.3 1.1.9v1c0 .4-.3.8-.8.9l-1.6.3v4.8h-1.7z" />
  </Glyph>
)
