import { parseWeftUi, specHasContent, type UiSpec } from '../../components/markdown/generativeUiSpec'

export type NoteMarkdownSegment =
  | { kind: 'markdown'; content: string }
  | { kind: 'json' | 'weft-ui'; raw: string }

type Rec = Record<string, unknown>

const MAX_ITEMS = 16
const MAX_COLS = 5
const LABEL_KEYS = ['label', 'name', 'title', 'feature', 'metric', 'key', 'dimension']
const VALUE_KEYS = ['value', 'amount', 'number', 'score', 'count']
const SUBTITLE_KEYS = ['description', 'desc', 'body', 'detail', 'summary', 'hint', 'note', 'text']
const BADGE_KEYS = ['tag', 'badge', 'status', 'stage', 'priority', 'delta']

function isRec(v: unknown): v is Rec {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function text(v: unknown, max = 140): string {
  if (typeof v === 'string') return v.trim().slice(0, max)
  if (typeof v === 'number' && Number.isFinite(v)) return String(v)
  if (typeof v === 'boolean') return v ? '✓' : '—'
  return ''
}

function formatJsonScalar(v: unknown, max = 120): string {
  const direct = text(v, max)
  if (direct) return direct
  if (Array.isArray(v)) {
    return v
      .slice(0, 6)
      .map((item) => text(item, 32))
      .filter(Boolean)
      .join(' · ')
      .slice(0, max)
  }
  if (isRec(v)) {
    return Object.entries(v)
      .slice(0, 4)
      .map(([k, val]) => `${k}: ${text(val, 24)}`)
      .filter((s) => !s.endsWith(': '))
      .join(', ')
      .slice(0, max)
  }
  return ''
}

function pickKey(obj: Rec, keys: readonly string[]): { key: string; value: string } | null {
  for (const k of keys) {
    if (k in obj) {
      const val = formatJsonScalar(obj[k])
      if (val) return { key: k, value: val }
    }
  }
  return null
}

function parseJsonSafe(raw: string): unknown {
  const trimmed = raw.trim()
  if (!trimmed) return undefined
  try {
    return JSON.parse(trimmed)
  } catch {
    try {
      return JSON.parse(trimmed.replace(/,(\s*[}\]])/g, '$1'))
    } catch {
      return undefined
    }
  }
}

/** Splits note markdown into ordered prose segments and fenced `json` / `weft-ui` blocks. */
export function splitNoteMarkdownSegments(markdown: string): NoteMarkdownSegment[] {
  if (!markdown) return []
  const lines = markdown.split(/\r?\n/)
  const segments: NoteMarkdownSegment[] = []
  let mdBuf: string[] = []
  let i = 0

  const flushMd = () => {
    const joined = mdBuf.join('\n').trim()
    if (joined) segments.push({ kind: 'markdown', content: joined })
    mdBuf = []
  }

  while (i < lines.length) {
    const line = lines[i]
    const fenceMatch = /^```(json|weft-ui)\s*$/i.exec(line.trim())
    if (fenceMatch) {
      flushMd()
      const lang = fenceMatch[1].toLowerCase() as 'json' | 'weft-ui'
      const codeLines: string[] = []
      i += 1
      while (i < lines.length && lines[i].trim() !== '```') {
        codeLines.push(lines[i])
        i += 1
      }
      if (i < lines.length && lines[i].trim() === '```') i += 1
      segments.push({ kind: lang, raw: codeLines.join('\n').trim() })
      continue
    }
    mdBuf.push(line)
    i += 1
  }

  flushMd()
  return segments
}

type Entry = { key: string; value: string }
/** Pairs of a name and a value: the name in front, as a dictionary has it. */
const pairs = (entries: Entry[], title?: string): UiSpec => ({ kind: 'cards', title, items: entries.map(({ key, value }) => ({ tag: key, title: value, tone: 'signal' })) })
const entriesOf = (obj: Rec, skip?: string): Entry[] => Object.entries(obj).filter(([key]) => key !== skip).slice(0, MAX_ITEMS).map(([key, value]) => ({ key, value: formatJsonScalar(value) })).filter((entry) => entry.value)

