import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { ArrowRight, Save, Sparkles, Trash2 } from 'lucide-react'
import { runSkill } from '../../api/endpoints/ai'
import { promoteProject, updateProject } from '../../api/endpoints/projects'
import {
  listTranslations,
  translationQueryKeys,
  type TranslationLocale,
} from '../../api/endpoints/translate'
import { formatTagLabel, formatWeftAssetRef } from '../../api/endpoints/vault'
import type { CreatorProjectDTO, ProjectStage } from '../../api/types.gen'
import { buildLibraryUrl } from '../../app/router'
import type { AssetPreviewMeta } from '../../components/markdown/AssetRefChip'
import { toggleMarkdownTaskAtLine } from '../../components/markdown/markdownBlocks'
import { WeftMarkdown } from '../../components/markdown/WeftMarkdown'
import { BilingualBar, type BilingualViewMode } from '../../components/translation/BilingualBar'
import { Button } from '../../components/ui/Button'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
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
  const qc = useQueryClient()
  const navigate = useNavigate()
  const pushToast = useUIStore((s) => s.pushToast)

  const [title, setTitle] = useState(project.title)
  const [summary, setSummary] = useState(project.summary)
  const [doc, setDoc] = useState(project.markdown_doc)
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
  const translations = useMemo(() => translationsQuery.data?.items ?? [], [translationsQuery.data?.items])

  const dirty =
    title !== project.title || summary !== project.summary || doc !== project.markdown_doc

  const handleSave = async () => {
    if (readOnly || saving) return
    setSaving(true)
    try {
      await updateProject(project.id, {
        title: title.trim() || project.title,
        summary,
        markdown_doc: doc,
      })
      onUpdated()
      void qc.invalidateQueries({ queryKey: translationQueryKeys.entity('project', project.id) })
      pushToast({ tone: 'success', title: t('common.saved') })
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    } finally {
      setSaving(false)
    }
  }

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

  const insertRef = (assetId: string) => {
    const token = formatWeftAssetRef(assetId)
    setDoc((prev) => `${prev}${prev.endsWith('\n') || !prev ? '' : '\n'}${token}\n`)
  }

  const handleToggleTask = (lineIndex: number, nextChecked: boolean) => {
    if (readOnly) return
    setDoc((prev) => toggleMarkdownTaskAtLine(prev, lineIndex, nextChecked))
  }

  const { assetTitleMap, assetMetaMap } = useMemo(() => {
    const titles: Record<string, string> = {}
    const metas: Record<string, AssetPreviewMeta> = {}
    for (const link of project.assets ?? []) {
      const a = link.asset
      if (a?.title) titles[link.asset_id] = a.title
      if (a) {
        metas[link.asset_id] = {
          title: a.title,
          media_kind: a.blob?.media_kind,
          tags: (a.tags ?? []).map(formatTagLabel),
          thumb_url: a.thumb_url,
          summary: a.summary,
        }
      }
    }
    return { assetTitleMap: titles, assetMetaMap: metas }
  }, [project.assets])

  const activeTargetLocale: TranslationLocale =
    bilingualView === 'zh-CN' || bilingualView === 'en' ? bilingualView : bilingualTarget
  const activeTranslation = translations.find((tr) => tr.locale === activeTargetLocale)

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] px-4 py-2.5">
        <div className="min-w-0 flex-1">
          <input
            value={title}
            disabled={readOnly}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full bg-transparent text-sm font-semibold text-[var(--ink)] focus:outline-none"
          />
          <input
            value={summary}
            disabled={readOnly}
            onChange={(e) => setSummary(e.target.value)}
            placeholder={t('build.projectSummaryPlaceholder')}
            className="mt-0.5 w-full bg-transparent text-xs text-[var(--ink-2)] placeholder:text-[var(--ink-3)] focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center rounded-[5px] border border-[var(--line)] bg-[var(--bg-rail)] p-0.5 text-[11px]">
            {STAGES.map((st) => (
              <button
                key={st}
                type="button"
                disabled={readOnly}
                onClick={() => {
                  if (st === 'idea') {
                    void updateProject(project.id, { stage: 'idea' }).then(onUpdated)
                  } else {
                    void handlePromote(st)
                  }
                }}
                className={`rounded-[4px] px-2 py-0.5 transition-colors cursor-pointer ${
                  project.stage === st
                    ? 'bg-[var(--accent)] font-medium text-[var(--accent-fg)]'
                    : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
                }`}
              >
                {t(`stage.${st}` as const)}
              </button>
            ))}
          </div>

          {!readOnly && (
            <>
              <Button
                size="xs"
                variant="secondary"
                disabled={runningSkill}
                onClick={() => void handleRunBlueprintSkill()}
              >
                <Sparkles className="h-3 w-3" />
                <span>{t('build.runBlueprintSkill')}</span>
              </Button>
              {project.stage !== 'monetized' && (
                <Button size="xs" variant="secondary" onClick={() => void handlePromote('monetized')}>
                  <span>{t('build.promoteMonetize')}</span>
                  <ArrowRight className="h-3 w-3" />
                </Button>
              )}
              <Button
                size="xs"
                variant="primary"
                disabled={!dirty || saving}
                onClick={() => void handleSave()}
              >
                <Save className="h-3 w-3" />
                <span>{saving ? t('common.saving') : t('common.save')}</span>
              </Button>
              <button
                type="button"
                title={t('common.delete')}
                onClick={onDelete}
                className="rounded-[5px] p-1 text-[var(--ink-3)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger)] cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Linked Assets Strip + Picker Modal */}
      <ProjectAssetStrip
        project={project}
        readOnly={readOnly}
        onInsertRef={insertRef}
        onUpdated={onUpdated}
      />

      {/* Realization Blueprint Editor + Bilingual Bar */}
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] px-4 py-1.5 text-[11px]">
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

          <div className="inline-flex rounded-[5px] border border-[var(--line)] bg-[var(--bg-rail)] p-0.5">
            {(
              [
                ['edit', t('build.modeEdit')],
                ['split', t('build.modeSplit')],
                ['preview', t('build.modePreview')],
              ] as const
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                onClick={() => setEditorMode(m)}
                className={`rounded-[4px] px-2 py-0.5 cursor-pointer ${
                  editorMode === m
                    ? 'bg-[var(--bg-surface)] font-medium text-[var(--ink)]'
                    : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {bilingualView === 'original' ? (
          <div
            className={`min-h-0 flex-1 overflow-hidden ${
              editorMode === 'split'
                ? 'grid grid-cols-1 divide-y lg:grid-cols-2 lg:divide-x lg:divide-y-0'
                : 'flex'
            } divide-[var(--line)]`}
          >
            {(editorMode === 'edit' || editorMode === 'split') && (
              <textarea
                data-testid="build-blueprint-textarea"
                value={doc}
                disabled={readOnly}
                onChange={(e) => setDoc(e.target.value)}
                placeholder={t('build.blueprintPlaceholder')}
                className="h-full min-h-0 w-full flex-1 resize-none bg-[var(--bg-canvas)] p-4 font-mono text-xs leading-relaxed text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:outline-none"
              />
            )}
            {(editorMode === 'preview' || editorMode === 'split') && (
              <div className="min-h-0 flex-1 overflow-y-auto bg-[var(--bg-surface)] p-4">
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
