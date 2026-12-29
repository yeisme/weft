// Declarative `weft-ui` cards (§4.2): an agent describes a KPI row, chart, comparison, timeline or
// card list as JSON and the app draws it with native components — no script, no HTML, no remote
// anything. This file only turns untrusted JSON into a small, bounded, fully-typed model:
//   • tolerant of the shapes models really emit (aliases, strings for numbers, arrays for objects);
//   • strict about output: lengths and counts are clamped, and only literal six-digit hex swatches
//     are accepted as asset data. Card styling always uses theme tones.

export type UiTone = 'signal' | 'ok' | 'star' | 'danger' | 'ink'

/** Card styling uses the active theme's own tokens. */
export const UI_TONE_VAR: Record<UiTone, string> = {
  signal: 'var(--signal)',
  ok: 'var(--ok)',
  star: 'var(--star)',
  danger: 'var(--danger)',
  ink: 'var(--ink-2)',
}

/** Models may encode checkbox flags as strings. Only affirmative values opt in. */
export function uiFlag(v: unknown) {
  return v === true || v === 1 || (typeof v === 'string' && /^(true|1|yes)$/i.test(v.trim()))
}

const TONES = new Set<string>(Object.keys(UI_TONE_VAR))
/** One series, one colour. A bar differs only when its author says why it should. */
const CHART_TONE: UiTone = 'signal'

export interface UiMetric {
  label: string
  value: string
  delta?: string
  trend: 'up' | 'down' | 'flat'
  hint?: string
  /** Set only when the author says whether the change is for the better. */
  tone?: UiTone
}

export interface UiBar {
  label: string
  value: number
  /** What is printed next to the bar (the model's own formatting when it gave one). */
  display: string
  tone: UiTone
}

export interface UiColumn {
  label: string
  highlight: boolean
}

export interface UiStep {
  title: string
  date?: string
  description?: string
  status: 'done' | 'active' | 'todo'
}

export interface UiCardItem {
  title: string
  body?: string
  tag?: string
  tone: UiTone
}

export interface UiCheckItem {
  label: string
  checked: boolean
  note?: string
}

export interface UiSelectOption {
  value: string
  label: string
  badge?: string
  description?: string
  selected?: boolean
}

const mediaKinds = ['', 'image', 'audio', 'video', 'interactive', 'document'] as const
const stages = ['spark', 'curated', 'building', 'realized', 'monetized'] as const

export interface UiCompareAsset {
  id: string
  title: string
  media: typeof mediaKinds[number]
  stage: typeof stages[number]
  rating: number
  tags: string[]
  size?: number
  width?: number
  height?: number
  colors?: string[]
}

export type UiSpec =
  | { kind: 'asset-compare'; title: string; items: UiCompareAsset[]; differencesOnly?: boolean }
  | { kind: 'metrics'; title?: string; items: UiMetric[] }
  | { kind: 'bar-chart'; title?: string; unit?: string; bars: UiBar[]; horizontal: boolean }
  | { kind: 'comparison'; title?: string; columns: UiColumn[]; rows: Array<{ label: string; values: string[] }> }
  | { kind: 'timeline'; title?: string; steps: UiStep[] }
  | { kind: 'cards'; title?: string; items: UiCardItem[] }
  | { kind: 'checklist'; title?: string; items: UiCheckItem[] }
  | { kind: 'select-list'; title?: string; placeholder?: string; description?: string; options: UiSelectOption[] }
  | { kind: 'callout'; title?: string; body: string; tone: UiTone }

export type UiParseResult =
  | { ok: true; specs: UiSpec[] }
  | { ok: false; reason: 'json' | 'unsupported' | 'invalid'; kind?: string }

export type UiStreamingParseResult =
  | { ok: true; specs: UiSpec[]; streaming: boolean }
  | { ok: false; reason: 'streaming' | 'json' | 'unsupported' | 'invalid'; kind?: string; partialTitle?: string }

const KIND_ALIASES: Record<string, UiSpec['kind']> = {
  'asset-compare': 'asset-compare',
  metrics: 'metrics', metric: 'metrics', kpi: 'metrics', kpis: 'metrics', stats: 'metrics', stat: 'metrics',
  'bar-chart': 'bar-chart', barchart: 'bar-chart', bar: 'bar-chart', chart: 'bar-chart',
  comparison: 'comparison', compare: 'comparison', table: 'comparison',
  timeline: 'timeline', steps: 'timeline', roadmap: 'timeline',
  cards: 'cards', card: 'cards', list: 'cards',
  checklist: 'checklist', tasks: 'checklist', todos: 'checklist',
  'select-list': 'select-list', select: 'select-list', dropdown: 'select-list', options: 'select-list', choices: 'select-list',
  callout: 'callout', notice: 'callout', alert: 'callout',
}

