import type { PrototypeDTO } from '../../api/endpoints/prototypes'
import type { StudioLocale } from '../../i18n'

/**
 * What a prototype card may print. Rows written before the daemon cleaned its titles can hold the raw agent reply
 * they were saved from: a ```weft-ui fence, bare card JSON, an MDX block. None of that is ever shown. A title the
 * creator typed is returned exactly as typed.
 */
export interface PrototypeCardCopy {
  title: string
  summary: string
  /** Nothing readable was stored, so `summary` is a plain fact about the prototype instead. */
  summaryIsMeta: boolean
}

type CardSource = Pick<PrototypeDTO, 'title' | 'summary' | 'created_at' | 'updated_at'>

const MAX_TITLE = 80
const UNTITLED_RE = /^(?:untitled(?: interactive)? prototype|未命名(?:交互)?原型)$/i
const BUILD_SUMMARY_RE = /^Synthesized from Build project\s+"(.+?)"\s+\((\d+)\s+screens?\)$/i
/** A component tag such as `<MetricGrid …>`; prose never opens a word with `<` and a capital letter. */
const MDX_OPEN_RE = /<([A-Z][A-Za-z0-9]*)\b/

export function untitledPrototype(locale: StudioLocale): string {
  return locale === 'zh-CN' ? '未命名原型' : 'Untitled Prototype'
}

interface Split {
  prose: string
  payloads: string[]
}

/** Fenced blocks go to `payloads`. One that is never closed (an excerpt cut short) runs to the end. */
function splitFences(text: string): Split {
  const prose: string[] = []
  const payloads: string[] = []
  let fence: { mark: string; body: string[] } | null = null
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim()
    const run = /^(`{3,}|~{3,})/.exec(trimmed)?.[1]
    if (fence) {
      const closes = run && run[0] === fence.mark[0] && run.length >= fence.mark.length && run.length === trimmed.length
      if (!closes) fence.body.push(line)
      else {
        payloads.push(fence.body.join('\n'))
        fence = null
      }
    } else if (run) {
      // "```weft-ui {…}" keeps its payload on the marker's own line.
      const rest = trimmed.slice(run.length).replace(/^[\w-]*\s*/, '')
      const inline = rest.endsWith(run)
      if (inline) payloads.push(rest.slice(0, -run.length))
      else fence = { mark: run, body: rest ? [rest] : [] }
    } else prose.push(line)
  }
  if (fence) payloads.push(fence.body.join('\n'))
  return { prose: prose.join('\n'), payloads }
}

/** End of the JSON value that starts at `start`, or the end of the text when it was cut short. */
function jsonEnd(text: string, start: number): number {
  let depth = 0
  let quoted = false
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i]
    if (quoted) {
      if (ch === '\\') i += 1
      else if (ch === '"') quoted = false
    } else if (ch === '"') quoted = true
    else if (ch === '{' || ch === '[') depth += 1
    else if (ch === '}' || ch === ']') {
      depth -= 1
      if (depth === 0) return i + 1
    }
  }
  return text.length
}

