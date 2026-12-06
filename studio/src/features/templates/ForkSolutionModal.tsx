import { useMemo, useState } from 'react'
import { GitFork } from 'lucide-react'
import { forkSolution } from '../../api/endpoints/remotes'
import type { ForkSolutionResponse, RepoDTO, SolutionSummaryDTO } from '../../api/types.gen'
import { Button } from '../../components/ui/Button'
import { CustomSelect, type CustomSelectOption } from '../../components/ui/CustomSelect'
import { Modal } from '../../components/ui/Modal'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'

interface ForkSolutionModalProps {
  open: boolean
  solution: SolutionSummaryDTO | null
  repos: RepoDTO[]
  onClose: () => void
  onForked: (res: ForkSolutionResponse) => void
}

export function ForkSolutionModal(props: ForkSolutionModalProps) {
  if (!props.open || !props.solution) return null
  const key = `${props.solution.key.repo}/${props.solution.key.package}/${props.solution.key.id}`
  return (
    <ForkSolutionDialog
      key={key}
      solution={props.solution}
      repos={props.repos}
      onClose={props.onClose}
      onForked={props.onForked}
    />
  )
}

function ForkSolutionDialog({
  solution,
  repos,
  onClose,
  onForked,
}: {
  solution: SolutionSummaryDTO
  repos: RepoDTO[]
  onClose: () => void
  onForked: (res: ForkSolutionResponse) => void
}) {
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'
  const pushToast = useUIStore((s) => s.pushToast)

  const [targetRepo, setTargetRepo] = useState(solution.key.repo)
  const [newPkg, setNewPkg] = useState(solution.key.package)
  const [newId, setNewId] = useState(`${solution.key.id}-fork`)
  const [title, setTitle] = useState(() => {
    const srcTitle =
      solution.locales?.['zh-CN']?.title || solution.locales?.en?.title || solution.key.id
    return `${srcTitle} (Fork)`
  })
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  const repoOptions = useMemo<CustomSelectOption[]>(
    () =>
      repos.map((r) => ({
        value: r.id,
        label: r.display_label || r.id,
        badge: r.id !== r.display_label ? r.id : undefined,
      })),
    [repos],
  )

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newId.trim() || submitting) return
    setSubmitting(true)
    setError('')
    try {
      const res = await forkSolution(solution.key.repo, solution.key.package, solution.key.id, {
        target_repo_id: targetRepo || solution.key.repo,
        new_package: newPkg.trim() || solution.key.package,
        new_id: newId.trim(),
        title: title.trim() || undefined,
      })
      pushToast({
        tone: 'success',
        title: t('templates.forkSuccess'),
        description: res.solution_ref,
      })
      onForked(res)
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
      widthClass="max-w-lg"
      title={t('templates.forkModalTitle')}
      subtitle={`${solution.key.repo}/${solution.key.package}/${solution.key.id}`}
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 text-xs">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
              {t('templates.forkTargetRepo')}
            </span>
            <CustomSelect
              variant="well"
              value={targetRepo}
              options={repoOptions}
              ariaLabel={t('templates.forkTargetRepo')}
              onChange={setTargetRepo}
              className="w-full"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="fork-new-pkg"
              className="block text-[11px] font-medium text-[var(--text-secondary)]"
            >
              {t('templates.forkPackage')}
            </label>
            <input
              id="fork-new-pkg"
              value={newPkg}
              onChange={(e) => setNewPkg(e.target.value)}
              className="weft-well h-10 w-full rounded-xl px-3.5 font-mono text-xs"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="fork-new-id"
            className="block text-[11px] font-medium text-[var(--text-secondary)]"
          >
            {t('templates.forkNewId')}
          </label>
          <input
            id="fork-new-id"
            required
            value={newId}
            onChange={(e) => setNewId(e.target.value)}
            placeholder="my-custom-drama-prompt"
            className="weft-well h-10 w-full rounded-xl px-3.5 font-mono text-xs"
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="fork-new-title"
            className="block text-[11px] font-medium text-[var(--text-secondary)]"
          >
            {t('templates.forkNewTitle')}
          </label>
          <input
            id="fork-new-title"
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
            disabled={!newId.trim() || submitting}
            data-testid="fork-submit-btn"
          >
            <GitFork className="h-3.5 w-3.5" />
            <span>{submitting ? (isZh ? '正在 Fork…' : 'Forking…') : t('templates.forkLocal')}</span>
          </Button>
        </div>
      </form>
    </Modal>
  )
}
