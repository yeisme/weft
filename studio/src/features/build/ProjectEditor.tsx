import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { ArrowRight, Check, Plus, Save, Search, Sparkles, Star, Trash2, X } from 'lucide-react'
import { runSkill } from '../../api/endpoints/ai'
import {
  addProjectAsset,
  promoteProject,
  removeProjectAsset,
  updateProject,
} from '../../api/endpoints/projects'
import { formatWeftAssetRef, listAssets, resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { CreatorProjectDTO, ProjectAssetRole, ProjectStage } from '../../api/types.gen'
import { buildLibraryUrl } from '../../app/router'
import { WeftMarkdown } from '../../components/markdown/WeftMarkdown'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { Modal } from '../../components/ui/Modal'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'

const STAGES: readonly ProjectStage[] = ['idea', 'building', 'realized', 'monetized']

interface ProjectEditorProps {
  project: CreatorProjectDTO
  readOnly: boolean
  onUpdated: () => void
  onDelete: () => void
}

export function ProjectEditor({ project, readOnly, onUpdated, onDelete }: ProjectEditorProps) {
  const { t } = useI18n()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const pushToast = useUIStore((s) => s.pushToast)

  const [title, setTitle] = useState(project.title)
  const [summary, setSummary] = useState(project.summary)
  const [doc, setDoc] = useState(project.markdown_doc)
  const [editorMode, setEditorMode] = useState<'edit' | 'split' | 'preview'>('split')
  const [saving, setSaving] = useState(false)
  const [runningSkill, setRunningSkill] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [pickerSearch, setPickerSearch] = useState('')
  const [pickerRole, setPickerRole] = useState<ProjectAssetRole>('inspiration')

  const pickerAssetsQuery = useQuery({
    queryKey: queryKeys.vaultAssets({ q: pickerSearch || undefined, limit: 24 }),
    queryFn: ({ signal }) => listAssets({ q: pickerSearch || undefined, limit: 24 }, signal),
    enabled: pickerOpen,
  })

  const dirty =
    title !== project.title || summary !== project.summary || doc !== project.markdown_doc

  const handleSave = async () => {
    if (readOnly || saving) return
    setSaving(true)
    try {
      await updateProject(project.id, { title: title.trim() || project.title, summary, markdown_doc: doc })
      onUpdated()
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
        prompt: `Synthesize a structured realization blueprint for "${title}"`,
      })
      if (run.response_markdown) {
        setDoc((prev) => (prev.trim() ? `${prev.trim()}\n\n---\n\n${run.response_markdown}` : run.response_markdown))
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
    setDoc((prev) => `${prev}${prev.endsWith('\n') || !prev ? '' : '\n'}${token} `)
  }

  const linked = useMemo(() => project.assets ?? [], [project.assets])
  const assetTitleMap = useMemo(() => {
    const map: Record<string, string> = {}
    for (const link of linked) {
      if (link.asset?.title) map[link.asset_id] = link.asset.title
    }
    return map
  }, [linked])
  const roleLabel = (role: ProjectAssetRole) =>
    role === 'prototype'
      ? t('build.rolePrototype')
      : role === 'deliverable'
        ? t('build.roleDeliverable')
        : role === 'pack_item'
          ? t('build.rolePackItem')
          : t('build.roleInspiration')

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
          {/* Stage Stepper */}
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
              <Button size="xs" variant="primary" disabled={!dirty || saving} onClick={() => void handleSave()}>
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

      {/* Linked Assets Strip */}
      <div className="border-b border-[var(--line)] bg-[var(--bg-rail)]/50 px-4 py-2">
        <div className="mb-1.5 flex items-center justify-between">
          <span className="text-[10px] font-medium uppercase tracking-wider text-[var(--ink-3)]">
            {t('build.linkedAssets')} ({linked.length})
          </span>
          {!readOnly && (
            <Button size="xs" variant="ghost" onClick={() => setPickerOpen(true)}>
              <Plus className="h-3 w-3" />
              <span>{t('build.attachAsset')}</span>
            </Button>
          )}
        </div>
        <div className="flex gap-2 overflow-x-auto pb-1">
          {linked.map((link) => (
            <div
              key={link.asset_id}
              className="flex w-44 shrink-0 items-center gap-2 rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)] p-1.5 text-[11px]"
            >
              <img
                src={link.asset?.thumb_url || resolveAssetMediaUrl(link.asset_id, 'thumb256')}
                alt={link.asset?.title || link.asset_id}
                onError={(e) => {
                  e.currentTarget.style.display = 'none'
                }}
                className="h-8 w-8 shrink-0 rounded-[4px] bg-[var(--bg-rail)] object-cover"
              />
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium text-[var(--ink)]">
                  {link.asset?.title || link.asset_id}
                </div>
                <div className="flex items-center gap-1.5 text-[10px] text-[var(--ink-3)]">
                  <span>{roleLabel(link.role)}</span>
                  {!readOnly && (
                    <button
                      type="button"
                      onClick={() => insertRef(link.asset_id)}
                      className="text-[var(--signal)] hover:underline cursor-pointer"
                    >
                      +ref
                    </button>
                  )}
                  {!readOnly && link.asset?.blob?.media_kind === 'image' && (
                    <button
                      type="button"
                      title={project.cover_asset_id === link.asset_id ? t('build.currentCover') : t('build.setCover')}
                      aria-label={t('build.setCover')}
                      onClick={async () => {
                        await updateProject(project.id, { cover_asset_id: link.asset_id })
                        onUpdated()
                        pushToast({ tone: 'success', title: t('build.coverUpdatedToast') })
                      }}
                      className={`inline-flex items-center cursor-pointer ${
                        project.cover_asset_id === link.asset_id
                          ? 'text-[var(--star)]'
                          : 'text-[var(--ink-3)] hover:text-[var(--star)]'
                      }`}
                    >
                      <Star className={`h-2.5 w-2.5 ${project.cover_asset_id === link.asset_id ? 'fill-current' : ''}`} />
                    </button>
                  )}
                </div>
              </div>
              {!readOnly && (
                <button
                  type="button"
                  aria-label="Detach asset"
                  onClick={async () => {
                    await removeProjectAsset(project.id, link.asset_id)
                    onUpdated()
                  }}
                  className="rounded p-0.5 text-[var(--ink-3)] hover:text-[var(--ink)] cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Realization Blueprint Editor (Edit | Split | Rendered WeftMarkdown) */}
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex items-center justify-between border-b border-[var(--line)] px-4 py-1.5 text-[11px]">
          <span className="font-medium text-[var(--ink-2)]">{t('build.blueprint')}</span>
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

        <div
          className={`min-h-0 flex-1 overflow-hidden ${
            editorMode === 'split' ? 'grid grid-cols-1 divide-y lg:grid-cols-2 lg:divide-x lg:divide-y-0' : 'flex'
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
                onAssetClick={(assetId) => navigate(buildLibraryUrl({ asset: assetId }))}
              />
            </div>
          )}
        </div>
      </div>

      {/* Attach Asset Picker Modal */}
      <Modal
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        title={t('build.assetPickerTitle')}
        widthClass="max-w-lg"
      >
        <div className="mb-3 flex items-center gap-2">
          <div className="flex h-8 flex-1 items-center gap-1.5 rounded-[6px] border border-[var(--line)] bg-[var(--bg-canvas)] px-2.5">
            <Search className="h-3.5 w-3.5 text-[var(--ink-3)]" />
            <input
              value={pickerSearch}
              onChange={(e) => setPickerSearch(e.target.value)}
              placeholder={t('build.assetPickerSearch')}
              className="min-w-0 flex-1 bg-transparent text-xs focus:outline-none"
            />
          </div>
          <CustomSelect
            value={pickerRole}
            onChange={(v) => setPickerRole(v as ProjectAssetRole)}
            className="w-32"
            ariaLabel="Asset role"
            options={[
              { value: 'inspiration', label: t('build.roleInspiration') },
              { value: 'prototype', label: t('build.rolePrototype') },
              { value: 'deliverable', label: t('build.roleDeliverable') },
              { value: 'pack_item', label: t('build.rolePackItem') },
            ]}
          />
        </div>
        <div className="max-h-72 divide-y divide-[var(--line)] overflow-y-auto rounded-[6px] border border-[var(--line)]">
          {(pickerAssetsQuery.data?.items ?? []).map((asset) => {
            const already = linked.some((l) => l.asset_id === asset.id)
            return (
              <button
                key={asset.id}
                type="button"
                disabled={already}
                onClick={async () => {
                  await addProjectAsset(project.id, { asset_id: asset.id, role: pickerRole })
                  onUpdated()
                  setPickerOpen(false)
                }}
                className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-[var(--bg-hover)] disabled:opacity-50 cursor-pointer"
              >
                <span className="truncate font-medium text-[var(--ink)]">{asset.title || asset.id}</span>
                {already ? (
                  <Check className="h-3.5 w-3.5 text-[var(--ok)]" />
                ) : (
                  <span className="font-mono text-[10px] text-[var(--ink-3)]">{asset.stage}</span>
                )}
              </button>
            )
          })}
        </div>
      </Modal>
    </div>
  )
}
