import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, FolderPlus, Tag, Trash2, X, XCircle } from 'lucide-react'
import { batchAssets } from '../../api/endpoints/vault'
import type { BatchAssetsRequest, CollectionDTO } from '../../api/types.gen'
import { Button } from '../../components/ui/Button'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'

interface BulkActionBarProps {
  selectedIds: string[]
  collections: CollectionDTO[]
  readOnly?: boolean
  onClearSelection: () => void
  onCompleted: () => void
}

function parseTagInput(raw: string): { ns: string; value: string } | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  const idx = trimmed.indexOf(':')
  if (idx > 0 && idx < trimmed.length - 1) {
    return { ns: trimmed.slice(0, idx).trim(), value: trimmed.slice(idx + 1).trim() }
  }
  return { ns: 'tag', value: trimmed }
}

export function BulkActionBar({
  selectedIds,
  collections,
  readOnly = false,
  onClearSelection,
  onCompleted,
}: BulkActionBarProps) {
  const { t } = useI18n()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)

  const [busy, setBusy] = useState(false)
  const [tagMode, setTagMode] = useState(false)
  const [tagInput, setTagInput] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)

  if (selectedIds.length === 0) return null

  const runBatch = async (payload: Omit<BatchAssetsRequest, 'asset_ids'>, label: string) => {
    if (readOnly || busy) return
    setBusy(true)
    try {
      const res = await batchAssets({
        asset_ids: selectedIds,
        ...payload,
      })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultCollectionsAll })
      const okCount = (res.updated_ids?.length ?? 0) + (res.deleted_ids?.length ?? 0)
      const failCount = res.failed?.length ?? 0
      pushToast({
        tone: failCount > 0 ? 'warning' : 'success',
        title: `${label} (${okCount})`,
        description: failCount > 0 ? `${failCount} failed` : undefined,
      })
      setConfirmDelete(false)
      setTagMode(false)
      setTagInput('')
      onCompleted()
    } catch (err) {
      pushToast({
        tone: 'error',
        title: `Batch ${label} failed`,
        description: err instanceof Error ? err.message : String(err),
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      data-testid="vault-bulk-action-bar"
      className="weft-float fixed bottom-5 left-1/2 z-30 flex -translate-x-1/2 flex-wrap items-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-panel)]/95 px-3.5 py-2 text-xs backdrop-blur-md"
    >
      <span className="font-mono text-[11px] font-semibold text-[var(--info)]">
        {t('vault.bulkSelected', { count: selectedIds.length })}
      </span>

      <span className="h-4 w-px bg-[var(--border-hairline)]" />

      <Button
        size="xs"
        variant="secondary"
        disabled={readOnly || busy}
        onClick={() => void runBatch({ qa_status: 'approved' }, t('vault.bulkApprove'))}
      >
        <CheckCircle2 className="h-3 w-3 text-[var(--emerald)]" />
        {t('vault.bulkApprove')}
      </Button>

      <Button
        size="xs"
        variant="secondary"
        disabled={readOnly || busy}
        onClick={() => void runBatch({ qa_status: 'rejected' }, t('vault.bulkReject'))}
      >
        <XCircle className="h-3 w-3 text-[var(--danger)]" />
        {t('vault.bulkReject')}
      </Button>

      {tagMode ? (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            const parsed = parseTagInput(tagInput)
            if (parsed) {
              void runBatch({ add_tags: [parsed] }, `${t('vault.bulkTag')} ${parsed.ns}:${parsed.value}`)
            }
          }}
          className="flex items-center gap-1"
        >
          <input
            autoFocus
            value={tagInput}
            onChange={(e) => setTagInput(e.target.value)}
            placeholder={t('vault.bulkTagPlaceholder')}
            className="h-6 w-40 rounded border border-[var(--border-strong)] bg-[var(--bg-input)] px-2 font-mono text-[11px] text-[var(--text-primary)] focus:outline-none"
          />
          <Button type="submit" size="xs" variant="primary" disabled={busy || !tagInput.trim()}>
            OK
          </Button>
          <button
            type="button"
            onClick={() => setTagMode(false)}
            className="p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="h-3 w-3" />
          </button>
        </form>
      ) : (
        <Button
          size="xs"
          variant="secondary"
          disabled={readOnly || busy}
          onClick={() => setTagMode(true)}
        >
          <Tag className="h-3 w-3" />
          {t('vault.bulkTag')}
        </Button>
      )}

      {collections.length > 0 && (
        <div className="inline-flex items-center gap-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-1.5">
          <FolderPlus className="h-3 w-3 text-[var(--text-muted)]" />
          <select
            aria-label={t('vault.bulkAddKit')}
            disabled={readOnly || busy}
            defaultValue=""
            onChange={(e) => {
              const id = e.target.value
              e.target.value = ''
              if (id) void runBatch({ add_to_collection_id: id }, t('vault.bulkAddKit'))
            }}
            className="h-6 max-w-[130px] bg-transparent text-[11px] text-[var(--text-primary)] focus:outline-none cursor-pointer"
          >
            <option value="">{t('vault.bulkAddKit')}…</option>
            {collections.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
      )}

      {confirmDelete ? (
        <Button
          size="xs"
          variant="danger"
          disabled={readOnly || busy}
          onClick={() => void runBatch({ delete: true }, t('vault.bulkDelete'))}
        >
          <Trash2 className="h-3 w-3" />
          Confirm ({selectedIds.length})
        </Button>
      ) : (
        <Button
          size="xs"
          variant="ghost"
          disabled={readOnly || busy}
          onClick={() => setConfirmDelete(true)}
          className="text-[var(--danger)]"
        >
          <Trash2 className="h-3 w-3" />
          {t('vault.bulkDelete')}
        </Button>
      )}

      <span className="h-4 w-px bg-[var(--border-hairline)]" />

      <button
        type="button"
        onClick={onClearSelection}
        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
      >
        <X className="h-3 w-3" />
        {t('vault.bulkClear')}
      </button>
    </div>
  )
}
