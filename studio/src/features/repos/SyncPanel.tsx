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
import { useUIStore } from '../../state/ui'

interface SyncPanelProps {
  repo: RepoDTO
  readOnly?: boolean
  onDeleted: () => void
}

type ConfirmAction = 'git_pull' | 'git_push' | 'delete' | null

export function SyncPanel({ repo, readOnly = false, onDeleted }: SyncPanelProps) {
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
        title: `Dispatched ${kind} on ${repo.display_label}`,
        description: `Job ${job.id}`,
      })
      setConfirmAction(null)
    } catch (err) {
      pushToast({
        tone: 'error',
        title: `Failed to dispatch ${kind}`,
        description: err instanceof Error ? err.message : String(err),
      })
    } finally {
      setBusy(false)
    }
  }

  const handleConfirmDelete = async () => {
    setBusy(true)
    setDeleteError('')
    try {
      await deleteRepo(repo.id)
      pushToast({ tone: 'info', title: `Unregistered repository ${repo.display_label}` })
      setConfirmAction(null)
      onDeleted()
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      setDeleteError(msg)
      pushToast({ tone: 'error', title: 'Failed to remove repository', description: msg })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Button variant="secondary" size="xs" disabled={busy} onClick={() => void runJob('validate')}>
        <CheckCircle2 className="h-3 w-3" />
        Validate
      </Button>
      <Button
        variant="secondary"
        size="xs"
        disabled={busy || readOnly}
        onClick={() => void runJob('build')}
      >
        <Hammer className="h-3 w-3" />
        Build Catalog
      </Button>
      <Button
        variant="secondary"
        size="xs"
        disabled={busy || readOnly}
        onClick={() => setConfirmAction('git_pull')}
      >
        <ArrowDownToLine className="h-3 w-3" />
        Pull
      </Button>
      <Button
        variant="secondary"
        size="xs"
        disabled={busy || readOnly}
        onClick={() => setConfirmAction('git_push')}
      >
        <ArrowUpFromLine className="h-3 w-3" />
        Push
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
        Remove
      </Button>

      <Modal
        open={confirmAction !== null}
        onClose={() => !busy && setConfirmAction(null)}
        title={
          confirmAction === 'git_pull'
            ? `Confirm Git Pull (${repo.display_label})`
            : confirmAction === 'git_push'
              ? `Confirm Git Push (${repo.display_label})`
              : `Remove Repository (${repo.display_label})`
        }
        widthClass="max-w-md"
      >
        <div className="space-y-3 text-xs text-[var(--text-secondary)]">
          {confirmAction === 'git_pull' && (
            <p>
              Run a serialized <code>git_pull</code> job on repository{' '}
              <strong className="text-[var(--text-primary)]">{repo.id}</strong>? Active dirty
              drafts in Studio will be protected via conflict detection if upstream files change.
            </p>
          )}
          {confirmAction === 'git_push' && (
            <p>
              Push local commits from repository{' '}
              <strong className="text-[var(--text-primary)]">{repo.id}</strong> to its configured
              remote? Ensure catalog validation has passed first.
            </p>
          )}
          {confirmAction === 'delete' && (
            <>
              <p>
                Unregister <strong className="text-[var(--text-primary)]">{repo.display_label}</strong>{' '}
                (<code>{repo.id}</code>) from Weft? The working tree on disk will not be deleted
                destructively, and dirty workspaces are guarded by the daemon.
              </p>
              {deleteError && (
                <div className="rounded border border-[var(--danger-border)] bg-[var(--danger-bg)] p-2 text-[var(--danger)]">
                  {deleteError}
                </div>
              )}
            </>
          )}

          <div className="flex justify-end gap-2 border-t border-[var(--border-hairline)] pt-3">
            <Button variant="ghost" disabled={busy} onClick={() => setConfirmAction(null)}>
              Cancel
            </Button>
            {confirmAction === 'delete' ? (
              <Button variant="danger" disabled={busy} onClick={() => void handleConfirmDelete()}>
                {busy ? 'Removing…' : 'Confirm Remove'}
              </Button>
            ) : confirmAction ? (
              <Button
                variant="primary"
                disabled={busy}
                onClick={() => void runJob(confirmAction)}
              >
                {busy ? 'Dispatching…' : `Confirm ${confirmAction === 'git_pull' ? 'Pull' : 'Push'}`}
              </Button>
            ) : null}
          </div>
        </div>
      </Modal>
    </div>
  )
}
