/** What somebody puts into the box besides words: addresses, and texts too long to read in it. */
export interface PastedLink {
  url: string
  host: string
  /** The address as people say it: without the protocol, without tracking. */
  label: string
}

export interface PastedText {
  id: string
  text: string
  kind: 'text' | 'table' | 'code' | 'colors'
}

/** A longer text is folded into one piece. It still goes along whole. */
export const LONG_TEXT = 1500
const URL_IN_TEXT = /https?:\/\/[^\s<>"'`，。；、！？（）【】「」《》]+/gi
const TRACKING = /^(?:utm_\w+|fbclid|gclid|mc_\w+|spm|share_token|xsec_\w+|igshid|si)$/i

/** Two addresses that open the same page read the same here. The service has the last word. */
export function sameAddress(raw: string): string {
  try {
    const url = new URL(raw)
    url.username = url.password = ''
    if (!/^#[!/]/.test(url.hash)) url.hash = ''
    for (const key of [...url.searchParams.keys()]) if (TRACKING.test(key)) url.searchParams.delete(key)
    return url.href.replace(/\/$/, '')
  } catch {
    return raw.trim()
  }
}

function toLink(raw: string): PastedLink | null {
  const clean = raw.replace(/[),.;:!?\]}*_]+$/, '')
  try {
    const url = new URL(clean)
    if (!/^https?:$/.test(url.protocol) || !url.hostname.includes('.')) return null
    const host = url.hostname.replace(/^www\./, '')
    const path = decodeURI(new URL(sameAddress(clean)).pathname).replace(/\/$/, '')
    return { url: clean, host, label: host + path }
  } catch {
    return null
  }
}

export function mergeLinks(have: readonly PastedLink[], more: readonly PastedLink[]): PastedLink[] {
  const seen = new Set<string>()
  return [...have, ...more].filter((link) => {
    const key = sameAddress(link.url)
    return !seen.has(key) && seen.add(key)
  })
}

/** The addresses in a text, each once, and the words around them. */
export function splitLinks(text: string): { links: PastedLink[]; rest: string } {
  const found: PastedLink[] = []
  const rest = text.replace(URL_IN_TEXT, (raw) => {
    const link = toLink(raw)
    if (!link) return raw
    found.push(link)
    return raw.slice(link.url.length)
  })
  return { links: mergeLinks([], found), rest: rest.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/[ \t]{2,}/g, ' ').trim() }
}

/** Cells copied from a spreadsheet arrive as lines with tabs. As a Markdown table they stay a table. */
export function tableFromTabs(text: string): string | null {
  const rows = text.replace(/\r/g, '').replace(/\n+$/, '').split('\n').map((line) => line.split('\t'))
  if (rows.length < 2 || rows[0].length < 2 || rows.some((row) => row.length !== rows[0].length)) return null
  const line = (cells: string[]) => `| ${cells.map((cell) => cell.trim().replaceAll('|', '\\|')).join(' | ')} |`
  return [line(rows[0]), line(rows[0].map(() => '---')), ...rows.slice(1).map(line)].join('\n')
}

const COLOR = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![0-9a-z])|(?:rgb|hsl|oklch|oklab)a?\([\d\s,./%a-z-]{5,40}\)/gi

/** The colours of a text that holds nothing else. */
export function colorsIn(text: string): string[] {
  const found = text.match(COLOR)
  return found && !/[^\s,;:、，；|/·-]/.test(text.replace(COLOR, '')) ? [...new Set(found)] : []
}

/** What becomes of a pasted text. `null` leaves it to the box as it is. */
export function readPaste(text: string): { links: PastedLink[] } | { piece: PastedText } | { insert: string } | null {
  const { links, rest } = splitLinks(text)
  if (links.length > 0 && !rest) return { links }
  const colors = colorsIn(text)
  if (colors.length > 0) return { piece: { id: crypto.randomUUID(), kind: 'colors', text: colors.join('\n') } }
  const table = tableFromTabs(text)
  if (table) return table.length > LONG_TEXT ? { piece: { ...longText(table), kind: 'table' } } : { insert: table }
  return text.length > LONG_TEXT ? { piece: longText(text) } : null
}

const CODE = /^\s*(?:import |export |const |let |function |class |def |package |#include|<\w+[^>]*>|\{|\/\/)|[;{}]\s*$/

export function longText(text: string): PastedText {
  const lines = text.split('\n')
  const coded = lines.filter((line) => CODE.test(line)).length
  return { id: crypto.randomUUID(), text, kind: lines.length > 3 && coded / lines.length > 0.3 ? 'code' : 'text' }
}
