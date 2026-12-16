import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { UNSAFE_NavigationContext } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { updateProject } from '../../api/endpoints/projects'
import { prototypeQueryKeys, synthesizePrototypeFromProject } from '../../api/endpoints/prototypes'
import type { CreatorProjectDTO } from '../../api/types.gen'
import { appendSourceBlock } from '../../components/markdown/liveMarkdownBlocks'
import { prefersReducedMotion } from '../../components/markdown/MarkdownOutlineRail'
import {
  parseMarkdownBlocks,
  readDocFrontmatter,
  writeDocFrontmatterValue,
  type FrontmatterEntry,
} from '../../components/markdown/markdownBlocks'
import { formatReadableWeftRef } from '../../components/markdown/markdownTokens'
import { useAgentT } from '../../i18n/m18AgentCopy'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { applyMarkdownSnippet } from './buildMarkdownUtils'
import { BuildExportModal } from './BuildExportModal'
import { BuildFindReplaceBar } from './BuildFindReplaceBar'
import { BuildHeader } from './BuildHeader'
import { BuildShareModal } from '../share/BuildShareModal'
import { registerBuildDocInserter, type BuildDocInsertResult } from './buildDocInsert'
import { useDocsT } from '../../i18n/m18DocsCopy'
import { ProjectCoverBanner } from './ProjectCoverBanner'
import { ProjectDocumentBody } from './ProjectDocumentBody'
import { ProjectRevisionsDrawer } from './ProjectRevisionsDrawer'
import { useProjectDocUndo } from './useProjectDocUndo'
import { useProjectDraft } from './useProjectDraft'
import { useZenMode } from './useZenMode'

/** The leading `---` YAML block, lazily matched so a long body is never scanned. */
const LEADING_FRONTMATTER_RE = /^---[ \t]*\r?\n(?:[\s\S]*?\r?\n)?---[ \t]*(?:\r?\n|$)/

