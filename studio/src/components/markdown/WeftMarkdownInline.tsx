import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Image as ImageIcon } from 'lucide-react'
import { AssetRefChip, type AssetPreviewMeta } from './AssetRefChip'
import { EntityRefChip, TagRefChip } from './EntityRefChip'
import { parseInlineMath } from './mathSyntax'
import { parseInlineWeftTokens, type NonAssetEntityKind } from './markdownTokens'
import './embeds.css'
import { MarkdownMath } from './MarkdownMath'
import { scanInlineFormats } from './richBlockModel'
import { computePlacement, type HoverPreviewPlacement } from './useHoverPreview'
import { useHandedOut } from './useNamedAsset'
import { WikilinkChip } from './WikilinkChip'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import { useI18nStore } from '../../i18n'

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
  assetMetaMap?: Record<string, AssetPreviewMeta>
  footnoteDefinitions?: Record<string, string>
  /**
   * Live rich editor hook: wraps every `weft://` / wikilink / variable / tag chip so the editing
   * surface can treat it as one non-editable unit that remembers its Markdown source (`src`).
   * Unset in every read-only surface.
   */
  atom?: (src: string, node: ReactNode, key: string) => ReactNode
}

function escapeCssId(id: string): string {
  return typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
    ? `#${CSS.escape(id)}`
    : `[id="${id.replace(/"/g, '\\"')}"]`
}

const NOTE_WIDTH = 260

/** The number of a footnote. The note itself comes over it, and a press goes down to where it stands. */
function FootnoteRefChip({ id, summary }: { id: string; summary?: string }) {
  const noteId = useId()
  const [at, setAt] = useState<HoverPreviewPlacement | null>(null)
  const supRef = useRef<HTMLElement>(null)
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(
    () => () => {
      if (flashTimerRef.current !== null) clearTimeout(flashTimerRef.current)
    },
    [],
  )

  const show = () => { if (summary) setAt(computePlacement(supRef.current?.getBoundingClientRect() ?? null, NOTE_WIDTH, 96)) }

  const jumpToDefinition = () => {
    if (typeof document === 'undefined') return
    const scope = supRef.current?.closest(
      '.weft-doc, [data-testid="shared-document-page"], [data-testid="weft-md-rendered"]',
    )
    const targetId = `fn-${id}`
    const target =
      scope?.querySelector<HTMLElement>(escapeCssId(targetId)) ?? document.getElementById(targetId)
    if (!target) return
    if (typeof target.scrollIntoView === 'function') {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
    target.classList.remove('weft-heading-flash')
    void target.offsetWidth
    target.classList.add('weft-heading-flash')
    if (flashTimerRef.current !== null) clearTimeout(flashTimerRef.current)
    flashTimerRef.current = setTimeout(() => {
      target.classList.remove('weft-heading-flash')
      flashTimerRef.current = null
    }, 1200)
  }

  return (
    <sup ref={supRef} id={`fnref-${id}`} className="weft-fn" onMouseEnter={show} onMouseLeave={() => setAt(null)}>
      <button
        type="button"
        data-testid={`md-footnote-ref-${id}`}
        aria-describedby={at ? noteId : undefined}
        onFocus={show}
        onBlur={() => setAt(null)}
        onClick={(e) => {
          e.stopPropagation()
          jumpToDefinition()
        }}
      >
        {id}
      </button>
      {at && summary && createPortal(<div id={noteId} role="tooltip" data-testid={`md-footnote-preview-${id}`} style={{ ...at }} className="weft-fn-note">{summary}</div>, document.body)}
    </sup>
  )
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

function InlineAssetImage({ assetId, alt, meta }: { assetId: string; alt: string; meta?: AssetPreviewMeta }) {
  const [failed, setFailed] = useState(false)
  const handedOut = useHandedOut()
  if (handedOut && (failed || !meta?.preview_url)) return <span className="text-[var(--ink-2)]">{meta?.title || alt}</span>
  if (failed) return <span className="text-[var(--ink-2)]">{alt || assetId}</span>
  return <img src={meta?.preview_url || resolveAssetMediaUrl(assetId, 'preview1024')} alt={alt} onError={() => setFailed(true)} className="weft-inline-picture" />
}

/** A picture on a website. Reading a page you have saved does not ask that site for anything: the picture opens when you want to see it. */
function PictureElsewhere({ address, alt }: { address: string; alt: string }) {
  const zh = useI18nStore((s) => s.locale) === 'zh-CN'
  return (
    <a href={address} target="_blank" rel="noopener noreferrer" data-testid="md-picture-elsewhere" onClick={(e) => e.stopPropagation()}>
      <ImageIcon aria-hidden="true" className="mr-1 inline-block h-[1em] w-[1em] align-[-0.14em]" />
      {alt || (zh ? '图片' : 'Picture')}
    </a>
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
          className="weft-blank"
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
        <FootnoteRefChip
          key={key}
          id={tok.id}
          summary={handlers.footnoteDefinitions?.[tok.id]}
        />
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
    } else if (raw.startsWith('![')) {
      const imageMatch = /^!\[([^\]]*)\]\(weft:\/\/asset\/([a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*)\)$/.exec(raw)
      const elsewhere = /^!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)$/.exec(raw)
      const key = `${keyPrefix}-img-${seq++}`
      if (imageMatch) out.push(<InlineAssetImage key={key} assetId={imageMatch[2]} alt={imageMatch[1]} meta={handlers.assetMetaMap?.[imageMatch[2]]} />)
      else if (elsewhere) out.push(asAtom(handlers, raw, <PictureElsewhere key={key} address={elsewhere[2]} alt={elsewhere[1]} />, key))
      else out.push(<span key={key}>{raw}</span>)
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
    } else if (raw.startsWith('[![')) { // a picture that leads somewhere, such as a badge
      const badge = /^\[!\[([^\]]*)\]\([^\s)]+\)\]\(([^)]+)\)$/.exec(raw)
      const key = `${keyPrefix}-lp-${seq++}`
      if (badge && isSafeHref(badge[2].trim())) out.push(asAtom(handlers, raw, <PictureElsewhere key={key} address={badge[2].trim()} alt={badge[1]} />, key))
      else out.push(<span key={key}>{raw}</span>)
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
