import type { PromptRecipeDTO, PromptVariableDTO } from '../../api/endpoints/playbook'

type Template = Pick<PromptRecipeDTO, 'template_body' | 'variables' | 'negative_constraints'>
export type Values = Record<string, string>

const slot = /\{\{[ \t\n\f\r]*([\p{L}\p{N}_.-]+)(?::([^}]*))?[ \t\n\f\r]*\}\}/gu

export function parseTemplate(body: string) {
  const parts: (string | PromptVariableDTO)[] = []
  let offset = 0
  for (const m of body.matchAll(slot)) {
    const options = m[2]?.split('|').map((s) => s.trim()) ?? []
    const name = m[1]
    parts.push(body.slice(offset, m.index), {
      name,
      default: options[0],
      options: options.length > 1 ? options.filter(Boolean) : undefined,
    })
    offset = m.index + m[0].length
  }
  parts.push(body.slice(offset))
  return parts
}

export function templateFields(body: string, variables: PromptVariableDTO[] = []) {
  const known = new Map(variables.map((v) => [v.name, v]))
  const fields = new Map<string, PromptVariableDTO>()
  for (const part of parseTemplate(body)) {
    if (typeof part === 'string' || fields.has(part.name)) continue
    const old = known.get(part.name)
    fields.set(part.name, {
      ...part,
      ...old,
      default: old?.default || part.default,
      options: old?.options?.length ? old.options : part.options,
    })
  }
  return [...fields.values()]
}

export function fieldValue(values: Values, name: string) {
  return Object.hasOwn(values, name) ? values[name] : ''
}

/** The finished prompt in pieces. `filled` marks what was typed or chosen, so that a reader sees what is theirs. */
export function finishedParts(card: Template, values: Values = {}): { text: string; filled: boolean }[] {
  const defaults = new Map(card.variables?.map((v) => [v.name, v.default?.trim()]))
  const parts = parseTemplate(card.template_body).map((p) => {
    if (typeof p === 'string') return { text: p, filled: false }
    const own = fieldValue(values, p.name).trim()
    return { text: own || defaults.get(p.name) || p.default || '{{' + p.name + '}}', filled: !!own }
  })
  const avoid = card.negative_constraints?.trim()
  if (!avoid) return parts
  parts[0].text = parts[0].text.trimStart()
  const last = parts[parts.length - 1]
  last.text = last.text.trimEnd()
  const label = /\p{Script=Han}/u.test(avoid) ? '避免：' : 'Constraints / Avoid:'
  return [...parts, { text: '\n\n' + label + '\n' + avoid, filled: false }]
}

export function renderPromptTemplate(card: Template, values: Values = {}) {
  return finishedParts(card, values)
    .map((p) => p.text)
    .join('')
}