const LIMITS = { metrics: 12, bars: 24, columns: 6, rows: 24, steps: 30, cards: 24, text: 240 } as const

type Rec = Record<string, unknown>
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v)
const list = (v: unknown, max: number): unknown[] => (Array.isArray(v) ? v.slice(0, max) : [])
const pick = (o: Rec, ...keys: string[]): unknown => keys.map((k) => o[k]).find((v) => v !== undefined && v !== null)

/** Strings and finite numbers only; everything else (objects, booleans, null) is "no text". */
function text(v: unknown, max: number = LIMITS.text): string {
  if (typeof v === 'string') return v.trim().slice(0, max)
  if (typeof v === 'number' && Number.isFinite(v)) return String(v)
  return ''
}

function toneOf(v: unknown, fallback: UiTone): UiTone {
  const t = text(v, 12).toLowerCase()
  return TONES.has(t) ? (t as UiTone) : fallback
}

/** `12`, `"12.5"`, `"1,200"`, `"$3.4M"`, `"87%"` → a plain number, or `null`. */
function numeric(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (typeof v !== 'string') return null
  const m = /-?\d[\d,]*(?:\.\d+)?|-?\.\d+/.exec(v)
  if (!m) return null
  const n = Number(m[0].replace(/,/g, ''))
  return Number.isFinite(n) ? n : null
}

function trendOf(explicit: unknown, delta: string): UiMetric['trend'] {
  const t = text(explicit, 8).toLowerCase()
  if (t === 'up' || t === 'down' || t === 'flat') return t
  if (/^[+↑▲]/.test(delta)) return 'up'
  if (/^[-−↓▼]/.test(delta)) return 'down'
  return 'flat'
}

function metrics(o: Rec): UiSpec {
  const items = list(pick(o, 'items', 'metrics', 'data', 'stats'), LIMITS.metrics).flatMap((raw): UiMetric[] => {
    if (!isRec(raw)) return []
    const label = text(pick(raw, 'label', 'name', 'title'), 60)
    const value = text(pick(raw, 'value', 'amount', 'number'), 40)
    if (!label && !value) return []
    const delta = text(pick(raw, 'delta', 'change'), 24)
    const tone = raw.tone === undefined ? undefined : toneOf(raw.tone, 'ink')
    return [{ label, value, delta: delta || undefined, trend: trendOf(raw.trend, delta), hint: text(pick(raw, 'hint', 'note', 'description'), 80) || undefined, tone }]
  })
  return { kind: 'metrics', title: text(o.title, 100) || undefined, items }
}

function bars(o: Rec): UiSpec {
  const source = pick(o, 'data', 'items', 'bars', 'values', 'series')
  const first = Array.isArray(source) ? source[0] : undefined
  const series = isRec(first) && Array.isArray(first.data) ? first.data : isRec(source) ? Object.entries(source) : source
  const labels = list(o.labels, LIMITS.bars)
  const parsed = list(series, LIMITS.bars).flatMap((raw, i): UiBar[] => {
    const entry: Rec = Array.isArray(raw) ? { label: raw[0], value: raw[1] } : isRec(raw) ? raw : { label: labels[i], value: raw }
    const rawValue = pick(entry, 'value', 'y', 'count', 'amount')
    const value = numeric(rawValue)
    if (value === null) return []
    const label = text(pick(entry, 'label', 'name', 'x', 'category'), 40) || text(labels[i], 40) || String(i + 1)
    // The model's own formatting ("$3.4M", "87%") wins over a re-formatted number.
    const display = text(pick(entry, 'display', 'text'), 24) || (typeof rawValue === 'string' ? text(rawValue, 24) : formatNumber(value))
    return [{ label, value, display, tone: toneOf(pick(entry, 'tone', 'color'), CHART_TONE) }]
  })
  const orientation = text(o.orientation, 12).toLowerCase()
  const horizontal = orientation ? orientation.startsWith('h') : typeof o.horizontal === 'boolean'
    ? o.horizontal : parsed.length > 7 || parsed.some((b) => b.label.length > 9)
  return { kind: 'bar-chart', title: text(o.title, 100) || undefined, unit: text(o.unit, 12) || undefined, bars: parsed, horizontal }
}

function formatNumber(n: number): string {
  return Math.abs(n) >= 1000 ? n.toLocaleString('en-US', { maximumFractionDigits: 1 }) : String(Math.round(n * 100) / 100)
}

