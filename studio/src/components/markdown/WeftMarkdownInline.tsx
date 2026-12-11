import type { ReactNode } from 'react'
import { AssetRefChip } from './AssetRefChip'
import { EntityRefChip, TagRefChip } from './EntityRefChip'
import { HIGHLIGHT_RE_SOURCE, parseInlineWeftTokens, type NonAssetEntityKind } from './markdownTokens'
import { WikilinkChip } from './WikilinkChip'

function isSafeHref(url: string): boolean {
  return url.startsWith('https://') || url.startsWith('http://') || url.startsWith('/')
}

export interface InlineMarkdownHandlers {
  onVariableClick?: (name: string) => void
  onAssetClick?: (assetId: string) => void
  onEntityClick?: (kind: NonAssetEntityKind, id: string) => void
  onTagClick?: (tag: string) => void
  assetTitleMap?: Record<string, string>
  assetMetaMap?: Record<string, { title?: string; media_kind?: string; tags?: string[]; thumb_url?: string; summary?: string }>
}

// Match highlights, inline code, then readable @[Label](weft://...) references BEFORE generic [text](url) links!
const INLINE_FMT_SOURCE =
  String.raw`(${HIGHLIGHT_RE_SOURCE}|` +
  String.raw`\`[^\`]+\`|@\[[^\]]+\]\(weft:\/\/(?:asset|task|topic|module)\/[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*\)|\[[^\]]+\]\([^)]+\)|\*\*[^*]+\*\*|~~[^~]+~~|\*[^*]+\*)`

function HighlightMark({ children }: { children: ReactNode }) {
  return (
    <mark
      data-testid="weft-highlight"
      className="rounded-[3px] bg-[var(--star-bg)] px-[0.2em] py-[0.04em] text-inherit shadow-[inset_0_-0.14em_0_var(--star-border)] [-webkit-box-decoration-break:clone] [box-decoration-break:clone]"
    >
      {children}
    </mark>
  )
}

function renderWeftTokens(
  text: string,
  keyPrefix: string,
  handlers: InlineMarkdownHandlers,
): ReactNode {
  const tokens = parseInlineWeftTokens(text)
  if (tokens.length === 1 && tokens[0].kind === 'text') return text
  return tokens.map((tok, idx) => {
    if (tok.kind === 'highlight') {
      return (
        <HighlightMark key={`${keyPrefix}-hl-${idx}`}>
          {renderWeftTokens(tok.value, `${keyPrefix}-hl-${idx}`, handlers)}
        </HighlightMark>
      )
    }
    if (tok.kind === 'wikilink') {
      return <WikilinkChip key={`${keyPrefix}-wl-${idx}`} target={tok.target} label={tok.label} />
    }
    if (tok.kind === 'var') {
      return (
        <button
          key={`${keyPrefix}-v-${idx}`}
          type="button"
          data-testid={`weft-var-pill-${tok.name}`}
          onClick={(e) => {
            e.stopPropagation()
            handlers.onVariableClick?.(tok.name)
          }}
          className="mx-0.5 inline-flex items-center rounded-[var(--radius-micro)] border border-[var(--star-border)] bg-[var(--star-bg)] px-1.5 py-0.5 font-mono text-[0.86em] font-medium text-[var(--star)] cursor-pointer"
        >
          {tok.raw}
        </button>
      )
    }
    if (tok.kind === 'asset') {
      return (
        <AssetRefChip
          key={`${keyPrefix}-a-${idx}`}
          assetId={tok.assetId}
          title={tok.label || handlers.assetTitleMap?.[tok.assetId]}
          meta={handlers.assetMetaMap?.[tok.assetId]}
          onInspect={handlers.onAssetClick}
        />
      )
    }
    if (tok.kind === 'entity') {
      return (
        <EntityRefChip
          key={`${keyPrefix}-e-${idx}`}
          kind={tok.entityKind}
          entityId={tok.entityId}
          label={tok.label}
          onEntityClick={handlers.onEntityClick}
        />
      )
    }
    if (tok.kind === 'tag') {
      return (
        <TagRefChip
          key={`${keyPrefix}-g-${idx}`}
          tag={tok.tag}
          onTagClick={handlers.onTagClick}
        />
      )
    }
    return <span key={`${keyPrefix}-t-${idx}`}>{tok.value}</span>
  })
}

export function renderInlineMarkdown(
  text: string,
  keyPrefix: string,
  handlers: InlineMarkdownHandlers = {},
): ReactNode {
  const out: ReactNode[] = []
  let last = 0
  // Fresh regex per call: highlights recurse into this function, so shared `lastIndex` state would loop.
  const fmtRe = new RegExp(INLINE_FMT_SOURCE, 'g')
  let m: RegExpExecArray | null = fmtRe.exec(text)
  let seq = 0

  while (m !== null) {
    if (m.index > last) {
      out.push(
        <span key={`${keyPrefix}-p-${seq++}`}>
          {renderWeftTokens(text.slice(last, m.index), `${keyPrefix}-${seq}`, handlers)}
        </span>,
      )
    }
    const raw = m[0]
    if (raw.startsWith('==') && raw.endsWith('==')) {
      out.push(
        <HighlightMark key={`${keyPrefix}-hl-${seq++}`}>
          {renderInlineMarkdown(raw.slice(2, -2), `${keyPrefix}-hl-${seq}`, handlers)}
        </HighlightMark>,
      )
    } else if (raw.startsWith('`') && raw.endsWith('`')) {
      out.push(<code key={`${keyPrefix}-c-${seq++}`}>{raw.slice(1, -1)}</code>)
    } else if (raw.startsWith('@[')) {
      out.push(
        <span key={`${keyPrefix}-w-${seq++}`}>
          {renderWeftTokens(raw, `${keyPrefix}-w-${seq}`, handlers)}
        </span>,
      )
    } else if (raw.startsWith('**') && raw.endsWith('**')) {
      out.push(
        <strong key={`${keyPrefix}-b-${seq++}`}>
          {renderWeftTokens(raw.slice(2, -2), `${keyPrefix}-b-${seq}`, handlers)}
        </strong>,
      )
    } else if (raw.startsWith('~~') && raw.endsWith('~~')) {
      out.push(
        <del key={`${keyPrefix}-d-${seq++}`}>
          {renderWeftTokens(raw.slice(2, -2), `${keyPrefix}-d-${seq}`, handlers)}
        </del>,
      )
    } else if (raw.startsWith('*') && raw.endsWith('*')) {
      out.push(
        <em key={`${keyPrefix}-i-${seq++}`}>
          {renderWeftTokens(raw.slice(1, -1), `${keyPrefix}-i-${seq}`, handlers)}
        </em>,
      )
    } else if (raw.startsWith('[')) {
      const linkMatch = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(raw)
      if (linkMatch && isSafeHref(linkMatch[2].trim())) {
        out.push(
          <a
            key={`${keyPrefix}-l-${seq++}`}
            href={linkMatch[2].trim()}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
          >
            {linkMatch[1]}
          </a>,
        )
      } else {
        out.push(<span key={`${keyPrefix}-u-${seq++}`}>{raw}</span>)
      }
    }
    last = m.index + raw.length
    m = fmtRe.exec(text)
  }

  if (last < text.length) {
    out.push(
      <span key={`${keyPrefix}-e-${seq++}`}>
        {renderWeftTokens(text.slice(last), `${keyPrefix}-e-${seq}`, handlers)}
      </span>,
    )
  }
  return out
}
