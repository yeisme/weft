import { useMemo, useState } from 'react'
import {
  ChevronDown,
  ChevronRight,
  Columns2,
  Copy,
  Eye,
  FileCode2,
  ListTree,
} from 'lucide-react'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { useCraftT } from '../../i18n/craftCopy'
import { useUIStore } from '../../state/ui'
import type { AssetPreviewMeta } from './AssetRefChip'
import {
  computeMarkdownStats,
  parseMarkdownBlocks,
  stripMarkdownToPlainText,
} from './markdownBlocks'
import { extractMarkdownSections, slugifyHeading, type NonAssetEntityKind } from './markdownTokens'
import type { FootnoteItem } from './MarkdownFootnotesBlock'
import type { TocHeading } from './MarkdownTocBlock'
import { CALLOUT_COLLAPSE_CSS } from './CalloutShell'
import { snapshotMarkdown } from './uiDocument'
import { UiDocumentContext, useUiChoices, type UiDocumentState } from './uiChoiceContext'
import { WeftMarkdownBlocks } from './WeftMarkdownBlocks'

export type MarkdownViewMode = 'rendered' | 'source' | 'split'

export interface WeftMarkdownProps {
  content: string
  uiMode?: 'document' | 'reply' | 'readonly'
  uiState?: UiDocumentState
  streaming?: boolean
  className?: string
  compact?: boolean
  showToolbar?: boolean
  showMetaStrip?: boolean
  showMeta?: boolean
  hideMeta?: boolean
  defaultMode?: MarkdownViewMode
  emptyText?: string
  maxHeightClass?: string
  testId?: string
  lineOffset?: number
  documentHeadings?: TocHeading[]
  assetTitleMap?: Record<string, string>
  assetMetaMap?: Record<string, AssetPreviewMeta>
  footnoteDefinitions?: Record<string, string>
  footnotesEditable?: boolean
  onUpdateFootnote?: (index: number, next: FootnoteItem) => void
  onAddFootnote?: (next: FootnoteItem) => void
  onDeleteFootnote?: (index: number) => void
  onVariableClick?: (varName: string) => void
  onAssetClick?: (assetId: string) => void
  onEntityClick?: (kind: NonAssetEntityKind, id: string) => void
  onTagClick?: (tag: string) => void
  onToggleTask?: (lineIndex: number, nextChecked: boolean) => void
}

