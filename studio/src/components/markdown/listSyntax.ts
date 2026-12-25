/** Lists in Markdown source: where one ends, how deep each line is set in, and the tree that makes. Shared by reading and live editing. */

export interface MdListItem {
  text: string
  checked?: boolean
  lineIndex: number
  /** How many levels it is set in. A top-level item leaves it out. */
  depth?: number
  /** The sign of a set-in item: its number, or a bullet. A top-level item has the sign of its list. */
  sign?: number | 'bullet'
}

const LINE = /^(\s*)(?:[-*+]|(\d+)\.)\s+(.*)$/
const TASK = /^\[(x|X| )\](?:\s+(.*))?$/

const width = (space: string) => space.replace(/\t/g, '    ').length

/** Index just past the list that starts at `from`. A line with the other sign belongs to it only when it is set in deeper. */
export function listEnd(lines: readonly string[], from: number): number {
  const first = LINE.exec(lines[from] ?? '')
  if (!first) return from
  let at = from + 1
  for (; at < lines.length; at += 1) {
    const line = LINE.exec(lines[at])
    if (!line) break
    if (Boolean(line[2]) !== Boolean(first[2]) && width(line[1]) < width(first[1]) + 2) break
  }
  return at
}

export function readList(lines: readonly string[], from: number, lineOffset = 0): { end: number; ordered: boolean; start?: number; items: MdListItem[] } | null {
  const first = LINE.exec(lines[from] ?? '')
  if (!first) return null
  const end = listEnd(lines, from)
  const levels = [width(first[1])]
  const items = lines.slice(from, end).map((source, k): MdListItem => {
    const [, space, number, body] = LINE.exec(source)!
    const indent = width(space)
    while (levels.length > 1 && indent < levels[levels.length - 1]) levels.pop()
    if (indent >= levels[levels.length - 1] + 2) levels.push(indent)
    const depth = levels.length - 1
    const task = number ? null : TASK.exec(body)
    return {
      text: task ? (task[2] ?? '') : body.trim(),
      ...(task ? { checked: task[1].toLowerCase() === 'x' } : {}),
      lineIndex: lineOffset + from + k,
      ...(depth > 0 ? { depth, sign: number ? Number.parseInt(number, 10) : ('bullet' as const) } : {}),
    }
  })
  const start = first[2] ? Number.parseInt(first[2], 10) : undefined
  return { end, ordered: Boolean(first[2]), ...(start === undefined ? {} : { start }), items }
}

export interface ListNode {
  ordered: boolean
  start?: number
  items: { item: MdListItem; inner: ListNode[] }[]
}

/** The flat lines as lists inside lists. */
export function listTree(ordered: boolean, start: number | undefined, items: readonly MdListItem[]): ListNode {
  const root: ListNode = { ordered, start, items: [] }
  const path: ListNode[] = [root]
  for (const item of items) {
    const depth = Math.min(item.depth ?? 0, path.length)
    path.length = Math.min(path.length, depth + 1)
    if (depth > 0) {
      const parent = path[depth - 1].items[path[depth - 1].items.length - 1]
      const numbered = typeof item.sign === 'number'
      if (parent && path[depth]?.ordered !== numbered) {
        path[depth] = { ordered: numbered, start: numbered ? (item.sign as number) : undefined, items: [] }
        parent.inner.push(path[depth])
      }
    }
    path[path.length - 1].items.push({ item, inner: [] })
  }
  return root
}
