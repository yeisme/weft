import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import type { TranslationLocale } from '../../api/endpoints/translate'
import type { ProjectAssetLinkDTO } from '../../api/types.gen'
import { useIsMobile } from '../../app/useIsMobile'
import { LiveMarkdownEditor } from '../../components/markdown/LiveMarkdownEditor'
import { MarkdownMentionPopover } from '../../components/markdown/MarkdownMentionPopover'
import { MarkdownOutlineRail } from '../../components/markdown/MarkdownOutlineRail'
import { WeftMarkdown } from '../../components/markdown/WeftMarkdown'
import { MobileBottomSheet } from '../../components/ui/MobileBottomSheet'
import { useI18n } from '../../i18n'
import { useDocsT } from '../../i18n/m18DocsCopy'
import { useUIStore, type UIState } from '../../state/ui'
import { BuildDocumentInspector } from './BuildDocumentInspector'
import { buildDocTypographyCss, useDocTypography } from './docTypography'
import { DocumentStatusBar } from './DocumentStatusBar'
import { MarkdownFormatBar } from './MarkdownFormatBar'
import { ProjectBilingualPane } from './ProjectBilingualPane'
import type { ProjectDraft } from './useProjectDraft'
import type { ProjectDocUndo } from './useProjectDocUndo'

/** `--cover-progress` runs 0 → 1 over the first 140px of scroll. */
const COVER_COLLAPSE_PX = 140
/** Once the title has left the viewport it must come back this far before the header releases it. */
const TITLE_RELEASE_PX = 24

export interface ProjectDocumentBodyProps {
  draft: ProjectDraft
  undo: ProjectDocUndo
  readOnly: boolean
  paragraphFocus: boolean
  /** Source / split textarea ref, owned by the editor and shared with the format bar + mention popover. */
  textareaRef: RefObject<HTMLTextAreaElement | null>
  onAssetClick: (assetId: string) => void
  /** Cover banner + title block. Scrolls away with Live / Preview; stays above the source panes otherwise. */
  header?: ReactNode
  /** The unified scroll region. Owned by the editor so the header can scroll it back to the top. */
  scrollRef?: RefObject<HTMLDivElement | null>
  /** The page icon + title row; measured to know when the in-page title has left the viewport. */
  titleAnchorRef?: RefObject<HTMLDivElement | null>
}

/** The Document tab is on screen: the drawer is pinned open, or peeking, on the `details` tab. */
const selectDocumentPanelOpen = (s: UIState) =>
  s.inspectorTab === 'details' && ((s.rightDrawerMode === 'pinned' && s.inspectorOpen) || s.rightDrawerPeeking)

/**
 * The single vertical scroll region of a Build document (Live / Preview): cover banner, title block
 * and body share it, so the cover leaves with the content and reading height is maximised. While it
 * scrolls (rAF-throttled, no React render) it writes `--cover-progress` (0..1) onto the cover's own
 * wrapper — so only the cover subtree restyles, never the document body — and flips
 * `buildScrolledPastTitle` in the UI store when the title row has left the viewport; the header then
 * shows the sticky document icon + title. An element with no measurable height (jsdom,
 * `display: none`) never flips it.
 */
function DocScrollRegion({
  scrollRef,
  titleAnchorRef,
  header,
  surface = 'canvas',
  children,
}: {
  scrollRef: RefObject<HTMLDivElement | null>
  titleAnchorRef?: RefObject<HTMLDivElement | null>
  header?: ReactNode
  surface?: 'canvas' | 'surface'
  children: ReactNode
}) {
  const setScrolledPastTitle = useUIStore((s) => s.setBuildScrolledPastTitle)
  const headerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const root = scrollRef.current
    if (!root) return
    const cover = headerRef.current
    let raf = 0
    let past = false
    let lastProgress = ''
    const sync = () => {
      raf = 0
      const progress = Math.min(1, Math.max(0, root.scrollTop / COVER_COLLAPSE_PX)).toFixed(3)
      // Measure first, write after: reading layout after a style write would force a recalc every frame.
      const anchor = titleAnchorRef?.current?.getBoundingClientRect()
      const measurable = Boolean(anchor && anchor.height > 0)
      const gap = measurable ? anchor!.bottom - root.getBoundingClientRect().top : 0
      if (cover && progress !== lastProgress) {
        lastProgress = progress
        cover.style.setProperty('--cover-progress', progress)
      }
      if (!measurable) return
      const next = past ? gap < TITLE_RELEASE_PX : gap <= 0
      if (next !== past) {
        past = next
        setScrolledPastTitle(next)
      }
    }
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(sync)
    }
    sync()
    root.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      root.removeEventListener('scroll', onScroll)
      if (raf) cancelAnimationFrame(raf)
      cover?.style.removeProperty('--cover-progress')
      setScrolledPastTitle(false)
    }
  }, [scrollRef, titleAnchorRef, setScrolledPastTitle])

  return (
    <div
      ref={scrollRef}
      data-testid="build-doc-scroll"
      className={`weft-paper flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto ${
        surface === 'surface' ? 'bg-[var(--bg-surface)]' : 'bg-[var(--bg-canvas)]'
      }`}
    >
      {header && (
        <div ref={headerRef} data-testid="build-doc-header" className="shrink-0">
          {header}
        </div>
      )}
      {children}
    </div>
  )
}

