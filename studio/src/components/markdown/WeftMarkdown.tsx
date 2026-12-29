import { useMemo, useState } from 'react'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { documentLengthLabel } from '../../i18n/m18DocsCopy'
import { useCraftT } from '../../i18n/craftCopy'
import { useM20EditorT } from '../../i18n/m20EditorCopy'
import { useUIStore } from '../../state/ui'
import type { AssetPreviewMeta } from './AssetRefChip'
import {
  computeMarkdownStats,
  countsWords,
  parseMarkdownBlocks,
  stripMarkdownToPlainText,
} from './markdownBlocks'
import { extractMarkdownSections, slugifyHeading, type NonAssetEntityKind } from './markdownTokens'
import type { FootnoteItem } from './MarkdownFootnotesBlock'
import type { TocHeading } from './MarkdownTocBlock'
import { CALLOUT_COLLAPSE_CSS } from './CalloutShell'
import './embeds.css'
import { snapshotMarkdown } from './uiDocument'
import { UiDocumentContext, useUiChoices, type UiDocumentState } from './uiChoiceContext'
import { WeftMarkdownBlocks } from './WeftMarkdownBlocks'

export type MarkdownViewMode = 'rendered' | 'source' | 'split'

const VIEW_MODES = [['rendered', 'markdown.modeRendered'], ['source', 'markdown.modeSource'], ['split', 'markdown.modeSplit']] as const

export interface WeftMarkdownProps {
  content: string
  /** The host already prints the matching first H1 above this preview. */
  foldTitle?: boolean
  uiMode?: 'document' | 'reply' | 'readonly'
  /** The page was given to somebody outside: no word in it leads into the Studio, and nothing asks the vault. */
  handedOut?: boolean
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
  foldTitle,
  uiMode = 'document',
  handedOut = false,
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
  const mt = useM20EditorT()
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

  const countLabel = documentLengthLabel(locale, stats.totalUnits, countsWords(stats, isZh))

  return (
    <div data-testid={testId} data-mode={mode} className={`flex min-h-0 flex-col ${className}`}>
      {uiMode !== 'readonly' && (showToolbar || effectiveShowMeta) && (
        <div data-testid="weft-md-meta-strip" className="weft-doc-facts">
          {effectiveShowMeta && stats.totalUnits > 0 && (
            <span>{[countLabel, ct('md.readMin', { min: stats.readingMinutes }), stats.tasksTotal > 0 && ct('md.taskProgress', { done: stats.tasksDone, total: stats.tasksTotal })].filter(Boolean).join(' · ')}</span>
          )}
          {sections.length >= 2 && <button type="button" data-testid="weft-md-toc-toggle" aria-expanded={tocOpen} aria-pressed={tocOpen} onClick={() => setTocOpen((v) => !v)}>{mt('toc.title')} {sections.length}</button>}
          {effectiveShowMeta && <button type="button" onClick={() => void handleCopyPlain()}>{ct('md.copyPlain')}</button>}
          {effectiveShowMeta && <button type="button" onClick={() => void handleCopyMarkdown()}>{ct('md.copyMarkdown')}</button>}
          {showToolbar && VIEW_MODES.map(([view, label]) => (
            <button key={view} type="button" data-testid={`weft-md-mode-${view}`} aria-pressed={mode === view} onClick={() => setMode(view)}>{t(label)}</button>
          ))}
        </div>
      )}

      {tocOpen && sections.length >= 2 && (
        <nav data-testid="weft-md-toc" aria-label={ct('md.outlineJump')} className="weft-embed weft-toc">
          {sections.map((sec) => (
            <button key={sec.id} type="button" className="weft-toc-item" onClick={() => document.getElementById(sec.id)?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' })}>{sec.title}</button>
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
          <div data-testid="weft-md-rendered" className={compact ? 'weft-prose weft-prose-compact' : 'weft-prose'}>
            <UiDocumentContext.Provider value={{ state, streaming, mode: uiMode, handedOut }}>
              <WeftMarkdownBlocks
                blocks={blocks}
                foldTitle={foldTitle}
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
          <pre data-testid="weft-md-source" className="weft-embed-source">{content}</pre>
        )}
      </div>
    </div>
  )
}
