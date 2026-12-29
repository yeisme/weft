export interface OutlineHeading {
  id: string
  level: 1 | 2 | 3
  text: string
}

export const TICK_WIDTH: Record<1 | 2 | 3, number> = { 1: 16, 2: 12, 3: 8 }
export const HEADING_SELECTOR = 'h1[id],h2[id],h3[id]'

export function byId(root: HTMLElement, id: string): HTMLElement | null {
  const safe =
    typeof CSS !== 'undefined' && CSS.escape
      ? `#${CSS.escape(id)}`
      : `[id="${id.replace(/"/g, '\\"')}"]`
  return root.querySelector<HTMLElement>(safe)
}

/** True when the OS asks for less motion; JS-driven smooth scrolling must honour it too. */
export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** The visible title only: controls inside a heading (the H2 "copy section" button) are not part of it. */
export function headingText(el: HTMLElement): string {
  if (el.hasAttribute('data-page-heading')) return el.textContent?.trim() ?? ''
  const clone = el.cloneNode(true) as HTMLElement
  clone.querySelectorAll('button').forEach((control) => control.remove())
  return (clone.textContent ?? '').trim()
}

/** Collects `h1–h3[id]` inside the scroll container in document order. */
export function collectHeadings(container: HTMLElement | null): OutlineHeading[] {
  if (!container) return []
  return Array.from(container.querySelectorAll<HTMLElement>(HEADING_SELECTOR), (el) => ({
    id: el.id,
    level: Number(el.tagName[1]) as 1 | 2 | 3,
    text: headingText(el),
  }))
}

export function sameHeadings(a: OutlineHeading[], b: OutlineHeading[]): boolean {
  return (
    a.length === b.length &&
    a.every((h, i) => h.id === b[i]!.id && h.level === b[i]!.level && h.text === b[i]!.text)
  )
}

/**
 * Index of the heading whose section currently occupies the viewport: the last heading whose top
 * edge is at or above the threshold line (≈ 1/3 down), so a heading scrolled past still counts.
 */
export function activeHeadingIndex(offsets: number[], viewportHeight: number): number {
  if (offsets.length === 0) return -1
  const threshold = viewportHeight * 0.34
  let active = 0
  for (let i = 0; i < offsets.length; i += 1) {
    if (offsets[i]! <= threshold) active = i
    else break
  }
  return active
}

/** Whole-number reading progress (0–100) of a scroll container; 0 when nothing can scroll. */
export function readingProgress(
  scrollTop: number,
  scrollHeight: number,
  clientHeight: number,
): number {
  const range = scrollHeight - clientHeight
  if (range <= 0) return 0
  return Math.round(Math.min(1, Math.max(0, scrollTop / range)) * 100)
}

/** The shareable anchor of a heading: the current document URL plus its `id`; text when there is no URL. */
export function headingLink(heading: OutlineHeading, loc?: Location | null): string {
  const location =
    loc === undefined ? (typeof window === 'undefined' ? null : window.location) : loc
  const href = location ? `${location.origin}${location.pathname}` : ''
  const hasOrigin = Boolean(location && location.origin && location.origin !== 'null')
  return hasOrigin ? `${href}#${encodeURIComponent(heading.id)}` : heading.text
}

/** Extracts a clean Markdown snippet for a heading's section from the rendered scroll container. */
export function extractSectionMarkdownFromContainer(
  root: HTMLElement | null,
  heading: OutlineHeading,
): string {
  const headerLine = `${'#'.repeat(heading.level)} ${heading.text}`
  if (!root || typeof document === 'undefined' || typeof document.createRange !== 'function') {
    return headerLine
  }
  const startEl = byId(root, heading.id)
  if (!startEl) return headerLine

  const allHeadings = Array.from(root.querySelectorAll<HTMLElement>('h1[id],h2[id],h3[id],h4[id]'))
  const startIdx = allHeadings.indexOf(startEl)
  let nextStopEl: HTMLElement | null = null
  if (startIdx !== -1) {
    for (let i = startIdx + 1; i < allHeadings.length; i += 1) {
      const lvl = Number(allHeadings[i]!.tagName[1])
      if (lvl <= heading.level) {
        nextStopEl = allHeadings[i]!
        break
      }
    }
  }

  try {
    const range = document.createRange()
    range.setStartBefore(startEl)
    if (nextStopEl) {
      range.setEndBefore(nextStopEl)
    } else if (root.lastChild) {
      range.setEndAfter(root.lastChild)
    } else {
      return headerLine
    }
    const frag = range.cloneContents()
    frag.querySelectorAll('button').forEach((btn) => btn.remove())
    const blocks: string[] = []
    let skippedSelf = false
    frag.querySelectorAll<HTMLElement>('h1,h2,h3,h4,p,li,blockquote,pre').forEach((node) => {
      if (node.closest('blockquote,pre') && node.tagName !== 'BLOCKQUOTE' && node.tagName !== 'PRE') {
        return
      }
      const text = (node.textContent ?? '').trim()
      if (!text) return
      if (!skippedSelf && /^H[1-4]$/.test(node.tagName) && node.id === heading.id) {
        skippedSelf = true
        return
      }
      if (/^H[1-4]$/.test(node.tagName)) {
        blocks.push(`${'#'.repeat(Number(node.tagName[1]))} ${text}`)
      } else if (node.tagName === 'LI') {
        blocks.push(`- ${text}`)
      } else if (node.tagName === 'BLOCKQUOTE') {
        blocks.push(`> ${text}`)
      } else if (node.tagName === 'PRE') {
        blocks.push(`\`\`\`\n${text}\n\`\`\``)
      } else {
        blocks.push(text)
      }
    })
    return [headerLine, ...blocks].join('\n\n')
  } catch {
    return headerLine
  }
}