function cell(v: unknown): string {
  if (v === true) return '✓'
  if (v === false) return '—'
  return text(v, 80)
}

function comparison(o: Rec): UiSpec {
  const columns = list(pick(o, 'columns', 'options', 'headers'), LIMITS.columns).map((raw): UiColumn =>
    isRec(raw)
      ? { label: text(pick(raw, 'label', 'name', 'title'), 40), highlight: uiFlag(pick(raw, 'highlight', 'recommended', 'featured')) }
      : { label: text(raw, 40), highlight: false },
  )
  const rows = list(pick(o, 'rows', 'features', 'items'), LIMITS.rows).flatMap((raw): Array<{ label: string; values: string[] }> => {
    if (Array.isArray(raw)) return [{ label: cell(raw[0]), values: raw.slice(1, LIMITS.columns + 1).map(cell) }]
    if (!isRec(raw)) return []
    const values = list(pick(raw, 'values', 'cells', 'data'), LIMITS.columns).map(cell)
    return [{ label: text(pick(raw, 'label', 'name', 'feature'), 60), values }]
  })
  return { kind: 'comparison', title: text(o.title, 100) || undefined, columns, rows }
}

function timeline(o: Rec): UiSpec {
  const steps = list(pick(o, 'steps', 'items', 'events', 'milestones'), LIMITS.steps).flatMap((raw): UiStep[] => {
    const rec = isRec(raw) ? raw : { title: raw }
    const title = text(pick(rec, 'title', 'label', 'name'), 80)
    if (!title) return []
    const status = text(pick(rec, 'status', 'state'), 12).toLowerCase()
    return [
      {
        title,
        date: text(pick(rec, 'date', 'time', 'when'), 40) || undefined,
        description: text(pick(rec, 'description', 'body', 'detail'), 200) || undefined,
        status: status === 'done' || status === 'complete' || status === 'completed' ? 'done' : status === 'active' || status === 'current' || status === 'doing' ? 'active' : 'todo',
      },
    ]
  })
  return { kind: 'timeline', title: text(o.title, 100) || undefined, steps }
}

function cards(o: Rec): UiSpec {
  const items = list(pick(o, 'items', 'cards', 'data'), LIMITS.cards).flatMap((raw): UiCardItem[] => {
    const rec = isRec(raw) ? raw : { title: raw }
    const title = text(pick(rec, 'title', 'label', 'name'), 80)
    const body = text(pick(rec, 'body', 'description', 'text'), 240)
    if (!title && !body) return []
    return [{ title, body: body || undefined, tag: text(pick(rec, 'tag', 'badge'), 24) || undefined, tone: toneOf(rec.tone, 'signal') }]
  })
  return { kind: 'cards', title: text(o.title, 100) || undefined, items }
}

function boundedInteger(value: unknown, min: number, max = Number.MAX_SAFE_INTEGER) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max ? value : undefined
}

function assetText(value: string, max: number) {
  return [...value.slice(0, max * 2).trim()].slice(0, max).join('')
}

// Mirror domain.ValidSlug without trimming or truncating an identifier into a different asset.
// Copy only the fields we render. In particular, ignore any URLs or actions on the source object.
function assetCompare(o: Rec): UiSpec | null {
  if (!Array.isArray(o.items) || o.items.length < 2 || o.items.length > 6 || typeof o.title !== 'string') return null
  const items: UiCompareAsset[] = []
  for (const raw of o.items) {
    if (!isRec(raw)) return null
    const { id, title, tags } = raw
    const media = mediaKinds.find((kind) => kind === raw.media)
    const stage = stages.find((kind) => kind === raw.stage)
    const rating = boundedInteger(raw.rating, 0, 5)
    if (typeof id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(id) || items.some((item) => item.id === id)) return null
    if (media === undefined || !stage || rating === undefined || typeof title !== 'string' || !Array.isArray(tags)) return null
    const colors = list(raw.colors, 6)
      .filter((c): c is string => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c))
      .map((c) => c.toUpperCase())
    items.push({
      id, title: assetText(title, 120) || id, media, stage, rating,
      tags: [...new Set(list(tags, 8).map((tag) => typeof tag === 'string' ? assetText(tag, 48) : '').filter(Boolean))],
      size: boundedInteger(raw.size, 0),
      width: boundedInteger(raw.width, 1),
      height: boundedInteger(raw.height, 1),
      colors: colors.length ? colors : undefined,
    })
  }
  return { kind: 'asset-compare', title: text(o.title, 120), items, differencesOnly: o.differencesOnly === true }
}

