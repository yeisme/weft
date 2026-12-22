const TAG_RE = /<\/?[a-z!][^>]*>/i
const HIDDEN_ELEMENT_RE = /<(script|style|template|svg|title)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi
const BLOCK_END_RE = /<\/(?:h[1-6]|p|li|div|section|article|header|footer|main|button|label|td|th)\s*>|<br\s*\/?>/gi

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

function decodeEntities(text: string): string {
  return text.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (whole, body: string) => {
    if (body[0] !== '#') return ENTITIES[body.toLowerCase()] ?? whole
    const code = body[1]?.toLowerCase() === 'x' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10)
    return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole
  })
}

/**
 * What a visitor would read on the page, for the preview of an HTML asset: no markup, scripts or `<title>`,
 * separate pieces joined by a middle dot. Plain text comes back untouched. Excerpts may end mid-tag.
 */
export function htmlToPreviewText(source: string): string {
  if (!TAG_RE.test(source)) return source.trim()
  const text = source
    .replace(/<!--[\s\S]*?(?:-->|$)/g, ' ')
    .replace(HIDDEN_ELEMENT_RE, ' ')
    .replace(BLOCK_END_RE, '\n')
    .replace(/<[^>]*>/g, ' ')
    .replace(/<[^>]*$/, ' ')
  return decodeEntities(text)
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => /[\p{L}\p{N}]/u.test(line))
    .join(' · ')
}

/** A note that opens with its own title as a heading would show it twice: once on the card, once in the text. */
export function dropRepeatedTitle(markdown: string, title: string): string {
  const match = /^\s*#{1,3}[ \t]+(.+?)[ \t]*#*[ \t]*(?:\r?\n|$)/.exec(markdown)
  if (!match || match[1].trim().toLowerCase() !== title.trim().toLowerCase()) return markdown
  const rest = markdown.slice(match[0].length).trimStart()
  return rest || markdown
}
