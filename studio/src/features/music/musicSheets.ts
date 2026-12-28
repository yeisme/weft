import { create } from 'zustand'
import type { AudioPlaylistDTO, AudioTrackDTO } from '../../api/endpoints/audio'

interface MusicSheets {
  /** The playlist being written, or the songs a new one begins with. */
  editing: { playlist?: AudioPlaylistDTO; seedTrackIds?: readonly string[] } | null
  /** The song somebody wants in a playlist. */
  filing: AudioTrackDTO | null
  /** The playlist somebody wants to delete, before they were asked. */
  deleting: AudioPlaylistDTO | null
}

const CLOSED: MusicSheets = { editing: null, filing: null, deleting: null }

/** The side bar and the page open the same sheets, and the page draws them. */
export const useMusicSheets = create<MusicSheets>(() => CLOSED)

/** Whoever leaves the page leaves its sheets too, and does not find them open on the way back. */
export const closeMusicSheets = () => useMusicSheets.setState(CLOSED)
