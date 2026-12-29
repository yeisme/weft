// `html-preview` documents (§4.2). The agent's HTML runs inside `<iframe sandbox="allow-scripts"
// srcDoc>` — an opaque origin with script execution only, no forms, popups, modals or top
// navigation, and `referrerPolicy="no-referrer"`. CSS variables do not cross an iframe boundary, so the
// active theme's tokens are copied in as a `:root` block: the preview matches whichever of the five
// themes is on, without the document being able to read anything back.

/** Tokens a preview can style itself with. */
const PREVIEW_TOKENS = [
  '--bg-canvas', '--bg-surface', '--bg-well', '--bg-hover',
  '--ink', '--ink-2', '--ink-3', '--line', '--line-strong',
  '--signal', '--signal-bg', '--signal-border', '--ok', '--ok-bg', '--star', '--star-bg', '--danger', '--danger-bg',
] as const

/** Colour-ish values only: nothing that could close the declaration or the style element. */
const SAFE_VALUE_RE = /^[#(),.\s%\w/+-]+$/

/** `--ink:#161513;--bg-surface:…` from the live document (empty entries are skipped, not guessed). */
export function readThemeTokens(root: Element = document.documentElement): string {
  const computed = getComputedStyle(root)
  return PREVIEW_TOKENS.flatMap((token) => {
    const value = computed.getPropertyValue(token).trim()
    return value && SAFE_VALUE_RE.test(value) ? [`${token}:${value}`] : []
  }).join(';')
}

/** What the page calls itself, in its title or in its first heading. */
export function htmlPageName(html: string): string {
  return (/<(title|h1)\b[^>]*>([^<]{1,80})/i.exec(html)?.[2] ?? '').trim()
}

/** System colours stand in until a token is present, so no colour literal is ever hard-coded here. */
const BASE_CSS =
  '*,*::before,*::after{box-sizing:border-box}html,body{margin:0}' +
  'body{padding:12px;font:13px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,"PingFang SC","Noto Sans SC",sans-serif;' +
  'color:var(--ink,CanvasText);background:var(--bg-surface,Canvas)}' +
  'h1,h2,h3,h4{line-height:1.25;margin:.6em 0 .3em}a{color:var(--signal,LinkText)}' +
  'button,input,select,textarea{font:inherit}img,svg,video,canvas,table{max-width:100%}'

/** Upper bound for what is handed to `srcdoc`; past it the card shows the source instead. */
export const HTML_PREVIEW_MAX_CHARS = 200_000

/**
 * Wraps `html` in a complete document carrying the theme tokens. A full document keeps its own
 * structure (the base block is added to its `<head>`); a fragment is wrapped.
 */
export function buildHtmlPreviewDoc(html: string, tokens: string, dark: boolean): string {
  const head = `<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>:root{${tokens ? `${tokens};` : ''}color-scheme:${dark ? 'dark' : 'light'}}${BASE_CSS}</style>`
  if (/<head[\s>]/i.test(html)) return html.replace(/<head[^>]*>/i, (open) => open + head)
  if (/<html[\s>]/i.test(html)) return html.replace(/<html[^>]*>/i, (open) => `${open}<head>${head}</head>`)
  return `<!doctype html><html><head>${head}</head><body>${html}</body></html>`
}
