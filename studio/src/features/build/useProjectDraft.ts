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
import { syncProjectTasks, MENTION_CANDIDATES_QUERY_KEY } from '../../components/markdown/mentionSources'
import type { BilingualViewMode } from '../../components/translation/BilingualBar'
import { useI18n } from '../../i18n'
import { useCraftT } from '../../i18n/craftCopy'
import { useMdBuildT } from '../../i18n/mdBuildCopy'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { buildProjectAssetMaps, downloadMarkdownFile } from './buildMarkdownUtils'
import type { RevisionSnapshot } from './useProjectDocUndo'

export type BuildEditorMode = 'live' | 'split' | 'edit' | 'preview'
export type SaveState = 'saving' | 'dirty' | 'saved'

/**
 * Draft, autosave, sync, export and action state for one project document. Extracted from
 * `ProjectEditor` so the header, cover banner and body stay purely presentational.
 */
export function useProjectDraft(project: CreatorProjectDTO, readOnly: boolean, onUpdated: () => void) {
  const { locale, t } = useI18n()
  const { ct } = useCraftT()
  const { mbt } = useMdBuildT()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const pushToast = useUIStore((s) => s.pushToast)

  // Memory only. This key is outside the persisted query allowlist.
  const [draftKey] = useState(() => ['unsaved-document', project.id] as const)
  const [cached] = useState(() => qc.getQueryData<{ value: RevisionSnapshot; base: number }>(draftKey))
  const base = useRef(cached?.base ?? project.revision)
  const [title, setTitle] = useState(cached?.value.title ?? project.title)
  const [summary, setSummary] = useState(cached?.value.summary ?? project.summary)
  const [doc, setDoc] = useState(cached?.value.doc ?? project.markdown_doc)
  const [savedSnapshot, setSavedSnapshot] = useState<RevisionSnapshot>({
    title: project.title,
    summary: project.summary,
    doc: project.markdown_doc,
  })
  const [externalUpdate, setExternalUpdate] = useState<RevisionSnapshot | null>(
    cached && cached.base !== project.revision ? savedSnapshot : null,
  )
  const lastPropRef = useRef<RevisionSnapshot>({
    title: project.title,
    summary: project.summary,
    doc: project.markdown_doc,
  })
  const [editorMode, setEditorMode] = useState<BuildEditorMode>('live')
  const [formatBarOpen, setFormatBarOpen] = useState(false)
  const [bilingualView, setBilingualView] = useState<BilingualViewMode>('original')
  const [bilingualTarget, setBilingualTarget] = useState<TranslationLocale>(locale === 'zh-CN' ? 'en' : 'zh-CN')
  const [saving, setSaving] = useState(false)
  const [syncingTasks, setSyncingTasks] = useState(false)
  const [runningSkill, setRunningSkill] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)

  const translationQuery = useQuery({
    queryKey: translationQueryKeys.entity('project', project.id),
    queryFn: ({ signal }) => listTranslations('project', project.id, signal),
    retry: false,
    staleTime: 20_000,
  })
  const translations = useMemo(() => translationQuery.data?.items ?? [], [translationQuery.data?.items])

  const vaultCatalogQuery = useQuery({
    queryKey: queryKeys.vaultAssets({ limit: 50 }),
    queryFn: ({ signal }) => listAssets({ limit: 50 }, signal),
    staleTime: 60_000,
    retry: false,
  })

  const dirty = title !== savedSnapshot.title || summary !== savedSnapshot.summary || doc !== savedSnapshot.doc
  const saveState: SaveState = saving ? 'saving' : dirty ? 'dirty' : 'saved'

  const { assetTitleMap, assetMetaMap } = useMemo(
    () => buildProjectAssetMaps(vaultCatalogQuery.data?.items ?? [], project.assets ?? []),
    [project.assets, vaultCatalogQuery.data?.items],
  )

  useEffect(() => {
    if (dirty) qc.setQueryData(draftKey, { value: { title, summary, doc }, base: base.current })
    else qc.removeQueries({ queryKey: draftKey, exact: true })
  }, [dirty, doc, draftKey, qc, summary, title, savedSnapshot])

  const saveSeqRef = useRef(0)
  const performSave = useCallback(
    async (silent = false) => {
      if (readOnly || saving || externalUpdate || !dirty) return false
      const seq = (saveSeqRef.current += 1)
      setSaving(true)
      const nextTitle = title.trim() || project.title
      try {
        const saved = await updateProject(project.id, { title: nextTitle, summary, markdown_doc: doc }, base.current)
        if (saved?.revision) base.current = saved.revision
        if (seq === saveSeqRef.current) {
          setSavedSnapshot({ title: nextTitle, summary, doc })
          if (nextTitle !== title) setTitle(current => current === title ? nextTitle : current)
        }
        onUpdated()
        void qc.invalidateQueries({ queryKey: translationQueryKeys.entity('project', project.id) })
        if (!silent) pushToast({ tone: 'success', title: t('common.saved') })
        return true
      } catch {
        onUpdated()
        pushToast({ tone: 'error', title: t('common.actionFailed') })
        return false
      } finally {
        if (seq === saveSeqRef.current) setSaving(false)
      }
    },
    [dirty, doc, externalUpdate, onUpdated, project.id, project.title, pushToast, qc, readOnly, saving, summary, t, title],
  )

  const persistDocNow = useCallback(
    async (nextDoc: string) => {
      if (readOnly || saving || externalUpdate) return false
      const seq = (saveSeqRef.current += 1)
      setSaving(true)
      const nextTitle = title.trim() || project.title
      try {
        const saved = await updateProject(project.id, { title: nextTitle, summary, markdown_doc: nextDoc }, base.current)
        if (saved?.revision) base.current = saved.revision
        if (seq === saveSeqRef.current) {
          setSavedSnapshot({ title: nextTitle, summary, doc: nextDoc })
        }
        onUpdated()
        return true
      } catch {
        onUpdated()
        pushToast({ tone: 'error', title: t('common.actionFailed') })
        return false
      } finally {
        if (seq === saveSeqRef.current) setSaving(false)
      }
    },
    [saving, externalUpdate, onUpdated, project.id, project.title, pushToast, readOnly, summary, t, title],
  )

  const applySnapshot = useCallback(
    (snap: RevisionSnapshot) => {
      setTitle(snap.title)
      setSummary(snap.summary)
      setDoc(snap.doc)
      setSavedSnapshot(snap)
      setExternalUpdate(null)
      onUpdated()
    },
    [onUpdated],
  )

  const acceptExternalUpdate = useCallback(() => {
    if (!externalUpdate) return
    base.current = project.revision
    setTitle(externalUpdate.title)
    setSummary(externalUpdate.summary)
    setDoc(externalUpdate.doc)
    setSavedSnapshot(externalUpdate)
    setExternalUpdate(null)
  }, [externalUpdate, project.revision])

  const dismissExternalUpdate = useCallback(() => {
    base.current = project.revision
    setExternalUpdate(null)
  }, [project.revision])

  // Live co-editing sync: only react when the server `project` prop itself changes (via SSE/refetch),
  // never when local `savedSnapshot` advances ahead of a not-yet-refetched prop.
  useEffect(() => {
    const incoming: RevisionSnapshot = {
      title: project.title,
      summary: project.summary,
      doc: project.markdown_doc,
    }
    if (saving || project.revision < base.current) return
    const prevProp = lastPropRef.current
    const propChanged =
      incoming.title !== prevProp.title ||
      incoming.summary !== prevProp.summary ||
      incoming.doc !== prevProp.doc
    if (!propChanged) {
      if (!externalUpdate) base.current = project.revision
      return
    }
    const differsFromSaved =
      incoming.title !== savedSnapshot.title ||
      incoming.summary !== savedSnapshot.summary ||
      incoming.doc !== savedSnapshot.doc
    if (!differsFromSaved) {
      base.current = project.revision
      lastPropRef.current = incoming
      return
    }
    const timer = window.setTimeout(() => {
      lastPropRef.current = incoming
      if (!dirty) {
        base.current = project.revision
        setTitle(incoming.title)
        setSummary(incoming.summary)
        setDoc(incoming.doc)
        setSavedSnapshot(incoming)
        setExternalUpdate(null)
      } else {
        setExternalUpdate(incoming)
      }
    }, 0)
    return () => window.clearTimeout(timer)
  }, [dirty, externalUpdate, project.revision, project.markdown_doc, project.summary, project.title, savedSnapshot.doc, savedSnapshot.summary, savedSnapshot.title, saving])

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
    if (!dirty || readOnly || saving || externalUpdate) return
    const timer = window.setTimeout(() => void performSave(true), 2500)
    return () => window.clearTimeout(timer)
  }, [dirty, externalUpdate, performSave, readOnly, saving])

  const handlePromote = async (stage: 'building' | 'realized' | 'monetized') => {
    if (readOnly) return
    try {
      await promoteProject(project.id, { stage, cascade_assets: true })
      onUpdated()
      pushToast({ tone: 'success', title: t('build.promotedToast', { stage: t(`stage.${stage}` as const) }) })
      if (stage === 'monetized') navigate('/share')
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    }
  }

  const handleChangeStage = (stage: ProjectStage) => {
    if (readOnly || stage === project.stage) return
    if (stage === 'idea') {
      void updateProject(project.id, { stage: 'idea' })
        .then(onUpdated)
        .catch(() => {
          pushToast({ tone: 'error', title: t('common.actionFailed') })
        })
    }
    else void handlePromote(stage)
  }

  const handleSyncTasks = async () => {
    if (readOnly || syncingTasks) return
    setSyncingTasks(true)
    try {
      if (dirty && !(await performSave(true))) return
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
    } catch {
      pushToast({ tone: 'error', title: mbt('build.syncTasksError') })
    } finally {
      setSyncingTasks(false)
    }
  }

  const handleRunBlueprintSkill = async (
    commit: (next: string | ((prev: string) => string), label: string, channel: string) => void,
  ) => {
    if (readOnly || runningSkill) return
    setRunningSkill(true)
    try {
      const run = await runSkill('realize-blueprint', {
        project_id: project.id,
        asset_ids: (project.assets ?? []).map((a) => a.asset_id),
        prompt: locale === 'zh-CN' ? `请为「${title}」整理结构化的实现蓝图` : `Synthesize a structured realization blueprint for "${title}"`,
      })
      const markdown = run.response_markdown
      if (markdown) {
        const append = (prev: string) => (prev.trim() ? `${prev.trim()}\n\n---\n\n${markdown}` : markdown)
        commit(append, t('build.runBlueprintSkill'), 'skill')
      }
      void qc.invalidateQueries({ queryKey: queryKeys.skillRunsAll })
      pushToast({ tone: 'success', title: t('build.runBlueprintSkill') })
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    } finally {
      setRunningSkill(false)
    }
  }

  const handleExportMarkdown = () => {
    const body = doc.trim() ? doc : `# ${title.trim() || project.title}\n\n${summary.trim()}`
    downloadMarkdownFile(project.slug || project.id, body)
    pushToast({ tone: 'success', title: ct('build.exportedMdToast') })
  }

  return {
    projectId: project.id, projectAssets: project.assets ?? [], project,
    title, setTitle, summary, setSummary, doc, setDoc, setSavedSnapshot,
    editorMode, setEditorMode, formatBarOpen, setFormatBarOpen,
    bilingualView, setBilingualView, bilingualTarget, setBilingualTarget,
    saving, syncingTasks, runningSkill, historyOpen, setHistoryOpen,
    externalUpdate, acceptExternalUpdate, dismissExternalUpdate,
    translations, translationsUnavailable: translationQuery.isError, retryTranslations: () => void translationQuery.refetch(), dirty, saveState, assetTitleMap, assetMetaMap,
    performSave, persistDocNow, applySnapshot, handleChangeStage, handleSyncTasks, handleRunBlueprintSkill,
    handleExportMarkdown, handlePromote, openAsset: (assetId: string) => navigate(buildLibraryUrl({ asset: assetId })),
    locale,
  }
}

export type ProjectDraft = ReturnType<typeof useProjectDraft>
