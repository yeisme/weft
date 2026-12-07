import {
  Children,
  cloneElement,
  isValidElement,
  useMemo,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Columns2,
  Copy,
  Eye,
  FileCode2,
  Info,
  Lightbulb,
  ListTree,
  ShieldAlert,
} from 'lucide-react'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { AssetRefChip } from './AssetRefChip'
import { WeftMarkdownCodeBlock } from './WeftMarkdownCodeBlock'
import {
  ALERT_META,
  extractMarkdownSections,
  parseAlertMarker,
  parseInlineWeftTokens,
  type AlertKind,
} from './markdownTokens'

export type MarkdownViewMode = 'rendered' | 'source' | 'split'

export interface WeftMarkdownProps {
  content: string
  className?: string
  compact?: boolean
  showToolbar?: boolean
  defaultMode?: MarkdownViewMode
  emptyText?: string
  maxHeightClass?: string
  testId?: string
  onVariableClick?: (varName: string) => void
  onAssetClick?: (assetId: string) => void
}

function renderAlertIcon(kind: AlertKind) {
  switch (kind) {
    case 'TIP':
      return <Lightbulb className="h-3.5 w-3.5 shrink-0" />
    case 'WARNING':
      return <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
    case 'CAUTION':
    case 'IMPORTANT':
      return <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
    default:
      return <Info className="h-3.5 w-3.5 shrink-0" />
  }
}

function decorateInlineNodes(
  nodes: ReactNode,
  onVariableClick?: (name: string) => void,
  onAssetClick?: (assetId: string) => void,
): ReactNode {
  return Children.map(nodes, (child, idx) => {
    if (typeof child === 'string') {
      const tokens = parseInlineWeftTokens(child)
      if (tokens.length === 1 && tokens[0].kind === 'text') return child
      return tokens.map((tok, tIdx) => {
        if (tok.kind === 'var') {
          return (
            <button
              key={`${idx}-v-${tIdx}`}
              type="button"
              data-testid={`weft-var-pill-${tok.name}`}
              onClick={() => onVariableClick?.(tok.name)}
              className="mx-0.5 inline-flex items-center rounded-md border border-[var(--amber-border)] bg-[var(--amber-bg)] px-1.5 py-0.5 font-mono text-[0.86em] font-medium text-[var(--amber)] transition-all hover:brightness-110 cursor-pointer"
            >
              {tok.raw}
            </button>
          )
        }
        if (tok.kind === 'asset') {
          return (
            <AssetRefChip
              key={`${idx}-a-${tIdx}`}
              assetId={tok.assetId}
              onInspect={onAssetClick}
            />
          )
        }
        return <span key={`${idx}-t-${tIdx}`}>{tok.value}</span>
      })
    }
    if (isValidElement<{ children?: ReactNode }>(child)) {
      if (child.type === 'code' || child.type === 'pre') return child
      if (child.props.children !== undefined) {
        return cloneElement(child as ReactElement<{ children?: ReactNode }>, {
          children: decorateInlineNodes(child.props.children, onVariableClick, onAssetClick),
        })
      }
    }
    return child
  })
}

function extractPlainText(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(extractPlainText).join('')
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return extractPlainText(node.props.children)
  }
  return ''
}

