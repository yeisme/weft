import { useMemo, useRef, useState, type RefObject } from 'react'
import type { TranslationLocale } from '../../api/endpoints/translate'
import type { ProjectAssetLinkDTO } from '../../api/types.gen'
import { LiveMarkdownEditor } from '../../components/markdown/LiveMarkdownEditor'
import { MarkdownBacklinksBar } from '../../components/markdown/MarkdownBacklinksBar'
import { MarkdownMentionPopover } from '../../components/markdown/MarkdownMentionPopover'
import { MarkdownOutlineRail } from '../../components/markdown/MarkdownOutlineRail'
import { WeftMarkdown } from '../../components/markdown/WeftMarkdown'
import { useI18n } from '../../i18n'
import { buildDocTypographyCss, useDocTypography } from './docTypography'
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
}

/**
 * The document canvas below the header: format bar, Live / Split / Source / Preview panes, the
 * bilingual pane, outline rail, status bar and backlinks. Mounts the scoped `.weft-doc` stylesheet
 * for the typography preference (#26) and carries `.weft-paper` on the canvas (#9).
 */
export function ProjectDocumentBody({ draft, undo, readOnly, paragraphFocus, textareaRef, onAssetClick }: ProjectDocumentBodyProps) {
  const { t } = useI18n()
  const [typo] = useDocTypography()
  const [outlineOpen, setOutlineOpen] = useState(false)
  const [backlinksOpen, setBacklinksOpen] = useState(false)
  const [backlinksSignal, setBacklinksSignal] = useState(0)
  const liveScrollRef = useRef<HTMLDivElement>(null)
  const { editSource, toggleTask, undoKey } = undo
  const css = useMemo(() => buildDocTypographyCss(typo), [typo])

  const assets: ProjectAssetLinkDTO[] = draft.projectAssets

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
                {/* Editor is the scroll region (`min-h-0 flex-1 overflow-y-auto`); the status bar is a
                    `shrink-0` hairline footer under it on phones and `md:absolute` on desktop. */}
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
                  scrollRef={liveScrollRef}
                  className="weft-paper"
                />
                <MarkdownOutlineRail
                  scrollRef={liveScrollRef as RefObject<HTMLElement | null>}
                  open={outlineOpen}
                  onOpenChange={setOutlineOpen}
                  className="hidden lg:flex"
                />
                <DocumentStatusBar
                  doc={draft.doc}
                  projectId={draft.projectId}
                  linkedAssets={assets.length}
                  saveState={draft.saveState}
                  outlineOpen={outlineOpen}
                  onToggleOutline={() => setOutlineOpen((v) => !v)}
                  backlinksOpen={backlinksOpen}
                  onToggleBacklinks={() => setBacklinksSignal((n) => n + 1)}
                />
              </div>
            ) : (
              <SplitPanes draft={draft} readOnly={readOnly} textareaRef={textareaRef} editSource={editSource} toggleTask={toggleTask} onAssetClick={onAssetClick} />
            )}

            <MarkdownBacklinksBar
              projectId={draft.projectId}
              toggleSignal={backlinksSignal}
              onOpenChange={setBacklinksOpen}
            />
          </div>
        ) : (
          <BilingualPane draft={draft} readOnly={readOnly} onAssetClick={onAssetClick} />
        )}
      </div>
    </>
  )
}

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
      {(editorMode === 'edit' || editorMode === 'split') && (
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
      )}
      {(editorMode === 'preview' || editorMode === 'split') && (
        <div className="weft-paper min-h-0 flex-1 overflow-y-auto bg-[var(--bg-surface)] px-5 pt-4 pb-24">
          <WeftMarkdown
            content={doc}
            showToolbar={false}
            emptyText={t('build.blueprintPlaceholder')}
            assetTitleMap={draft.assetTitleMap}
            assetMetaMap={draft.assetMetaMap}
            onAssetClick={onAssetClick}
            onToggleTask={readOnly ? undefined : toggleTask}
          />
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
