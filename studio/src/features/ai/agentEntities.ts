import { formatAgentMentionInsertion, type AgentMentionItem, type AgentMentionKind } from './agentMentionData'

export type AttachedEntity = Pick<AgentMentionItem, 'kind' | 'id' | 'title' | 'thumbUrl' | 'subtitle' | 'mediaKind' | 'sourceType'>

export function mergeEntities(current: AttachedEntity[], added: AttachedEntity[]) {
  const result = [...current]
  for (const entity of added) {
    if (!result.some((item) => item.kind === entity.kind && item.id === entity.id)) result.push(entity)
  }
  return result
}

export function entityPrompt(text: string, entities: AttachedEntity[]) {
  return [text.trim(), entities.map((item) => formatAgentMentionInsertion(item).trim()).join(' ')].filter(Boolean).join('\n\n')
}

export function assetIds(entities: AttachedEntity[], selected?: string | null) {
  return [...new Set([...entities.filter((e) => e.kind === 'asset').map((e) => e.id), ...(selected ? [selected] : [])])]
}

export function splitEntityText(text: string): Array<string | AttachedEntity> {
  const parts: Array<string | AttachedEntity> = []
  const refs = /(?:@\[([^\]\n]+)\]\(weft:\/\/(asset|task|topic|module|project|tag)\/([^\s)]+)\)|weft:\/\/(asset|task|topic|module|project|tag)\/([\w.%-]+))/gu
  let end = 0
  for (const match of text.matchAll(refs)) {
    parts.push(text.slice(end, match.index))
    const id = match[3] ?? match[5]
    parts.push({ kind: (match[2] ?? match[4]) as AgentMentionKind, id, title: match[1] ?? id })
    end = match.index + match[0].length
  }
  parts.push(text.slice(end))
  return parts
}

export function cleanAgentMarkdown(text: string) {
  // Keep code examples literal. Use an inert template for legacy HTML excerpts.
  return text.split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`)/g).map((part, i) => {
    if (i % 2 || !/<\/?[a-z][\w-]*(?:\s[^>]*|\/?)>/i.test(part)) return part
    const template = document.createElement('template')
    template.innerHTML = part.replace(/<(?:br\s*\/?|\/(?:p|div|li|h[1-6]|tr))>/gi, '$&\n')
    template.content.querySelectorAll('script, style, iframe, template, head').forEach((node) => node.remove())
    return template.content.textContent ?? ''
  }).join('')
}
