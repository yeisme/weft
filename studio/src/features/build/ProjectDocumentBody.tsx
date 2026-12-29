import { useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import type { TranslationLocale } from '../../api/endpoints/translate'
import type { ProjectAssetLinkDTO } from '../../api/types.gen'
import { useIsMobile } from '../../app/useIsMobile'
import { DocumentPropertiesPanel } from '../../components/markdown/DocumentPropertiesPanel'
import { LiveMarkdownEditor } from '../../components/markdown/LiveMarkdownEditor'
import { hasPageHeading } from '../../components/markdown/pageHeading'
import { MarkdownMentionPopover } from '../../components/markdown/MarkdownMentionPopover'
import { MarkdownOutlineRail } from '../../components/markdown/MarkdownOutlineRail'
import { MarkdownSourceEditor } from '../../components/markdown/MarkdownSourceEditor'
import { WeftMarkdown } from '../../components/markdown/WeftMarkdown'
import { MobileBottomSheet } from '../../components/ui/MobileBottomSheet'
import { useI18n } from '../../i18n'
import { useDocsT } from '../../i18n/m18DocsCopy'
import { useUIStore, type UIState } from '../../state/ui'
import { BuildDocumentInspector } from './BuildDocumentInspector'
import { buildDocTypographyCss, useDocTypography } from './docTypography'
import './documentViews.css'
import { DocScrollRegion } from './DocScrollRegion'
import { DocumentStatusBar } from './DocumentStatusBar'
import { MarkdownFormatBar } from './MarkdownFormatBar'
import { ProjectBilingualPane } from './ProjectBilingualPane'
import type { ProjectDraft } from './useProjectDraft'
import type { ProjectDocUndo } from './useProjectDocUndo'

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
      {/* Same meta-strip contract as the Preview renderer (`weft-md-meta-strip`), so document state is
          discoverable in Live mode too: count · reading time · checklist progress · outline toggle. */}
      <div data-testid="weft-md-meta-strip" className="contents">
        <DocumentStatusBar
          doc={draft.doc}
          projectId={draft.projectId}
          linkedAssets={linkedAssets}
          outlineOpen={outlineOpen}
          onToggleOutline={onToggleOutline}
          backlinksOpen={isMobile ? sheetOpen : documentPanelOpen}
          onToggleBacklinks={toggleBacklinks}
        />
      </div>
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
  const staticHeader = header ? <div className="weft-doc-still" data-two={draft.bilingualView === 'original' ? undefined : ''}>{header}</div> : null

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
                {/* The scroll region owns scrolling and hosts the cover, integrated metadata row and
                    editor at natural height (`.weft-doc-flow`). The Properties panel owns the leading
                    YAML block, so the editor hides its raw frontmatter card. The outline rail follows
                    in DOM (tab) order but sits on the left. */}
                <DocScrollRegion scrollRef={docScrollRef} titleAnchorRef={titleAnchorRef} header={header}>
                  <LiveStatusBar
                    draft={draft}
                    linkedAssets={assets.length}
                    outlineOpen={outlineOpen}
                    onToggleOutline={() => setOutlineOpen((v) => !v)}
                  />
                  <DocumentPropertiesPanel doc={draft.doc} readOnly={readOnly} onCommit={undo.commitDoc} />
                  <LiveMarkdownEditor
                    value={draft.doc}
                    onChange={draft.setDoc}
                    onTaskToggled={(nextDoc) => void draft.persistDocNow(nextDoc)}
                    undoKey={undoKey}
                    readOnly={readOnly}
                    hideFrontmatterBlock
                    pageTitle={header ? draft.title : undefined}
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
                  className="hidden md:flex"
                />
              </div>
            ) : draft.editorMode === 'preview' ? (
              <DocScrollRegion scrollRef={docScrollRef} titleAnchorRef={titleAnchorRef} header={header}>
                <div className="weft-doc-column pt-4 pb-40">
                  <PreviewMarkdown draft={draft} readOnly={readOnly} toggleTask={toggleTask} onAssetClick={onAssetClick} foldTitle={Boolean(header) && hasPageHeading(draft.doc, draft.title)} />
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
  foldTitle,
  readOnly,
  toggleTask,
  onAssetClick,
}: {
  draft: ProjectDraft
  foldTitle?: boolean
  readOnly: boolean
  toggleTask: ProjectDocUndo['toggleTask']
  onAssetClick: (id: string) => void
}) {
  const { t } = useI18n()
  return (
    <WeftMarkdown
      content={draft.doc}
      foldTitle={foldTitle}
      showToolbar={false}
      emptyText={t('build.blueprintPlaceholder')}
      assetTitleMap={draft.assetTitleMap}
      assetMetaMap={draft.assetMetaMap}
      onAssetClick={onAssetClick}
      onToggleTask={
        readOnly
          ? undefined
          : (lineIndex, checked) => {
              const nextDoc = toggleTask(lineIndex, checked)
              void draft.persistDocNow(nextDoc)
            }
      }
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
    <div className="@container flex min-h-0 min-w-0 flex-1 flex-col">
      <div
        className={`min-h-0 flex-1 overflow-hidden divide-[var(--line)] ${
          editorMode === 'split' ? 'grid grid-cols-1 divide-y @min-[760px]:grid-cols-2 @min-[760px]:divide-x @min-[760px]:divide-y-0' : 'flex'
        }`}
      >
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[var(--bg-canvas)]">
          <MarkdownSourceEditor
            textareaRef={textareaRef}
            value={doc}
            disabled={readOnly}
            onChange={editSource}
            placeholder={t('build.blueprintPlaceholder')}
          />
          <MarkdownMentionPopover textareaRef={textareaRef} value={doc} onChange={editSource} projectAssets={draft.projectAssets} disabled={readOnly} />
        </div>
        {editorMode === 'split' && (
          <div
            data-testid="build-split-preview-pane"
            className="min-h-0 flex-1 overflow-y-auto scroll-pb-40 px-6 pt-4 pb-40"
          >
            <PreviewMarkdown draft={draft} readOnly={readOnly} toggleTask={toggleTask} onAssetClick={onAssetClick} />
          </div>
        )}
      </div>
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
      onOriginalTitleChange={draft.setTitle}
      onOriginalSummaryChange={draft.setSummary}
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
