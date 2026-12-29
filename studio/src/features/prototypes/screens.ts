import { create } from 'zustand'
import type { PrototypeDTO, PrototypeScreenDTO } from '../../api/endpoints/prototypes'

/** The screens of a prototype: which one is open, what they are called, and the sheets that the side bar and the page both open. */

type Owner = Pick<PrototypeDTO, 'entry_screen_id' | 'screens'>
type Named = Pick<PrototypeScreenDTO, 'title' | 'parent_screen_id' | 'variant_kind'>

export const benchUrl = (prototypeId: string, screenId?: string) => `/prototypes/${encodeURIComponent(prototypeId)}${screenId ? `?screen=${encodeURIComponent(screenId)}` : ''}`

/** The one that is asked for by its id or its short name, or else the one the prototype begins with. */
export function screenOf(prototype: Owner | undefined, asked: string | null | undefined): PrototypeScreenDTO | undefined {
  const screens = prototype?.screens ?? []
  return screens.find((s) => s.id === asked || s.slug === asked) ?? screens.find((s) => s.id === prototype?.entry_screen_id) ?? screens[0]
}

/** Each screen, and right after it the versions that were made of it. */
export function screenTree(screens: readonly PrototypeScreenDTO[]): { screen: PrototypeScreenDTO; versions: PrototypeScreenDTO[] }[] {
  const ids = new Set(screens.map((s) => s.id))
  const roots = screens.filter((s) => !s.parent_screen_id || !ids.has(s.parent_screen_id))
  return roots.map((screen) => ({ screen, versions: screens.filter((s) => s.parent_screen_id === screen.id) }))
}

const VERSIONS: Record<string, readonly [string, string]> = { refine: ['微调', 'Small change'], explore: ['另一版', 'Version'], reimagine: ['重来', 'Fresh start'] }

/** A version is saved as "Overview · EXPLORE 1". Under the screen it was made of, only what tells it apart is worth saying. */
export function screenName(screen: Named, zh: boolean): string {
  const made = screen.parent_screen_id ? /·\s*[A-Z]+\s+(\d+)\s*$/.exec(screen.title) : null
  if (!made) return screen.title
  const [name, english] = VERSIONS[screen.variant_kind ?? ''] ?? VERSIONS.explore
  return `${zh ? name : english} ${made[1]}`
}

interface BenchSheets {
  /** What is being given a name: a screen that is to be made, one there is already, or the prototype itself. */
  naming: 'new' | 'prototype' | PrototypeScreenDTO | null
  /** The screen somebody wants to delete, before they were asked. */
  deleting: PrototypeScreenDTO | null
}

const CLOSED: BenchSheets = { naming: null, deleting: null }

/** The side bar opens these too, and the page draws them. */
export const useBenchSheets = create<BenchSheets>(() => CLOSED)
export const closeBenchSheets = () => useBenchSheets.setState(CLOSED)
