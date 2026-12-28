// How a document looks in lists and at its head: its icon, and where its cover is cut. The side bar reads this on every
// page, so it stays apart from the Markdown parser, which brings a YAML library along.

export interface DocFrontmatterValue {
  icon?: string
  coverY?: number
}

/** Reads the page-presentation keys (#25) from leading YAML frontmatter; missing → `undefined`. */
export function readDocFrontmatter(markdown: string): DocFrontmatterValue {
  if (!markdown.startsWith('---')) return {}
  const lines = markdown.replace(/\r\n/g, '\n').split('\n')
  const out: DocFrontmatterValue = {}
  for (let i = 1; i < lines.length; i += 1) {
    const trimmed = lines[i].trim()
    if (trimmed === '---') break
    if (trimmed.startsWith('#') || !trimmed) continue
    const m = /^([a-zA-Z0-9_.\u4e00-\u9fff-]+)\s*:\s*(.*)$/.exec(trimmed)
    if (!m) continue
    if (m[1].trim() === 'icon') out.icon = m[2].trim().replace(/^["']|["']$/g, '')
    if (m[1].trim() === 'cover_y') {
      const n = Number.parseInt(m[2].trim(), 10)
      if (!Number.isNaN(n)) out.coverY = Math.min(100, Math.max(0, n))
    }
  }
  return out
}

/**
 * Sets (or removes, with `undefined`) one page-presentation key. Creates frontmatter when the
 * document has none and preserves every other key, line ending and ordering. Translation flows
 * already protect frontmatter keys, so bilingual editions keep `icon` / `cover_y` untouched.
 */
export function writeDocFrontmatterValue(
  markdown: string,
  key: 'icon' | 'cover_y',
  value: string | number | undefined,
): string {
  const hasCRLF = markdown.includes('\r\n')
  const nl = hasCRLF ? '\r\n' : '\n'
  const lines = markdown.replace(/\r\n/g, '\n').split('\n')
  const rendered = value === undefined ? undefined : `${key}: ${String(value)}`
  if (lines[0]?.trim() !== '---') {
    if (rendered === undefined) return markdown
    return ['---', rendered, '---', '', ...lines].join(nl)
  }
  const end = lines.findIndex((l, i) => i > 0 && l.trim() === '---')
  if (end === -1) {
    if (rendered === undefined) return markdown
    return ['---', rendered, '---', '', ...lines].join(nl)
  }
  const body = lines.slice(1, end)
  const keyRe = new RegExp(`^\\s*${key}\\s*:`)
  const at = body.findIndex((l) => keyRe.test(l))
  if (rendered === undefined) {
    if (at === -1) return markdown
    body.splice(at, 1)
  } else if (at === -1) body.push(rendered)
  else body[at] = rendered
  return ['---', ...body, '---', ...lines.slice(end + 1)].join(nl)
}
