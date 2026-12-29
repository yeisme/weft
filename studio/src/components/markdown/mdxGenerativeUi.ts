import { compareText } from './uiComparisonText'
// Safe, zero-eval declarative MDX Intelligent UI parser with true progressive streaming.
//
// Accepts both fenced blocks (```mdx-ui / ```mdx / ```intelligent-ui) and top-level MDX JSX tags
// embedded directly inside Markdown/Agent streams. Never uses eval, Function, or innerHTML:
// only the strict native Weft Intelligent UI component allowlist is mapped into typed `UiSpec`
// records drawn with theme-token React components.

import {
  parseWeftUi,
  uiFlag,
  specHasContent,
  type UiBar,
  type UiCardItem,
  type UiCheckItem,
  type UiColumn,
  type UiCompareAsset,
  type UiMetric,
  type UiSelectOption,
  type UiSpec,
  type UiStep,
  type UiTone,
} from './generativeUiSpec'

export interface MdxNode {
  tag: string
  props: Record<string, unknown>
  children: MdxNode[]
  text: string
  closed: boolean
}

export interface MdxUiStreamingResult {
  ok: boolean
  specs: UiSpec[]
  streaming: boolean
  /** Human-readable name of an in-flight component or item still streaming in. */
  pendingLabel?: string
  /** Optional raw error hint once streaming completes without valid specs. */
  reason?: 'empty' | 'unsupported' | 'syntax'
}

export const MDX_UI_ROOT_TAGS = [
  'MetricGrid',
  'KpiRow',
  'KpiGrid',
  'Metrics',
  'Metric',
  'KpiCard',
  'BarChart',
  'Chart',
  'CompareTable',
  'Comparison',
  'Timeline',
  'Roadmap',
  'CardGrid',
  'Cards',
  'InsightCard',
  'Checklist',
  'ActionChecklist',
  'SelectList',
  'DropdownList',
  'ChoiceList',
  'Callout',
  'AssetCompare',
] as const

const ROOT_TAG_SET = new Set<string>(MDX_UI_ROOT_TAGS.map((t) => t.toLowerCase()))

/** Matches a line starting a top-level declarative MDX Intelligent UI tag (complete or mid-stream). */
export const MDX_UI_ROOT_TAG_RE = new RegExp(
  `^<(${MDX_UI_ROOT_TAGS.join('|')})(?=\\s|\\/|>|$)`,
)

export function isMdxUiRootLine(trimmedLine: string): boolean {
  return MDX_UI_ROOT_TAG_RE.test(trimmedLine)
}

export function extractMdxRootTagName(trimmedLine: string): string | null {
  const m = MDX_UI_ROOT_TAG_RE.exec(trimmedLine)
  return m ? m[1] : null
}

const TONES = new Set<UiTone>(['signal', 'ok', 'star', 'danger', 'ink'])
/** One series, one colour, as in `generativeUiSpec.ts`. */
const CHART_TONE: UiTone = 'signal'

function asStr(v: unknown, max = 240): string {
  if (typeof v === 'string') return v.trim().slice(0, max)
  if (typeof v === 'number' && Number.isFinite(v)) return String(v)
  return ''
}

function asNum(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v !== 'string') return null
  const m = /-?\d[\d,]*(?:\.\d+)?|-?\.\d+/.exec(v)
  if (!m) return null
  const n = Number(m[0].replace(/,/g, ''))
  return Number.isFinite(n) ? n : null
}

function asTone(v: unknown, fallback: UiTone): UiTone {
  const raw = asStr(v, 16).toLowerCase()
  if (raw === 'warn' || raw === 'warning') return 'star'
  if (raw === 'tip' || raw === 'success') return 'ok'
  if (raw === 'note' || raw === 'info') return 'signal'
  if (raw === 'error') return 'danger'
  return TONES.has(raw as UiTone) ? (raw as UiTone) : fallback
}

