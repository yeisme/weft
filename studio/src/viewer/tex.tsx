import { useEffect, useState } from 'react'

type Katex = typeof import('katex').default

let loaded: Katex | null = null
let pending: Promise<Katex> | null = null
const cache = new Map<string, string | null>()

/** KaTeX is a third of the reader and most shares have no formula, so it is fetched from the share's own folder when one is there. */
function load() {
  pending ??= import('katex').then((mod) => (loaded = mod.default), (error: unknown) => {
    pending = null
    throw error
  })
  return pending
}

/**
 * A formula as MathML, which the browser sets itself: no style sheet and no font has to go along with every share.
 * `undefined` while the typesetter is on its way, `null` when the formula cannot be read.
 */
function useMathml(formula: string, display: boolean): string | null | undefined {
  const [katex, setKatex] = useState<Katex | null>(() => loaded)
  useEffect(() => {
    if (katex) return
    let live = true
    load().then((mod) => { if (live) setKatex(() => mod) }, () => undefined)
    return () => { live = false }
  }, [katex])
  if (!katex) return undefined
  const key = `${display ? 'd' : 'i'}:${formula}`
  const hit = cache.get(key)
  if (hit !== undefined) return hit
  let html: string | null
  try {
    const set = katex.renderToString(formula, { displayMode: display, output: 'mathml', throwOnError: false, strict: 'ignore', trust: false, maxSize: 40, maxExpand: 200 })
    html = set.includes('katex-error') ? null : set
  } catch {
    html = null
  }
  cache.set(key, html)
  return html
}

/** A formula in a line. Its source stands there until it is set, and stays when it cannot be. */
export function Tex({ formula, display }: { formula: string; display: boolean }) {
  const html = useMathml(formula, display)
  if (!html) return <code className="weft-share-tex">{formula}</code>
  return <span className={display ? 'weft-share-tex-line' : undefined} dangerouslySetInnerHTML={{ __html: html }} />
}

/** A formula on lines of its own. */
export function Formula({ formula, zh }: { formula: string; zh: boolean }) {
  const html = useMathml(formula, true)
  if (html === null) {
    return (
      <div className="weft-embed weft-formula-wrong">
        <span className="weft-embed-source">{formula}</span>
        <span className="weft-embed-note" data-tone="danger">{zh ? '这个公式排不出来。' : 'This formula cannot be typeset.'}</span>
      </div>
    )
  }
  if (html === undefined) return <div className="weft-formula-raw">{formula}</div>
  return <div className="weft-formula" role="math" aria-label={formula} dangerouslySetInnerHTML={{ __html: html }} />
}
