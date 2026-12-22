import { splitEntityText } from './agentEntities'

/** Display only. Historical titles and streamed goals can end midway through a link. */
export function agentPromptLabel(text = ''): string {
  if (!text.includes('weft:')) return text
  const complete = text.replace(/@\[([^\]\n]+)\]\(weft:[^\s)]*$/u, '@$1…')
  return splitEntityText(complete)
    .map((part) => typeof part === 'string' ? part : `@${part.title}`)
    .join('')
}
