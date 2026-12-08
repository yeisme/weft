import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { ArrowRight, Check, Download, Loader2, Save, Sparkles, Trash2 } from 'lucide-react'
import { runSkill } from '../../api/endpoints/ai'
import { promoteProject, updateProject } from '../../api/endpoints/projects'
import {
  listTranslations,
  translationQueryKeys,
  type TranslationLocale,
} from '../../api/endpoints/translate'
import { formatWeftAssetRef, listAssets } from '../../api/endpoints/vault'
import type { CreatorProjectDTO, ProjectStage } from '../../api/types.gen'
import { buildLibraryUrl } from '../../app/router'
import { toggleMarkdownTaskAtLine } from '../../components/markdown/markdownBlocks'
import { WeftMarkdown } from '../../components/markdown/WeftMarkdown'
import { BilingualBar, type BilingualViewMode } from '../../components/translation/BilingualBar'
import { Button } from '../../components/ui/Button'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { useI18n } from '../../i18n'
import { useCraftT } from '../../i18n/craftCopy'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import {
  applyMarkdownSnippet,
  buildProjectAssetMaps,
  downloadMarkdownFile,
} from './buildMarkdownUtils'
import { MarkdownFormatBar } from './MarkdownFormatBar'
import { ProjectAssetStrip } from './ProjectAssetStrip'
import { ProjectBilingualPane } from './ProjectBilingualPane'

const STAGES: readonly ProjectStage[] = ['idea', 'building', 'realized', 'monetized']

interface ProjectEditorProps {
  project: CreatorProjectDTO
  readOnly: boolean
  onUpdated: () => void
  onDelete: () => void
}

