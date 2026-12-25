import { create } from 'zustand'

/**
 * What is being dragged inside Weft right now. A browser hides the data of a drag until it is dropped, but the places it can
 * go to have to say so while it is still in the air.
 */
export interface DragSession {
  kind: 'assets' | 'folders' | 'trashed'
  assetIds: string[]
  folderIds: string[]
  /** The folder the assets are shown in. Dropping them on another one moves them. */
  from?: string
  /** What to call it when it is one thing. */
  name?: string
  /** Pinned folders and smart folders are dragged to put them in order, too. */
  smart?: boolean
}

export const useDragSession = create<{ now: DragSession | null }>(() => ({ now: null }))

let listening = false
function clear() {
  if (useDragSession.getState().now) useDragSession.setState({ now: null })
}

/** Call it in `dragstart`. The page only changes a moment later: a change right away makes the browser give up the drag. */
export function beginDrag(session: DragSession) {
  if (!listening) {
    listening = true
    window.addEventListener('dragend', clear, true)
    // The target reads the session in its own drop handler, so this one waits for it.
    window.addEventListener('drop', () => setTimeout(clear), true)
  }
  setTimeout(() => useDragSession.setState({ now: session }))
}

export const dragNow = () => useDragSession.getState().now
