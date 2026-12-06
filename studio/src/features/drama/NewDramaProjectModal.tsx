import { useState } from 'react'
import { Check, Trash2 } from 'lucide-react'
import {
  createDramaProject,
  deleteDramaProject,
  patchDramaProject,
} from '../../api/endpoints/drama'
import type { DramaGenre, DramaProjectDTO } from '../../api/types.gen'
import {
  CreativeIconBadge,
  type AccentPalette,
  type CreativeIconName,
} from '../../components/icons/CreativeIcon'
import { IconPickerPopover } from '../../components/icons/IconPickerPopover'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { DRAMA_BLUEPRINTS } from './dramaConstants'

interface NewDramaProjectModalProps {
  open: boolean
  mode: 'create' | 'edit'
  project?: DramaProjectDTO | null
  activeRepoId?: string
  onClose: () => void
  onSaved: (project: DramaProjectDTO) => void
  onDeleted?: (deletedId: string) => void
}

export function NewDramaProjectModal(props: NewDramaProjectModalProps) {
  if (!props.open) return null
  const resetKey = `${props.mode}:${props.project?.id ?? 'new'}:${props.project?.revision ?? 0}`
  return <DramaProjectDialog key={resetKey} {...props} />
}

function DramaProjectDialog({
  open,
  mode,
  project,
  activeRepoId,
  onClose,
  onSaved,
  onDeleted,
}: NewDramaProjectModalProps) {
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'
  const pushToast = useUIStore((s) => s.pushToast)

  const editing = mode === 'edit' && Boolean(project)
  const [title, setTitle] = useState(editing ? project!.title : '')
  const [summary, setSummary] = useState(editing ? (project!.summary ?? '') : '')
  const [genre, setGenre] = useState<DramaGenre>(
    editing ? ((project!.genre as DramaGenre) || 'cinematic') : 'cinematic',
  )
  const [icon, setIcon] = useState<CreativeIconName>(
    editing ? ((project!.icon as CreativeIconName) || 'clapperboard') : 'clapperboard',
  )
  const [accent, setAccent] = useState<AccentPalette>(
    editing ? ((project!.accent_color as AccentPalette) || 'amber') : 'amber',
  )
  const [bootstrap, setBootstrap] = useState(!editing)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  const handleSelectBlueprint = (bpGenre: DramaGenre) => {
    const bp = DRAMA_BLUEPRINTS.find((b) => b.genre === bpGenre)
    setGenre(bpGenre)
    if (bp && mode === 'create') {
      setIcon(bp.icon)
      setAccent(bp.accent)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const cleanTitle = title.trim()
    if (!cleanTitle || submitting) return
    setSubmitting(true)
    setError('')
    try {
      if (editing && project) {
        const updated = await patchDramaProject(
          project.id,
          {
            title: cleanTitle,
            genre,
            icon,
            accent_color: accent,
            summary: summary.trim(),
          },
          project.etag || `W/"${project.revision}"`,
        )
        pushToast({ tone: 'success', title: t('drama.projectUpdatedToast') })
        onSaved(updated)
      } else {
        const bp = DRAMA_BLUEPRINTS.find((b) => b.genre === genre)
        const created = await createDramaProject({
          title: cleanTitle,
          genre,
          icon,
          accent_color: accent,
          recipe_id: bp?.recipeId,
          repo_id: activeRepoId || 'official',
          summary: summary.trim() || undefined,
          bootstrap_from_blueprint: bootstrap,
        })
        pushToast({
          tone: 'success',
          title: t('drama.projectCreatedToast'),
          description: created.title,
        })
        onSaved(created)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSubmitting(false)
    }
  }

  const handleDelete = async () => {
    if (!project || submitting) return
    setSubmitting(true)
    try {
      await deleteDramaProject(project.id, project.etag || `W/"${project.revision}"`)
      pushToast({ tone: 'info', title: t('drama.projectDeletedToast') })
      onDeleted?.(project.id)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      widthClass="max-w-2xl"
      title={mode === 'edit' ? t('drama.editProjectTitle') : t('drama.newProjectTitle')}
      subtitle={mode === 'edit' ? t('drama.editProjectSubtitle') : t('drama.newProjectSubtitle')}
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-5 text-xs">
        <div className="flex items-end gap-3.5">
          <div className="space-y-1.5">
            <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
              {isZh ? '图标配色' : 'Icon'}
            </span>
            <IconPickerPopover
              icon={icon}
              accent={accent}
              size="lg"
              onChange={({ icon: nextIcon, accent: nextAccent }) => {
                setIcon(nextIcon)
                setAccent(nextAccent)
              }}
            />
          </div>

          <div className="min-w-0 flex-1 space-y-1.5">
            <label
              htmlFor="drama-project-title"
              className="block text-[11px] font-medium text-[var(--text-secondary)]"
            >
              {t('drama.projectTitleLabel')}
            </label>
            <input
              id="drama-project-title"
              autoFocus
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t('drama.projectTitlePlaceholder')}
              className="weft-well h-11 w-full rounded-2xl px-4 text-sm placeholder:text-[var(--text-muted)]"
            />
          </div>
        </div>

        <div className="space-y-2">
          <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
            {t('drama.blueprintLabel')}
          </span>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {DRAMA_BLUEPRINTS.map((bp) => {
              const selected = bp.genre === genre
              return (
                <button
                  key={bp.genre}
                  type="button"
                  data-testid={`blueprint-option-${bp.genre}`}
                  onClick={() => handleSelectBlueprint(bp.genre)}
                  className={`flex items-start gap-3 rounded-2xl p-3 text-left transition-all cursor-pointer ${
                    selected
                      ? 'bg-[var(--bg-active)] ring-1 ring-[var(--accent)]/60'
                      : 'bg-[var(--bg-well)] hover:bg-[var(--bg-hover)]/75'
                  }`}
                >
                  <CreativeIconBadge icon={bp.icon} accent={bp.accent} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1 font-semibold text-[var(--text-primary)]">
                      <span className="truncate">{isZh ? bp.titleZh : bp.titleEn}</span>
                      {selected && <Check className="h-3.5 w-3.5 shrink-0 text-[var(--emerald)]" />}
                    </div>
                    <p className="mt-0.5 line-clamp-2 text-[11px] text-[var(--text-secondary)]">
                      {isZh ? bp.descZh : bp.descEn}
                    </p>
                  </div>
                </button>
              )
            })}
          </div>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="drama-project-summary"
            className="block text-[11px] font-medium text-[var(--text-secondary)]"
          >
            {t('drama.projectSummaryLabel')}
          </label>
          <textarea
            id="drama-project-summary"
            rows={2}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder={t('drama.projectSummaryPlaceholder')}
            className="weft-well w-full resize-none rounded-2xl px-4 py-3 text-xs leading-relaxed placeholder:text-[var(--text-muted)]"
          />
        </div>

        {mode === 'create' && (
          <label className="flex cursor-pointer items-center gap-2.5 rounded-2xl bg-[var(--bg-well)] px-4 py-3">
            <input
              type="checkbox"
              checked={bootstrap}
              onChange={(e) => setBootstrap(e.target.checked)}
              className="h-4 w-4 rounded accent-[var(--accent)]"
            />
            <div>
              <div className="font-medium text-[var(--text-primary)]">
                {t('drama.bootstrapToggleTitle')}
              </div>
              <div className="text-[11px] text-[var(--text-muted)]">
                {t('drama.bootstrapToggleDesc')}
              </div>
            </div>
          </label>
        )}

        {error && (
          <p className="rounded-2xl bg-[var(--danger-bg)] px-4 py-2.5 text-[11px] text-[var(--danger)]">
            {error}
          </p>
        )}

        <div className="flex items-center justify-between gap-3 pt-1">
          <div>
            {mode === 'edit' && project && (
              confirmDelete ? (
                <div className="flex items-center gap-2">
                  <Button
                    variant="danger"
                    size="sm"
                    disabled={submitting}
                    onClick={() => void handleDelete()}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {t('lightbox.confirm')}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(false)}>
                    {t('library.cancel')}
                  </Button>
                </div>
              ) : (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setConfirmDelete(true)}
                  className="text-[var(--danger)]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {t('drama.deleteProject')}
                </Button>
              )
            )}
          </div>

          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={onClose}>
              {t('library.cancel')}
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="md"
              disabled={!title.trim() || submitting}
              data-testid="drama-project-submit-btn"
            >
              {submitting
                ? t('lightbox.saving')
                : mode === 'edit'
                  ? t('lightbox.save')
                  : t('drama.createProjectSubmit')}
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  )
}
