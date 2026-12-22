import { parseWeftUi, specHasContent, type UiSpec } from './generativeUiSpec'
import { parseMdxUiStreaming, uiSpecsText } from './mdxGenerativeUi'
import { isUiLanguage, mapSources, type SourceRange } from './uiSource'

export type UiChoice =
  | { kind: 'select-list'; optionKey: string }
  | { kind: 'checklist'; checked: Record<string, boolean> }
  | { kind: 'asset-compare'; ids: string[]; diff: boolean }
export type UiChoices = Record<string, UiChoice>

export function readUiSpecs({ lang, code, unclosed }: Pick<SourceRange, 'lang' | 'code' | 'unclosed'>): UiSpec[] {
  if (unclosed || !isUiLanguage(lang)) return []
  const result = lang === 'weft-ui' ? parseWeftUi(code) : parseMdxUiStreaming(code)
  return result.ok ? result.specs.filter(specHasContent) : []
}

export function choiceKey(line: number, index: number, spec: UiSpec) {
  return JSON.stringify([line, index, spec.kind, spec.title])
}

// Keep only user overrides. Items arriving later take their own original defaults.
export function checkedKey(items: { label: string }[], index: number) {
  const label = items[index].label
  return JSON.stringify([label, items.slice(0, index).filter(item => item.label === label).length])
}

// A model can repeat a value, or two long values can share the same bounded prefix.
// Use occurrence order in the menu only, leaving the original option data intact.
export function optionKeys(options: { value: string }[]) {
  const seen = new Map<string, number>()
  return options.map(({ value }) => {
    const occurrence = seen.get(value) ?? 0
    seen.set(value, occurrence + 1)
    return JSON.stringify([value, occurrence])
  })
}

export function chosenPair(items: { id: string }[], choice?: UiChoice) {
  if (choice?.kind === 'asset-compare') {
    const pair = choice.ids.map(id => items.findIndex(item => item.id === id))
    if (pair.length === 2 && pair.every(i => i >= 0) && pair[0] !== pair[1]) return pair
  }
  return [0, 1]
}

export function applyChoice(spec: UiSpec, choice?: UiChoice): UiSpec {
  if (spec.kind === 'checklist' && choice?.kind === spec.kind) {
    return { ...spec, items: spec.items.map((item, i) => ({
      ...item, checked: choice.checked[checkedKey(spec.items, i)] ?? item.checked,
    })) }
  }
  if (spec.kind === 'select-list' && choice?.kind === spec.kind) {
    const selected = optionKeys(spec.options).indexOf(choice.optionKey)
    if (selected === -1) return spec
    return { ...spec, options: spec.options.map((o, i) => ({ ...o, selected: i === selected })) }
  }
  if (spec.kind === 'asset-compare' && choice?.kind === spec.kind) {
    const pair = chosenPair(spec.items, choice)
    const items = [...pair.map(i => spec.items[i]), ...spec.items.filter((_, i) => !pair.includes(i))]
    return { ...spec, items, differencesOnly: choice.diff }
  }
  return spec
}

/** Materialize only changed blocks on explicit save. Keep sibling prose, code and the original reply intact. */
export function snapshotMarkdown(markdown: string, choices: UiChoices): string {
  if (!Object.keys(choices).length) return markdown
  const documentNewline = markdown.includes('\r\n') ? '\r\n' : '\n'
  return mapSources(markdown, (source, raw) => {
    const specs = readUiSpecs(source)
    const updated = specs.map((spec, i) => applyChoice(spec, choices[choiceKey(source.start, i, spec)]))
    if (updated.every((spec, i) => spec === specs[i])) return raw
    const json = JSON.stringify(updated.length === 1 ? updated[0] : updated).replaceAll('`', '\\u0060')
    const newline = raw.match(/\r?\n/)?.[0] ?? documentNewline
    return ['```weft-ui', json, '```'].join(newline) + (raw.endsWith('\r') ? '\r' : '')
  })
}

export function plainUiMarkdown(markdown: string, locale = 'zh-CN') {
  if (!markdown.includes('<') && !markdown.includes('```') && !markdown.includes('~~~')) return markdown
  return mapSources(markdown, (source, raw) => {
    const specs = readUiSpecs(source)
    return specs.length ? uiSpecsText(specs, locale) : raw
  })
}
