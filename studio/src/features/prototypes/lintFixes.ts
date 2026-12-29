import type { DesignLintIssueDTO } from '../../api/endpoints/v3Interop'
import { hexToRgb, rgbToOklch } from '../vault/media/colorSpace'

/**
 * What a finding needs changed in the source, worked out here to the letter. A model is not asked, so the same finding is
 * always mended the same way, also on a computer without one, and what is shown before it happens is exactly what happens.
 * Whatever takes judgement (another layout, a missing state, better words) has no fix here.
 */
export interface SourceFix {
  html: string
  /** What stood there and what stands there now, each once. */
  changes: { from: string; to: string }[]
}

type Change = (from: string, to: string) => string

const HEAD_END = /<\/head>/gi
const CSS = /(<style[^>]*>)([\s\S]*?)(<\/style>)|(\sstyle\s*=\s*")([^"]*)(")|(\sstyle\s*=\s*')([^']*)(')/gi
const MARKUP_ONLY = /(<(?:style|script)[\s\S]*?<\/(?:style|script)>|<!--[\s\S]*?-->)/gi
const OWN_NAMES = /(:root\s*\{[^}]*\})/gi
const FONT = /(font-family\s*:\s*)((?:"[^"]*"|'[^']*'|[^;}"'])+)/gi
const GENERIC = /\b(?:sans-serif|serif|monospace|system-ui|ui-sans-serif|ui-monospace)\b|var\(|inherit|initial|unset/i

/** Only the style sheets and the style attributes, never the words of the page or its scripts. */
const inCss = (html: string, change: (css: string) => string) => html.replace(CSS, (_, ...g: (string | undefined)[]) => {
  const at = [0, 3, 6].find((i) => g[i] !== undefined) ?? 0
  return `${g[at]}${change(g[at + 1] ?? '')}${g[at + 2]}`
})
/** Everything except what the pattern matches. The pattern has one group around the whole of it. */
const except = (text: string, pattern: RegExp, change: (part: string) => string) => text.split(pattern).map((part, i) => (i % 2 ? part : change(part))).join('')

function lab(hex: string): [number, number, number] | null {
  const rgb = hexToRgb(hex)
  if (!rgb) return null
  const { l, c, h } = rgbToOklch(rgb.r, rgb.g, rgb.b)
  return [l, c * Math.cos((h * Math.PI) / 180), c * Math.sin((h * Math.PI) / 180)]
}

/** The colour of the design system that comes closest, by its name. */
export function nearestToken(hex: string, colors: Record<string, string>): string | null {
  const here = lab(hex)
  if (!here) return null
  let best: { name: string; far: number } | null = null
  for (const [name, value] of Object.entries(colors)) {
    const there = name.endsWith('_fg') ? null : lab(value)
    if (!there) continue
    const far = Math.hypot(...here.map((v, i) => v - there[i]))
    if (!best || far < best.far) best = { name, far }
  }
  return best && `var(--ds-${best.name.replace(/_/g, '-')})`
}

const RULES: Record<string, (html: string, change: Change, issue: DesignLintIssueDTO, colors: Record<string, string>) => string> = {
  'a11y.missing_viewport': (html, change) => {
    const tag = '<meta name="viewport" content="width=device-width, initial-scale=1">'
    return (html.match(HEAD_END) ?? []).length === 1 ? html.replace(HEAD_END, (end) => `${change('', tag)}\n${end}`) : html
  },
  'typography.tiny_body_text': (html, change) => inCss(html, (css) => css.replace(/(font-size\s*:\s*)([\d.]+)px/gi, (all, name: string, size: string) => (Number(size) > 0 && Number(size) < 12 ? change(all, `${name}12px`) : all))),
  'typography.font_fallback': (html, change) => inCss(html, (css) => css.replace(FONT, (all, name: string, fonts: string) => (GENERIC.test(fonts) || !fonts.trim() ? all : change(all, `${name}${fonts.trim()}, system-ui, sans-serif`)))),
  'typography.cjk_orphan_punctuation': (html, change) => except(html, MARKUP_ONLY, (text) => text.replace(/(?:<br\s*\/?>|\n)\s*([，。、；：！？）》】」』])/g, (all, mark: string) => change(all.trim(), mark))),
  'antislop.emoji_chrome': (html, change, issue) => {
    const emoji = issue.evidence?.emoji
    if (typeof emoji !== 'string' || !emoji) return html
    return html.replace(/<(button|nav|h1|h2|h3|th|label)\b[^>]*>[\s\S]*?<\/\1>/gi, (all) => (all.includes(emoji) ? all.replace(new RegExp(`${emoji}\\uFE0F?\\s*`, 'gu'), (gone) => change(gone.trim(), '')) : all))
  },
  'antislop.purple_glow': (html, change, issue) => {
    const seen = String(issue.evidence?.match ?? '').replace(/(?:…|\.\.\.)$/, '').trim()
    if (!seen) return html
    return inCss(html, (css) => css.replace(/([\w-]+)(\s*:\s*)([^;{}]+)/g, (all, name: string, colon: string) => {
      if (!all.includes(seen)) return all
      return change(all.trim(), `${name}${colon}${/shadow|image|filter/i.test(name) ? 'none' : 'var(--ds-surface)'}`)
    }))
  },
  'brand.off_palette_hex': (html, change, issue, colors) => {
    const strangers = new Set((Array.isArray(issue.evidence?.off_palette_hex) ? issue.evidence.off_palette_hex : []).map((hex) => String(hex).toUpperCase()))
    return inCss(html, (css) => except(css, OWN_NAMES, (part) => part.replace(/#(?:[0-9a-f]{6}|[0-9a-f]{3})\b/gi, (hex) => {
      const long = hex.length === 4 ? `#${[...hex.slice(1)].map((d) => d + d).join('')}` : hex
      const token = strangers.has(long.toUpperCase()) ? nearestToken(long, colors) : null
      return token ? change(hex, token) : hex
    })))
  },
}

/** The mended source, or nothing where there is no sure way to mend it. */
export function fixFor(issue: DesignLintIssueDTO, html: string | undefined, colors: Record<string, string> = {}): SourceFix | null {
  const rule = RULES[issue.rule_id]
  if (!rule || !html) return null
  const changes = new Map<string, { from: string; to: string }>()
  const next = rule(html, (from, to) => { changes.set(`${from}\n${to}`, { from, to }); return to }, issue, colors)
  return next !== html && changes.size ? { html: next, changes: [...changes.values()] } : null
}

/** The findings the daemon mends by itself, all at once (`:autofix`): by rule for the check, and by kind for what was seen while it ran. */
export const MENDED_AT_ONCE = new Set(['a11y.missing_viewport', 'a11y.missing_alt', 'a11y.unlabeled_control', 'antislop.lorem_placeholder', 'security', 'links', 'brand :root', 'a11y main'])
