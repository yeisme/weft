import type { ReactNode } from 'react'
import { AssetRefChip } from './AssetRefChip'
import { parseInlineWeftTokens } from './markdownTokens'

function isSafeHref(url: string): boolean {
  return url.startsWith('https://') || url.startsWith('http://') || url.startsWith('/')
}

const INLINE_FMT_RE = /(`[^`]+`|\[[^\]]+\]\([^)]+\)|\*\*[^*]+\*\*|~~[^~]+~~|\*[^*]+\*)/g

function renderWeftTokens(
  text: string,
  keyPrefix: string,
  onVariableClick?: (name: string) => void,
  onAssetClick?: (assetId: string) => void,
  assetTitleMap?: Record<string, string>,
): ReactNode {
  const tokens = parseInlineWeftTokens(text)
  if (tokens.length === 1 && tokens[0].kind === 'text') return text
  return tokens.map((tok, idx) => {
    if (tok.kind === 'var') {
      return (
        <button
          key={`${keyPrefix}-v-${idx}`}
          type="button"
          data-testid={`weft-var-pill-${tok.name}`}
          onClick={() => onVariableClick?.(tok.name)}
          className="mx-0.5 inline-flex items-center rounded-[4px] border border-[var(--star-border)] bg-[var(--star-bg)] px-1.5 py-0.5 font-mono text-[0.86em] font-medium text-[var(--star)] cursor-pointer"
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
          title={assetTitleMap?.[tok.assetId]}
          onInspect={onAssetClick}
        />
      )
    }
    return <span key={`${keyPrefix}-t-${idx}`}>{tok.value}</span>
  })
}

export function renderInlineMarkdown(
  text: string,
  keyPrefix: string,
  onVariableClick?: (name: string) => void,
  onAssetClick?: (assetId: string) => void,
  assetTitleMap?: Record<string, string>,
): ReactNode {
  const out: ReactNode[] = []
  let last = 0
  INLINE_FMT_RE.lastIndex = 0
  let m: RegExpExecArray | null = INLINE_FMT_RE.exec(text)
  let seq = 0

  while (m !== null) {
    if (m.index > last) {
      out.push(
        <span key={`${keyPrefix}-p-${seq++}`}>
          {renderWeftTokens(
            text.slice(last, m.index),
            `${keyPrefix}-${seq}`,
            onVariableClick,
            onAssetClick,
            assetTitleMap,
          )}
        </span>,
      )
    }
    const raw = m[0]
    if (raw.startsWith('`') && raw.endsWith('`')) {
      out.push(<code key={`${keyPrefix}-c-${seq++}`}>{raw.slice(1, -1)}</code>)
    } else if (raw.startsWith('**') && raw.endsWith('**')) {
      out.push(
        <strong key={`${keyPrefix}-b-${seq++}`}>
          {renderWeftTokens(
            raw.slice(2, -2),
            `${keyPrefix}-b-${seq}`,
            onVariableClick,
            onAssetClick,
            assetTitleMap,
          )}
        </strong>,
      )
    } else if (raw.startsWith('~~') && raw.endsWith('~~')) {
      out.push(
        <del key={`${keyPrefix}-d-${seq++}`}>
          {renderWeftTokens(
            raw.slice(2, -2),
            `${keyPrefix}-d-${seq}`,
            onVariableClick,
            onAssetClick,
            assetTitleMap,
          )}
        </del>,
      )
    } else if (raw.startsWith('*') && raw.endsWith('*')) {
      out.push(
        <em key={`${keyPrefix}-i-${seq++}`}>
          {renderWeftTokens(
            raw.slice(1, -1),
            `${keyPrefix}-i-${seq}`,
            onVariableClick,
            onAssetClick,
            assetTitleMap,
          )}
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
          >
            {linkMatch[1]}
          </a>,
        )
      } else {
        out.push(<span key={`${keyPrefix}-u-${seq++}`}>{raw}</span>)
      }
    }
    last = m.index + raw.length
    m = INLINE_FMT_RE.exec(text)
  }

  if (last < text.length) {
    out.push(
      <span key={`${keyPrefix}-e-${seq++}`}>
        {renderWeftTokens(
          text.slice(last),
          `${keyPrefix}-e-${seq}`,
          onVariableClick,
          onAssetClick,
          assetTitleMap,
        )}
      </span>,
    )
  }
  return out
}
