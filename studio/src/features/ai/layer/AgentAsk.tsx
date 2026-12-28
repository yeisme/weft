import { useState } from 'react'
import { Check, Copy, Link2, Pencil } from 'lucide-react'
import { host } from '../../../host'
import { useI18n } from '../../../i18n'
import { cleanAgentMarkdown, splitEntityText } from '../agentEntities'
import { buildDecisionAgentInstruction } from '../decisionModels'
import { OutputFormatBadge, splitUserPromptOutputFormat } from '../OutputFormatChips'
import { EntityPill } from '../RichMentionComposer'
import type { PastedLink } from './pasted'

const LONG = 420
const LENSES = ['jev', 'google', 'ice'] as const

/** What the person wrote, without the instructions Weft added to it. */
export function askedWords(markdown: string) {
  const { body, format } = splitUserPromptOutputFormat(cleanAgentMarkdown(markdown))
  for (const lens of LENSES) {
    for (const locale of ['zh-CN', 'en'] as const) {
      const hint = buildDecisionAgentInstruction(lens, locale)
      if (hint && body.endsWith(hint)) return { body: body.slice(0, -hint.length).trimEnd(), format }
    }
  }
  return { body, format }
}

export function AgentAsk({ markdown, links = [], onEdit }: { markdown: string; links?: Pick<PastedLink, 'url' | 'label'>[]; onEdit?: () => void }) {
  const zh = useI18n().locale === 'zh-CN'
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const { body, format } = askedWords(markdown)
  const long = body.length > LONG || body.split('\n').length > 10
  const copy = () => void host.copyText(body || links.map((link) => link.url).join('\n')).then(() => {
    setCopied(true)
    setTimeout(() => setCopied(false), 1600)
  }, () => undefined)
  return (
    <div className="agent-ask" data-testid="agent-user-message">
      <div className="agent-ask-words">
        {body && (
          <div data-folded={long && !open || undefined}>
            {splitEntityText(body).map((part, i) => (typeof part === 'string' ? part : <EntityPill key={i} entity={part} />))}
          </div>
        )}
        {long && (
          <button type="button" className="agent-ask-more" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? (zh ? '收起' : 'Show less') : zh ? `展开全文 · ${body.length.toLocaleString()} 字` : `Show all · ${body.length.toLocaleString()} characters`}
          </button>
        )}
        {links.length > 0 && (
          <ul className="agent-ask-links">
            {links.map((link) => (
              <li key={link.url}><a href={link.url} target="_blank" rel="noreferrer noopener" title={link.url}><Link2 size={14} /><span>{link.label}</span></a></li>
            ))}
          </ul>
        )}
        {format && <OutputFormatBadge format={format} />}
      </div>
      <div className="agent-ask-tools">
        <button type="button" className="weft-icon-btn" data-size="sm" aria-label={zh ? '复制这句' : 'Copy this message'} title={zh ? '复制' : 'Copy'} onClick={copy}>
          {copied ? <Check size={14} /> : <Copy size={14} />}
        </button>
        {onEdit && (
          <button type="button" className="weft-icon-btn" data-size="sm" aria-label={zh ? '改了重发' : 'Edit and send again'} title={zh ? '改了重发，这句之后的内容会去掉' : 'Edit and send again. What came after it goes away'} onClick={onEdit}>
            <Pencil size={14} />
          </button>
        )}
      </div>
    </div>
  )
}
