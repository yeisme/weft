import type { CanvasCurve, CanvasRect } from './canvasHelpers'

/** From its middle outwards, where the words of a line are looked for a place. */
const PLACES = [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74, 0.18, 0.82]
const wideOf = (words: string) => [...words].reduce((sum, char) => sum + (/[\u2e80-\uffef]/.test(char) ? 12.4 : 6.8), 0)
export const meet = (a: CanvasRect, b: CanvasRect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

/** As much of the words as there is room for. */
function shorten(words: string, room: number): string {
  if (wideOf(words) <= room) return words
  let kept = words
  while (kept && wideOf(`${kept}…`) > room) kept = kept.slice(0, -1)
  return `${kept.trimEnd()}…`
}

export interface LineWords {
  x: number
  y: number
  words: string
  anchor: 'start' | 'middle' | 'end'
  box: CanvasRect
}

export interface NamedLine {
  id: string
  curve: CanvasCurve
  words: string
}

/** A place for the words of a line: over it or beside it, else on its other side; not on a card and not on other words, as long as there is such a place. */
function placeOf(curve: CanvasCurve, words: string, cards: readonly CanvasRect[], taken: readonly CanvasRect[], room = Infinity): LineWords {
  const said = shorten(words, room)
  const wide = wideOf(said)
  const way = Array.from({ length: 41 }, (_, i) => curve.at(i / 40))
  const at = (t: number, side: 1 | -1): LineWords => {
    const { x, y } = curve.at(t)
    if (!curve.flat) return { x: x + 9 * side, y, words: said, anchor: side > 0 ? 'start' : 'end', box: { x: side > 0 ? x + 9 : x - 9 - wide, y: y - 9, w: wide, h: 18 } }
    // Off the highest, or the lowest, part of the line that runs along them.
    const near = [y, ...way.filter((point) => Math.abs(point.x - x) <= wide / 2 + 3).map((point) => point.y)]
    const line = side > 0 ? Math.min(...near) - 11 : Math.max(...near) + 12
    return { x, y: line, words: said, anchor: 'middle', box: { x: x - wide / 2, y: line - 9, w: wide, h: 18 } }
  }
  const all = [...PLACES.map((t) => at(t, 1)), ...PLACES.map((t) => at(t, -1))]
  const clear = all.filter(({ box }) => !taken.some((other) => meet(box, other)))
  const free = clear.find(({ box }) => !cards.some((card) => meet(box, card)))
  if (free) return free
  // Longer than the way from one card to the other: what does not fit is said by the line itself.
  const gap = Math.abs(curve.at(1).x - curve.at(0).x) + 14
  return curve.flat && room === Infinity && gap < wide ? placeOf(curve, words, cards, taken, gap) : clear[0] ?? all[0]
}

/** Where the words of all lines stand. Two lines between the same two cards have their words on either side. */
export function placeWords(lines: readonly NamedLine[], cards: readonly CanvasRect[]): Map<string, LineWords> {
  const placed = new Map<string, LineWords>()
  for (const { id, curve, words } of lines) placed.set(id, placeOf(curve, words, cards, [...placed.values()].map(({ box }) => box)))
  return placed
}

/** Where the cross of a chosen line lies: on the line, and where it can be pressed. */
export function placeCross(curve: CanvasCurve, cards: readonly CanvasRect[]): { x: number; y: number } {
  return PLACES.map(curve.at).find(({ x, y }) => !cards.some((card) => meet({ x: x - 13, y: y - 13, w: 26, h: 26 }, card))) ?? curve.at(0.5)
}