function asTrend(explicit: unknown, delta: string): UiMetric['trend'] {
  const t = asStr(explicit, 8).toLowerCase()
  if (t === 'up' || t === 'down' || t === 'flat') return t
  if (/^[+↑▲]/.test(delta)) return 'up'
  if (/^[-−↓▼]/.test(delta)) return 'down'
  return 'flat'
}

/** Parses a JSX expression literal (`{...}`) safely without eval. */
function parseJsxExprValue(raw: string): unknown {
  const s = raw.trim()
  if (!s) return undefined
  if (s === 'true') return true
  if (s === 'false') return false
  if (s === 'null') return null
  if (/^-?\d+(?:\.\d+)?$/.test(s)) return Number(s)
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1)
  }
  // Try JSON directly (arrays / objects / strings)
  try {
    return JSON.parse(s)
  } catch {
    // Allow unquoted object keys & single-quoted strings common in hand-written MDX JSX
    const normalized = s
      .replace(/,(\s*[}\]])/g, '$1')
      .replace(/([{,]\s*)([a-zA-Z_$][\w$-]*)(\s*:)/g, '$1"$2"$3')
      .replace(/'([^'\\]*(?:\\.[^'\\]*)*)'/g, (_, inner: string) => JSON.stringify(inner.replace(/\\'/g, "'")))
    try {
      return JSON.parse(normalized)
    } catch {
      return s
    }
  }
}

/** Parses attributes inside a JSX opening tag; returns partial props even if the tag is still streaming. */
function parseProps(attrText: string): Record<string, unknown> {
  const props: Record<string, unknown> = Object.create(null)
  let i = 0
  const n = attrText.length

  while (i < n) {
    while (i < n && /\s/.test(attrText[i])) i += 1
    if (i >= n) break
    const nameStart = i
    while (i < n && /[a-zA-Z0-9_:-]/.test(attrText[i])) i += 1
    const name = attrText.slice(nameStart, i)
    if (!name) {
      i += 1
      continue
    }
    while (i < n && /\s/.test(attrText[i])) i += 1
    if (attrText[i] !== '=') {
      props[name] = true
      continue
    }
    i += 1
    while (i < n && /\s/.test(attrText[i])) i += 1
    if (i >= n) break

    const ch = attrText[i]
    if (ch === '"' || ch === "'") {
      const quote = ch
      i += 1
      let val = ''
      let closed = false
      while (i < n) {
        if (attrText[i] === '\\' && i + 1 < n) {
          val += attrText[i + 1]
          i += 2
          continue
        }
        if (attrText[i] === quote) {
          i += 1
          closed = true
          break
        }
        val += attrText[i]
        i += 1
      }
      if (closed) props[name] = val
    } else if (ch === '{') {
      i += 1
      const exprStart = i
      let depth = 1
      let inQuote: string | null = null
      while (i < n && depth > 0) {
        const c = attrText[i]
        if (inQuote) {
          if (c === '\\') {
            i += 2
            continue
          }
          if (c === inQuote) inQuote = null
        } else {
          if (c === '"' || c === "'" || c === '`') inQuote = c
          else if (c === '{') depth += 1
          else if (c === '}') depth -= 1
        }
        i += 1
      }
      if (depth === 0) {
        props[name] = parseJsxExprValue(attrText.slice(exprStart, i - 1))
      }
    } else {
      const valStart = i
      while (i < n && !/\s/.test(attrText[i])) i += 1
      props[name] = parseJsxExprValue(attrText.slice(valStart, i))
    }
  }

  return props
}

interface TokenizeResult {
  invalid: boolean
  roots: MdxNode[]
  hasUnclosedTag: boolean
  pendingLabel?: string
}

/**
 * Lightweight streaming JSX-subset tokenizer/tree builder.
 * Handles self-closing tags, nested children, expression props `{...}`, and truncated in-flight tags.
 */
function parseMdxNodes(source: string): TokenizeResult {
  const roots: MdxNode[] = []
  const stack: MdxNode[] = []
  let i = 0
  const n = source.length
  let invalid = false
  let hasUnclosedTag = false
  let pendingLabel: string | undefined

  const appendNode = (node: MdxNode) => {
    if (stack.length > 0) stack[stack.length - 1].children.push(node)
    else roots.push(node)
  }

  const appendText = (chunk: string) => {
    if (stack.length === 0) {
      if (chunk.trim()) invalid = true
      return
    }
    if (!chunk) return
    const parent = stack[stack.length - 1]
    parent.text = parent.text ? `${parent.text}${chunk}` : chunk
  }

  while (i < n) {
    const lt = source.indexOf('<', i)
    if (lt === -1) {
      appendText(source.slice(i))
      break
    }
    if (lt > i) {
      appendText(source.slice(i, lt))
    }

    // Comment <!-- ... --> or {/* ... */}
    if (source.startsWith('<!--', lt)) {
      const end = source.indexOf('-->', lt + 4)
      if (end === -1) {
        hasUnclosedTag = true
        break
      }
      i = end + 3
      continue
    }

    // Closing tag </Tag>
    if (source[lt + 1] === '/') {
      const gt = source.indexOf('>', lt + 2)
      if (gt === -1) {
        hasUnclosedTag = true
        break
      }
      const closeTag = source.slice(lt + 2, gt).trim().toLowerCase()
      if (/^[A-Z]/.test(source[lt + 2]) && stack.at(-1)?.tag.toLowerCase() !== closeTag) invalid = true
      for (let s = stack.length - 1; s >= 0; s -= 1) {
        if (stack[s].tag.toLowerCase() === closeTag) {
          stack[s].closed = true
          stack.length = s
          break
        }
      }
      i = gt + 1
      continue
    }

    // Opening tag <Tag ...> or <Tag ... />
    const nameMatch = /^<([A-Z][A-Za-z0-9_-]*)/.exec(source.slice(lt))
    if (!nameMatch) {
      // Not a JSX component tag (e.g. `< 5` comparison text) — keep as literal text
      appendText('<')
      i = lt + 1
      continue
    }

    const tag = nameMatch[1]
    let pos = lt + nameMatch[0].length
    let inQuote: string | null = null
    let braceDepth = 0
    let tagEnd = -1

    while (pos < n) {
      const ch = source[pos]
      if (inQuote) {
        if (ch === '\\') {
          pos += 2
          continue
        }
        if (ch === inQuote) inQuote = null
      } else {
        if (ch === '"' || ch === "'") inQuote = ch
        else if (ch === '{') braceDepth += 1
        else if (ch === '}' && braceDepth > 0) braceDepth -= 1
        else if (ch === '>' && braceDepth === 0) {
          tagEnd = pos
          break
        }
      }
      pos += 1
    }

    if (tagEnd === -1) {
      // Mid-stream partial opening tag: extract label/title if already typed for shimmer hint
      hasUnclosedTag = true
      const partialProps = parseProps(source.slice(lt + nameMatch[0].length))
      pendingLabel =
        asStr(partialProps.title, 48) ||
        asStr(partialProps.label, 48) ||
        tag
      break
    }

    const rawInside = source.slice(lt + nameMatch[0].length, tagEnd)
    const selfClosing = /\/\s*$/.test(rawInside)
    const attrText = selfClosing ? rawInside.replace(/\/\s*$/, '') : rawInside
    const node: MdxNode = {
      tag,
      props: parseProps(attrText),
      children: [],
      text: '',
      closed: selfClosing,
    }
    appendNode(node)
    if (!selfClosing) {
      stack.push(node)
    }
    i = tagEnd + 1
  }

  if (stack.length > 0) {
    hasUnclosedTag = true
    if (!pendingLabel) {
      const top = stack[stack.length - 1]
      pendingLabel = asStr(top.props.title, 48) || asStr(top.props.label, 48) || top.tag
    }
  }

  return { roots, hasUnclosedTag, pendingLabel, invalid }
}

function nodeToMetric(node: MdxNode): UiMetric | null {
  const label = asStr(node.props.label ?? node.props.name ?? node.props.title, 60)
  const value = asStr(node.props.value ?? node.props.amount ?? node.text, 40)
  if (!label && !value) return null
  const delta = asStr(node.props.delta ?? node.props.change, 24)
  return {
    label,
    value,
    delta: delta || undefined,
    trend: asTrend(node.props.trend, delta),
    hint: asStr(node.props.hint ?? node.props.note ?? node.props.description, 80) || undefined,
    tone: node.props.tone === undefined ? undefined : asTone(node.props.tone, 'ink'),
  }
}

function nodeToBar(node: MdxNode, index: number): UiBar | null {
  const rawValue = node.props.value ?? node.props.y ?? node.props.count ?? node.props.amount
  const value = asNum(rawValue)
  if (value === null) return null
  const label = asStr(node.props.label ?? node.props.name ?? node.props.category ?? node.text, 40) || String(index + 1)
  const display =
    asStr(node.props.display ?? node.props.text, 24) ||
    (typeof rawValue === 'string' ? asStr(rawValue, 24) : String(Math.round(value * 100) / 100))
  return {
    label,
    value,
    display,
    tone: asTone(node.props.tone ?? node.props.color, CHART_TONE),
  }
}

function nodeToSpec(node: MdxNode): UiSpec | null {
  const key = node.tag.toLowerCase()
  const title = asStr(node.props.title ?? node.props.heading, 100) || undefined

  if (key === 'metricgrid' || key === 'kpirow' || key === 'kpigrid' || key === 'metrics') {
    const items: UiMetric[] = []
    if (Array.isArray(node.props.items)) {
      const fromProp = parseWeftUi(JSON.stringify({ type: 'metrics', title, items: node.props.items }))
      if (fromProp.ok && fromProp.specs[0]?.kind === 'metrics') items.push(...fromProp.specs[0].items)
    }
    for (const ch of node.children) {
      if (['metric', 'kpicard', 'kpi', 'item', 'stat'].includes(ch.tag.toLowerCase())) {
        const m = nodeToMetric(ch)
        if (m) items.push(m)
      }
    }
    return { kind: 'metrics', title, items }
  }

  if (key === 'metric' || key === 'kpicard') {
    const m = nodeToMetric(node)
    return m ? { kind: 'metrics', items: [m] } : null
  }

  if (key === 'barchart' || key === 'chart') {
    const bars: UiBar[] = []
    const propData = node.props.data ?? node.props.bars ?? node.props.items
    if (Array.isArray(propData)) {
      const fromProp = parseWeftUi(
        JSON.stringify({
          type: 'bar-chart',
          title,
          unit: node.props.unit,
          orientation: node.props.orientation,
          data: propData,
        }),
      )
      if (fromProp.ok && fromProp.specs[0]?.kind === 'bar-chart') {
        return fromProp.specs[0]
      }
    }
    node.children.forEach((ch, idx) => {
      if (['bar', 'item', 'datum', 'series'].includes(ch.tag.toLowerCase())) {
        const b = nodeToBar(ch, idx)
        if (b) bars.push(b)
      }
    })
    const orientation = asStr(node.props.orientation, 12).toLowerCase()
    const horizontal = orientation ? orientation.startsWith('h') : bars.length > 7 || bars.some((b) => b.label.length > 9)
    return {
      kind: 'bar-chart',
      title,
      unit: asStr(node.props.unit, 12) || undefined,
      bars,
      horizontal,
    }
  }

  if (key === 'comparetable' || key === 'comparison') {
    if (Array.isArray(node.props.columns) || Array.isArray(node.props.rows)) {
      const fromProp = parseWeftUi(
        JSON.stringify({
          type: 'comparison',
          title,
          columns: node.props.columns ?? [],
          rows: node.props.rows ?? [],
        }),
      )
      if (fromProp.ok && fromProp.specs[0]?.kind === 'comparison') return fromProp.specs[0]
    }
    const columns: UiColumn[] = []
    const rows: Array<{ label: string; values: string[] }> = []
    for (const ch of node.children) {
      const ck = ch.tag.toLowerCase()
      if (ck === 'column' || ck === 'col') {
        columns.push({
          label: asStr(ch.props.label ?? ch.props.title ?? ch.text, 40),
          highlight: uiFlag(ch.props.highlight ?? ch.props.recommended),
        })
      } else if (ck === 'row') {
        const rawVals = Array.isArray(ch.props.values) ? ch.props.values : []
        rows.push({
          label: asStr(ch.props.label ?? ch.props.feature ?? ch.props.name, 60),
          values: rawVals.slice(0, 6).map((v) => (v === true ? '✓' : v === false ? '—' : asStr(v, 80))),
        })
      }
    }
    return { kind: 'comparison', title, columns, rows }
  }

  if (key === 'timeline' || key === 'roadmap') {
    const steps: UiStep[] = []
    if (Array.isArray(node.props.steps)) {
      const fromProp = parseWeftUi(JSON.stringify({ type: 'timeline', title, steps: node.props.steps }))
      if (fromProp.ok && fromProp.specs[0]?.kind === 'timeline') steps.push(...fromProp.specs[0].steps)
    }
    for (const ch of node.children) {
      if (['step', 'milestone', 'event', 'item'].includes(ch.tag.toLowerCase())) {
        const stTitle = asStr(ch.props.title ?? ch.props.label ?? ch.props.name, 80)
        if (!stTitle) continue
        const rawStatus = asStr(ch.props.status ?? ch.props.state, 16).toLowerCase()
        const status: UiStep['status'] =
          rawStatus === 'done' || rawStatus === 'complete' || rawStatus === 'completed'
            ? 'done'
            : rawStatus === 'active' || rawStatus === 'current' || rawStatus === 'doing'
              ? 'active'
              : 'todo'
        steps.push({
          title: stTitle,
          date: asStr(ch.props.date ?? ch.props.when ?? ch.props.time, 40) || undefined,
          description: asStr(ch.props.description ?? ch.props.body ?? ch.text, 200) || undefined,
          status,
        })
      }
    }
    return { kind: 'timeline', title, steps }
  }

  if (key === 'cardgrid' || key === 'cards') {
    const items: UiCardItem[] = []
    if (Array.isArray(node.props.items)) {
      const fromProp = parseWeftUi(JSON.stringify({ type: 'cards', title, items: node.props.items }))
      if (fromProp.ok && fromProp.specs[0]?.kind === 'cards') items.push(...fromProp.specs[0].items)
    }
    for (const ch of node.children) {
      if (['card', 'insightcard', 'item'].includes(ch.tag.toLowerCase())) {
        const cTitle = asStr(ch.props.title ?? ch.props.label, 80)
        const cBody = asStr(ch.props.body ?? ch.props.description ?? ch.text, 240)
        if (!cTitle && !cBody) continue
        items.push({
          title: cTitle,
          body: cBody || undefined,
          tag: asStr(ch.props.tag ?? ch.props.badge, 24) || undefined,
          tone: asTone(ch.props.tone, 'signal'),
        })
      }
    }
    return { kind: 'cards', title, items }
  }

  if (key === 'insightcard') {
    const cTitle = asStr(node.props.title ?? node.props.label, 80)
    const cBody = asStr(node.props.body ?? node.props.description ?? node.text, 240)
    if (!cTitle && !cBody) return null
    return {
      kind: 'cards',
      items: [
        {
          title: cTitle,
          body: cBody || undefined,
          tag: asStr(node.props.tag ?? node.props.badge, 24) || undefined,
          tone: asTone(node.props.tone, 'signal'),
        },
      ],
    }
  }

  if (key === 'checklist' || key === 'actionchecklist') {
    const items: UiCheckItem[] = []
    if (Array.isArray(node.props.items)) {
      for (const raw of node.props.items.slice(0, 24)) {
        if (typeof raw === 'string') {
          const clean = raw.trim()
          if (clean) items.push({ label: clean.slice(0, 120), checked: false })
        } else if (raw && typeof raw === 'object') {
          const rec = raw as Record<string, unknown>
          const label = asStr(rec.label ?? rec.title ?? rec.text, 120)
          if (label) {
            items.push({
              label,
              checked: uiFlag(rec.checked ?? rec.done),
              note: asStr(rec.note ?? rec.description, 160) || undefined,
            })
          }
        }
      }
    }
    for (const ch of node.children) {
      if (['checkitem', 'item', 'task', 'step'].includes(ch.tag.toLowerCase())) {
        const label = asStr(ch.props.label ?? ch.props.title ?? ch.text, 120)
        if (!label) continue
        items.push({
          label,
          checked: uiFlag(ch.props.checked ?? ch.props.done),
          note: asStr(ch.props.note ?? ch.props.description, 160) || undefined,
        })
      }
    }
    return { kind: 'checklist', title, items }
  }

  if (key === 'selectlist' || key === 'dropdownlist' || key === 'choicelist') {
    const options: UiSelectOption[] = []
    const rawOpts = node.props.options ?? node.props.items
    if (Array.isArray(rawOpts)) {
      for (const raw of rawOpts.slice(0, 24)) {
        if (typeof raw === 'string') {
          const clean = raw.trim()
          if (clean) options.push({ value: clean.slice(0, 60), label: clean.slice(0, 80) })
        } else if (raw && typeof raw === 'object') {
          const rec = raw as Record<string, unknown>
          const label = asStr(rec.label ?? rec.title ?? rec.name, 80)
          const value = asStr(rec.value ?? rec.id ?? label, 60)
          if (label && value) {
            options.push({
              value,
              label,
              badge: asStr(rec.badge ?? rec.tag, 24) || undefined,
              description: asStr(rec.description ?? rec.hint ?? rec.note, 160) || undefined,
              selected: uiFlag(rec.selected ?? rec.default),
            })
          }
        }
      }
    }
    for (const ch of node.children) {
      if (['option', 'choice', 'item'].includes(ch.tag.toLowerCase())) {
        const label = asStr(ch.props.label ?? ch.props.title ?? ch.text, 80)
        const value = asStr(ch.props.value ?? ch.props.id ?? label, 60)
        if (!label || !value) continue
        options.push({
          value,
          label,
          badge: asStr(ch.props.badge ?? ch.props.tag, 24) || undefined,
          description: asStr(ch.props.description ?? ch.props.hint ?? ch.text, 160) || undefined,
          selected: uiFlag(ch.props.selected ?? ch.props.default),
        })
      }
    }
    return {
      kind: 'select-list',
      title,
      placeholder: asStr(node.props.placeholder, 60) || undefined,
      description: asStr(node.props.description ?? node.props.subtitle, 160) || undefined,
      options,
    }
  }

  if (key === 'callout') {
    const body = asStr(node.props.body ?? node.text, 400)
    if (!title && !body) return null
    return {
      kind: 'callout',
      title,
      body,
      tone: asTone(node.props.tone ?? node.props.kind, 'signal'),
    }
  }

  if (key === 'assetcompare') {
    const items = Array.isArray(node.props.items) ? (node.props.items as UiCompareAsset[]) : []
    const parsed = parseWeftUi(
      JSON.stringify({
        type: 'asset-compare',
        title: title ?? '',
        items,
        differencesOnly: uiFlag(node.props.differencesOnly),
      }),
    )
    if (parsed.ok && parsed.specs[0]?.kind === 'asset-compare') return parsed.specs[0]
    return null
  }

  return null
}

/**
 * Parses declarative MDX Intelligent UI source with progressive streaming support.
 * Returns already-completed specs immediately even while later children/tags are still arriving.
 */
export function parseMdxUiStreaming(source: string, isStreamUnclosed = false): MdxUiStreamingResult {
  const trimmed = source.trim()
  if (!trimmed) {
    return { ok: false, specs: [], streaming: isStreamUnclosed, reason: 'empty' }
  }

  const { roots, hasUnclosedTag, pendingLabel, invalid } = parseMdxNodes(trimmed)
  const streaming = isStreamUnclosed
  if (!streaming && (hasUnclosedTag || invalid)) return { ok: false, specs: [], streaming: false, reason: 'syntax' }

  // Filter to recognized root tags; if an unrecognized tag was closed, report unsupported once done
  const recognized = roots.filter((r) => ROOT_TAG_SET.has(r.tag.toLowerCase()))
  if (!streaming && recognized.length !== roots.length) return { ok: false, specs: [], streaming: false, reason: 'unsupported' }
  const specs: UiSpec[] = []
  for (const root of recognized.slice(0, 8)) {
    const spec = nodeToSpec(root)
    if (spec && specHasContent(spec)) {
      // Apply the same size and data constraints to child tags and JSON attributes.
      const bounded = parseWeftUi(JSON.stringify(spec))
      if (bounded.ok) specs.push(...bounded.specs)
    }
  }

  if (specs.length > 0) {
    return { ok: true, specs, streaming, pendingLabel }
  }

  if (streaming) {
    const inferredLabel = pendingLabel || recognized[0]?.tag || roots[0]?.tag
    return { ok: false, specs: [], streaming: true, pendingLabel: inferredLabel }
  }

  if (roots.length > 0 && recognized.length === 0) {
    return { ok: false, specs: [], streaming: false, reason: 'unsupported' }
  }

  return { ok: false, specs: [], streaming: false, reason: recognized.length > 0 ? 'empty' : 'syntax' }
}

/** Extracts plain readable text from an MDX Intelligent UI block for clipboard plain-text export. */
export function stripMdxUiToPlainText(source: string): string {
  const parsed = parseMdxUiStreaming(source, false)
  if (!parsed.ok || parsed.specs.length === 0) {
    return source.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
  }
  return uiSpecsText(parsed.specs)
}

export function uiSpecsText(specs: UiSpec[], locale = 'zh-CN'): string {
  const lines: string[] = []
  for (const spec of specs) {
    if ('title' in spec && spec.title) lines.push(spec.title)
    switch (spec.kind) {
      case 'metrics':
        for (const m of spec.items) lines.push(`${m.label}: ${m.value}${m.delta ? ` (${m.delta})` : ''}${m.hint ? ` — ${m.hint}` : ''}`)
        break
      case 'bar-chart':
        for (const b of spec.bars) lines.push(`${b.label}: ${b.display}${spec.unit && !b.display.endsWith(spec.unit) ? ` ${spec.unit}` : ''}`)
        break
      case 'comparison':
        if (spec.columns.length) lines.push(spec.columns.map(c => c.label).join(' | '))
        for (const r of spec.rows) lines.push(`${r.label}: ${r.values.join(' | ')}`)
        break
      case 'timeline':
        for (const s of spec.steps) lines.push(`${s.status === 'done' ? '✓' : s.status === 'active' ? '◉' : '○'} ${s.date ? `[${s.date}] ` : ''}${s.title}${s.description ? ` — ${s.description}` : ''}`)
        break
      case 'cards':
        for (const c of spec.items) lines.push(`${c.title}${c.tag ? ` [${c.tag}]` : ''}${c.body ? `: ${c.body}` : ''}`)
        break
      case 'checklist':
        for (const c of spec.items) lines.push(`${c.checked ? '[x]' : '[ ]'} ${c.label}${c.note ? ` — ${c.note}` : ''}`)
        break
      case 'select-list':
        {
          const o = spec.options.find(option => option.selected) ?? spec.options[0]
          if (spec.description) lines.push(spec.description)
          if (o) lines.push(`${o.label}${o.badge ? ` [${o.badge}]` : ''}${o.description ? ` — ${o.description}` : ''}`)
        }
        break
      case 'callout':
        if (spec.body) lines.push(spec.body)
        break
      case 'asset-compare':
        lines.push(...compareText(spec, locale))
        break
    }
  }
  return lines.join('\n')
}