/**
 * Status bar for the Live pane. "Backlinks" opens the right drawer's Document tab (pinned: switch
 * tab; collapsed: peek). Phones have no right drawer, so the same panel opens as a bottom sheet.
 */
function LiveStatusBar({
  draft,
  linkedAssets,
  outlineOpen,
  onToggleOutline,
}: {
  draft: ProjectDraft
  linkedAssets: number
  outlineOpen: boolean
  onToggleOutline: () => void
}) {
  const { t } = useI18n()
  const dt = useDocsT()
  const isMobile = useIsMobile()
  const [sheetOpen, setSheetOpen] = useState(false)
  const documentPanelOpen = useUIStore(selectDocumentPanelOpen)

  const toggleBacklinks = () => {
    if (isMobile) {
      setSheetOpen((v) => !v)
      return
    }
    const ui = useUIStore.getState()
    if (!documentPanelOpen) ui.setInspectorTab('details')
    else if (ui.rightDrawerMode === 'pinned') ui.setRightDrawerMode('collapsed')
    else ui.setRightDrawerPeeking(false)
  }

  return (
    <>
      <DocumentStatusBar
        doc={draft.doc}
        projectId={draft.projectId}
        linkedAssets={linkedAssets}
        saveState={draft.saveState}
        outlineOpen={outlineOpen}
        onToggleOutline={onToggleOutline}
        backlinksOpen={isMobile ? sheetOpen : documentPanelOpen}
        onToggleBacklinks={toggleBacklinks}
      />
      {isMobile && (
        <MobileBottomSheet
          open={sheetOpen}
          onClose={() => setSheetOpen(false)}
          title={t('backlinks.title')}
          closeLabel={dt('headerClosePanel')}
          testId="build-backlinks-sheet"
        >
          <BuildDocumentInspector />
        </MobileBottomSheet>
      )}
    </>
  )
}

/**
 * The document canvas below the header: format bar, Live / Split / Source / Preview panes, the
 * bilingual pane, outline rail and status bar. Mounts the scoped `.weft-doc` stylesheet for the
 * typography preference (#26) and carries `.weft-paper` on the scroll region (#9). Backlinks no
 * longer take a strip of reading height here: they live in the right drawer's Document tab.
 */
export function ProjectDocumentBody({
  draft,
  undo,
  readOnly,
  paragraphFocus,
  textareaRef,
  onAssetClick,
  header,
  scrollRef,
  titleAnchorRef,
}: ProjectDocumentBodyProps) {
  const { t } = useI18n()
  const [typo] = useDocTypography()
  const [outlineOpen, setOutlineOpen] = useState(false)
  const ownScrollRef = useRef<HTMLDivElement>(null)
  const docScrollRef = scrollRef ?? ownScrollRef
  const { editSource, toggleTask, undoKey } = undo
  const css = useMemo(() => buildDocTypographyCss(typo), [typo])

  const assets: ProjectAssetLinkDTO[] = draft.projectAssets
  const staticHeader = header ? <div className="shrink-0">{header}</div> : null

  return (
    <>
      <style aria-hidden="true" data-testid="weft-doc-typography-style">{css}</style>
      <div className="weft-doc flex min-h-0 flex-1 flex-col overflow-hidden">
        {draft.bilingualView === 'original' ? (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            {!readOnly && draft.formatBarOpen && draft.editorMode !== 'preview' && (
              <MarkdownFormatBar textareaRef={textareaRef} value={draft.doc} onChange={editSource} projectAssets={assets} />
            )}

            {draft.editorMode === 'live' ? (
              <div data-testid="build-live-pane" className="relative flex min-h-0 flex-1 flex-col md:flex-row">
                {/* The scroll region owns scrolling and hosts the cover; the editor flows at natural height inside
                    it (`.weft-doc-flow`). The outline rail follows it in DOM (tab) order but sits on the left. */}
                <DocScrollRegion scrollRef={docScrollRef} titleAnchorRef={titleAnchorRef} header={header}>
                  <LiveMarkdownEditor
                    value={draft.doc}
                    onChange={draft.setDoc}
                    undoKey={undoKey}
                    readOnly={readOnly}
                    placeholder={t('build.blueprintPlaceholder')}
                    projectAssets={assets}
                    assetTitleMap={draft.assetTitleMap}
                    assetMetaMap={draft.assetMetaMap}
                    onAssetClick={onAssetClick}
                    paragraphFocus={paragraphFocus}
                    className="weft-doc-flow"
                  />
                </DocScrollRegion>
                <MarkdownOutlineRail
                  scrollRef={docScrollRef as RefObject<HTMLElement | null>}
                  open={outlineOpen}
                  onOpenChange={setOutlineOpen}
                  side="left"
                  className="hidden lg:flex"
                />
                <LiveStatusBar
                  draft={draft}
                  linkedAssets={assets.length}
                  outlineOpen={outlineOpen}
                  onToggleOutline={() => setOutlineOpen((v) => !v)}
                />
              </div>
            ) : draft.editorMode === 'preview' ? (
              <DocScrollRegion scrollRef={docScrollRef} titleAnchorRef={titleAnchorRef} header={header} surface="surface">
                <div className="px-5 pt-4 pb-24">
                  <PreviewMarkdown draft={draft} readOnly={readOnly} toggleTask={toggleTask} onAssetClick={onAssetClick} />
                </div>
              </DocScrollRegion>
            ) : (
              <>
                {staticHeader}
                <SplitPanes draft={draft} readOnly={readOnly} textareaRef={textareaRef} editSource={editSource} toggleTask={toggleTask} onAssetClick={onAssetClick} />
              </>
            )}
          </div>
        ) : (
          <>
            {staticHeader}
            <BilingualPane draft={draft} readOnly={readOnly} onAssetClick={onAssetClick} />
          </>
        )}
      </div>
    </>
  )
}

