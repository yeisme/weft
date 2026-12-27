import type { CSSProperties, ReactNode, SVGProps } from 'react'
import './places.css'

export interface PlaceIconProps extends Omit<SVGProps<SVGSVGElement>, 'color'> {
  size?: number
}

/** Two tones of one colour: what lies behind is lighter. `--tone-back` and `--tone` can be set from outside. */
export function Glyph({ size = 18, children, ...rest }: PlaceIconProps & { children: ReactNode }) {
  return <svg width={size} height={size} viewBox="0 0 20 20" fill="currentColor" aria-hidden="true" {...rest}>{children}</svg>
}
export const BACK = 0.36
export const MID = 0.62
/** A badge sits on the glyph with a gap of the ground around it. */
const ring = { stroke: 'var(--ground, var(--bg-rail))', strokeWidth: 2.4, paintOrder: 'stroke', strokeLinejoin: 'round' } as const

export const LibraryIcon = (props: PlaceIconProps) => (
  <Glyph {...props}>
    <rect x="2.2" y="5" width="8.4" height="11.4" rx="2" opacity={BACK} transform="rotate(-13 6.4 10.7)" />
    <rect x="5.2" y="3.9" width="8.6" height="12" rx="2" opacity={MID} transform="rotate(-3 9.5 9.9)" />
    <rect x="8.6" y="4.4" width="8.8" height="12" rx="2" transform="rotate(8 13 10.4)" />
  </Glyph>
)

export const TrayIcon = (props: PlaceIconProps) => (
  <Glyph {...props}>
    <rect x="5" y="2.8" width="10" height="9.4" rx="2" opacity={BACK} />
    <path d="M2.4 11.2c0-.7.5-1.2 1.2-1.2h2.7c.5 0 .9.3 1.1.7l.4.9c.2.5.7.8 1.2.8h2c.5 0 1-.3 1.2-.8l.4-.9c.2-.4.6-.7 1.1-.7h2.7c.7 0 1.2.5 1.2 1.2v3.6c0 1.5-1.2 2.7-2.7 2.7H5.1c-1.5 0-2.7-1.2-2.7-2.7z" />
  </Glyph>
)

export const RecentIcon = (props: PlaceIconProps) => (
  <Glyph {...props}>
    <rect x="3" y="2.8" width="10.6" height="13.4" rx="2.4" opacity={BACK} transform="rotate(-5 8.3 9.5)" />
    <circle cx="13.4" cy="13.2" r="4.4" {...ring} />
    <path d="M13.4 10.9v2.5l1.6 1" fill="none" stroke="var(--ground, var(--bg-rail))" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" />
  </Glyph>
)

export const TagsIcon = (props: PlaceIconProps) => (
  <Glyph {...props}>
    <path d="M7.6 3.2h6.2c.6 0 1.1.2 1.5.6l1.9 2.1c.5.5.7 1.2.6 1.9l-.9 7.6c-.1 1-1 1.7-2 1.6l-5.9-.8z" opacity={BACK} />
    <path d="M2.6 8.2c0-.6.3-1.2.7-1.6l3-2.9c.7-.7 1.8-.7 2.5 0l3 2.9c.5.4.7 1 .7 1.6v6.6c0 1.2-1 2.2-2.2 2.2H4.8c-1.2 0-2.2-1-2.2-2.2zm5 .6a1.3 1.3 0 1 0 0-2.6 1.3 1.3 0 0 0 0 2.6z" fillRule="evenodd" />
  </Glyph>
)

/** A folder in its own colour. `open` tips the front down, as when something is held over it. */
export function FolderGlyph({ size = 18, color, open = false, badge, className, ...rest }: PlaceIconProps & { color?: string; open?: boolean; badge?: ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden="true" data-open={open || undefined}
      className={`weft-folder ${className ?? ''}`} style={color ? ({ '--folder': color } as CSSProperties) : undefined} {...rest}>
      <path className="weft-folder-back" d="M2.2 5.9c0-1.3 1-2.3 2.3-2.3h2.9c.7 0 1.3.3 1.7.8l.7.8c.2.3.6.4.9.4h4.8c1.3 0 2.3 1 2.3 2.3v6.4c0 1.2-1 2.2-2.2 2.2H4.4c-1.2 0-2.2-1-2.2-2.2z" />
      <path className="weft-folder-front" d="M2.2 9c0-.8.6-1.4 1.4-1.4h12.8c.8 0 1.4.6 1.4 1.4v5.3c0 1.2-1 2.2-2.2 2.2H4.4c-1.2 0-2.2-1-2.2-2.2z" />
      {badge}
    </svg>
  )
}

