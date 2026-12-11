import type { ReactNode } from 'react'
import { AssetRefChip } from './AssetRefChip'
import { EntityRefChip, TagRefChip } from './EntityRefChip'
import { parseInlineMath } from './mathSyntax'
import { parseInlineWeftTokens, type NonAssetEntityKind } from './markdownTokens'
import { MarkdownMath } from './MarkdownMath'
import { scanInlineFormats } from './richBlockModel'
import { WikilinkChip } from './WikilinkChip'

/** Only http(s) and in-app `/…` targets become links; everything else stays literal text. */
export function isSafeHref(url: string): boolean {
  return url.startsWith('https://') || url.startsWith('http://') || url.startsWith('/')
}

export interface InlineMarkdownHandlers {
  onVariableClick?: (name: string) => void
  onAssetClick?: (assetId: string) => void
  onEntityClick?: (kind: NonAssetEntityKind, id: string) => void
  onTagClick?: (tag: string) => void
  assetTitleMap?: Record<string, string>
  assetMetaMap?: Record<string, { title?: string; media_kind?: string; tags?: string[]; thumb_url?: string; summary?: string }>
  /**
   * Live rich editor hook: wraps every `weft://` / wikilink / variable / tag chip so the editing
   * surface can treat it as one non-editable unit that remembers its Markdown source (`src`).
   * Unset in every read-only surface.
   */
  atom?: (src: string, node: ReactNode, key: string) => ReactNode
}

// Match math, highlights, inline code, then readable @[Label](weft://...) references BEFORE generic [text](url) links!
// (`scanInlineFormats` lives in `richBlockModel.ts`, shared with the Live editor's caret splitting.)

/** Wraps a non-editable unit for the Live rich surface (a no-op in every read-only surface). */
function asAtom(handlers: InlineMarkdownHandlers, src: string, node: ReactNode, key: string): ReactNode {
  return handlers.atom ? handlers.atom(src, node, key) : node
}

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
    if (tok.kind === 'text') return <span key={`${keyPrefix}-t-${idx}`}>{tok.value}</span>
    if (tok.kind === 'highlight') {
      return (
        <HighlightMark key={`${keyPrefix}-hl-${idx}`}>
          {renderWeftTokens(tok.value, `${keyPrefix}-hl-${idx}`, handlers)}
        </HighlightMark>
      )
    }
    const key = `${keyPrefix}-${tok.kind}-${idx}`
    let chip: ReactNode
    if (tok.kind === 'wikilink') {
      chip = <WikilinkChip key={key} target={tok.target} label={tok.label} />
    } else if (tok.kind === 'var') {
      chip = (
        <button
          key={key}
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
    } else if (tok.kind === 'asset') {
      chip = (
        <AssetRefChip
          key={key}
          assetId={tok.assetId}
          title={tok.label || handlers.assetTitleMap?.[tok.assetId]}
          meta={handlers.assetMetaMap?.[tok.assetId]}
          onInspect={handlers.onAssetClick}
        />
      )
    } else if (tok.kind === 'entity') {
      chip = (
        <EntityRefChip
          key={key}
          kind={tok.entityKind}
          entityId={tok.entityId}
          label={tok.label}
          onEntityClick={handlers.onEntityClick}
        />
      )
    } else if (tok.kind === 'footnote') {
      chip = (
        <sup key={key} id={`fnref-${tok.id}`} className="mx-0.5 align-super">
          <button
            type="button"
            data-testid={`md-footnote-ref-${tok.id}`}
            onClick={(e) => {
              e.stopPropagation()
              if (typeof document !== 'undefined') {
                const target = document.getElementById(`fn-${tok.id}`)
                if (target && typeof target.scrollIntoView === 'function') {
                  target.scrollIntoView({ behavior: 'smooth', block: 'center' })
                }
              }
            }}
            className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-[4px] border border-[var(--signal-border)] bg-[var(--signal-bg)] px-1 font-mono text-[9.5px] font-semibold text-[var(--signal)] hover:brightness-95 cursor-pointer"
          >
            {tok.id}
          </button>
        </sup>
      )
    } else if (tok.kind === 'math') {
      chip = <MarkdownMath key={key} formula={tok.formula} display={tok.display} as="span" />
    } else if (tok.kind === 'dollar') {
      chip = <span key={key}>$</span>
    } else {
      chip = <TagRefChip key={key} tag={tok.tag} onTagClick={handlers.onTagClick} />
    }
    return handlers.atom ? handlers.atom(tok.raw, chip, key) : chip
  })
}

export function renderInlineMarkdown(
  text: string,
  keyPrefix: string,
  handlers: InlineMarkdownHandlers = {},
): ReactNode {
  const out: ReactNode[] = []
  let last = 0
  let seq = 0

  // Highlights recurse into this function; the scanner keeps no state between calls, so that is safe.
  for (const { start, raw } of scanInlineFormats(text)) {
    if (start > last) {
      out.push(
        <span key={`${keyPrefix}-p-${seq++}`}>
          {renderWeftTokens(text.slice(last, start), `${keyPrefix}-${seq}`, handlers)}
        </span>,
      )
    }
    if (raw === '\\$') {
      const key = `${keyPrefix}-esc-${seq++}`
      out.push(asAtom(handlers, raw, <span key={key}>$</span>, key))
    } else if (raw.startsWith('$')) {
      const math = parseInlineMath(raw)
      const key = `${keyPrefix}-m-${seq++}`
      // Inline text lives in a <p>/<li>/<td>: a display formula there must not open a block element.
      if (math) out.push(asAtom(handlers, raw, <MarkdownMath key={key} formula={math.formula} display={math.display} as="span" />, key))
    } else if (raw.startsWith('==') && raw.endsWith('==')) {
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
    last = start + raw.length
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
