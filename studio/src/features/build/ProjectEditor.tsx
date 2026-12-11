import { useCallback, useRef, useState } from 'react'
import { updateProject } from '../../api/endpoints/projects'
import type { CreatorProjectDTO } from '../../api/types.gen'
import { formatReadableWeftRef } from '../../components/markdown/markdownTokens'
import { useUIStore } from '../../state/ui'
import { applyMarkdownSnippet } from './buildMarkdownUtils'
import { BuildHeader } from './BuildHeader'
import { useDocsT } from '../../i18n/m18DocsCopy'
import { ProjectCoverBanner } from './ProjectCoverBanner'
import { ProjectDocumentBody } from './ProjectDocumentBody'
import { ProjectRevisionsDrawer } from './ProjectRevisionsDrawer'
import { useProjectDocUndo } from './useProjectDocUndo'
import { useProjectDraft } from './useProjectDraft'
import { useZenMode } from './useZenMode'
import { writeDocFrontmatterValue } from '../../components/markdown/markdownBlocks'

export interface ProjectEditorProps {
  project: CreatorProjectDTO
  projects: CreatorProjectDTO[]
  readOnly: boolean
  switcherOpen: boolean
  onSwitcherOpenChange: (next: boolean) => void
  creating: boolean
  onCreatingChange: (next: boolean) => void
  onSelectProject: (projectId: string) => void
  onCreateProject: (title: string, summary: string) => Promise<void>
  onOpenQuickCreate: () => void
  onUpdated: () => void
  onDelete: () => void
}

/**
 * `/build/:id` — single-row header (via `TopBarSlot`), cover banner, document canvas and the
 * revisions drawer. State lives in `useProjectDraft` + `useProjectDocUndo`; zen mode (#28) in
 * `useZenMode` (⇧⌘F in, Esc out).
 */
export function ProjectEditor(props: ProjectEditorProps) {
  const { project, readOnly, onUpdated, onDelete } = props
  const dt = useDocsT()
  const pushToast = useUIStore((s) => s.pushToast)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const draft = useProjectDraft(project, readOnly, onUpdated)
  const undo = useProjectDocUndo(project.id, draft.doc, draft.setDoc)
  const zen = useZenMode()
  const [summaryOpen, setSummaryOpen] = useState(Boolean(draft.summary.trim()))

  /** #25 `icon` / `cover_y` live in frontmatter; every other key is preserved verbatim. */
  const setDocFrontmatter = (key: 'icon' | 'cover_y', value: string | number | undefined) => {
    if (readOnly) return
    const next = writeDocFrontmatterValue(draft.doc, key, value)
    if (next !== draft.doc) undo.commitDoc(next, key === 'icon' ? dt('pageIconLabel') : dt('coverReposition'), `fm-${key}`)
  }

  const insertRefAtCursor = useCallback(
    (assetId: string, explicitTitle?: string) => {
      const doc = draft.doc
      const token = formatReadableWeftRef('asset', assetId, explicitTitle || draft.assetTitleMap[assetId])
      const el = textareaRef.current
      if (el && (draft.editorMode === 'edit' || draft.editorMode === 'split')) {
        const start = el.selectionStart ?? doc.length
        const end = el.selectionEnd ?? start
        const snippet = `${start > 0 && doc[start - 1] !== '\n' ? '\n' : ''}${token}\n`
        const res = applyMarkdownSnippet(doc, start, end, snippet, snippet.length, snippet.length)
        undo.editSource(res.nextValue)
        requestAnimationFrame(() => {
          textareaRef.current?.focus()
          textareaRef.current?.setSelectionRange(res.nextStart, res.nextEnd)
        })
        return
      }
      undo.appendBlock(`${token}\n`)
    },
    [draft.doc, draft.editorMode, draft.assetTitleMap, textareaRef, undo],
  )

  /** `cover_asset_id` is a project field (`PATCH /api/v1/projects/{id}`), not frontmatter. */
  const handleCoverChange = async (assetId: string | undefined) => {
    if (readOnly) return
    try {
      await updateProject(project.id, { cover_asset_id: assetId })
      onUpdated()
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    }
  }

  return (
    <div data-zen={zen.zenMode ? 'true' : undefined} className="flex h-full min-h-0 flex-col">
      <BuildHeader
        {...props}
        saveState={draft.saveState}
        dirty={draft.dirty}
        saving={draft.saving}
        syncingTasks={draft.syncingTasks}
        runningSkill={draft.runningSkill}
        onToggleSummary={() => setSummaryOpen((v) => !v)}
        onChangeStage={draft.handleChangeStage}
        onSave={() => void draft.performSave(false)}
        onSyncTasks={() => void draft.handleSyncTasks()}
        onExportMarkdown={draft.handleExportMarkdown}
        onRunBlueprintSkill={() => void draft.handleRunBlueprintSkill(undo.commitDoc)}
        onPromoteMonetize={() => void draft.handlePromote('monetized')}
        onDelete={onDelete}
        bilingualView={draft.bilingualView}
        onChangeBilingualView={(next) => {
          draft.setBilingualView(next)
          if (next === 'zh-CN' || next === 'en') draft.setBilingualTarget(next)
        }}
        translations={draft.translations}
        bilingualTarget={draft.bilingualTarget}
        editorMode={draft.editorMode}
        onChangeEditorMode={draft.setEditorMode}
        formatBarOpen={draft.formatBarOpen}
        onToggleFormatBar={() => draft.setFormatBarOpen((v) => !v)}
        onInsertAssetRef={insertRefAtCursor}
        onOpenHistory={() => draft.setHistoryOpen(true)}
        onUpdated={onUpdated}
        paragraphFocus={zen.paragraphFocus}
        onParagraphFocusChange={zen.setParagraphFocus}
      />

      <ProjectCoverBanner
        project={project}
        title={draft.title}
        summary={draft.summary}
        readOnly={readOnly}
        summaryOpen={summaryOpen}
        onSummaryOpenChange={setSummaryOpen}
        onTitleChange={draft.setTitle}
        onSummaryChange={draft.setSummary}
        onDocFrontmatter={setDocFrontmatter}
        onCoverAssetChange={(id) => void handleCoverChange(id)}
      />

      <ProjectDocumentBody
        draft={draft}
        undo={undo}
        readOnly={readOnly}
        paragraphFocus={zen.zenMode && zen.paragraphFocus}
        textareaRef={textareaRef}
        onAssetClick={draft.openAsset}
      />

      <ProjectRevisionsDrawer
        open={draft.historyOpen}
        onClose={() => draft.setHistoryOpen(false)}
        projectId={project.id}
        readOnly={readOnly}
        current={{ title: draft.title, summary: draft.summary, doc: draft.doc }}
        onApply={draft.applySnapshot}
      />

      {/* #28 aria-live announcement + the 24px translucent exit affordance (top-right) */}
      <span role="status" aria-live="polite" data-testid="zen-announcement" className="sr-only">
        {zen.announcement ?? ''}
      </span>
      {zen.zenMode && (
        <button
          type="button"
          data-testid="zen-exit-btn"
          aria-label={dt('zenExitButton')}
          title={dt('zenExitButton')}
          onClick={zen.exit}
          className="fixed top-3 right-3 z-[80] flex h-6 items-center gap-1 rounded-full bg-[var(--ink)]/25 px-2 text-[11px] font-medium text-[var(--bg-surface)] backdrop-blur-sm transition-colors hover:bg-[var(--ink)]/40 cursor-pointer"
        >
          <span aria-hidden="true">×</span>
          <span>{dt('zenExitButton')}</span>
        </button>
      )}
    </div>
  )
}
