/**
 * Per-track notes live on this device only: the audio API (`PatchAudioTrackRequest`) has no
 * notes field, and we would rather be explicit about that than silently discard what a user typed.
 */
const noteKey = (assetId: string) => `weft-audio-note:${assetId}`

export function loadTrackNote(assetId: string): string {
  try {
    return typeof localStorage === 'undefined' ? '' : (localStorage.getItem(noteKey(assetId)) ?? '')
  } catch {
    return ''
  }
}

export function saveTrackNote(assetId: string, note: string): void {
  try {
    if (typeof localStorage === 'undefined') return
    if (note.trim()) localStorage.setItem(noteKey(assetId), note)
    else localStorage.removeItem(noteKey(assetId))
  } catch {
    // Storage can be full or blocked (private mode); notes are best-effort by design.
  }
}
