import type { InputSpecDTO } from '../../api/types.gen'
import type { StudioLocale } from '../../i18n'
import { getTraitLabel, type ReferenceBindingsPayload } from '../vault/vaultConstants'

export interface ProseSegment {
  text: string
  highlighted: boolean
}

export interface ProseBlock {
  heading?: string
  paragraphs: ProseSegment[][]
}

export function getInputDisplayLabel(
  name: string,
  spec: InputSpecDTO | undefined,
  locale: StudioLocale,
): string {
  if (locale === 'zh-CN') {
    return spec?.labels?.['zh-CN'] || spec?.labels?.en || name
  }
  return spec?.labels?.en || spec?.labels?.['zh-CN'] || name
}

export function getInputPlaceholder(
  name: string,
  spec: InputSpecDTO | undefined,
  fallback: string,
): string {
  if (spec?.examples?.[0] !== undefined) return String(spec.examples[0])
  if (spec?.default !== undefined) return String(spec.default)
  return fallback.replace('{field}', name)
}

export function shouldUseTextarea(name: string, spec?: InputSpecDTO): boolean {
  if (spec?.type && spec.type !== 'string') return false
  const lower = name.toLowerCase()
  return (
    lower.includes('desc') ||
    lower.includes('scene') ||
    lower.includes('context') ||
    lower.includes('note') ||
    lower.includes('prompt') ||
    lower.includes('story') ||
    lower.includes('brief') ||
    lower.includes('background') ||
    lower.includes('script') ||
    lower.includes('detail') ||
    lower.includes('instruction') ||
    (spec?.max_length !== undefined && spec.max_length > 140)
  )
}

export function estimateTokens(text: string): number {
  if (!text.trim()) return 0
  // Practical bilingual estimate (~1 token per 2.8 chars for mixed CJK/Latin)
  return Math.max(1, Math.round(text.trim().length / 2.8))
}

export function buildLocalSubstitutedText(
  templateText: string,
  values: Record<string, string>,
): string {
  return templateText.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (full, key: string) => {
    const val = values[key]
    return val && val.trim() ? val : full
  })
}

export function highlightSegments(
  line: string,
  substitutedValues: readonly string[],
): ProseSegment[] {
  const needles = substitutedValues
    .map((v) => v.trim())
    .filter((v) => v.length >= 2 && v.length <= 120 && !v.startsWith('{'))
    .sort((a, b) => b.length - a.length)

  // First highlight remaining {{placeholder}} tokens, plus any substituted values
  const escapedNeedles = needles.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const patternParts = ['\\{\\{\\s*[a-zA-Z0-9_.-]+\\s*\\}\\}', ...escapedNeedles]
  const regex = new RegExp(`(${patternParts.join('|')})`, 'g')

  const segments: ProseSegment[] = []
  let lastIndex = 0
  for (const match of line.matchAll(regex)) {
    const idx = match.index ?? 0
    if (idx > lastIndex) {
      segments.push({ text: line.slice(lastIndex, idx), highlighted: false })
    }
    segments.push({ text: match[0], highlighted: true })
    lastIndex = idx + match[0].length
  }
  if (lastIndex < line.length) {
    segments.push({ text: line.slice(lastIndex), highlighted: false })
  }
  return segments.length > 0 ? segments : [{ text: line, highlighted: false }]
}

export function parseProseBlocks(
  text: string,
  substitutedValues: readonly string[],
): ProseBlock[] {
  const lines = text.split('\n')
  const blocks: ProseBlock[] = []
  let current: ProseBlock = { paragraphs: [] }
  let paraBuf: string[] = []

  const flushParagraph = () => {
    const joined = paraBuf.join('\n').trim()
    paraBuf = []
    if (joined) {
      current.paragraphs.push(highlightSegments(joined, substitutedValues))
    }
  }

  for (const line of lines) {
    const headingMatch = line.match(/^#{1,4}\s+(.+)$/)
    if (headingMatch) {
      flushParagraph()
      if (current.heading || current.paragraphs.length > 0) {
        blocks.push(current)
      }
      current = { heading: headingMatch[1].trim(), paragraphs: [] }
    } else if (!line.trim()) {
      flushParagraph()
    } else {
      paraBuf.push(line)
    }
  }
  flushParagraph()
  if (current.heading || current.paragraphs.length > 0) {
    blocks.push(current)
  }
  return blocks
}

export function extractBoundKitPreview(
  bindingsJson: string | undefined,
  locale: StudioLocale,
): { assetIds: string[]; traitLabels: string[] } {
  if (!bindingsJson?.trim()) return { assetIds: [], traitLabels: [] }
  try {
    const parsed = JSON.parse(bindingsJson) as Partial<ReferenceBindingsPayload>
    const bindings = Array.isArray(parsed.bindings) ? parsed.bindings : []
    const assetIds: string[] = []
    const traitSet = new Set<string>()
    for (const entry of bindings) {
      const id = entry.asset_ref?.replace(/^weft:\/\/asset\//, '')
      if (id) assetIds.push(id)
      for (const trait of entry.inherit ?? []) {
        traitSet.add(getTraitLabel(trait, locale))
      }
    }
    return {
      assetIds: assetIds.slice(0, 4),
      traitLabels: Array.from(traitSet).slice(0, 5),
    }
  } catch {
    return { assetIds: [], traitLabels: [] }
  }
}
