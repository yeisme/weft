import { BACK, Glyph, MID, type PlaceIconProps } from './places'

/** The parts of the settings, drawn like the places of the side bar: two tones of one colour. */
const hole = 'var(--ground, var(--bg-rail))'

export const SettingsIcon = (props: PlaceIconProps) => (
  <Glyph {...props}>
    <rect x="2.6" y="4.7" width="14.8" height="3" rx="1.5" opacity={BACK} />
    <rect x="2.6" y="12.3" width="14.8" height="3" rx="1.5" opacity={BACK} />
    <circle cx="12.9" cy="6.2" r="3" />
    <circle cx="7.1" cy="13.8" r="3" />
  </Glyph>
)

export const AppearanceIcon = (props: PlaceIconProps) => (
  <Glyph {...props}>
    <path d="M10 2.6a7.4 7.4 0 0 0 0 14.8c1.3 0 1.9-.8 1.9-1.7 0-1-.8-1.3-.8-2.2 0-.8.6-1.4 1.5-1.4h1.9a2.9 2.9 0 0 0 2.9-3c-.2-3.7-3.4-6.5-7.4-6.5z" opacity={BACK} />
    <circle cx="6.4" cy="9.9" r="1.35" />
    <circle cx="8.9" cy="6.3" r="1.35" />
    <circle cx="13" cy="6.9" r="1.35" />
  </Glyph>
)

export const KeysIcon = (props: PlaceIconProps) => (
  <Glyph {...props}>
    <rect x="2" y="4.6" width="16" height="10.8" rx="2.8" opacity={BACK} />
    <path d="M5.4 8.1h.01M8.5 8.1h.01M11.6 8.1h.01M14.7 8.1h.01M7 11.9h6" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
  </Glyph>
)

export const ModelsIcon = (props: PlaceIconProps) => (
  <Glyph {...props}>
    <path d="M7.4 2.6v2M12.6 2.6v2M7.4 15.4v2M12.6 15.4v2M2.6 7.4h2M2.6 12.6h2M15.4 7.4h2M15.4 12.6h2" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" opacity={MID} />
    <rect x="4.4" y="4.4" width="11.2" height="11.2" rx="2.8" opacity={BACK} />
    <rect x="7.3" y="7.3" width="5.4" height="5.4" rx="1.5" />
  </Glyph>
)

export const SkillsIcon = (props: PlaceIconProps) => (
  <Glyph {...props}>
    <path d="M4.1 15.9a1.75 1.75 0 0 1 0-2.5l6.2-6.2 2.5 2.5-6.2 6.2a1.75 1.75 0 0 1-2.5 0z" opacity={BACK} />
    <path d="M10.3 7.2l1-1a1.75 1.75 0 0 1 2.5 2.5l-1 1z" />
    <path d="M15.6 10.9c.2 0 .4.1.4.3l.4 1.1.1.1 1.1.4c.4.1.4.7 0 .8l-1.1.4-.1.1-.4 1.1c-.1.4-.7.4-.8 0l-.4-1.1-.1-.1-1.1-.4c-.4-.1-.4-.7 0-.8l1.1-.4.1-.1.4-1.1c.1-.2.2-.3.4-.3zM7 2.6c.2 0 .3.1.4.3l.3.9.1.1.9.3c.4.1.4.7 0 .8l-.9.3-.1.1-.3.9c-.1.4-.7.4-.8 0l-.3-.9-.1-.1-.9-.3c-.4-.1-.4-.7 0-.8l.9-.3.1-.1.3-.9c.1-.2.2-.3.4-.3z" />
  </Glyph>
)

export const ResearchIcon = (props: PlaceIconProps) => (
  <Glyph {...props}>
    <circle cx="8.8" cy="8.8" r="5.6" opacity={BACK} />
    <circle cx="8.8" cy="8.8" r="5.6" fill="none" stroke="currentColor" strokeWidth="1.7" />
    <path d="M13.2 13.2l3.6 3.6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
  </Glyph>
)

export const RulesIcon = (props: PlaceIconProps) => (
  <Glyph {...props}>
    <circle cx="10" cy="10" r="7.4" opacity={BACK} />
    <path d="M11.4 4.6c.4-.3.9 0 .8.5l-.7 3.6h2.2c.5 0 .8.6.4 1l-5.3 5.7c-.3.4-.9.1-.8-.4l.8-3.8H6.6c-.5 0-.8-.6-.4-1z" />
  </Glyph>
)

export const PlugIcon = (props: PlaceIconProps) => (
  <Glyph {...props}>
    <path d="M7.4 2.8v3.4M12.6 2.8v3.4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" opacity={MID} />
    <path d="M4.6 7.4c0-.6.5-1.2 1.2-1.2h8.4c.7 0 1.2.6 1.2 1.2v1.9a5.4 5.4 0 0 1-4.5 5.3v2.2a.9.9 0 0 1-1.8 0v-2.2a5.4 5.4 0 0 1-4.5-5.3z" />
  </Glyph>
)

export const ExtensionsIcon = (props: PlaceIconProps) => (
  <Glyph {...props}>
    <rect x="3" y="7.2" width="9.8" height="9.8" rx="2.4" opacity={BACK} />
    <path d="M6 7.2V6a1.9 1.9 0 0 1 3.8 0v1.2h.6c1.3 0 2.4 1.1 2.4 2.4v.6H14a1.9 1.9 0 0 1 0 3.8h-1.2" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
  </Glyph>
)

export const AccountIcon = (props: PlaceIconProps) => (
  <Glyph {...props}>
    <circle cx="10" cy="6.7" r="3.7" />
    <path d="M3.4 15.7c0-2.7 2.9-4.3 6.6-4.3s6.6 1.6 6.6 4.3c0 .9-.7 1.6-1.6 1.6H5c-.9 0-1.6-.7-1.6-1.6z" opacity={BACK} />
  </Glyph>
)

export const DevicesIcon = (props: PlaceIconProps) => (
  <Glyph {...props}>
    <path d="M3.4 5.8c0-1.1.9-2 2-2h8.2c1.1 0 2 .9 2 2v6.7H3.4z" opacity={BACK} />
    <rect x="1.8" y="13.2" width="10.4" height="2.4" rx="1.2" />
    <rect x="12.4" y="7.6" width="5.8" height="9.6" rx="1.7" stroke={hole} strokeWidth="1.4" paintOrder="stroke" />
  </Glyph>
)

export const ConflictsIcon = (props: PlaceIconProps) => (
  <Glyph {...props}>
    <path d="M10 16.9v-4.1c0-1-.4-1.9-1.1-2.6L5.2 6.5M10 12.8c0-1 .4-1.9 1.1-2.6l3.7-3.7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" opacity={MID} />
    <path d="M3.6 8.7V4.6c0-.5.4-.9.9-.9h4.1zM16.4 8.7V4.6c0-.5-.4-.9-.9-.9h-4.1z" />
  </Glyph>
)

export const RuntimeIcon = (props: PlaceIconProps) => (
  <Glyph {...props}>
    <rect x="2.8" y="3.4" width="14.4" height="6" rx="2" opacity={BACK} />
    <rect x="2.8" y="10.6" width="14.4" height="6" rx="2" />
    <circle cx="6" cy="6.4" r="1.2" />
    <circle cx="6" cy="13.6" r="1.2" fill={hole} />
  </Glyph>
)