export function SmartFolderGlyph(props: Omit<Parameters<typeof FolderGlyph>[0], 'badge'>) {
  return (
    <FolderGlyph {...props} badge={
      <path className="weft-folder-badge" {...ring}
        d="M14.2 9.6c.2 0 .4.1.5.4l.5 1.5c.1.3.3.5.6.6l1.5.5c.5.2.5.9 0 1.1l-1.5.5c-.3.1-.5.3-.6.6l-.5 1.5c-.2.5-.9.5-1.1 0l-.5-1.5c-.1-.3-.3-.5-.6-.6l-1.5-.5c-.5-.2-.5-.9 0-1.1l1.5-.5c.3-.1.5-.3.6-.6l.5-1.5c.1-.3.4-.4.6-.4z" />
    } />
  )
}

/** The trash, in the states it can be in. The lid turns on its right end. */
export function TrashGlyph({ size = 18, state = 'empty', className, ...rest }: PlaceIconProps & { state?: 'empty' | 'full' | 'open' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="currentColor" aria-hidden="true" data-state={state} className={`weft-trash ${className ?? ''}`} {...rest}>
      <g className="weft-trash-paper" opacity={MID}>
        <rect x="6" y="3.6" width="4.6" height="6" rx="1" transform="rotate(-12 8.3 6.6)" />
        <rect x="9.6" y="3.4" width="4.6" height="6" rx="1" transform="rotate(10 11.9 6.4)" />
      </g>
      <path className="weft-trash-can" d="M4.1 7.6h11.8l-.8 8c-.1 1.2-1.1 2.1-2.3 2.1H7.2c-1.2 0-2.2-.9-2.3-2.1z" />
      <path d="M8.1 10.4l.3 4.6M11.9 10.4l-.3 4.6" fill="none" stroke="var(--ground, var(--bg-rail))" strokeWidth="1.25" strokeLinecap="round" />
      <g className="weft-trash-lid">
        <path d="M7.6 4.1c0-1 .8-1.8 1.8-1.8h1.2c1 0 1.8.8 1.8 1.8v.6H7.6z" opacity={MID} />
        <rect x="2.8" y="4.1" width="14.4" height="2.4" rx="1.2" />
      </g>
    </svg>
  )
}

/* --- Pages ------------------------------------------------------------------------------------- */

export const DocsIcon = (props: PlaceIconProps) => (
  <Glyph {...props}>
    <path d="M4 5.2c0-1.4 1.1-2.5 2.5-2.5h4.8c.6 0 1.1.2 1.5.6l2.6 2.6c.4.4.6.9.6 1.5v7.4c0 1.4-1.1 2.5-2.5 2.5h-7A2.5 2.5 0 0 1 4 14.8z" opacity={BACK} />
    <path d="M6.7 9.4h6.6M6.7 12h6.6M6.7 14.6h3.8" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
  </Glyph>
)

export const TasksIcon = (props: PlaceIconProps) => (
  <Glyph {...props}>
    <rect x="2.9" y="2.9" width="14.2" height="14.2" rx="4" opacity={BACK} />
    <path d="M6.6 10.4l2.4 2.4 4.6-5.2" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
  </Glyph>
)

export const TopicsIcon = (props: PlaceIconProps) => (
  <Glyph {...props}>
    <rect x="2.8" y="2.8" width="6.6" height="6.6" rx="2" />
    <rect x="10.8" y="2.8" width="6.4" height="6.4" rx="2" opacity={BACK} />
    <rect x="2.9" y="10.8" width="6.4" height="6.4" rx="2" opacity={BACK} />
    <rect x="10.8" y="10.8" width="6.4" height="6.4" rx="2" opacity={MID} />
  </Glyph>
)

export const PlaybookIcon = (props: PlaceIconProps) => (
  <Glyph {...props}>
    <path d="M3.6 5.1c0-1.4 1.1-2.4 2.4-2.4h8.2c1.2 0 2.2 1 2.2 2.2v8.9H6.1c-1.4 0-2.5 1-2.5 2.2z" opacity={BACK} />
    <path d="M3.6 15.4c0-1.2 1-2.1 2.2-2.1h10.6v2.4c0 .9-.7 1.6-1.6 1.6H5.6c-1.1 0-2-.9-2-1.9zM9.6 2.7h4v6.1c0 .4-.4.6-.7.4L11.6 8l-1.3 1.2c-.3.2-.7 0-.7-.4z" />
  </Glyph>
)

