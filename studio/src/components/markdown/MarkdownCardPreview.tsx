import { plainUiMarkdown, readUiSpecs } from './uiDocument'
import { isUiLanguage } from './uiSource'
import { uiSpecsText } from './mdxGenerativeUi'
import { useMemo, type ReactNode } from 'react'
import { Check } from 'lucide-react'
import { parseMarkdownBlocks, type MdBlock } from './markdownBlocks'
import { parseInlineWeftTokens } from './markdownTokens'
import { parseInlineMath } from './mathSyntax'
import { scanInlineFormats } from './richBlockModel'

const LEADING_FM_RE = /^---[ \t]*\r?\n(?:[\s\S]*?\r?\n)?---[ \t]*(?:\r?\n|$)/

/** Strips leading YAML frontmatter and splits long Markdown notes along block/line boundaries. */
export function paginateMarkdownCard(raw: string, maxChars = 210): string[] {
  const clean = plainUiMarkdown(raw).replace(/\r\n/g, '\n').replace(LEADING_FM_RE, '').trim()
  if (!clean) return ['']
  if (clean.length <= maxChars) return [clean]
  const chunks = clean.split(/\n{2,}/).map((c) => c.trim()).filter(Boolean)
  const out: string[] = []
  let cur = ''
  const flush = () => {
    if (cur.trim()) out.push(cur.trim())
    cur = ''
  }
  for (const chunk of chunks) {
    if (chunk.length > maxChars) {
      flush()
      let lineBuf = ''
      for (const line of chunk.split('\n')) {
        if (line.length > maxChars) {
          if (lineBuf.trim()) { out.push(lineBuf.trim()); lineBuf = '' }
          for (let i = 0; i < line.length; i += maxChars) out.push(line.slice(i, i + maxChars).trim())
          continue
        }
        const candidate = lineBuf ? `${lineBuf}\n${line}` : line
        if (candidate.length > maxChars && lineBuf) { out.push(lineBuf.trim()); lineBuf = line }
        else lineBuf = candidate
      }
      if (lineBuf.trim()) out.push(lineBuf.trim())
      continue
    }
    const candidate = cur ? `${cur}\n\n${chunk}` : chunk
    if (candidate.length > maxChars && cur) { flush(); cur = chunk }
    else cur = candidate
  }
  flush()
  return out.length > 0 ? out : [clean]
}

function renderCardWeftTokens(text: string, prefix: string): ReactNode {
  const tokens = parseInlineWeftTokens(text)
  if (tokens.length === 1 && tokens[0].kind === 'text') return text
  return tokens.map((tok, i) => {
    const k = `${prefix}-${i}`
    if (tok.kind === 'text') return <span key={k}>{tok.value}</span>
    if (tok.kind === 'dollar') return <span key={k}>$</span>
    if (tok.kind === 'highlight') {
      return <mark key={k} className="rounded-[2px] bg-[var(--star-bg)] px-0.5 text-[var(--ink)]">{tok.value}</mark>
    }
    if (tok.kind === 'wikilink') {
      return <span key={k} className="font-medium text-[var(--signal)]">{tok.label}</span>
    }
    if (tok.kind === 'asset') {
      return (
        <span key={k} className="mx-0.5 inline-flex items-center rounded-[4px] bg-[var(--signal-bg)] px-1 py-px text-[0.9em] font-medium text-[var(--signal)]">
          @{tok.label || tok.assetId}
        </span>
      )
    }
    if (tok.kind === 'entity') {
      return (
        <span key={k} className="mx-0.5 inline-flex items-center rounded-[4px] bg-[var(--bg-well)] px-1 py-px text-[0.9em] font-medium text-[var(--ink)]">
          @{tok.label || tok.entityId}
        </span>
      )
    }
    if (tok.kind === 'tag') {
      return <span key={k} className="font-medium text-[var(--ink-2)]">#{tok.tag}</span>
    }
    if (tok.kind === 'math') {
      return <span key={k} className="rounded-[3px] bg-[var(--star-bg)] px-1 font-mono text-[0.9em] text-[var(--ink)]">{tok.formula}</span>
    }
    if (tok.kind === 'var') {
      return <span key={k} className="rounded-[3px] bg-[var(--star-bg)] px-1 font-mono text-[0.9em] text-[var(--star)]">{tok.raw}</span>
    }
    return <sup key={k} className="font-mono text-[9px] text-[var(--signal)]">[{tok.id}]</sup>
  })
}

/**
 * Lightweight, zero-border-stroke inline Markdown renderer for `/library` cards.
 * Emits no `<button>` / `<a>` / `<input>` or Tailwind `border*` classes so gallery tiles stay frameless.
 */
