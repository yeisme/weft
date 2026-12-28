import type { MouseEvent } from 'react'

/** A click with ⌘ adds one thing or takes it away, a click with ⇧ takes everything from the last one up to here. `null` is a plain click. */
export function pickWith(e: Pick<MouseEvent, 'metaKey' | 'ctrlKey' | 'shiftKey'>, id: string, ids: readonly string[], picked: string | null, checked: readonly string[]): string[] | null {
  // What is picked alone counts as the first of several.
  const now = checked.length ? checked : picked && ids.includes(picked) ? [picked] : []
  if (e.shiftKey) {
    const from = ids.indexOf(picked && ids.includes(picked) ? picked : (now.at(-1) ?? id))
    const to = ids.indexOf(id)
    return ids.slice(Math.min(from, to), Math.max(from, to) + 1)
  }
  if (e.metaKey || e.ctrlKey) return now.includes(id) ? now.filter((one) => one !== id) : [...now, id]
  return null
}
