import { useContext, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { QueryClient, QueryClientContext, useQuery } from '@tanstack/react-query'
import { useInRouterContext, useNavigate } from 'react-router-dom'
import { Link2 } from 'lucide-react'
import { listProjects } from '../../api/endpoints/projects'
import type { CreatorProjectDTO } from '../../api/types.gen'
import { buildBuildUrl } from '../../app/router'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { AssetRefChip } from './AssetRefChip'
import { EntityRefChip, TagRefChip } from './EntityRefChip'
import { HIGHLIGHT_RE_SOURCE, parseInlineWeftTokens, type NonAssetEntityKind } from './markdownTokens'

function isSafeHref(url: string): boolean {
  return url.startsWith('https://') || url.startsWith('http://') || url.startsWith('/')
}

export interface InlineMarkdownHandlers {
  onVariableClick?: (name: string) => void
  onAssetClick?: (assetId: string) => void
  onEntityClick?: (kind: NonAssetEntityKind, id: string) => void
  onTagClick?: (tag: string) => void
  assetTitleMap?: Record<string, string>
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

const FALLBACK_QUERY_CLIENT = new QueryClient()
const PREVIEW_WIDTH = 248

function wikilinkBase(target: string): string {
  return target.split('#')[0].split('^')[0].trim()
}

function findLinkedProject(items: CreatorProjectDTO[], target: string): CreatorProjectDTO | undefined {
  const wanted = wikilinkBase(target).toLowerCase()
  if (!wanted) return undefined
  return items.find(
    (p) =>
      p.title.trim().toLowerCase() === wanted ||
      p.slug.toLowerCase() === wanted ||
      p.id.toLowerCase() === wanted,
  )
}

function WikilinkView({
  target,
  label,
  onNavigate,
}: {
  target: string
  label: string
  onNavigate?: (to: string) => void
}) {
  const { t } = useI18n()
  const ctxQueryClient = useContext(QueryClientContext)
  const chipRef = useRef<HTMLSpanElement>(null)
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null)

  const projectsQuery = useQuery(
    {
      queryKey: queryKeys.projectsAll,
      queryFn: ({ signal }) => listProjects(undefined, signal),
      enabled: Boolean(ctxQueryClient) && coords !== null,
      staleTime: 60_000,
      retry: false,
    },
    ctxQueryClient ?? FALLBACK_QUERY_CLIENT,
  )
  const project = findLinkedProject(projectsQuery.data?.items ?? [], target)

  const showPreview = () => {
    const rect = chipRef.current?.getBoundingClientRect()
    if (!rect) return
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - PREVIEW_WIDTH - 12))
    const above = rect.top - 96
    setCoords({ left, top: above >= 12 ? above : rect.bottom + 8 })
  }

  const open = async () => {
    if (!onNavigate) return
    let match = project
    if (!match && ctxQueryClient) {
      try {
        const list = await ctxQueryClient.query({
          queryKey: queryKeys.projectsAll,
          queryFn: ({ signal }) => listProjects(undefined, signal),
          staleTime: 60_000,
        })
        match = findLinkedProject(list.items, target)
      } catch {
        match = undefined
      }
    }
    onNavigate(
      match ? buildBuildUrl(match.id) : `/search?q=${encodeURIComponent(wikilinkBase(target) || target)}`,
    )
  }

  const preview =
    coords && typeof document !== 'undefined'
      ? createPortal(
          <span
            role="tooltip"
            data-testid="weft-wikilink-preview"
            style={{ top: coords.top, left: coords.left, width: PREVIEW_WIDTH }}
            className="weft-glass-float pointer-events-none fixed z-50 rounded-[12px] border border-[var(--line-strong)] px-2.5 py-2"
          >
            <span className="block truncate text-[11px] font-semibold text-[var(--ink)]">
              {project?.title || label}
            </span>
            {label !== target && (
              <span className="block truncate font-mono text-[10px] text-[var(--ink-3)]">{target}</span>
            )}
            <span className="mt-1 block text-[10px] leading-snug text-[var(--ink-2)]">
              {project
                ? `${t('mdx.wikilinkProject', { stage: t(`stage.${project.stage}` as const) })}${
                    project.summary ? ` — ${project.summary.slice(0, 80)}` : ''
                  }`
                : t('mdx.wikilinkUnresolved')}
            </span>
          </span>,
          document.body,
        )
      : null

  return (
    <span
      ref={chipRef}
      className="relative inline-flex align-middle"
      onMouseEnter={showPreview}
      onMouseLeave={() => setCoords(null)}
      onFocus={showPreview}
      onBlur={() => setCoords(null)}
    >
      <button
        type="button"
        data-testid={`weft-wikilink-${target}`}
        title={`${label} · ${t('mdx.wikilinkOpenHint')}`}
        onClick={(e) => {
          e.stopPropagation()
          void open()
        }}
        className="mx-0.5 inline-flex items-center gap-1 rounded-[6px] border border-[var(--line)] bg-[var(--bg-well)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--signal)] transition-colors hover:border-[var(--signal-border)] hover:bg-[var(--signal-bg)] active:scale-[0.98] cursor-pointer"
      >
        <Link2 className="h-2.5 w-2.5 shrink-0 stroke-[1.75]" />
        <span className="max-w-[200px] truncate">{label}</span>
      </button>
      {preview}
    </span>
  )
}

function RouterWikilink({ target, label }: { target: string; label: string }) {
  const navigate = useNavigate()
  return <WikilinkView target={target} label={label} onNavigate={(to) => navigate(to)} />
}

function WikilinkChip({ target, label }: { target: string; label: string }) {
  const inRouter = useInRouterContext()
  return inRouter ? (
    <RouterWikilink target={target} label={label} />
  ) : (
    <WikilinkView target={target} label={label} />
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
          title={tok.label || handlers.assetTitleMap?.[tok.assetId]}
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