function checklist(o: Rec): UiSpec {
  const items = list(pick(o, 'items', 'tasks', 'steps', 'data'), LIMITS.cards).flatMap((raw): UiCheckItem[] => {
    const rec = isRec(raw) ? raw : { label: raw }
    const label = text(pick(rec, 'label', 'title', 'text', 'name'), 120)
    if (!label) return []
    return [{ label, checked: uiFlag(pick(rec, 'checked', 'done', 'completed')), note: text(pick(rec, 'note', 'description'), 160) || undefined }]
  })
  return { kind: 'checklist', title: text(o.title, 100) || undefined, items }
}

function selectList(o: Rec): UiSpec {
  const options = list(pick(o, 'options', 'items', 'choices', 'data'), LIMITS.cards).flatMap((raw): UiSelectOption[] => {
    const rec = isRec(raw) ? raw : { label: raw, value: raw }
    const label = text(pick(rec, 'label', 'title', 'name'), 80)
    const value = text(pick(rec, 'value', 'id', 'key') ?? label, 60)
    if (!label || !value) return []
    return [{
      value,
      label,
      badge: text(pick(rec, 'badge', 'tag'), 24) || undefined,
      description: text(pick(rec, 'description', 'hint', 'note'), 160) || undefined,
      selected: uiFlag(pick(rec, 'selected', 'default')),
    }]
  })
  return {
    kind: 'select-list',
    title: text(o.title, 100) || undefined,
    placeholder: text(o.placeholder, 60) || undefined,
    description: text(pick(o, 'description', 'subtitle'), 160) || undefined,
    options,
  }
}

function callout(o: Rec): UiSpec {
  const title = text(o.title, 100) || undefined
  const body = text(pick(o, 'body', 'text', 'message', 'description'), 400)
  return { kind: 'callout', title, body, tone: toneOf(pick(o, 'tone', 'variant', 'level'), 'signal') }
}

const BUILDERS: Record<UiSpec['kind'], (o: Rec) => UiSpec | null> = {
  metrics, 'bar-chart': bars, comparison, timeline, cards, 'asset-compare': assetCompare,
  checklist, 'select-list': selectList, callout,
}

/** True once a card has something to draw (an empty `items: []` is valid JSON but not a card). */
export function specHasContent(spec: UiSpec): boolean {
  switch (spec.kind) {
    case 'asset-compare':
      return spec.items.length >= 2
    case 'metrics':
      return spec.items.length > 0
    case 'bar-chart':
      return spec.bars.length > 0
    case 'comparison':
      return spec.columns.length > 0 || spec.rows.length > 0
    case 'timeline':
      return spec.steps.length > 0
    case 'cards':
      return spec.items.length > 0
    case 'checklist':
      return spec.items.length > 0
    case 'select-list':
      return spec.options.length > 0
    case 'callout':
      return Boolean(spec.body || spec.title)
  }
}

/**
 * Best-effort O(n) repair for a half-streamed JSON payload so completed items inside a `weft-ui`
 * stream can render live before the closing fence arrives.
 */
export function repairPartialJson(source: string): string | null {
  let s = source.trim()
  if (!s || (s[0] !== '{' && s[0] !== '[')) return null

  const stack: string[] = []
  let inString = false
  let escaped = false
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i]
    if (inString) {
      if (escaped) {
        escaped = false
      } else if (ch === '\\') {
        escaped = true
      } else if (ch === '"') {
        inString = false
      }
      continue
    }
    if (ch === '"') {
      inString = true
    } else if (ch === '{') {
      stack.push('}')
    } else if (ch === '[') {
      stack.push(']')
    } else if ((ch === '}' || ch === ']') && stack.length > 0 && stack[stack.length - 1] === ch) {
      stack.pop()
    }
  }

  if (inString) {
    if (escaped) s = s.slice(0, -1)
    s += '"'
  }

  // Trim trailing dangling property keys, colons, commas or truncated primitive tokens
  for (let pass = 0; pass < 4; pass += 1) {
    const before = s
    s = s
      .replace(/,\s*$/, '')
      .replace(/([{,]\s*"(?:[^"\\]|\\.)*"\s*:\s*)$/, (m) => (m.startsWith('{') ? '{' : ''))
      .replace(/([{,]\s*"(?:[^"\\]|\\.)*"\s*:\s*(?:tru|tr|t|fals|fal|fa|f|nul|nu|n|-)\s*)$/, (m) => (m.startsWith('{') ? '{' : ''))
      .replace(/([{,]\s*"(?:[^"\\]|\\.)*"\s*)$/, (m) => (m.startsWith('{') ? '{' : ''))
      .replace(/,\s*$/, '')
    if (s === before) break
  }

  // Recompute remaining open containers after trimming
  const closeStack: string[] = []
  inString = false
  escaped = false
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i]
    if (inString) {
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === '"') inString = false
      continue
    }
    if (ch === '"') inString = true
    else if (ch === '{') closeStack.push('}')
    else if (ch === '[') closeStack.push(']')
    else if ((ch === '}' || ch === ']') && closeStack.length > 0 && closeStack[closeStack.length - 1] === ch) {
      closeStack.pop()
    }
  }
  if (inString) s += '"'
  s = s.replace(/,\s*$/, '')
  while (closeStack.length > 0) s += closeStack.pop()
  return s
}