function figureOfList(list: unknown[], title?: string, corner?: string): UiSpec | null {
  const slice = list.slice(0, MAX_ITEMS)
  const records = slice.filter(isRec)
  if (records.length && records.length === slice.length) {
    // Numbers with a name, and nothing else in them.
    const numbers = records.flatMap((rec) => {
      const label = pickKey(rec, LABEL_KEYS)?.value
      const value = pickKey(rec, VALUE_KEYS)?.value
      if (!label || !value || Object.keys(rec).some((key) => ![LABEL_KEYS, VALUE_KEYS, SUBTITLE_KEYS, BADGE_KEYS].some((known) => known.includes(key)))) return []
      return [{ label, value, delta: text(rec.delta ?? rec.change, 24) || undefined, trend: 'flat' as const, hint: pickKey(rec, SUBTITLE_KEYS)?.value }]
    })
    if (numbers.length === records.length) return { kind: 'metrics', title, items: numbers }

    // The same things said of several: a table.
    const labelKey = pickKey(records[0], LABEL_KEYS)?.key
    const columns = [...new Set(records.flatMap((rec) => Object.keys(rec)))].filter((key) => key !== labelKey).slice(0, MAX_COLS)
    if (labelKey && columns.length >= 2) {
      return {
        kind: 'comparison', title,
        columns: [...(corner ? [corner] : []), ...columns].map((label) => ({ label, highlight: false })),
        rows: records.map((rec) => ({ label: formatJsonScalar(rec[labelKey], 60) || '—', values: columns.map((key) => formatJsonScalar(rec[key], 60) || '—') })),
      }
    }

    const items = records.flatMap((rec) => {
      const label = pickKey(rec, LABEL_KEYS)?.value
      const value = pickKey(rec, VALUE_KEYS)?.value
      const name = label || value || formatJsonScalar(rec, 80)
      return name ? [{ title: name, body: pickKey(rec, SUBTITLE_KEYS)?.value || (label && value) || undefined, tag: pickKey(rec, BADGE_KEYS)?.value, tone: 'signal' as const }] : []
    })
    if (items.length) return { kind: 'cards', title, items }
  }
  const items = slice.map((item) => ({ title: formatJsonScalar(item, 100), tone: 'signal' as const })).filter((item) => item.title)
  return items.length ? { kind: 'cards', title, items } : null
}

/** What a fenced `weft-ui` or `json` block shows. Any data that is a list, a table or a few pairs can be drawn; for the rest this is empty. */
export function figuresOf(raw: string, lang: 'json' | 'weft-ui' = 'json'): UiSpec[] {
  const written = (): UiSpec[] => { const ui = parseWeftUi(raw); return ui.ok ? ui.specs.filter(specHasContent) : [] }
  if (lang === 'weft-ui') return raw.trim() ? written() : []

  const parsed = parseJsonSafe(raw)
  const one = (figure: UiSpec | null) => (figure ? [figure] : [])
  if (Array.isArray(parsed)) return one(figureOfList(parsed))
  if (!isRec(parsed)) return []
  if ('type' in parsed || 'kind' in parsed || 'component' in parsed) {
    const specs = written()
    if (specs.length) return specs
  }

  const named = pickKey(parsed, ['title', 'name', 'heading', 'subject'])
  for (const key of ['metrics', 'rows', 'items', 'features', 'entries', 'data', 'stats', 'cards']) {
    const list = parsed[key]
    const figure = Array.isArray(list) ? figureOfList(list, named?.value, text(parsed.labelHeader ?? parsed.dimensionHeader, 32)) : null
    if (figure) return [figure]
  }
  for (const key of ['keyValues', 'pairs', 'fields', 'properties', 'attributes']) {
    const map = parsed[key]
    const entries = isRec(map) ? entriesOf(map) : []
    if (entries.length) return [pairs(entries, named?.value)]
  }
  const entries = entriesOf(parsed, named?.key)
  return entries.length ? [pairs(entries, named?.value)] : []
}
