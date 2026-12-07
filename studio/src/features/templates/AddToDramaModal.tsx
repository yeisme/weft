import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Clapperboard } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { createDramaStageItem, listDramaProjects } from '../../api/endpoints/drama'
import { formatPromptRepoRef } from '../../api/endpoints/solutions'
import type { DramaStage, SolutionSummaryDTO, TemplateDemoDTO } from '../../api/types.gen'
import { buildDramaUrl } from '../../app/router'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { CustomSelect, type CustomSelectOption } from '../../components/ui/CustomSelect'
import { Modal } from '../../components/ui/Modal'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { DRAMA_STAGES, getStageSpec } from '../drama/dramaConstants'

interface AddToDramaModalProps {
  open: boolean
  solution: SolutionSummaryDTO | null
  remixDemo?: TemplateDemoDTO | null
  onClose: () => void
}

function guessStage(solution: SolutionSummaryDTO): DramaStage {
  if (solution.category === 'writing') return 'story'
  if (solution.category === 'audio') return 'audio'
  if (solution.key.id.includes('character')) return 'character'
  if (solution.key.id.includes('scene')) return 'scene'
  return 'shot'
}

export function AddToDramaModal(props: AddToDramaModalProps) {
  if (!props.open || !props.solution) return null
  const key = `${props.solution.key.repo}/${props.solution.key.package}/${props.solution.key.id}:${props.remixDemo?.id ?? ''}`
  return (
    <AddToDramaDialog
      key={key}
      solution={props.solution}
      remixDemo={props.remixDemo}
      onClose={props.onClose}
    />
  )
}

function AddToDramaDialog({
  solution,
  remixDemo,
  onClose,
}: {
  solution: SolutionSummaryDTO
  remixDemo?: TemplateDemoDTO | null
  onClose: () => void
}) {
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'
  const navigate = useNavigate()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)

  const projectsQuery = useQuery({
    queryKey: queryKeys.dramaProjects,
    queryFn: ({ signal }) => listDramaProjects(signal),
  })

  const projects = useMemo(() => projectsQuery.data?.items ?? [], [projectsQuery.data?.items])
  const [selectedProjectId, setSelectedProjectId] = useState('')
  const [stage, setStage] = useState<DramaStage>(() => guessStage(solution))
  const [title, setTitle] = useState(() =>
    remixDemo?.title
      ? remixDemo.title
      : isZh
        ? solution.locales?.['zh-CN']?.title || solution.locales?.en?.title || solution.key.id
        : solution.locales?.en?.title || solution.locales?.['zh-CN']?.title || solution.key.id,
  )
  const remixVarCount = Object.keys(remixDemo?.variables_json ?? {}).length
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  const effectiveProjectId = selectedProjectId || projects[0]?.id || ''

  const projectOptions = useMemo<CustomSelectOption[]>(
    () => projects.map((p) => ({ value: p.id, label: p.title })),
    [projects],
  )

  const stageOptions = useMemo<CustomSelectOption[]>(
    () =>
      DRAMA_STAGES.map((st) => ({
        value: st.id,
        label: `0${st.step} · ${isZh ? st.titleZh : st.titleEn}`,
      })),
    [isZh],
  )

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!effectiveProjectId || submitting) return
    setSubmitting(true)
    setError('')
    try {
      const stageSpec = getStageSpec(stage)
      const created = await createDramaStageItem(effectiveProjectId, {
        stage,
        title: title.trim() || solution.key.id,
        icon: stageSpec.icon,
        solution_ref: formatPromptRepoRef({
          repo: solution.key.repo,
          pkg: solution.key.package,
          id: solution.key.id,
          version: solution.version,
        }),
        role: remixDemo?.role || 'main',
        locale: 'en',
        variables_json: remixDemo?.variables_json,
        compiled_output: remixDemo?.compiled_preview,
        linked_asset_ids: remixDemo?.media_asset_id ? [remixDemo.media_asset_id] : undefined,
        status: 'draft',
      })
      void qc.invalidateQueries({ queryKey: queryKeys.dramaProjects })
      void qc.invalidateQueries({ queryKey: queryKeys.dramaProject(effectiveProjectId) })
      pushToast({ tone: 'success', title: t('drama.itemCreatedToast'), description: created.title })
      onClose()
      navigate(buildDramaUrl({ project: effectiveProjectId, stage, item: created.id }))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      widthClass="max-w-md"
      title={t('templates.addToDramaTitle')}
      subtitle={`${solution.key.package}/${solution.key.id}`}
    >
      {projects.length === 0 ? (
        <div className="space-y-4 text-xs">
          <p className="text-[var(--text-secondary)]">{t('templates.noDramaProjectHint')}</p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={onClose}>
              {t('library.cancel')}
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                onClose()
                navigate(buildDramaUrl())
              }}
            >
              {t('nav.drama')}
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 text-xs">
          {remixDemo && (
            <div
              data-testid="remix-demo-banner"
              className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[var(--emerald-bg)] px-3.5 py-2.5 text-[11px] text-[var(--emerald)]"
            >
              <span className="font-medium">
                {t('demos.remixHint', { count: remixVarCount })}
              </span>
              {remixDemo.target_model && (
                <Badge tone="emerald" className="font-mono uppercase">
                  {remixDemo.target_model}
                </Badge>
              )}
            </div>
          )}
          <div className="space-y-1.5">
            <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
              {t('templates.selectDramaProject')}
            </span>
            <CustomSelect
              variant="well"
              value={effectiveProjectId}
              options={projectOptions}
              ariaLabel={t('templates.selectDramaProject')}
              onChange={setSelectedProjectId}
              className="w-full"
            />
          </div>

          <div className="space-y-1.5">
            <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
              {t('templates.selectDramaStage')}
            </span>
            <CustomSelect
              variant="well"
              value={stage}
              options={stageOptions}
              ariaLabel={t('templates.selectDramaStage')}
              onChange={(val) => setStage(val as DramaStage)}
              className="w-full"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="add-drama-card-title"
              className="block text-[11px] font-medium text-[var(--text-secondary)]"
            >
              {t('drama.itemTitleAria')}
            </label>
            <input
              id="add-drama-card-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="weft-well h-10 w-full rounded-xl px-3.5 text-xs"
            />
          </div>

          {error && (
            <p className="rounded-2xl bg-[var(--danger-bg)] px-4 py-2.5 text-[11px] text-[var(--danger)]">
              {error}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <Button variant="ghost" size="sm" onClick={onClose}>
              {t('library.cancel')}
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              disabled={!effectiveProjectId || submitting}
            >
              <Clapperboard className="h-3.5 w-3.5" />
              <span>{t('templates.addToDrama')}</span>
            </Button>
          </div>
        </form>
      )}
    </Modal>
  )
}