/** True only when a partially-streamed spec already has at least one meaningful completed item. */
function specHasStreamableItem(spec: UiSpec): boolean {
  switch (spec.kind) {
    case 'metrics':
      return spec.items.some((m) => Boolean(m.label && m.value))
    case 'bar-chart':
      return spec.bars.length > 0
    case 'comparison':
      return spec.columns.length > 0 && spec.rows.length > 0
    case 'timeline':
      return spec.steps.length > 0
    case 'cards':
      return spec.items.some((c) => Boolean(c.title && c.body))
    case 'checklist':
      return spec.items.length > 0
    case 'select-list':
      return spec.options.length > 0
    case 'callout':
      return Boolean(spec.body && spec.body.length >= 4)
    case 'asset-compare':
      return spec.items.length >= 2
  }
}

/**
 * Progressive streaming parser for ```weft-ui blocks:
 * - Complete valid JSON → `{ ok: true, specs, streaming: false }`
 * - Partial JSON with >=1 complete item → `{ ok: true, specs, streaming: true }` (live card updates!)
 * - Partial JSON before first complete item → `{ ok: false, reason: 'streaming', partialTitle }`
 */
export function parseWeftUiStreaming(source: string, isStreamUnclosed = false): UiStreamingParseResult {
  const strict = parseWeftUi(source)
  if (strict.ok) {
    return { ok: true, specs: strict.specs, streaming: isStreamUnclosed }
  }
  const trimmed = source.trim()
  if (!isStreamUnclosed) return strict

  const repaired = repairPartialJson(trimmed)
  if (repaired) {
    const partial = parseWeftUi(repaired)
    if (partial.ok) {
      const ready = partial.specs.filter(specHasStreamableItem)
      if (ready.length > 0) {
        return { ok: true, specs: ready, streaming: true }
      }
    }
  }

  const titleMatch = /"title"\s*:\s*"([^"\\]{1,80})"/.exec(trimmed)
  return {
    ok: false,
    reason: 'streaming',
    partialTitle: titleMatch?.[1],
  }
}

function parseJson(source: string): unknown {
  try {
    return JSON.parse(source)
  } catch {
    // Models love trailing commas; one cheap retry before giving up.
    return JSON.parse(source.replace(/,(\s*[}\]])/g, '$1'))
  }
}

/**
 * Parses a ```weft-ui fence. Accepts one card, an array of cards, or `{ "blocks" | "components": [...] }`.
 * Never throws: bad JSON (including a half-streamed fence) is reported, not raised.
 */
export function parseWeftUi(source: string): UiParseResult {
  let data: unknown
  try {
    data = parseJson(source.trim())
  } catch {
    return { ok: false, reason: 'json' }
  }
  const nested = isRec(data) ? pick(data, 'blocks', 'components') : undefined
  const entries = Array.isArray(data) ? data : Array.isArray(nested) && !('type' in (data as Rec)) ? nested : [data]
  const specs: UiSpec[] = []
  for (const entry of entries.slice(0, 8)) {
    if (!isRec(entry)) return { ok: false, reason: 'unsupported' }
    const rawKind = text(pick(entry, 'type', 'kind', 'component'), 24).toLowerCase()
    const kind = Object.hasOwn(KIND_ALIASES, rawKind) ? KIND_ALIASES[rawKind] : rawKind ? undefined : 'cards'
    if (!kind) return { ok: false, reason: 'unsupported', kind: rawKind }
    const spec = BUILDERS[kind](entry)
    if (!spec) return { ok: false, reason: 'invalid' }
    specs.push(spec)
  }
  return specs.length > 0 ? { ok: true, specs } : { ok: false, reason: 'unsupported' }
}
