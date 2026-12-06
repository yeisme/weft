import { useState } from 'react'
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  CheckCircle2,
  Hammer,
  Trash2,
} from 'lucide-react'
import { createJob } from '../../api/endpoints/jobs'
import { deleteRepo } from '../../api/endpoints/repos'
import type { RepoDTO } from '../../api/types.gen'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'

interface SyncPanelProps {
  repo: RepoDTO
  readOnly?: boolean
  onDeleted: () => void
}

type ConfirmAction = 'git_pull' | 'git_push' | 'delete' | null

export function SyncPanel({ repo, readOnly = false, onDeleted }: SyncPanelProps) {
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'
  const upsertJob = useUIStore((s) => s.upsertJob)
  const setJobsDrawerOpen = useUIStore((s) => s.setJobsDrawerOpen)
  const pushToast = useUIStore((s) => s.pushToast)

  const [confirmAction, setConfirmAction] = useState<ConfirmAction>(null)
  const [busy, setBusy] = useState(false)
  const [deleteError, setDeleteError] = useState('')

  const runJob = async (kind: 'validate' | 'build' | 'git_pull' | 'git_push') => {
    setBusy(true)
    try {
      const job = await createJob(repo.id, { kind })
      upsertJob(job)
      setJobsDrawerOpen(true)
      pushToast({
        tone: 'info',
        title: isZh ? `已启动任务 ${kind}` : `Dispatched ${kind} on ${repo.display_label}`,
        description: job.id,
      })
      setConfirmAction(null)
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    } finally {
      setBusy(false)
    }
  }

  const handleConfirmDelete = async () => {
    setBusy(true)
    setDeleteError('')
    try {
      await deleteRepo(repo.id)
      pushToast({
        tone: 'info',
        title: isZh ? `已移除仓库 ${repo.display_label}` : `Unregistered ${repo.display_label}`,
      })
      setConfirmAction(null)
      onDeleted()
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      setDeleteError(msg)
      pushToast({ tone: 'error', title: msg })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="secondary" size="xs" disabled={busy} onClick={() => void runJob('validate')}>
        <CheckCircle2 className="h-3 w-3" />
        {t('library.validate')}
      </Button>
      <Button
        variant="secondary"
        size="xs"
        disabled={busy || readOnly}
        onClick={() => void runJob('build')}
      >
        <Hammer className="h-3 w-3" />
        {t('library.buildCatalog')}
      </Button>
      <Button
        variant="secondary"
        size="xs"
        disabled={busy || readOnly}
        onClick={() => setConfirmAction('git_pull')}
      >
        <ArrowDownToLine className="h-3 w-3" />
        {isZh ? '拉取 (Pull)' : 'Pull'}
      </Button>
      <Button
        variant="secondary"
        size="xs"
        disabled={busy || readOnly}
        onClick={() => setConfirmAction('git_push')}
      >
        <ArrowUpFromLine className="h-3 w-3" />
        {isZh ? '推送 (Push)' : 'Push'}
      </Button>
      <Button
        variant="danger"
        size="xs"
        disabled={busy || readOnly}
        onClick={() => {
          setDeleteError('')
          setConfirmAction('delete')
        }}
      >
        <Trash2 className="h-3 w-3" />
        {isZh ? '取消注册' : 'Remove'}
      </Button>

      <Modal
        open={confirmAction !== null}
        onClose={() => !busy && setConfirmAction(null)}
        title={
          confirmAction === 'git_pull'
            ? isZh
              ? `确认拉取远程变更 (${repo.display_label})`
              : `Confirm Git Pull (${repo.display_label})`
            : confirmAction === 'git_push'
              ? isZh
                ? `确认推送本地提交 (${repo.display_label})`
                : `Confirm Git Push (${repo.display_label})`
              : isZh
                ? `取消注册仓库 (${repo.display_label})`
                : `Remove Repository (${repo.display_label})`
        }
        widthClass="max-w-md"
      >
        <div className="space-y-4 text-xs text-[var(--text-secondary)]">
          {confirmAction === 'git_pull' && (
            <p className="leading-relaxed">
              {isZh
                ? `将在仓库 ${repo.id} 上执行串行 git_pull 同步任务，未保存的草稿会受到冲突保护。`
                : `Run a serialized git_pull job on ${repo.id}? Unsaved drafts are protected by conflict detection.`}
            </p>
          )}
          {confirmAction === 'git_push' && (
            <p className="leading-relaxed">
              {isZh
                ? `将仓库 ${repo.id} 的本地提交推送至远端，请确保目录校验已通过。`
                : `Push local commits from ${repo.id} to its remote? Ensure validation has passed first.`}
            </p>
          )}
          {confirmAction === 'delete' && (
            <>
              <p className="leading-relaxed">
                {isZh
                  ? `从 Weft 取消注册「${repo.display_label}」？不会删除本地磁盘文件。`
                  : `Unregister ${repo.display_label} from Weft? Local files on disk are not deleted.`}
              </p>
              {deleteError && (
                <div className="rounded-xl bg-[var(--danger-bg)] p-3 text-[var(--danger)]">
                  {deleteError}
                </div>
              )}
            </>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" disabled={busy} onClick={() => setConfirmAction(null)}>
              {t('library.cancel')}
            </Button>
            {confirmAction === 'delete' ? (
              <Button variant="danger" disabled={busy} onClick={() => void handleConfirmDelete()}>
                {t('lightbox.confirm')}
              </Button>
            ) : confirmAction ? (
              <Button variant="primary" disabled={busy} onClick={() => void runJob(confirmAction)}>
                {t('lightbox.confirm')}
              </Button>
            ) : null}
          </div>
        </div>
      </Modal>
    </div>
  )
}