export const PrototypesIcon = (props: PlaceIconProps) => (
  <Glyph {...props}>
    <rect x="2.4" y="3.4" width="15.2" height="12.4" rx="2.8" opacity={BACK} />
    <path d="M2.4 6.2c0-1.5 1.3-2.8 2.8-2.8h9.6c1.5 0 2.8 1.3 2.8 2.8v.7H2.4z" />
    <path d="M10.4 9.7l6.3 2.3c.4.2.4.7 0 .8l-2.4.8c-.2.1-.3.2-.4.4l-.9 2.4c-.1.4-.7.4-.8 0l-2.3-6.2c-.2-.3.2-.6.5-.5z" {...ring} />
  </Glyph>
)

export const DeliverIcon = (props: PlaceIconProps) => (
  <Glyph {...props}>
    <path d="M3.4 8.2h13.2v6.4c0 1.4-1.1 2.5-2.5 2.5H5.9a2.5 2.5 0 0 1-2.5-2.5z" opacity={BACK} />
    <path d="M4.5 3.6c.3-.5.8-.7 1.3-.7h8.4c.5 0 1 .2 1.3.7l1.6 2.5c.5.9-.1 2.1-1.2 2.1H4.1c-1.1 0-1.7-1.2-1.2-2.1zM8.2 8.2h3.6v3.1c0 .4-.3.7-.7.7H8.9a.7.7 0 0 1-.7-.7z" />
  </Glyph>
)

export const MusicIcon = (props: PlaceIconProps) => (
  <Glyph {...props}>
    <circle cx="6" cy="14.6" r="2.7" />
    <circle cx="14" cy="12.8" r="2.7" />
    <path d="M7.4 5.9c0-.8.6-1.5 1.4-1.6l6.1-1.2c1-.2 1.8.5 1.8 1.5v8.2h-1.4V7.2l-6.5 1.3v6.1H7.4z" opacity={MID} />
  </Glyph>
)

export const InsightsIcon = (props: PlaceIconProps) => (
  <Glyph {...props}>
    <rect x="3" y="10.4" width="3.8" height="6.4" rx="1.5" opacity={BACK} />
    <rect x="8.1" y="6.8" width="3.8" height="10" rx="1.5" opacity={MID} />
    <rect x="13.2" y="3.2" width="3.8" height="13.6" rx="1.5" />
  </Glyph>
)

export const AgentsIcon = (props: PlaceIconProps) => (
  <Glyph {...props}>
    <circle cx="10" cy="10" r="7.4" opacity={BACK} />
    <path d="M10 5.4c.3 0 .6.2.7.5l.7 2c.2.4.4.6.8.8l2 .7c.6.2.6 1.1 0 1.3l-2 .7c-.4.2-.6.4-.8.8l-.7 2c-.2.6-1.1.6-1.3 0l-.7-2c-.2-.4-.4-.6-.8-.8l-2-.7c-.6-.2-.6-1.1 0-1.3l2-.7c.4-.2.6-.4.8-.8l.7-2c.1-.3.3-.5.6-.5z" />
  </Glyph>
)

/** The date of today on a leaf of a calendar. */
export const TodayIcon = (props: PlaceIconProps) => (
  <Glyph {...props}>
    <rect x="2.8" y="3.4" width="14.4" height="13.8" rx="3.4" opacity={BACK} />
    <path d="M2.8 6.6c0-1.8 1.4-3.2 3.2-3.2h8c1.8 0 3.2 1.4 3.2 3.2v.5H2.8z" />
    <text x="10" y="14.9" textAnchor="middle" fontSize="7.6" fontWeight="750" letterSpacing="-.4">{new Date().getDate()}</text>
  </Glyph>
)

/** Under way: half of it is filled. */
export const DoingIcon = (props: PlaceIconProps) => (
  <Glyph {...props}>
    <circle cx="10" cy="10" r="7.3" opacity={BACK} />
    <path d="M10 5.2a4.8 4.8 0 0 1 0 9.6z" />
  </Glyph>
)

export const ReviewIcon = (props: PlaceIconProps) => (
  <Glyph {...props}>
    <path d="M1.9 10.8c-.3-.5-.3-1.1 0-1.6C3.5 6.4 6.5 4.4 10 4.4s6.5 2 8.1 4.8c.3.5.3 1.1 0 1.6-1.6 2.8-4.6 4.8-8.1 4.8s-6.5-2-8.1-4.8z" opacity={BACK} />
    <circle cx="10" cy="10" r="3" />
  </Glyph>
)