function PreviewMarkdown({
  draft,
  readOnly,
  toggleTask,
  onAssetClick,
}: {
  draft: ProjectDraft
  readOnly: boolean
  toggleTask: ProjectDocUndo['toggleTask']
  onAssetClick: (id: string) => void
}) {
  const { t } = useI18n()
  return (
    <WeftMarkdown
      content={draft.doc}
      showToolbar={false}
      emptyText={t('build.blueprintPlaceholder')}
      assetTitleMap={draft.assetTitleMap}
      assetMetaMap={draft.assetMetaMap}
      onAssetClick={onAssetClick}
      onToggleTask={readOnly ? undefined : toggleTask}
    />
  )
}

/** Source and Split modes: the textarea keeps its own scroll, so the cover stays above (it cannot scroll with it). */
function SplitPanes({
  draft,
  readOnly,
  textareaRef,
  editSource,
  toggleTask,
  onAssetClick,
}: {
  draft: ProjectDraft
  readOnly: boolean
  textareaRef: RefObject<HTMLTextAreaElement | null>
  editSource: (v: string) => void
  toggleTask: ProjectDocUndo['toggleTask']
  onAssetClick: (id: string) => void
}) {
  const { t } = useI18n()
  const { editorMode, doc } = draft
  return (
    <div
      className={`min-h-0 flex-1 overflow-hidden divide-[var(--line)] ${
        editorMode === 'split' ? 'grid grid-cols-1 divide-y lg:grid-cols-2 lg:divide-x lg:divide-y-0' : 'flex'
      }`}
    >
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[var(--bg-canvas)] weft-paper">
        <textarea
          ref={textareaRef}
          data-testid="build-blueprint-textarea"
          value={doc}
          disabled={readOnly}
          onChange={(e) => editSource(e.target.value)}
          placeholder={t('build.blueprintPlaceholder')}
          className="h-full min-h-0 w-full flex-1 resize-none bg-transparent px-5 pt-4 pb-24 font-mono text-xs leading-relaxed text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:outline-none"
        />
        <MarkdownMentionPopover textareaRef={textareaRef} value={doc} onChange={editSource} projectAssets={draft.projectAssets} disabled={readOnly} />
      </div>
      {editorMode === 'split' && (
        <div className="weft-paper min-h-0 flex-1 overflow-y-auto bg-[var(--bg-surface)] px-5 pt-4 pb-24">
          <PreviewMarkdown draft={draft} readOnly={readOnly} toggleTask={toggleTask} onAssetClick={onAssetClick} />
        </div>
      )}
    </div>
  )
}

function BilingualPane({
  draft,
  readOnly,
  onAssetClick,
}: {
  draft: ProjectDraft
  readOnly: boolean
  onAssetClick: (id: string) => void
}) {
  const target: TranslationLocale =
    draft.bilingualView === 'zh-CN' || draft.bilingualView === 'en' ? draft.bilingualView : draft.bilingualTarget
  return (
    <ProjectBilingualPane
      projectId={draft.projectId}
      mode={draft.bilingualView === 'bilingual' ? 'bilingual' : 'single'}
      targetLocale={target}
      onChangeTargetLocale={draft.setBilingualTarget}
      originalTitle={draft.title}
      originalSummary={draft.summary}
      originalDoc={draft.doc}
      onOriginalDocChange={draft.setDoc}
      translation={draft.translations.find((tr) => tr.locale === target)}
      editorMode={draft.editorMode}
      readOnly={readOnly}
      projectAssets={draft.projectAssets}
      assetTitleMap={draft.assetTitleMap}
      assetMetaMap={draft.assetMetaMap}
      onAssetClick={onAssetClick}
    />
  )
}