export function renderCardInlineMarkdown(text: string, prefix: string): ReactNode {
  const out: ReactNode[] = []
  let last = 0
  let seq = 0
  for (const { start, raw } of scanInlineFormats(text)) {
    if (start > last) out.push(<span key={`${prefix}-t-${seq++}`}>{renderCardWeftTokens(text.slice(last, start), `${prefix}-${seq}`)}</span>)
    if (raw === '\\$') {
      out.push(<span key={`${prefix}-d-${seq++}`}>$</span>)
    } else if (raw.startsWith('$')) {
      const math = parseInlineMath(raw)
      out.push(
        <span key={`${prefix}-m-${seq++}`} className="rounded-[3px] bg-[var(--star-bg)] px-1 font-mono text-[0.9em] text-[var(--ink)]">
          {math?.formula ?? raw}
        </span>,
      )
    } else if (raw.startsWith('==') && raw.endsWith('==')) {
      out.push(
        <mark key={`${prefix}-hl-${seq++}`} className="rounded-[2px] bg-[var(--star-bg)] px-0.5 text-[var(--ink)]">
          {renderCardInlineMarkdown(raw.slice(2, -2), `${prefix}-hl-${seq}`)}
        </mark>,
      )
    } else if (raw.startsWith('`') && raw.endsWith('`')) {
      out.push(
        <code key={`${prefix}-c-${seq++}`} className="rounded-[3px] bg-[var(--bg-well)] px-1 py-px font-mono text-[0.9em] text-[var(--ink)]">
          {raw.slice(1, -1)}
        </code>,
      )
    } else if (raw.startsWith('@[')) {
      out.push(<span key={`${prefix}-r-${seq++}`}>{renderCardWeftTokens(raw, `${prefix}-r-${seq}`)}</span>)
    } else if (raw.startsWith('![')) {
      const m = /^!\[([^\]]*)\]/.exec(raw)
      out.push(<span key={`${prefix}-img-${seq++}`} className="italic text-[var(--ink-3)]">{m?.[1] || 'Image'}</span>)
    } else if (raw.startsWith('**') && raw.endsWith('**')) {
      out.push(
        <strong key={`${prefix}-b-${seq++}`} className="font-semibold text-[var(--ink)]">
          {renderCardWeftTokens(raw.slice(2, -2), `${prefix}-b-${seq}`)}
        </strong>,
      )
    } else if (raw.startsWith('~~') && raw.endsWith('~~')) {
      out.push(
        <del key={`${prefix}-s-${seq++}`} className="line-through text-[var(--ink-3)]">
          {renderCardWeftTokens(raw.slice(2, -2), `${prefix}-s-${seq}`)}
        </del>,
      )
    } else if (raw.startsWith('*') && raw.endsWith('*')) {
      out.push(
        <em key={`${prefix}-i-${seq++}`} className="italic">
          {renderCardWeftTokens(raw.slice(1, -1), `${prefix}-i-${seq}`)}
        </em>,
      )
    } else if (raw.startsWith('[')) {
      const m = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(raw)
      out.push(
        <span key={`${prefix}-l-${seq++}`} className="text-[var(--signal)] underline decoration-[color-mix(in_srgb,var(--signal)_45%,transparent)] underline-offset-2">
          {m ? m[1] : raw}
        </span>,
      )
    }
    last = start + raw.length
  }
  if (last < text.length) out.push(<span key={`${prefix}-e-${seq++}`}>{renderCardWeftTokens(text.slice(last), `${prefix}-e-${seq}`)}</span>)
  return out
}