export function WeftMarkdown({
  content,
  className = '',
  compact = false,
  showToolbar = true,
  defaultMode = 'rendered',
  emptyText,
  maxHeightClass = '',
  testId = 'weft-markdown',
  onVariableClick,
  onAssetClick,
}: WeftMarkdownProps) {
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'
  const pushToast = useUIStore((s) => s.pushToast)

  const [mode, setMode] = useState<MarkdownViewMode>(defaultMode)
  const [tocOpen, setTocOpen] = useState(false)

  const sections = useMemo(() => extractMarkdownSections(content), [content])
  const sectionByTitle = useMemo(() => {
    const map = new Map<string, { id: string; rawMarkdown: string }>()
    for (const sec of sections) {
      if (!map.has(sec.title)) map.set(sec.title, { id: sec.id, rawMarkdown: sec.rawMarkdown })
    }
    return map
  }, [sections])

  const handleCopySection = async (raw: string) => {
    await host.copyText(raw)
    pushToast({ tone: 'success', title: t('markdown.sectionCopied') })
  }

  const components = useMemo<Components>(
    () => ({
      h1: ({ children }) => {
        const txt = extractPlainText(children).trim()
        const sec = sectionByTitle.get(txt)
        return (
          <h1 id={sec?.id}>{decorateInlineNodes(children, onVariableClick, onAssetClick)}</h1>
        )
      },
      h2: ({ children }) => {
        const txt = extractPlainText(children).trim()
        const sec = sectionByTitle.get(txt)
        return (
          <h2 id={sec?.id} className="group flex items-center justify-between gap-2">
            <span>{decorateInlineNodes(children, onVariableClick, onAssetClick)}</span>
            {sec && (
              <button
                type="button"
                data-testid={`weft-copy-section-${sec.id}`}
                title={t('markdown.copySection')}
                onClick={() => void handleCopySection(sec.rawMarkdown)}
                className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--bg-well)] px-2 py-0.5 text-[10px] font-normal text-[var(--text-muted)] opacity-0 transition-opacity hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] group-hover:opacity-100 cursor-pointer"
              >
                <Copy className="h-2.5 w-2.5" />
                <span>{t('markdown.copySection')}</span>
              </button>
            )}
          </h2>
        )
      },
      h3: ({ children }) => {
        const txt = extractPlainText(children).trim()
        const sec = sectionByTitle.get(txt)
        return (
          <h3 id={sec?.id}>{decorateInlineNodes(children, onVariableClick, onAssetClick)}</h3>
        )
      },
      p: ({ children }) => <p>{decorateInlineNodes(children, onVariableClick, onAssetClick)}</p>,
      li: ({ children, className: liClass }) => (
        <li className={liClass}>{decorateInlineNodes(children, onVariableClick, onAssetClick)}</li>
      ),
      td: ({ children }) => (
        <td>{decorateInlineNodes(children, onVariableClick, onAssetClick)}</td>
      ),
      th: ({ children }) => (
        <th>{decorateInlineNodes(children, onVariableClick, onAssetClick)}</th>
      ),
      blockquote: ({ children }) => {
        const fullText = extractPlainText(children).trim()
        const marker = parseAlertMarker(fullText)
        if (marker) {
          const meta = ALERT_META[marker.kind]
          return (
            <div
              data-testid={`weft-alert-${marker.kind.toLowerCase()}`}
              className="my-3 rounded-2xl border p-3 text-xs leading-relaxed"
              style={{
                borderColor: meta.border,
                backgroundColor: meta.bg,
              }}
            >
              <div
                className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold tracking-wide"
                style={{ color: meta.color }}
              >
                {renderAlertIcon(marker.kind)}
                <span>{isZh ? meta.labelZh : meta.labelEn}</span>
              </div>
              <div className="text-[var(--text-primary)]">
                {decorateInlineNodes(marker.remainder, onVariableClick, onAssetClick)}
              </div>
            </div>
          )
        }
        return (
          <blockquote>{decorateInlineNodes(children, onVariableClick, onAssetClick)}</blockquote>
        )
      },
      pre: ({ children }) => {
        const child = Children.toArray(children)[0]
        if (isValidElement<{ className?: string; children?: ReactNode }>(child)) {
          const langMatch = /language-([a-zA-Z0-9_-]+)/.exec(child.props.className ?? '')
          const codeStr = extractPlainText(child.props.children)
          return <WeftMarkdownCodeBlock code={codeStr} language={langMatch?.[1]} />
        }
        return <pre>{children}</pre>
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isZh, onAssetClick, onVariableClick, sectionByTitle, t],
  )

  const trimmed = content.trim()
  if (!trimmed) {
    return (
      <div data-testid={testId} className={`text-xs text-[var(--text-muted)] ${className}`}>
        {emptyText ?? ''}
      </div>
    )
  }

  return (
    <div data-testid={testId} data-mode={mode} className={`flex min-h-0 flex-col ${className}`}>
      {showToolbar && (
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            {sections.length >= 2 && (
              <button
                type="button"
                data-testid="weft-md-toc-toggle"
                onClick={() => setTocOpen((v) => !v)}
                className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-well)] px-2.5 py-1 text-[10px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <ListTree className="h-3 w-3" />
                <span>
                  {t('markdown.outline')} ({sections.length})
                </span>
                {tocOpen ? (
                  <ChevronDown className="h-3 w-3" />
                ) : (
                  <ChevronRight className="h-3 w-3" />
                )}
              </button>
            )}
          </div>

          <div
            role="group"
            aria-label="Markdown view mode"
            className="inline-flex items-center rounded-full bg-[var(--bg-well)] p-0.5 text-[10px]"
          >
            {(
              [
                ['rendered', Eye, t('markdown.modeRendered')],
                ['source', FileCode2, t('markdown.modeSource')],
                ['split', Columns2, t('markdown.modeSplit')],
              ] as const
            ).map(([m, Icon, label]) => (
              <button
                key={m}
                type="button"
                data-testid={`weft-md-mode-${m}`}
                aria-pressed={mode === m}
                onClick={() => setMode(m)}
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-medium transition-colors cursor-pointer ${
                  mode === m
                    ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Icon className="h-3 w-3" />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {tocOpen && sections.length >= 2 && (
        <nav
          data-testid="weft-md-toc"
          className="mb-2.5 flex flex-wrap gap-1.5 rounded-2xl bg-[var(--bg-well)] p-2.5"
        >
          {sections.map((sec) => (
            <button
              key={sec.id}
              type="button"
              onClick={() => {
                const el = document.getElementById(sec.id)
                el?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' })
              }}
              className="rounded-full bg-[var(--bg-panel)] px-2.5 py-0.5 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              {sec.title}
            </button>
          ))}
        </nav>
      )}

      <div
        className={`min-h-0 flex-1 overflow-auto ${maxHeightClass} ${
          mode === 'split' ? 'grid grid-cols-1 gap-3 lg:grid-cols-2' : ''
        }`}
      >
        {(mode === 'rendered' || mode === 'split') && (
          <div
            data-testid="weft-md-rendered"
            className={`weft-prose ${compact ? 'weft-prose-compact' : ''} ${
              mode === 'split'
                ? 'rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-panel)] p-3.5'
                : ''
            }`}
          >
            <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
              {content}
            </ReactMarkdown>
          </div>
        )}

        {(mode === 'source' || mode === 'split') && (
          <pre
            data-testid="weft-md-source"
            className="min-h-[120px] overflow-auto whitespace-pre-wrap break-words rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5 font-mono text-[12px] leading-relaxed text-[var(--text-secondary)]"
          >
            {content}
          </pre>
        )}
      </div>
    </div>
  )
}
