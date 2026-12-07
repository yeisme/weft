import { useMemo, useState } from 'react'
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
import { parseMarkdownBlocks } from './markdownBlocks'
import {
  ALERT_META,
  extractMarkdownSections,
  parseAlertMarker,
  type AlertKind,
} from './markdownTokens'
import { WeftMarkdownCodeBlock } from './WeftMarkdownCodeBlock'
import { renderInlineMarkdown } from './WeftMarkdownInline'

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
  assetTitleMap?: Record<string, string>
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

export function WeftMarkdown({
  content,
  className = '',
  compact = false,
  showToolbar = true,
  defaultMode = 'rendered',
  emptyText,
  maxHeightClass = '',
  testId = 'weft-markdown',
  assetTitleMap,
  onVariableClick,
  onAssetClick,
}: WeftMarkdownProps) {
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'
  const pushToast = useUIStore((s) => s.pushToast)

  const [mode, setMode] = useState<MarkdownViewMode>(defaultMode)
  const [tocOpen, setTocOpen] = useState(false)

  const sections = useMemo(() => extractMarkdownSections(content), [content])
  const blocks = useMemo(() => parseMarkdownBlocks(content), [content])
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

  if (!content.trim()) {
    return (
      <div data-testid={testId} className={`text-xs text-[var(--ink-3)] ${className}`}>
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
                className="inline-flex items-center gap-1 rounded-[5px] border border-[var(--line)] bg-[var(--bg-surface)] px-2 py-0.5 text-[10px] font-medium text-[var(--ink-2)] hover:text-[var(--ink)] cursor-pointer"
              >
                <ListTree className="h-3 w-3" />
                <span>
                  {t('markdown.outline')} ({sections.length})
                </span>
                {tocOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
              </button>
            )}
          </div>

          <div
            role="group"
            aria-label="Markdown view mode"
            className="inline-flex items-center rounded-[5px] border border-[var(--line)] bg-[var(--bg-rail)] p-0.5 text-[10px]"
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
                className={`inline-flex items-center gap-1 rounded-[4px] px-2 py-0.5 font-medium transition-colors cursor-pointer ${
                  mode === m
                    ? 'bg-[var(--bg-surface)] text-[var(--ink)] shadow-2xs'
                    : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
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
          className="mb-2 flex flex-wrap gap-1 rounded-[6px] border border-[var(--line)] bg-[var(--bg-rail)] p-2"
        >
          {sections.map((sec) => (
            <button
              key={sec.id}
              type="button"
              onClick={() => {
                document.getElementById(sec.id)?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' })
              }}
              className="rounded-[4px] border border-[var(--line)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] text-[var(--ink-2)] hover:text-[var(--ink)] cursor-pointer"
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
                ? 'rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)] p-3'
                : ''
            }`}
          >
            {blocks.map((blk, bIdx) => {
              if (blk.type === 'code') {
                return <WeftMarkdownCodeBlock key={bIdx} code={blk.code} language={blk.language} />
              }
              if (blk.type === 'hr') return <hr key={bIdx} />
              if (blk.type === 'heading') {
                const sec = sectionByTitle.get(blk.text)
                const inline = renderInlineMarkdown(blk.text, `h-${bIdx}`, onVariableClick, onAssetClick, assetTitleMap)
                if (blk.level === 1) return <h1 key={bIdx} id={sec?.id}>{inline}</h1>
                if (blk.level === 2) {
                  return (
                    <h2 key={bIdx} id={sec?.id} className="group flex items-center justify-between gap-2">
                      <span>{inline}</span>
                      {sec && (
                        <button
                          type="button"
                          data-testid={`weft-copy-section-${sec.id}`}
                          title={t('markdown.copySection')}
                          onClick={() => void handleCopySection(sec.rawMarkdown)}
                          className="inline-flex shrink-0 items-center gap-1 rounded-[4px] border border-[var(--line)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[10px] font-normal text-[var(--ink-3)] opacity-0 transition-opacity hover:text-[var(--ink)] group-hover:opacity-100 cursor-pointer"
                        >
                          <Copy className="h-2.5 w-2.5" />
                          <span>{t('markdown.copySection')}</span>
                        </button>
                      )}
                    </h2>
                  )
                }
                if (blk.level === 3) return <h3 key={bIdx} id={sec?.id}>{inline}</h3>
                return <h4 key={bIdx}>{inline}</h4>
              }
              if (blk.type === 'blockquote') {
                const marker = parseAlertMarker(blk.text)
                if (marker) {
                  const meta = ALERT_META[marker.kind]
                  return (
                    <div
                      key={bIdx}
                      data-testid={`weft-alert-${marker.kind.toLowerCase()}`}
                      className="my-2.5 rounded-[6px] border p-2.5 text-xs leading-relaxed"
                      style={{ borderColor: meta.border, backgroundColor: meta.bg }}
                    >
                      <div
                        className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold tracking-wide"
                        style={{ color: meta.color }}
                      >
                        {renderAlertIcon(marker.kind)}
                        <span>{isZh ? meta.labelZh : meta.labelEn}</span>
                      </div>
                      <div className="text-[var(--ink)]">
                        {renderInlineMarkdown(marker.remainder, `al-${bIdx}`, onVariableClick, onAssetClick, assetTitleMap)}
                      </div>
                    </div>
                  )
                }
                return (
                  <blockquote key={bIdx}>
                    {renderInlineMarkdown(blk.text, `bq-${bIdx}`, onVariableClick, onAssetClick, assetTitleMap)}
                  </blockquote>
                )
              }
              if (blk.type === 'table') {
                return (
                  <table key={bIdx}>
                    <thead>
                      <tr>
                        {blk.headers.map((h, hIdx) => (
                          <th key={hIdx}>{renderInlineMarkdown(h, `th-${bIdx}-${hIdx}`, onVariableClick, onAssetClick, assetTitleMap)}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {blk.rows.map((row, rIdx) => (
                        <tr key={rIdx}>
                          {row.map((cell, cIdx) => (
                            <td key={cIdx}>
                              {renderInlineMarkdown(cell, `td-${bIdx}-${rIdx}-${cIdx}`, onVariableClick, onAssetClick, assetTitleMap)}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )
              }
              if (blk.type === 'list') {
                const ListTag = blk.ordered ? 'ol' : 'ul'
                return (
                  <ListTag key={bIdx}>
                    {blk.items.map((item, iIdx) => (
                      <li key={iIdx} className={item.checked !== undefined ? 'task-list-item flex items-center gap-1.5' : undefined}>
                        {item.checked !== undefined && (
                          <input type="checkbox" readOnly checked={item.checked} className="accent-[var(--ink)]" />
                        )}
                        <span>{renderInlineMarkdown(item.text, `li-${bIdx}-${iIdx}`, onVariableClick, onAssetClick, assetTitleMap)}</span>
                      </li>
                    ))}
                  </ListTag>
                )
              }
              return (
                <p key={bIdx}>
                  {renderInlineMarkdown(blk.text, `p-${bIdx}`, onVariableClick, onAssetClick, assetTitleMap)}
                </p>
              )
            })}
          </div>
        )}

        {(mode === 'source' || mode === 'split') && (
          <pre
            data-testid="weft-md-source"
            className="min-h-[120px] overflow-auto whitespace-pre-wrap break-words rounded-[6px] border border-[var(--line)] bg-[var(--bg-rail)] p-3 font-mono text-[12px] leading-relaxed text-[var(--ink-2)]"
          >
            {content}
          </pre>
        )}
      </div>
    </div>
  )
}