function renderBlock(blk: MdBlock, key: string, compact: boolean): ReactNode {
  if (blk.type === 'frontmatter' || blk.type === 'toc') return null
  if (blk.type === 'hr') return <div key={key} aria-hidden="true" className="my-1 h-px w-full bg-[var(--line)]" />
  if (blk.type === 'heading') {
    const cls = blk.level === 1
      ? (compact ? 'text-[12px]' : 'text-[13px]')
      : blk.level === 2
        ? (compact ? 'text-[11.5px]' : 'text-[12.5px]')
        : (compact ? 'text-[11px]' : 'text-[12px]')
    return (
      <div key={key} data-md-card-heading={blk.level} className={`${cls} font-semibold leading-snug tracking-[-0.01em] text-[var(--ink)]`}>
        {renderCardInlineMarkdown(blk.text, `${key}-h`)}
      </div>
    )
  }
  if (blk.type === 'list') {
    return (
      <ul key={key} className="space-y-0.5 pl-0">
        {blk.items.slice(0, compact ? 8 : 5).map((item, idx) => (
          <li key={idx} className="flex items-start gap-1.5 leading-snug">
            {item.checked !== undefined ? (
              <span
                aria-hidden="true"
                data-md-card-check={item.checked ? 'checked' : 'unchecked'}
                className={`mt-[2px] flex h-3 w-3 shrink-0 items-center justify-center rounded-[3px] ${
                  item.checked ? 'bg-[var(--ok)] text-white' : 'bg-[var(--bg-well)] ring-1 ring-inset ring-[var(--line-strong)]'
                }`}
              >
                {item.checked && <Check className="h-2 w-2 stroke-[3]" />}
              </span>
            ) : (
              <span aria-hidden="true" className="shrink-0 font-mono text-[10px] text-[var(--ink-3)]">
                {blk.ordered ? `${(blk.start ?? 1) + idx}.` : '•'}
              </span>
            )}
            <span className={`min-w-0 flex-1 ${item.checked ? 'text-[var(--ink-3)] line-through' : ''}`}>
              {renderCardInlineMarkdown(item.text, `${key}-li-${idx}`)}
            </span>
          </li>
        ))}
      </ul>
    )
  }
  if (blk.type === 'blockquote' || blk.type === 'callout' || blk.type === 'alert') {
    const bodyText = blk.type === 'blockquote' ? blk.text : [blk.title, blk.body].filter(Boolean).join(' · ')
    return (
      <div key={key} className="flex gap-1.5 rounded-[5px] bg-[var(--bg-well)]/75 px-2 py-1 text-[var(--ink-2)]">
        <span aria-hidden="true" className="w-[2px] shrink-0 rounded-full bg-[var(--signal)]/60" />
        <span className="line-clamp-2 min-w-0 flex-1 italic leading-snug">{renderCardInlineMarkdown(bodyText, `${key}-q`)}</span>
      </div>
    )
  }
  if (blk.type === 'mdx_ui' || (blk.type === 'code' && isUiLanguage(blk.language.toLowerCase()))) {
    const lang = blk.type === 'mdx_ui' ? 'mdx-ui' : blk.language.toLowerCase()
    const code = blk.type === 'mdx_ui' ? blk.source : blk.code
    const specs = readUiSpecs({ lang, code, unclosed: Boolean(blk.unclosed) })
    return specs.length ? <div key={key} className="whitespace-pre-line break-words">{uiSpecsText(specs)}</div> : null
  }
  if (blk.type === 'code') {
    const preview = blk.code.split('\n').slice(0, 2).join('\n')
    return (
      <pre key={key} className="overflow-hidden rounded-[5px] bg-[var(--bg-well)] px-2 py-1 font-mono text-[10px] leading-snug text-[var(--ink)]">
        <code className="block truncate">{preview}</code>
      </pre>
    )
  }
  if (blk.type === 'asset_card') {
    return (
      <div key={key} className="inline-flex max-w-full items-center rounded-[5px] bg-[var(--signal-bg)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--signal)]">
        <span className="truncate">@{blk.label || blk.assetId}</span>
      </div>
    )
  }
  if (blk.type === 'table') {
    return (
      <div key={key} className="truncate rounded-[5px] bg-[var(--bg-well)] px-2 py-1 font-mono text-[10px] text-[var(--ink-2)]">
        {blk.headers.join(' · ')}
      </div>
    )
  }
  if (blk.type === 'math') {
    return (
      <div key={key} className="truncate rounded-[5px] bg-[var(--star-bg)] px-2 py-0.5 font-mono text-[10.5px] text-[var(--ink)]">
        {blk.formula}
      </div>
    )
  }
  if (blk.type === 'details') {
    return (
      <div key={key} className="rounded-[5px] bg-[var(--bg-well)]/70 px-2 py-1 text-[var(--ink-2)]">
        <span className="font-medium text-[var(--ink)]">{blk.summary}</span>
      </div>
    )
  }
  if (blk.type === 'footnotes') {
    return (
      <div key={key} className="space-y-0.5 text-[10px] text-[var(--ink-3)]">
        {blk.items.slice(0, 2).map((fn) => (
          <div key={fn.id} className="truncate">[{fn.id}] {fn.text}</div>
        ))}
      </div>
    )
  }
  return (
    <p key={key} className="leading-relaxed">
      {renderCardInlineMarkdown(blk.text, `${key}-p`)}
    </p>
  )
}

export function MarkdownCardPreview({
  content,
  compact = false,
  maxBlocks,
  className = '',
  testId,
}: {
  content: string
  compact?: boolean
  maxBlocks?: number
  className?: string
  testId?: string
}) {
  const blocks = useMemo(() => {
    const parsed = parseMarkdownBlocks(content).filter((b) => b.type !== 'frontmatter' && b.type !== 'toc')
    return maxBlocks ? parsed.slice(0, maxBlocks) : parsed
  }, [content, maxBlocks])

  return (
    <div data-testid={testId} className={`space-y-1 break-words ${className}`}>
      {blocks.map((blk, i) => renderBlock(blk, `mcp-${i}`, compact))}
    </div>
  )
}
