import { ArrowRight, GitMerge } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { useTagMergeT } from './tagMergeCopy'

export interface TagMergeConfirmDialogProps {
  open: boolean
  sources: string[]
  target: string
  busy?: boolean
  onCancel: () => void
  onConfirm: () => void
}

/**
 * Explicit confirmation before a tag merge. Merges rewrite every linked asset / task, so dropping
 * one tag card onto another (or submitting an inline merge target) only opens this dialog; nothing
 * hits `/api/v1/tags:merge` until the user confirms here.
 */
export function TagMergeConfirmDialog({
  open,
  sources,
  target,
  busy = false,
  onCancel,
  onConfirm,
}: TagMergeConfirmDialogProps) {
  const t = useTagMergeT()
  const uniqueSources = Array.from(new Set(sources.filter((s) => s && s !== target)))

  return (
    <Modal
      open={open}
      onClose={onCancel}
      title={
        <span className="inline-flex items-center gap-2">
          <GitMerge className="h-3.5 w-3.5 text-[var(--signal)]" />
          {t('tagMerge.title')}
        </span>
      }
      widthClass="max-w-md"
    >
      <div data-testid="tag-merge-confirm" className="space-y-4">
        <p className="text-xs leading-relaxed text-[var(--ink-2)]">
          {t('tagMerge.body', {
            sources: uniqueSources.map((s) => `#${s}`).join(', '),
            target,
          })}
        </p>

        <div className="flex flex-wrap items-center gap-1.5" aria-hidden>
          {uniqueSources.map((s) => (
            <span
              key={s}
              className="rounded-full border border-[var(--danger-border)] bg-[var(--danger-bg)] px-2 py-0.5 font-mono text-[11px] text-[var(--danger)] line-through"
            >
              #{s}
            </span>
          ))}
          <ArrowRight className="h-3.5 w-3.5 text-[var(--ink-3)]" />
          <span className="rounded-full bg-[var(--signal-bg)] px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--signal)]">
            #{target}
          </span>
        </div>

        <p className="text-[10.5px] text-[var(--ink-3)]">{t('tagMerge.irreversibleHint')}</p>

        <div className="flex items-center justify-end gap-2 border-t border-[var(--line)] pt-3">
          <Button
            size="sm"
            variant="ghost"
            data-testid="tag-merge-cancel"
            onClick={onCancel}
            disabled={busy}
          >
            {t('tagMerge.cancel')}
          </Button>
          <Button
            size="sm"
            variant="primary"
            data-testid="tag-merge-confirm-btn"
            onClick={onConfirm}
            loading={busy}
            autoFocus
          >
            {t('tagMerge.confirm')}
          </Button>
        </div>
      </div>
    </Modal>
  )
}