/** Visible YAML rows of the document head (`icon` / `cover_y` are presentation keys the parser hides). */
function readFrontmatterEntries(doc: string): FrontmatterEntry[] {
  const head = LEADING_FRONTMATTER_RE.exec(doc)?.[0]
  const first = head ? parseMarkdownBlocks(head)[0] : undefined
  return first?.type === 'frontmatter' ? first.entries : []
}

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
 * `/build/:id` — single-row header (via `TopBarSlot`), the document canvas (the cover banner scrolls
 * inside it, M19) and the revisions drawer. State lives in `useProjectDraft` + `useProjectDocUndo`;
 * zen mode (#28) in `useZenMode` (⇧⌘F in, Esc out). While mounted it publishes the open document to
 * the UI store (`activeBuildDocument`) for the right drawer's Document tab, and clears it on unmount.
 */
export function ProjectEditor(props: ProjectEditorProps) {
  const { project, readOnly, onUpdated, onDelete } = props
  const dt = useDocsT()
  const { locale, t } = useI18n()
  const agentT = useAgentT()
  const qc = useQueryClient()
  const navCtx = useContext(UNSAFE_NavigationContext)
  const pushToast = useUIStore((s) => s.pushToast)
  const setActiveBuildDocument = useUIStore((s) => s.setActiveBuildDocument)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const docScrollRef = useRef<HTMLDivElement>(null)
  const titleAnchorRef = useRef<HTMLDivElement>(null)
  const draft = useProjectDraft(project, readOnly, onUpdated)
  const undo = useProjectDocUndo(project.id, draft.doc, draft.setDoc)
  const zen = useZenMode()
  const [summaryOpen, setSummaryOpen] = useState(Boolean(draft.summary.trim()))
  const [findOpen, setFindOpen] = useState(false)
  const [findReplaceMode, setFindReplaceMode] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const [synthesizingPrototype, setSynthesizingPrototype] = useState(false)
  const frontmatterEntries = useMemo(() => readFrontmatterEntries(draft.doc), [draft.doc])
  const docIcon = useMemo(() => readDocFrontmatter(draft.doc).icon, [draft.doc])
  const linkedAssetsCount = draft.projectAssets.length

  // Publish value-compared, so typing only touches subscribers when title / properties really change.
  useEffect(() => {
    setActiveBuildDocument({ projectId: project.id, title: draft.title, frontmatterEntries, linkedAssetsCount })
  }, [draft.title, frontmatterEntries, linkedAssetsCount, project.id, setActiveBuildDocument])
  useEffect(() => () => setActiveBuildDocument(null), [setActiveBuildDocument])

  // The Agent thread's "Insert to doc": append the reply as a new block — one undo step, so ⌘Z takes it back.
  const insertSeq = useRef(0)
  const { commitDoc } = undo
  const insertAgentReply = useCallback(
    (markdown: string): BuildDocInsertResult => {
      if (readOnly) return 'readonly'
      commitDoc((prev) => appendSourceBlock(prev, markdown), agentT('insertUndoLabel'), `agent-insert-${(insertSeq.current += 1)}`)
      // Land on what was just added (the document grows at its end).
      requestAnimationFrame(() => {
        const el = docScrollRef.current
        if (el && typeof el.scrollTo === 'function') el.scrollTo({ top: el.scrollHeight, behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
      })
      return 'inserted'
    },
    [agentT, commitDoc, readOnly],
  )
  useEffect(() => registerBuildDocInserter(project.id, insertAgentReply), [project.id, insertAgentReply])

  const scrollDocToTop = useCallback(() => {
    const el = docScrollRef.current
    if (!el) return
    if (typeof el.scrollTo === 'function') el.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
    else el.scrollTop = 0
  }, [])

  const scrollDocToBottom = useCallback(() => {
    const el = docScrollRef.current
    if (!el) return
    if (typeof el.scrollTo === 'function') el.scrollTo({ top: el.scrollHeight, behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
    else el.scrollTop = el.scrollHeight
  }, [])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return
      const key = e.key.toLowerCase()
      if (key === 'f') {
        e.preventDefault()
        setFindReplaceMode(false)
        setFindOpen(true)
      } else if (key === 'h') {
        e.preventDefault()
        setFindReplaceMode(true)
        setFindOpen(true)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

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
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    }
  }

  const handleSynthesizePrototype = async () => {
    if (readOnly || synthesizingPrototype) return
    setSynthesizingPrototype(true)
    try {
      if (draft.dirty) await draft.performSave(true)
      const proto = await synthesizePrototypeFromProject(project.id, { locale })
      void qc.invalidateQueries({ queryKey: prototypeQueryKeys.prototypes() })
      pushToast({
        tone: 'success',
        title:
          locale === 'zh-CN'
            ? `已生成交互原型「${proto.title}」（${proto.screens?.length ?? 1} 屏）`
            : `Synthesized prototype "${proto.title}" (${proto.screens?.length ?? 1} screens)`,
      })
      if (navCtx?.navigator) {
        navCtx.navigator.push(`/prototypes/${encodeURIComponent(proto.id)}`)
      }
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    } finally {
      setSynthesizingPrototype(false)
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
        translationsUnavailable={draft.translationsUnavailable}
        retryTranslations={draft.retryTranslations}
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
        docTitle={draft.title}
        docIcon={docIcon}
        onScrollToTop={scrollDocToTop}
        onScrollToBottom={scrollDocToBottom}
        onOpenFindReplace={() => {
          setFindReplaceMode(true)
          setFindOpen(true)
        }}
        onOpenExportModal={() => setExportOpen(true)}
        onOpenShareModal={() => setShareOpen(true)}
        onSynthesizePrototype={() => void handleSynthesizePrototype()}
        synthesizingPrototype={synthesizingPrototype}
      />

      <BuildFindReplaceBar
        open={findOpen}
        initialReplaceOpen={findReplaceMode}
        doc={draft.doc}
        readOnly={readOnly}
        textareaRef={textareaRef}
        onCommitDoc={undo.commitDoc}
        onClose={() => setFindOpen(false)}
      />

      {draft.externalUpdate && (
        <div
          data-testid="build-external-update-banner"
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--signal-border)] bg-[var(--signal-bg)] px-4 py-1.5 text-xs text-[var(--ink)]"
        >
          <span>
            {draft.locale === 'zh-CN'
              ? 'Agent 或外部工具已更新此文档（已暂停自动保存以避免覆盖）'
              : 'An Agent or external tool updated this document (autosave paused to protect your draft)'}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="build-accept-external-btn"
              onClick={draft.acceptExternalUpdate}
              className="rounded-md bg-[var(--signal)] px-2.5 py-0.5 text-[11px] font-medium text-white hover:opacity-90 cursor-pointer"
            >
              {draft.locale === 'zh-CN' ? '加载最新版本' : 'Load latest'}
            </button>
            <button
              type="button"
              data-testid="build-keep-local-btn"
              onClick={draft.dismissExternalUpdate}
              className="rounded-md border border-[var(--line-strong)] bg-[var(--bg-surface)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--ink-2)] hover:text-[var(--ink)] cursor-pointer"
            >
              {draft.locale === 'zh-CN' ? '保留我的草稿' : 'Keep my draft'}
            </button>
          </div>
        </div>
      )}

      <ProjectDocumentBody
        draft={draft}
        undo={undo}
        readOnly={readOnly}
        paragraphFocus={zen.zenMode && zen.paragraphFocus}
        textareaRef={textareaRef}
        onAssetClick={draft.openAsset}
        scrollRef={docScrollRef}
        titleAnchorRef={titleAnchorRef}
        header={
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
            titleAnchorRef={titleAnchorRef}
          />
        }
      />

      <ProjectRevisionsDrawer
        open={draft.historyOpen}
        onClose={() => draft.setHistoryOpen(false)}
        projectId={project.id}
        readOnly={readOnly}
        current={{ title: draft.title, summary: draft.summary, doc: draft.doc }}
        onApply={draft.applySnapshot}
        onSaveCurrentDraft={async () => {
          await draft.performSave(true)
        }}
      />

      <BuildExportModal
        open={exportOpen}
        title={draft.title}
        slug={project.slug}
        markdown={draft.doc}
        onOpenShare={() => setShareOpen(true)}
        onClose={() => setExportOpen(false)}
      />

      <BuildShareModal
        open={shareOpen}
        projectId={project.id}
        projectTitle={draft.title}
        readOnly={readOnly}
        onClose={() => setShareOpen(false)}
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
