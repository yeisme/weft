import { findFrontmatterEnd } from './yamlFrontmatter'

const normalized = (text: string) => text.normalize('NFC').trim().replace(/\s+/g, ' ')

/** Only fold a leading ATX H1. Links, internal punctuation, code and later headings carry their own meaning. */
export function hasPageHeading(markdown: string, title: string | undefined): boolean {
  if (!title?.trim()) return false
  const lines = markdown.split(/\r?\n/)
  let first = findFrontmatterEnd(lines) + 1
  while (first < lines.length && !lines[first].trim()) first++
  const match = /^ {0,3}#[ \t]+(.+?)\s*$/.exec(lines[first] ?? '')
  if (!match) return false
  const name = normalized(match[1].replace(/[ \t]+#+$/, ''))
  if (name === normalized(title)) return true
  const emphasis = /^(\*\*|__|\*|_)(.+)\1$/.exec(name)
  return Boolean(emphasis && normalized(emphasis[2]) === normalized(title))
}
