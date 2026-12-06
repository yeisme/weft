import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, FolderPlus, Tag, Trash2, X, XCircle } from 'lucide-react'
import { batchAssets } from '../../api/endpoints/vault'
import type { BatchAssetsRequest, CollectionDTO } from '../../api/types.gen'
import { CustomSelect, type CustomSelectOption } from '../../components/ui/CustomSelect'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'

function parseTagInput(raw: string): { ns: string; value: string } | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  const idx = trimmed.indexOf(':')
  if (idx > 0 && idx < trimmed.length - 1) {
    return { ns: trimmed.slice(0, idx).trim(), value: trimmed.slice(idx + 1).trim() }
  }
  return { ns: 'tag', value: trimmed }
}

interface VaultBulkDockProps {
  selectedIds: string[]
  collections: CollectionDTO[]
  readOnly: boolean
  onClearSelection: () => void
  onCompleted: () => void
}

export function VaultBulkDock({
  selectedIds,
  collections,
  readOnly,
  onClearSelection,
  onCompleted,
}: VaultBulkDockProps) {
  const { locale, t } = useI18n()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)

  const [busy, setBusy] = useState(false)
  const [tagMode, setTagMode] = useState(false)
  const [tagInput, setTagInput] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)

  const bulkCollectionOptions: CustomSelectOption[] = collections.map((c) => ({
    value: c.id,
    label: c.name,
  }))

  const runBatch = async (payload: Omit<BatchAssetsRequest, 'asset_ids'>, label: string) => {
    if (readOnly || busy || selectedIds.length === 0) return
    setBusy(true)
    try {
      const res = await batchAssets({ asset_ids: selectedIds, ...payload })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultCollectionsAll })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultFacets })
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
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      data-testid="vault-bulk-dock"
      className="weft-glass weft-float flex items-center gap-1.5 rounded-full p-1.5 text-xs whitespace-nowrap"
    >
      <span className="rounded-full bg-[var(--accent)] px-3.5 py-1.5 font-medium text-[var(--accent-fg)] tabular-nums">
        {t('vault.bulkSelected', { count: selectedIds.length })}
      </span>

      <button
        type="button"
        disabled={readOnly || busy}
        onClick={() => void runBatch({ qa_status: 'approved' }, t('vault.bulkApprove'))}
        className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)]/75 disabled:opacity-40 cursor-pointer"
      >
        <CheckCircle2 className="h-3.5 w-3.5 text-[var(--emerald)]" />
        <span>{t('vault.bulkApprove')}</span>
      </button>

      <button
        type="button"
        disabled={readOnly || busy}
        onClick={() => void runBatch({ qa_status: 'rejected' }, t('vault.bulkReject'))}
        className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)]/75 disabled:opacity-40 cursor-pointer"
      >
        <XCircle className="h-3.5 w-3.5 text-[var(--danger)]" />
        <span>{t('vault.bulkReject')}</span>
      </button>

      {tagMode ? (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            const parsed = parseTagInput(tagInput)
            if (parsed) {
              void runBatch(
                { add_tags: [parsed] },
                `${t('vault.bulkTag')} ${parsed.ns}:${parsed.value}`,
              )
            }
          }}
          className="flex items-center gap-1"
        >
          <input
            autoFocus
            value={tagInput}
            onChange={(e) => setTagInput(e.target.value)}
            placeholder={t('vault.bulkTagPlaceholder')}
            className="weft-well h-7 w-40 rounded-full px-3 font-mono text-[11px]"
          />
          <button
            type="submit"
            disabled={busy || !tagInput.trim()}
            className="rounded-full bg-[var(--accent)] px-2.5 py-1 text-[11px] font-medium text-[var(--accent-fg)] disabled:opacity-40 cursor-pointer"
          >
            {locale === 'zh-CN' ? '确定' : 'OK'}
          </button>
          <button
            type="button"
            onClick={() => setTagMode(false)}
            className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </form>
      ) : (
        <button
          type="button"
          disabled={readOnly || busy}
          onClick={() => setTagMode(true)}
          className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)]/75 hover:text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
        >
          <Tag className="h-3.5 w-3.5" />
          <span>{t('vault.bulkTag')}</span>
        </button>
      )}

      {collections.length > 0 && (
        <CustomSelect
          variant="compact"
          placement="top"
          value=""
          disabled={readOnly || busy}
          options={bulkCollectionOptions}
          placeholder={t('vault.bulkAddKit')}
          leadingIcon={<FolderPlus className="h-3.5 w-3.5" />}
          ariaLabel={t('vault.bulkAddKit')}
          onChange={(id) => {
            if (id) void runBatch({ add_to_collection_id: id }, t('vault.bulkAddKit'))
          }}
          className="w-32"
        />
      )}

      {confirmDelete ? (
        <button
          type="button"
          disabled={readOnly || busy}
          onClick={() => void runBatch({ delete: true }, t('vault.bulkDelete'))}
          className="inline-flex items-center gap-1 rounded-full bg-[var(--danger-bg)] px-3 py-1.5 font-medium text-[var(--danger)] cursor-pointer"
        >
          <Trash2 className="h-3.5 w-3.5" />
          <span>{t('vault.bulkConfirmDelete', { count: selectedIds.length })}</span>
        </button>
      ) : (
        <button
          type="button"
          disabled={readOnly || busy}
          onClick={() => setConfirmDelete(true)}
          className="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[var(--danger)] transition-colors hover:bg-[var(--danger-bg)] disabled:opacity-40 cursor-pointer"
        >
          <Trash2 className="h-3.5 w-3.5" />
          <span>{t('vault.bulkDelete')}</span>
        </button>
      )}

      <span className="mx-0.5 h-4 w-px bg-[var(--border-strong)]" />

      <button
        type="button"
        onClick={() => {
          setConfirmDelete(false)
          setTagMode(false)
          onClearSelection()
        }}
        className="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)]/75 hover:text-[var(--text-primary)] cursor-pointer"
      >
        <X className="h-3.5 w-3.5" />
        <span>{t('vault.bulkClear')}</span>
      </button>
    </div>
  )
}