export function WeftMarkdown({
  content,
  uiMode = 'document',
  uiState,
  streaming = false,
  className = '',
  compact = false,
  showToolbar = true,
  showMetaStrip = true,
  showMeta,
  hideMeta = false,
  defaultMode = 'rendered',
  emptyText,
  maxHeightClass = '',
  testId = 'weft-markdown',
  lineOffset = 0,
  documentHeadings,
  assetTitleMap,
  assetMetaMap,
  footnoteDefinitions,
  footnotesEditable = false,
  onUpdateFootnote,
  onAddFootnote,
  onDeleteFootnote,
  onVariableClick,
  onAssetClick,
  onEntityClick,
  onTagClick,
  onToggleTask,
}: WeftMarkdownProps) {
  const effectiveShowMeta = !hideMeta && showMeta !== false && showMetaStrip
  const { t, locale } = useI18n()
  const local = useUiChoices()
  const state = uiState ?? local
  const { isZh, ct } = useCraftT()
  const pushToast = useUIStore((s) => s.pushToast)

  const [requestedMode, setMode] = useState<MarkdownViewMode>(defaultMode)
  const mode = uiMode === 'readonly' ? 'rendered' : requestedMode
  const [tocOpen, setTocOpen] = useState(false)

  const sections = useMemo(() => extractMarkdownSections(content), [content])
  const blocks = useMemo(() => parseMarkdownBlocks(content, lineOffset), [content, lineOffset])
  const stats = useMemo(() => computeMarkdownStats(content), [content])

  const sectionByTitle = useMemo(() => {
    const map = new Map<string, { id: string; rawMarkdown: string }>()
    for (const sec of sections) {
      if (!map.has(sec.title)) map.set(sec.title, { id: sec.id, rawMarkdown: sec.rawMarkdown })
    }
    return map
  }, [sections])

  const effectiveHeadings = useMemo<TocHeading[]>(() => {
    if (documentHeadings) return documentHeadings
    const out: TocHeading[] = []
    for (const blk of blocks) {
      if (blk.type === 'heading') {
        out.push({
          id: slugifyHeading(blk.text, out.length),
          level: blk.level,
          title: blk.text,
        })
      }
    }
    return out
  }, [blocks, documentHeadings])

  const effectiveFootnoteDefs = useMemo<Record<string, string>>(() => {
    if (footnoteDefinitions) return footnoteDefinitions
    const map: Record<string, string> = {}
    for (const blk of blocks) {
      if (blk.type === 'footnotes') {
        for (const item of blk.items) map[item.id] = item.text
      }
    }
    return map
  }, [blocks, footnoteDefinitions])

  const handleCopySection = async (raw: string) => {
    try {
      await host.copyText(raw)
      pushToast({ tone: 'success', title: t('markdown.sectionCopied') })
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    }
  }

  const handleCopyPlain = async () => {
    try {
      await host.copyText(stripMarkdownToPlainText(snapshotMarkdown(content, state.choices), locale))
      pushToast({ tone: 'success', title: ct('md.plainCopied') })
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    }
  }

  const handleCopyMarkdown = async () => {
    try {
      await host.copyText(content)
      pushToast({ tone: 'success', title: ct('md.markdownCopied') })
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    }
  }

  if (!content.trim()) {
    return (
      <div data-testid={testId} className={`text-xs text-[var(--ink-3)] ${className}`}>
        {emptyText ?? ''}
      </div>
    )
  }

  const countLabel =
    isZh || stats.cjkChars > stats.words
      ? ct('md.chars', { count: stats.totalUnits.toLocaleString() })
      : ct('md.words', { count: stats.totalUnits.toLocaleString() })

  return (
    <div data-testid={testId} data-mode={mode} className={`flex min-h-0 flex-col ${className}`}>
      {uiMode !== 'readonly' && (showToolbar || effectiveShowMeta) && (
        <div
          data-testid="weft-md-meta-strip"
          className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] pb-2 text-[10px] text-[var(--ink-3)]"
        >
          <div className="flex flex-wrap items-center gap-2">
            {effectiveShowMeta && stats.totalUnits > 0 && (
              <span className="font-mono tabular-nums text-[var(--ink-2)]">
                {countLabel} · {ct('md.readMin', { min: stats.readingMinutes })}
                {stats.tasksTotal > 0 && (
                  <> · {ct('md.taskProgress', { done: stats.tasksDone, total: stats.tasksTotal })}</>
                )}
              </span>
            )}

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

          <div className="flex flex-wrap items-center gap-1.5">
            {effectiveShowMeta && (
              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => void handleCopyPlain()}
                  className="inline-flex items-center gap-1 rounded-[4px] px-1.5 py-0.5 text-[10px] text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
                >
                  <Copy className="h-2.5 w-2.5" />
                  <span>{ct('md.copyPlain')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyMarkdown()}
                  className="inline-flex items-center gap-1 rounded-[4px] px-1.5 py-0.5 text-[10px] text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
                >
                  <FileCode2 className="h-2.5 w-2.5" />
                  <span>{ct('md.copyMarkdown')}</span>
                </button>
              </div>
            )}

            {showToolbar && (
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
            )}
          </div>
        </div>
      )}

      {tocOpen && sections.length >= 2 && (
        <nav
          data-testid="weft-md-toc"
          aria-label={ct('md.outlineJump')}
          className="mb-2.5 flex flex-wrap gap-1 rounded-[6px] border border-[var(--line)] bg-[var(--bg-rail)] p-2"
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
        {(mode === 'rendered' || mode === 'split') &&
          blocks.some((b) => b.type === 'callout' || b.type === 'alert') && (
            <style aria-hidden="true">{CALLOUT_COLLAPSE_CSS}</style>
          )}
        {(mode === 'rendered' || mode === 'split') && (
          <div
            data-testid="weft-md-rendered"
            className={`weft-prose ${compact ? 'weft-prose-compact' : ''} ${
              mode === 'split'
                ? 'rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)] p-3'
                : ''
            }`}
          >
            <UiDocumentContext.Provider value={{ state, streaming, mode: uiMode }}>
              <WeftMarkdownBlocks
                blocks={blocks}
                sectionByTitle={sectionByTitle}
                documentHeadings={effectiveHeadings}
                lineOffset={lineOffset}
                assetTitleMap={assetTitleMap}
                assetMetaMap={assetMetaMap}
                footnoteDefinitions={effectiveFootnoteDefs}
                footnotesEditable={footnotesEditable}
                onUpdateFootnote={onUpdateFootnote}
                onAddFootnote={onAddFootnote}
                onDeleteFootnote={onDeleteFootnote}
                onVariableClick={onVariableClick}
                onAssetClick={onAssetClick}
                onEntityClick={onEntityClick}
                onTagClick={onTagClick}
                onToggleTask={uiMode === 'readonly' ? undefined : onToggleTask}
                onCopySection={uiMode === 'document' ? (raw) => void handleCopySection(raw) : undefined}
              />
            </UiDocumentContext.Provider>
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
