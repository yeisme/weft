import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { runSkill } from '../../api/endpoints/ai'
import { getProject, promoteProject, updateProject } from '../../api/endpoints/projects'
import { tasksQueryKeys } from '../../api/endpoints/tasks'
import { topicsQueryKeys } from '../../api/endpoints/topics'
import {
  listTranslations,
  translationQueryKeys,
  type TranslationLocale,
} from '../../api/endpoints/translate'
import { listAssets } from '../../api/endpoints/vault'
import type { CreatorProjectDTO, ProjectStage } from '../../api/types.gen'
import { buildLibraryUrl } from '../../app/router'
import { LiveMarkdownEditor } from '../../components/markdown/LiveMarkdownEditor'
import { formatReadableWeftRef } from '../../components/markdown/markdownTokens'
import { MarkdownBacklinksBar } from '../../components/markdown/MarkdownBacklinksBar'
import { MarkdownMentionPopover } from '../../components/markdown/MarkdownMentionPopover'
import {
  MENTION_CANDIDATES_QUERY_KEY,
  syncProjectTasks,
} from '../../components/markdown/mentionSources'
import { WeftMarkdown } from '../../components/markdown/WeftMarkdown'
import type { BilingualViewMode } from '../../components/translation/BilingualBar'
import { useI18n } from '../../i18n'
import { useCraftT } from '../../i18n/craftCopy'
import { useMdBuildT } from '../../i18n/mdBuildCopy'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import {
  applyMarkdownSnippet,
  buildProjectAssetMaps,
  downloadMarkdownFile,
} from './buildMarkdownUtils'
import { MarkdownFormatBar } from './MarkdownFormatBar'
import { ProjectBilingualPane } from './ProjectBilingualPane'
import { ProjectEditorHeader, type BuildEditorMode } from './ProjectEditorHeader'
import { ProjectRevisionsDrawer, useProjectDocUndo, type RevisionSnapshot } from './ProjectRevisionsDrawer'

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