export const DoneIcon = (props: PlaceIconProps) => (
  <Glyph {...props}>
    <circle cx="10" cy="10" r="7.3" opacity={BACK} />
    <path d="M6.9 10.3l2.2 2.2 4.2-4.7" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
  </Glyph>
)

/** Cards on a large sheet, tied together. */
export const BoardIcon = (props: PlaceIconProps) => (
  <Glyph {...props}>
    <path d="M7.4 6.3h2.8c1.4 0 2.5 1.1 2.5 2.5v2.8" fill="none" stroke="currentColor" strokeWidth="1.5" opacity={MID} />
    <rect x="2.4" y="3" width="6.8" height="6.6" rx="2" />
    <rect x="9.4" y="10.6" width="8.2" height="6.4" rx="2" opacity={BACK} />
  </Glyph>
)

/** Pages one after the other. */
export const DeckIcon = (props: PlaceIconProps) => (
  <Glyph {...props}>
    <rect x="4.6" y="2.6" width="10.8" height="3" rx="1.4" opacity={BACK} />
    <rect x="2.6" y="5.2" width="14.8" height="10" rx="2.4" opacity={MID} />
    <path d="M8.6 8.2v4c0 .5.5.7.9.5l3.2-2c.3-.2.3-.7 0-.9l-3.2-2c-.4-.3-.9 0-.9.4z" stroke="var(--ground, var(--bg-rail))" strokeWidth="1.2" paintOrder="stroke" />
    <rect x="7" y="16.4" width="6" height="1.5" rx=".75" />
  </Glyph>
)

/** Several beside each other, and one of them it is. */
export const DecisionIcon = (props: PlaceIconProps) => (
  <Glyph {...props}>
    <rect x="2.6" y="5" width="4.4" height="10" rx="1.6" opacity={BACK} />
    <rect x="7.8" y="3" width="4.4" height="14" rx="1.6" />
    <rect x="13" y="5" width="4.4" height="10" rx="1.6" opacity={BACK} />
  </Glyph>
)

/** Colours fanned out. */
export const SwatchIcon = (props: PlaceIconProps) => (
  <Glyph {...props}>
    <rect x="3" y="2.8" width="5.6" height="14.4" rx="2" />
    <path d="M10 6.2l1.6-1.6c.8-.8 2-.8 2.8 0l1.2 1.2c.8.8.8 2 0 2.8L10 14.2z" opacity={MID} />
    <path d="M11.4 17.2l4.2-4.3h.1c1 0 1.7.8 1.7 1.7v.9c0 1-.8 1.7-1.7 1.7z" opacity={BACK} />
    <circle cx="5.8" cy="14.2" r="1.1" fill="var(--ground, var(--bg-rail))" />
  </Glyph>
)

/** What the playbook holds: a card with steps, a sentence with a gap in it, and an eye. */
export const PatternIcon = (props: PlaceIconProps) => (
  <Glyph {...props}>
    <rect x="5.6" y="2.6" width="11.8" height="11.8" rx="2.6" opacity={BACK} />
    <rect x="2.6" y="5.6" width="11.8" height="11.8" rx="2.6" />
    <path d="M5.6 9.6h5.8M5.6 13.2h3.4" fill="none" stroke="var(--ground, var(--bg-rail))" strokeWidth="1.5" strokeLinecap="round" />
  </Glyph>
)
export const PromptIcon = (props: PlaceIconProps) => (
  <Glyph {...props}>
    <path d="M2.4 6.2c0-1.6 1.3-2.8 2.8-2.8h9.6c1.6 0 2.8 1.3 2.8 2.8v5.2c0 1.6-1.3 2.8-2.8 2.8H9.4l-3.3 2.6c-.4.3-1 .1-1-.5v-2.1c-1.5-.1-2.7-1.3-2.7-2.8z" opacity={BACK} />
    <rect x="5" y="6.1" width="3" height="1.7" rx=".85" />
    <rect x="8.8" y="5.5" width="6" height="2.9" rx="1.2" />
    <rect x="5" y="10" width="7.4" height="1.7" rx=".85" />
  </Glyph>
)
export const TasteIcon = (props: PlaceIconProps) => (
  <Glyph {...props}>
    <path d="M10 4.2c4.2 0 7 2.9 8.2 5.2.2.4.2.8 0 1.2-1.2 2.3-4 5.2-8.2 5.2s-7-2.9-8.2-5.2c-.2-.4-.2-.8 0-1.2C3 7.1 5.8 4.2 10 4.2z" opacity={BACK} />
    <circle cx="10" cy="10" r="3.4" />
  </Glyph>
)