/** Bare JSON objects and arrays of objects, whole or cut short, go to `payloads`. */
function splitJson(text: string): Split {
  const payloads: string[] = []
  let prose = ''
  let rest = text
  for (;;) {
    const at = rest.search(/\{\s*"[^"\n]*"\s*:|\[\s*\{\s*"|^\s*[[{]\s*["{]/)
    if (at < 0) return { prose: prose + rest, payloads }
    const end = jsonEnd(rest, at)
    payloads.push(rest.slice(at, end))
    prose += `${rest.slice(0, at)} `
    rest = rest.slice(end)
  }
}

/** MDX component blocks, whole or cut short, go to `payloads`. */
function splitMdx(text: string): Split {
  const payloads: string[] = []
  let prose = ''
  let rest = text
  for (;;) {
    const open = MDX_OPEN_RE.exec(rest)
    if (!open) return { prose: prose + rest, payloads }
    const from = rest.slice(open.index)
    const close = `</${open[1]}>`
    const selfClosing = /^<[A-Z][A-Za-z0-9]*\b(?:[^>"']|"[^"]*"|'[^']*')*\/>/.exec(from)
    const closeAt = from.indexOf(close)
    const length = selfClosing ? selfClosing[0].length : closeAt >= 0 ? closeAt + close.length : from.length
    payloads.push(from.slice(0, length))
    prose += `${rest.slice(0, open.index)} `
    rest = from.slice(length)
  }
}

function split(text: string): Split {
  const fences = splitFences(text)
  const json = splitJson(fences.prose)
  const mdx = splitMdx(json.prose)
  return { prose: mdx.prose, payloads: [...fences.payloads, ...json.payloads, ...mdx.payloads] }
}

function unquote(raw: string): string {
  try {
    return String(JSON.parse(`"${raw}"`))
  } catch {
    return raw
  }
}

/** The card's own title. A `title` inside its items names a row, not the card, so only the first level counts. */
function payloadTitle(payload: string): string {
  const text = payload.trim()
  const mdx = /^<[A-Z][A-Za-z0-9]*\b(?:[^>"']|"[^"]*"|'[^']*')*?\btitle\s*=\s*(?:"([^"]+)"|'([^']+)')/.exec(text)
  if (mdx) return (mdx[1] ?? mdx[2]).trim()
  if (!/^[[{]/.test(text)) return ''
  const level = text[0] === '[' ? 2 : 1
  let depth = 0
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    if (ch === '{' || ch === '[') depth += 1
    else if (ch === '}' || ch === ']') depth -= 1
    else if (ch === '"') {
      const key = /^"((?:[^"\\]|\\.)*)"(?:\s*:\s*"((?:[^"\\]|\\.)*)")?/.exec(text.slice(i))
      if (!key) return ''
      if (depth === level && key[1] === 'title' && key[2]?.trim()) return unquote(key[2]).trim()
      i += key[0].length - 1
    }
  }
  return ''
}

function plainText(markdown: string): string {
  return markdown
    .split('\n')
    .map((line) => line.replace(/^\s*(?:(?:#{1,6}|>|[-*+]|\d+[.)])\s+)+/, '').trim())
    .filter(Boolean)
    .join(' ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__|`)(.+?)\1/g, '$2')
    .replace(/\s+/g, ' ')
    .trim()
}

function clip(text: string, max: number): string {
  const chars = Array.from(text)
  return chars.length > max ? `${chars.slice(0, max).join('').trimEnd()}…` : text
}

function cleanTitle(title: string, summary: string, locale: StudioLocale): string {
  const typed = title.trim()
  const own = split(typed)
  const dirty = own.payloads.length > 0 || /[\r\n]|```|~~~/.test(typed)
  if (!typed || UNTITLED_RE.test(typed)) return untitledPrototype(locale)
  if (!dirty) return typed
  const firstLine = own.prose.split('\n').map(plainText).find((line) => /[\p{L}\p{N}]/u.test(line))
  const named = firstLine || [...own.payloads, ...split(summary).payloads].map(payloadTitle).find(Boolean)
  return named ? clip(named, MAX_TITLE) : untitledPrototype(locale)
}

function cleanSummary(summary: string, locale: StudioLocale): string {
  const text = plainText(split(summary).prose)
  if (!/[\p{L}\p{N}]/u.test(text)) return ''
  const build = BUILD_SUMMARY_RE.exec(text)
  if (!build || locale !== 'zh-CN') return text
  return `由落地项目「${build[1].replace(/\\(["\\])/g, '$1')}」生成（${build[2]} 个屏幕）`
}

export function prototypeCardCopy(item: CardSource, locale: StudioLocale): PrototypeCardCopy {
  const title = cleanTitle(item.title ?? '', item.summary ?? '', locale)
  const summary = cleanSummary(item.summary ?? '', locale)
  // A summary that only repeats the title says nothing twice.
  if (summary && summary !== title) return { title, summary, summaryIsMeta: false }
  const day = (item.updated_at || item.created_at || '').slice(0, 10)
  if (!day) return { title, summary: '', summaryIsMeta: true }
  return { title, summary: locale === 'zh-CN' ? `更新于 ${day}` : `Updated ${day}`, summaryIsMeta: true }
}
