import type { CollectionDTO } from '../../../api/types.gen'

/** The order the server sends, and the one a move gets before the server has answered. */
export const byPlace = (a: CollectionDTO, b: CollectionDTO) => (a.position ?? 0) - (b.position ?? 0)
export const byPin = (a: CollectionDTO, b: CollectionDTO) => (a.pin_position ?? 0) - (b.pin_position ?? 0)

const GAP = 1024

/** Numbers for `count` things that go in front of `before`, or behind the last one. */
export function numbersBetween(others: readonly number[], before: number | undefined, count: number): number[] {
  const sorted = [...others].sort((a, b) => a - b)
  if (before === undefined) {
    const last = sorted.at(-1) ?? 0
    return Array.from({ length: count }, (_, i) => last + GAP * (i + 1))
  }
  const under = sorted.filter((n) => n < before).at(-1) ?? before - GAP * 2
  return Array.from({ length: count }, (_, i) => under + ((before - under) * (i + 1)) / (count + 1))
}

/** The list as it will be after the move. */
export function moved(all: readonly CollectionDTO[], ids: readonly string[], parentId: string, beforeId?: string): CollectionDTO[] {
  const going = new Set(ids)
  const smart = all.find((c) => c.id === ids[0])?.kind === 'smart'
  const siblings = all.filter((c) => !going.has(c.id) && (c.kind === 'smart') === smart && (c.parent_id ?? '') === parentId)
  const numbers = numbersBetween(siblings.map((c) => c.position ?? 0), siblings.find((c) => c.id === beforeId)?.position, ids.length)
  return all.map((c) => {
    const at = ids.indexOf(c.id)
    return at < 0 ? c : { ...c, parent_id: parentId, position: numbers[at] }
  })
}

export function pinned(all: readonly CollectionDTO[], ids: readonly string[], on: boolean, beforeId?: string): CollectionDTO[] {
  const going = new Set(ids)
  const others = all.filter((c) => c.pinned && !going.has(c.id))
  const numbers = numbersBetween(others.map((c) => c.pin_position ?? 0), others.find((c) => c.id === beforeId)?.pin_position, ids.length)
  return all.map((c) => {
    const at = ids.indexOf(c.id)
    return at < 0 ? c : { ...c, pinned: on, pin_position: on ? numbers[at] : 0 }
  })
}

/** Folders that lie below another one of the list go with it, so they are left out. */
export function topmost(all: readonly CollectionDTO[], ids: readonly string[]): string[] {
  const chosen = new Set(ids)
  const parentOf = new Map(all.map((c) => [c.id, c.parent_id ?? '']))
  return ids.filter((id) => {
    const seen = new Set<string>()
    for (let up = parentOf.get(id); up && !seen.has(up); up = parentOf.get(up)) {
      if (chosen.has(up)) return false
      seen.add(up)
    }
    return true
  })
}
