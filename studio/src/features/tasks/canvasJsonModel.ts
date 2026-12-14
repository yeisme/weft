import { parseWeftUi, specHasContent, type UiSpec } from '../../components/markdown/generativeUiSpec'

export type NoteMarkdownSegment =
  | { kind: 'markdown'; content: string }
  | { kind: 'json' | 'weft-ui'; raw: string }

export type CanvasStructuredModel =
  | { kind: 'weft-ui'; specs: UiSpec[] }
  | {
      kind: 'matrix'
      title?: string
      labelHeader?: string
      columns: string[]
      rows: Array<{ label: string; values: string[] }>
    }
  | {
      kind: 'metrics'
      title?: string
      items: Array<{ label: string; value: string; delta?: string; hint?: string }>
    }
  | {
      kind: 'kv'
      title?: string
      entries: Array<{ key: string; value: string }>
    }
  | {
      kind: 'list'
      title?: string
      items: Array<{ title: string; subtitle?: string; badge?: string }>
    }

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

export function formatJsonScalar(v: unknown, max = 120): string {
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

function buildFromArray(arr: unknown[], title?: string, labelHeader?: string): CanvasStructuredModel | null {
  const slice = arr.slice(0, MAX_ITEMS)
  if (slice.length === 0) return null

  const records = slice.filter(isRec)
  if (records.length === slice.length) {
    // 1. Check if records look like KPI metrics: has label + value, and no multi-column comparison keys
    const metricItems = records.flatMap((rec) => {
      const lbl = pickKey(rec, LABEL_KEYS)?.value ?? ''
      const val = pickKey(rec, VALUE_KEYS)?.value ?? ''
      if (!lbl || !val) return []
      const extraKeys = Object.keys(rec).filter(
        (k) => !LABEL_KEYS.includes(k) && !VALUE_KEYS.includes(k) && !SUBTITLE_KEYS.includes(k) && !BADGE_KEYS.includes(k),
      )
      if (extraKeys.length > 0) return []
      return [
        {
          label: lbl,
          value: val,
          delta: text(rec.delta ?? rec.change, 24) || undefined,
          hint: pickKey(rec, SUBTITLE_KEYS)?.value || undefined,
        },
      ]
    })
    if (metricItems.length === records.length) {
      return { kind: 'metrics', title, items: metricItems }
    }

    // 2. Check if records form a comparison matrix (label key + 2+ other column keys)
    const firstLabel = pickKey(records[0], LABEL_KEYS)
    const labelKey = firstLabel?.key
    const colSet: string[] = []
    for (const rec of records) {
      for (const k of Object.keys(rec)) {
        if (k === labelKey) continue
        if (!colSet.includes(k) && colSet.length < MAX_COLS) colSet.push(k)
      }
    }
    if (labelKey && colSet.length >= 2) {
      return {
        kind: 'matrix',
        title,
        labelHeader,
        columns: colSet,
        rows: records.map((rec) => ({
          label: formatJsonScalar(rec[labelKey], 60) || '—',
          values: colSet.map((c) => formatJsonScalar(rec[c], 60) || '—'),
        })),
      }
    }

    // 3. Fallback: titled list rows
    const listItems = records.flatMap((rec) => {
      const lbl = pickKey(rec, LABEL_KEYS)?.value
      const val = pickKey(rec, VALUE_KEYS)?.value
      const sub = pickKey(rec, SUBTITLE_KEYS)?.value
      const badge = pickKey(rec, BADGE_KEYS)?.value
      const itemTitle = lbl || val || formatJsonScalar(rec, 80)
      if (!itemTitle) return []
      return [{ title: itemTitle, subtitle: sub || (lbl && val ? val : undefined), badge: badge || undefined }]
    })
    if (listItems.length > 0) return { kind: 'list', title, items: listItems }
  }

  const plainItems = slice
    .map((item) => ({ title: formatJsonScalar(item, 100) }))
    .filter((item) => Boolean(item.title))
  return plainItems.length > 0 ? { kind: 'list', title, items: plainItems } : null
}

/** Parses `weft-ui` or arbitrary structured JSON into a compact canvas card model. */
export function parseCanvasStructuredData(
  raw: string,
  lang: 'json' | 'weft-ui' = 'json',
): CanvasStructuredModel | null {
  if (!raw.trim()) return null

  if (lang === 'weft-ui') {
    const ui = parseWeftUi(raw)
    const specs = ui.ok ? ui.specs.filter(specHasContent) : []
    return specs.length > 0 ? { kind: 'weft-ui', specs } : null
  }

  const parsed = parseJsonSafe(raw)
  if (parsed === undefined || parsed === null) return null

  if (Array.isArray(parsed)) {
    return buildFromArray(parsed)
  }

  if (!isRec(parsed)) return null

  if ('type' in parsed || 'kind' in parsed || 'component' in parsed) {
    const ui = parseWeftUi(raw)
    const specs = ui.ok ? ui.specs.filter(specHasContent) : []
    if (specs.length > 0) return { kind: 'weft-ui', specs }
  }

  const title = pickKey(parsed, ['title', 'name', 'heading', 'subject'])?.value
  const labelHeader = text(parsed.labelHeader ?? parsed.dimensionHeader, 32) || undefined

  for (const arrayKey of ['metrics', 'rows', 'items', 'features', 'entries', 'data', 'stats', 'cards'] as const) {
    const candidate = parsed[arrayKey]
    if (Array.isArray(candidate) && candidate.length > 0) {
      const model = buildFromArray(candidate, title, labelHeader)
      if (model) return model
    }
  }

  for (const mapKey of ['keyValues', 'pairs', 'fields', 'properties', 'attributes'] as const) {
    const mapVal = parsed[mapKey]
    if (isRec(mapVal)) {
      const entries = Object.entries(mapVal)
        .slice(0, MAX_ITEMS)
        .map(([key, val]) => ({ key, value: formatJsonScalar(val) }))
        .filter((e) => Boolean(e.value))
      if (entries.length > 0) return { kind: 'kv', title, entries }
    }
  }

  const titleKey = pickKey(parsed, ['title', 'name', 'heading', 'subject'])?.key
  const entries = Object.entries(parsed)
    .filter(([k]) => k !== titleKey)
    .slice(0, MAX_ITEMS)
    .map(([key, val]) => ({ key, value: formatJsonScalar(val) }))
    .filter((e) => Boolean(e.value))

  return entries.length > 0 ? { kind: 'kv', title, entries } : null
}
