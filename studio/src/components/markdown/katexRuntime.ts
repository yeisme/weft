// KaTeX behind one dynamic-import seam. This module (engine + stylesheet + fonts) is only fetched the
// first time a document actually contains math, so `main` stays lean (§4.1). Everything is bundled
// locally: no CDN, so it works offline under the app's `script-src 'self'` CSP.
import katex from 'katex'
import 'katex/dist/katex.min.css'

export interface TexRender {
  /** KaTeX markup (`output: 'html'`). Unusable when `error` is set. */
  html: string
  /** A concise reason when the formula could not be typeset. */
  error?: string
}

const CACHE_LIMIT = 300
const cache = new Map<string, TexRender>()

const ENTITY_RE = /&(?:amp|lt|gt|quot|#x27|#39);/g
const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#x27;': "'", '&#39;': "'" }

/** `ParseError: KaTeX parse error: Undefined control sequence: \foo at position 1: …` → `Undefined control sequence: \foo`. */
function conciseError(title: string): string {
  const text = title.replace(ENTITY_RE, (e) => ENTITIES[e] ?? e)
  return text
    .replace(/^ParseError:\s*/, '')
    .replace(/^KaTeX parse error:\s*/, '')
    .replace(/\s+at position \d+:.*$/s, '')
    .trim()
}

function typeset(formula: string, display: boolean): TexRender {
  try {
    const html = katex.renderToString(formula, {
      displayMode: display,
      // A syntax error must never reject: KaTeX hands back a `.katex-error` span and the component shows its own fallback.
      throwOnError: false,
      strict: 'ignore',
      output: 'html',
      trust: false,
      // Unknown or untrusted commands (`\foo`, `\href` under trust:false) are shown inline in this colour; a theme
      // token keeps it legible in all five themes instead of KaTeX's fixed red.
      errorColor: 'var(--danger)',
      // Bounds for hostile or runaway input (`\rule{999em}{9em}`, self-referential `\def`).
      maxSize: 40,
      maxExpand: 200,
    })
    const failed = /class="katex-error"[^>]*title="([^"]*)"/.exec(html)
    return failed ? { html: '', error: conciseError(failed[1]) || 'KaTeX parse error' } : { html }
  } catch (err) {
    return { html: '', error: conciseError(err instanceof Error ? err.message : String(err)) || 'KaTeX error' }
  }
}

/** Typesets `formula`; results are memoised because every parent re-render asks again. */
export function renderTex(formula: string, display: boolean): TexRender {
  const key = `${display ? 'd' : 'i'}:${formula}`
  const hit = cache.get(key)
  if (hit) return hit
  const result = typeset(formula, display)
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value as string)
  cache.set(key, result)
  return result
}