export function ProjectEditor({ project, readOnly, onUpdated, onDelete }: ProjectEditorProps) {
  const { locale, t } = useI18n()
  const { ct } = useCraftT()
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
  const [editorMode, setEditorMode] = useState<'edit' | 'split' | 'preview'>('split')
  const [bilingualView, setBilingualView] = useState<BilingualViewMode>('original')
  const [bilingualTarget, setBilingualTarget] = useState<TranslationLocale>(
    locale === 'zh-CN' ? 'en' : 'zh-CN',
  )
  const [saving, setSaving] = useState(false)
  const [runningSkill, setRunningSkill] = useState(false)

  const translationsQuery = useQuery({
    queryKey: translationQueryKeys.entity('project', project.id),
    queryFn: ({ signal }) => listTranslations('project', project.id, signal),
    retry: false,
    staleTime: 20_000,
  })
  const translations = useMemo(
    () => translationsQuery.data?.items ?? [],
    [translationsQuery.data?.items],
  )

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
      pushToast({
        tone: 'success',
        title: t('build.promotedToast', { stage: t(`stage.${stage}` as const) }),
      })
      if (stage === 'monetized') navigate('/monetize')
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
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
      if (run.response_markdown) {
        setDoc((prev) =>
          prev.trim() ? `${prev.trim()}\n\n---\n\n${run.response_markdown}` : run.response_markdown,
        )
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

  const insertRefAtCursor = (assetId: string) => {
    const el = textareaRef.current
    const start = el ? (el.selectionStart ?? doc.length) : doc.length
    const end = el ? (el.selectionEnd ?? start) : doc.length
    const snippet = `${start > 0 && doc[start - 1] !== '\n' ? '\n' : ''}${formatWeftAssetRef(assetId)}\n`
    const res = applyMarkdownSnippet(doc, start, end, snippet, snippet.length, snippet.length)
    setDoc(res.nextValue)
    requestAnimationFrame(() => {
      textareaRef.current?.focus()
      textareaRef.current?.setSelectionRange(res.nextStart, res.nextEnd)
    })
  }

  const handleToggleTask = (lineIndex: number, nextChecked: boolean) => {
    if (!readOnly) setDoc((prev) => toggleMarkdownTaskAtLine(prev, lineIndex, nextChecked))
  }

  const { assetTitleMap, assetMetaMap } = useMemo(
    () => buildProjectAssetMaps(vaultCatalogQuery.data?.items ?? [], project.assets ?? []),
    [project.assets, vaultCatalogQuery.data?.items],
  )

  const activeTargetLocale: TranslationLocale =
    bilingualView === 'zh-CN' || bilingualView === 'en' ? bilingualView : bilingualTarget
  const activeTranslation = translations.find((tr) => tr.locale === activeTargetLocale)
  const saveState = saving ? 'saving' : dirty ? 'dirty' : 'saved'
  const saveBadgeClass =
    saveState === 'saving'
      ? 'border-[var(--line)] bg-[var(--bg-well)] text-[var(--ink-2)]'
      : saveState === 'dirty'
        ? 'border-[var(--star-border)] bg-[var(--star-bg)] text-[var(--star)]'
        : 'border-[var(--line)] bg-[var(--bg-surface)] text-[var(--ink-2)]'
  const saveLabel =
    saveState === 'saving'
      ? ct('build.statusSaving')
      : saveState === 'dirty'
        ? ct('build.statusUnsaved')
        : ct('build.statusSaved')

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--line)] bg-[var(--bg-surface)]/70 px-5 py-2.5">
        <div className="min-w-0 flex-1">
          <input
            aria-label={t('build.projectTitlePlaceholder')}
            value={title}
            disabled={readOnly}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full bg-transparent text-[15px] font-semibold tracking-tight text-[var(--ink)] focus:outline-none"
          />
          <input
            aria-label={t('build.projectSummaryPlaceholder')}
            value={summary}
            disabled={readOnly}
            onChange={(e) => setSummary(e.target.value)}
            placeholder={t('build.projectSummaryPlaceholder')}
            className="mt-0.5 w-full bg-transparent text-xs text-[var(--ink-2)] placeholder:text-[var(--ink-3)] focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <SegmentedPill
            size="xs"
            value={project.stage}
            onChange={(st) => {
              if (readOnly || st === project.stage) return
              if (st === 'idea') void updateProject(project.id, { stage: 'idea' }).then(onUpdated)
              else void handlePromote(st)
            }}
            options={STAGES.map((st) => ({
              value: st,
              label: t(`stage.${st}` as const),
              disabled: readOnly,
              testId: `build-stage-${st}`,
            }))}
            ariaLabel={t('build.title')}
          />

          <span
            data-testid="build-save-status"
            data-state={saveState}
            className={`inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-medium ${saveBadgeClass}`}
          >
            {saveState === 'saving' ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : saveState === 'dirty' ? (
              <span className="h-2 w-2 rounded-full bg-[var(--star)]" />
            ) : (
              <Check className="h-3 w-3 text-[var(--ok)]" />
            )}
            <span>{saveLabel}</span>
            {dirty && !saving && !readOnly && (
              <kbd className="rounded bg-[var(--bg-surface)]/80 px-1 font-mono text-[10px] text-[var(--ink-2)]">⌘S</kbd>
            )}
          </span>

          <Button size="xs" variant="secondary" data-testid="build-export-md" onClick={handleExportMarkdown}>
            <Download className="h-3 w-3" />
            <span>{ct('build.exportMd')}</span>
          </Button>

          {!readOnly && (
            <>
              <Button size="xs" variant="secondary" disabled={runningSkill} onClick={() => void handleRunBlueprintSkill()}>
                <Sparkles className="h-3 w-3" />
                <span>{t('build.runBlueprintSkill')}</span>
              </Button>
              {project.stage !== 'monetized' && (
                <Button size="xs" variant="secondary" onClick={() => void handlePromote('monetized')}>
                  <span>{t('build.promoteMonetize')}</span>
                  <ArrowRight className="h-3 w-3" />
                </Button>
              )}
              <Button size="xs" variant="primary" data-testid="build-save-btn" disabled={!dirty || saving} onClick={() => void performSave(false)}>
                <Save className="h-3 w-3" />
                <span>{saving ? t('common.saving') : t('common.save')}</span>
              </Button>
              <button
                type="button"
                title={t('common.delete')}
                aria-label={t('common.delete')}
                onClick={onDelete}
                className="rounded-[8px] p-1.5 text-[var(--ink-3)] transition-colors hover:bg-[var(--danger-bg)] hover:text-[var(--danger)] cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </>
          )}
        </div>
      </div>

      <ProjectAssetStrip project={project} readOnly={readOnly} onInsertRef={insertRefAtCursor} onUpdated={onUpdated} />

      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--bg-canvas)] px-5 py-1.5 text-[11px]">
          <BilingualBar
            entityType="project"
            entityId={project.id}
            activeView={bilingualView}
            onChangeView={(next) => {
              setBilingualView(next)
              if (next === 'zh-CN' || next === 'en') setBilingualTarget(next)
            }}
            translations={translations}
            bilingualTarget={bilingualTarget}
            readOnly={readOnly}
            allowBilingualSplit
          />
          <SegmentedPill
            size="xs"
            value={editorMode}
            onChange={setEditorMode}
            options={[
              { value: 'edit', label: t('build.modeEdit'), testId: 'build-mode-edit' },
              { value: 'split', label: t('build.modeSplit'), testId: 'build-mode-split' },
              { value: 'preview', label: t('build.modePreview'), testId: 'build-mode-preview' },
            ]}
            ariaLabel={t('build.blueprint')}
          />
        </div>

        {bilingualView === 'original' ? (
          <div className={`min-h-0 flex-1 overflow-hidden divide-[var(--line)] ${editorMode === 'split' ? 'grid grid-cols-1 divide-y lg:grid-cols-2 lg:divide-x lg:divide-y-0' : 'flex'}`}>
            {(editorMode === 'edit' || editorMode === 'split') && (
              <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[var(--bg-canvas)]">
                {!readOnly && (
                  <MarkdownFormatBar textareaRef={textareaRef} value={doc} onChange={setDoc} projectAssets={project.assets ?? []} disabled={readOnly} />
                )}
                <textarea
                  ref={textareaRef}
                  data-testid="build-blueprint-textarea"
                  value={doc}
                  disabled={readOnly}
                  onChange={(e) => setDoc(e.target.value)}
                  placeholder={t('build.blueprintPlaceholder')}
                  className="h-full min-h-0 w-full flex-1 resize-none bg-[var(--bg-canvas)] px-5 pt-4 pb-24 font-mono text-xs leading-relaxed text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:outline-none"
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
                  onAssetClick={(assetId) => navigate(buildLibraryUrl({ asset: assetId }))}
                  onToggleTask={readOnly ? undefined : handleToggleTask}
                />
              </div>
            )}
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
            assetTitleMap={assetTitleMap}
            assetMetaMap={assetMetaMap}
            onAssetClick={(assetId) => navigate(buildLibraryUrl({ asset: assetId }))}
          />
        )}
      </div>
    </div>
  )
}