export function ProjectEditor(props: ProjectEditorProps) {
  const { project, readOnly, onUpdated, onDelete } = props
  const { locale, t } = useI18n()
  const { ct } = useCraftT()
  const { mbt } = useMdBuildT()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const pushToast = useUIStore((s) => s.pushToast)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  const [title, setTitle] = useState(project.title)
  const [summary, setSummary] = useState(project.summary)
  const [doc, setDoc] = useState(project.markdown_doc)
  const [savedSnapshot, setSavedSnapshot] = useState({
    title: project.title,
    summary: project.summary,
    doc: project.markdown_doc,
  })
  const [editorMode, setEditorMode] = useState<BuildEditorMode>('live')
  const [formatBarOpen, setFormatBarOpen] = useState(false)
  const [bilingualView, setBilingualView] = useState<BilingualViewMode>('original')
  const [bilingualTarget, setBilingualTarget] = useState<TranslationLocale>(
    locale === 'zh-CN' ? 'en' : 'zh-CN',
  )
  const [saving, setSaving] = useState(false)
  const [syncingTasks, setSyncingTasks] = useState(false)
  const [runningSkill, setRunningSkill] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const { undoKey, commitDoc, editSource, appendBlock, toggleTask } =
    useProjectDocUndo(project.id, doc, setDoc)
  const openAsset = (assetId: string) => navigate(buildLibraryUrl({ asset: assetId }))

  const { data: translationData } = useQuery({
    queryKey: translationQueryKeys.entity('project', project.id),
    queryFn: ({ signal }) => listTranslations('project', project.id, signal),
    retry: false,
    staleTime: 20_000,
  })
  const translations = useMemo(() => translationData?.items ?? [], [translationData?.items])

  const vaultCatalogQuery = useQuery({
    queryKey: queryKeys.vaultAssets({ limit: 50 }),
    queryFn: ({ signal }) => listAssets({ limit: 50 }, signal),
    staleTime: 60_000,
    retry: false,
  })

  const dirty =
    title !== savedSnapshot.title ||
    summary !== savedSnapshot.summary ||
    doc !== savedSnapshot.doc

  const performSave = useCallback(
    async (silent = false) => {
      if (readOnly || saving || !dirty) return
      setSaving(true)
      const nextTitle = title.trim() || project.title
      try {
        await updateProject(project.id, { title: nextTitle, summary, markdown_doc: doc })
        setSavedSnapshot({ title: nextTitle, summary, doc })
        if (nextTitle !== title) setTitle(nextTitle)
        onUpdated()
        void qc.invalidateQueries({ queryKey: translationQueryKeys.entity('project', project.id) })
        if (!silent) pushToast({ tone: 'success', title: t('common.saved') })
      } catch (err) {
        pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
      } finally {
        setSaving(false)
      }
    },
    [dirty, doc, onUpdated, project.id, project.title, pushToast, qc, readOnly, saving, summary, t, title],
  )

  const applySnapshot = (snap: RevisionSnapshot) => {
    setTitle(snap.title)
    setSummary(snap.summary)
    setDoc(snap.doc)
    setSavedSnapshot(snap)
    onUpdated()
  }

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        void performSave(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [performSave])

  useEffect(() => {
    if (!dirty || readOnly || saving) return
    const timer = window.setTimeout(() => void performSave(true), 2500)
    return () => window.clearTimeout(timer)
  }, [dirty, performSave, readOnly, saving])

  const handlePromote = async (stage: 'building' | 'realized' | 'monetized') => {
    if (readOnly) return
    try {
      await promoteProject(project.id, { stage, cascade_assets: true })
      onUpdated()
      pushToast({ tone: 'success', title: t('build.promotedToast', { stage: t(`stage.${stage}` as const) }) })
      if (stage === 'monetized') navigate('/monetize')
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    }
  }

  const handleChangeStage = (stage: ProjectStage) => {
    if (readOnly || stage === project.stage) return
    if (stage === 'idea') void updateProject(project.id, { stage: 'idea' }).then(onUpdated)
    else void handlePromote(stage)
  }

  const handleSyncTasks = async () => {
    if (readOnly || syncingTasks) return
    setSyncingTasks(true)
    try {
      if (dirty) await performSave(true)
      const res = await syncProjectTasks(project.id, doc)
      if (res.markdown_updated) {
        const refreshed = await getProject(project.id).catch(() => null)
        if (refreshed) {
          setDoc(refreshed.markdown_doc)
          setSavedSnapshot((prev) => ({ ...prev, doc: refreshed.markdown_doc }))
        }
        onUpdated()
      }
      for (const queryKey of [tasksQueryKeys.all, topicsQueryKeys.all, ['tagEntities'], MENTION_CANDIDATES_QUERY_KEY]) {
        void qc.invalidateQueries({ queryKey })
      }
      const synced = res.synced > 0
      pushToast({
        tone: synced ? 'success' : 'info',
        title: synced ? mbt('build.syncTasksSuccess', { count: res.synced }) : mbt('build.syncTasksEmpty'),
      })
    } catch (err) {
      pushToast({
        tone: 'error',
        title: mbt('build.syncTasksError'),
        description: err instanceof Error ? err.message : String(err),
      })
    } finally {
      setSyncingTasks(false)
    }
  }

  const handleRunBlueprintSkill = async () => {
    if (readOnly || runningSkill) return
    setRunningSkill(true)
    try {
      const run = await runSkill('realize-blueprint', {
        project_id: project.id,
        asset_ids: (project.assets ?? []).map((a) => a.asset_id),
        prompt:
          locale === 'zh-CN'
            ? `请为「${title}」整理结构化的实现蓝图`
            : `Synthesize a structured realization blueprint for "${title}"`,
      })
      const markdown = run.response_markdown
      if (markdown) {
        const append = (prev: string) => (prev.trim() ? `${prev.trim()}\n\n---\n\n${markdown}` : markdown)
        commitDoc(append, t('build.runBlueprintSkill'), 'skill')
      }
      void qc.invalidateQueries({ queryKey: queryKeys.skillRunsAll })
      pushToast({ tone: 'success', title: t('build.runBlueprintSkill') })
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    } finally {
      setRunningSkill(false)
    }
  }

  const handleExportMarkdown = () => {
    const body = doc.trim() ? doc : `# ${title.trim() || project.title}\n\n${summary.trim()}`
    downloadMarkdownFile(project.slug || project.id, body)
    pushToast({ tone: 'success', title: ct('build.exportedMdToast') })
  }

  const { assetTitleMap, assetMetaMap } = useMemo(
    () => buildProjectAssetMaps(vaultCatalogQuery.data?.items ?? [], project.assets ?? []),
    [project.assets, vaultCatalogQuery.data?.items],
  )

  const insertRefAtCursor = (assetId: string, explicitTitle?: string) => {
    const token = formatReadableWeftRef('asset', assetId, explicitTitle || assetTitleMap[assetId])
    const el = textareaRef.current
    if (el && (editorMode === 'edit' || editorMode === 'split')) {
      const start = el.selectionStart ?? doc.length
      const end = el.selectionEnd ?? start
      const snippet = `${start > 0 && doc[start - 1] !== '\n' ? '\n' : ''}${token}\n`
      const res = applyMarkdownSnippet(doc, start, end, snippet, snippet.length, snippet.length)
      editSource(res.nextValue)
      requestAnimationFrame(() => {
        textareaRef.current?.focus()
        textareaRef.current?.setSelectionRange(res.nextStart, res.nextEnd)
      })
      return
    }
    appendBlock(`${token}\n`)
  }

  const activeTargetLocale: TranslationLocale =
    bilingualView === 'zh-CN' || bilingualView === 'en' ? bilingualView : bilingualTarget
  const activeTranslation = translations.find((tr) => tr.locale === activeTargetLocale)
  const saveState = saving ? 'saving' : dirty ? 'dirty' : 'saved'

  return (
    <div className="flex h-full min-h-0 flex-col">
      <ProjectEditorHeader
        {...props}
        title={title}
        onTitleChange={setTitle}
        summary={summary}
        onSummaryChange={setSummary}
        saveState={saveState}
        dirty={dirty}
        saving={saving}
        syncingTasks={syncingTasks}
        runningSkill={runningSkill}
        onChangeStage={handleChangeStage}
        onSave={() => void performSave(false)}
        onSyncTasks={() => void handleSyncTasks()}
        onExportMarkdown={handleExportMarkdown}
        onRunBlueprintSkill={() => void handleRunBlueprintSkill()}
        onPromoteMonetize={() => void handlePromote('monetized')}
        onDelete={onDelete}
        bilingualView={bilingualView}
        onChangeBilingualView={(next) => {
          setBilingualView(next)
          if (next === 'zh-CN' || next === 'en') setBilingualTarget(next)
        }}
        translations={translations}
        bilingualTarget={bilingualTarget}
        editorMode={editorMode}
        onChangeEditorMode={setEditorMode}
        formatBarOpen={formatBarOpen}
        onToggleFormatBar={() => setFormatBarOpen((v) => !v)}
        onInsertAssetRef={insertRefAtCursor}
        onOpenHistory={() => setHistoryOpen(true)}
      />

      {bilingualView === 'original' ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {!readOnly && formatBarOpen && editorMode !== 'preview' && (
            <MarkdownFormatBar
              textareaRef={textareaRef}
              value={doc}
              onChange={editSource}
              projectAssets={project.assets ?? []}
            />
          )}

          {editorMode === 'live' ? (
            <LiveMarkdownEditor
              value={doc}
              onChange={setDoc}
              undoKey={undoKey}
              readOnly={readOnly}
              placeholder={t('build.blueprintPlaceholder')}
              projectAssets={project.assets ?? []}
              assetTitleMap={assetTitleMap}
              assetMetaMap={assetMetaMap}
              onAssetClick={openAsset}
            />
          ) : (
            <div
              className={`min-h-0 flex-1 overflow-hidden divide-[var(--line)] ${
                editorMode === 'split'
                  ? 'grid grid-cols-1 divide-y lg:grid-cols-2 lg:divide-x lg:divide-y-0'
                  : 'flex'
              }`}
            >
              {(editorMode === 'edit' || editorMode === 'split') && (
                <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[var(--bg-canvas)]">
                  <textarea
                    ref={textareaRef}
                    data-testid="build-blueprint-textarea"
                    value={doc}
                    disabled={readOnly}
                    onChange={(e) => editSource(e.target.value)}
                    placeholder={t('build.blueprintPlaceholder')}
                    className="h-full min-h-0 w-full flex-1 resize-none bg-[var(--bg-canvas)] px-5 pt-4 pb-24 font-mono text-xs leading-relaxed text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:outline-none"
                  />
                  <MarkdownMentionPopover
                    textareaRef={textareaRef}
                    value={doc}
                    onChange={editSource}
                    projectAssets={project.assets ?? []}
                    disabled={readOnly}
                  />
                </div>
              )}
              {(editorMode === 'preview' || editorMode === 'split') && (
                <div className="min-h-0 flex-1 overflow-y-auto bg-[var(--bg-surface)] px-5 pt-4 pb-24">
                  <WeftMarkdown
                    content={doc}
                    showToolbar={false}
                    emptyText={t('build.blueprintPlaceholder')}
                    assetTitleMap={assetTitleMap}
                    assetMetaMap={assetMetaMap}
                    onAssetClick={openAsset}
                    onToggleTask={readOnly ? undefined : toggleTask}
                  />
                </div>
              )}
            </div>
          )}
          <MarkdownBacklinksBar projectId={project.id} />
        </div>
      ) : (
        <ProjectBilingualPane
          projectId={project.id}
          mode={bilingualView === 'bilingual' ? 'bilingual' : 'single'}
          targetLocale={activeTargetLocale}
          onChangeTargetLocale={setBilingualTarget}
          originalTitle={title}
          originalSummary={summary}
          originalDoc={doc}
          onOriginalDocChange={setDoc}
          translation={activeTranslation}
          editorMode={editorMode}
          readOnly={readOnly}
          projectAssets={project.assets ?? []}
          assetTitleMap={assetTitleMap}
          assetMetaMap={assetMetaMap}
          onAssetClick={openAsset}
        />
      )}

      <ProjectRevisionsDrawer
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        projectId={project.id}
        readOnly={readOnly}
        current={{ title, summary, doc }}
        onApply={applySnapshot}
      />
    </div>
  )
}
