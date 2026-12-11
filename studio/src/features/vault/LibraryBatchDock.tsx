import { useEffect, useRef, useState } from 'react'
import { Download, Layers, LayoutGrid, Loader2, Tag, Trash2, X } from 'lucide-react'
import { useDockStack } from '../../components/ui/useDockStack'
import type { AssetDTO, AssetStage, BatchAssetsRequest } from '../../api/types.gen'
import { useI18n } from '../../i18n'
import { useM20VaultT } from '../../i18n/m20VaultCopy'
import { useUIStore } from '../../state/ui'
import { buildVaultExportZip, triggerBlobDownload } from './batchExportZip'
import { useSendAssetsToCanvas } from './useSendAssetsToCanvas'

const STAGES: readonly AssetStage[] = ['spark', 'curated', 'building', 'realized', 'monetized']

export interface LibraryBatchDockProps {
  selectedAssets: AssetDTO[]
  onRunBatch: (body: Omit<BatchAssetsRequest, 'asset_ids'>, label: string) => Promise<void>
  onClearSelection: () => void
}

type DockPopover = 'tag' | 'stage' | null

export function LibraryBatchDock({
  selectedAssets,
  onRunBatch,
  onClearSelection,
}: LibraryBatchDockProps) {
  const { t } = useI18n()
  const v = useM20VaultT()
  const pushToast = useUIStore((s) => s.pushToast)
  const inspectorOpen = useUIStore((s) => s.inspectorOpen)
  const rightDrawerMode = useUIStore((s) => s.rightDrawerMode)
  const rightDrawerPeeking = useUIStore((s) => s.rightDrawerPeeking)
  const inspectorTab = useUIStore((s) => s.inspectorTab)

  const [openPopover, setOpenPopover] = useState<DockPopover>(null)
  const [tagDraft, setTagDraft] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [zipProgress, setZipProgress] = useState<{ done: number; total: number } | null>(null)
  const dockRef = useRef<HTMLDivElement>(null)

  const count = selectedAssets.length
  // The Agent capsule hides while its AI panel is docked here, so the dock can drop to the bottom.
  const floatingAgentVisible = !(
    inspectorTab === 'ai' &&
    ((rightDrawerMode === 'pinned' && inspectorOpen) || rightDrawerPeeking)
  )
  // One shared dock stack decides the offset (above the Agent bar, the mini-player, or the bottom).
  const { batchDock } = useDockStack({ floatingAgentVisible })
  const { sending, sendToCanvas } = useSendAssetsToCanvas(onClearSelection)
  useEffect(() => {
    if (!openPopover && !confirmDelete) return
    const onPointerDown = (e: MouseEvent) => {
      if (!dockRef.current?.contains(e.target as Node)) {
        setOpenPopover(null)
        setConfirmDelete(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenPopover(null)
        setConfirmDelete(false)
      }
    }
    document.addEventListener('mousedown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [confirmDelete, openPopover])

  if (count < 2) return null

  const handleApplyTag = async (e: React.FormEvent) => {
    e.preventDefault()
    const clean = tagDraft.trim().replace(/^#/, '')
    if (!clean) return
    setTagDraft('')
    setOpenPopover(null)
    await onRunBatch({ add_tags: [clean] }, `+#${clean}`)
  }

  const handleApplyStage = async (stage: AssetStage) => {
    setOpenPopover(null)
    await onRunBatch({ stage }, t(`stage.${stage}` as const))
  }

  const handleDeleteClick = async () => {
    setOpenPopover(null)
    if (!confirmDelete) {
      setConfirmDelete(true)
      return
    }
    setConfirmDelete(false)
    await onRunBatch({ delete: true }, t('common.delete'))
  }

  const handleExportZip = async () => {
    if (zipProgress) return
    setOpenPopover(null)
    setConfirmDelete(false)
    setZipProgress({ done: 0, total: selectedAssets.length })
    try {
      const res = await buildVaultExportZip(selectedAssets, {
        note: v('zip.manifestNote'),
        onProgress: (done, total) => setZipProgress({ done, total }),
      })
      triggerBlobDownload(res.blob, res.filename)
      pushToast({ tone: 'success', title: v('zip.exportDone', { count: selectedAssets.length }) })
    } catch {
      pushToast({ tone: 'error', title: v('zip.exportFailed') })
    } finally {
      setZipProgress(null)
    }
  }

  return (
    <div
      className={`pointer-events-none absolute inset-x-0 flex justify-center px-4 transition-all duration-200 ${batchDock.className}`}
    >
      <div
        ref={dockRef}
        data-testid="library-batch-dock"
        data-offset={batchDock.offset}
        className="pointer-events-auto weft-dynamic-pill relative flex flex-wrap items-center gap-1.5 px-3 py-1.5 text-xs"
      >
        <span
          data-testid="batch-dock-count"
          className="inline-flex items-center rounded-full bg-[var(--bg-well)] px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[var(--ink)]"
        >
          {t('library.selectedCount', { count })}
        </span>

        <span className="h-3.5 w-px bg-[var(--line)]" />

        {/* Batch Tag Popover */}
        <div className="relative">
          <button
            type="button"
            data-testid="batch-dock-tag-btn"
            aria-expanded={openPopover === 'tag'}
            onClick={() => {
              setConfirmDelete(false)
              setOpenPopover((curr) => (curr === 'tag' ? null : 'tag'))
            }}
            className={`inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[11px] font-medium transition-colors cursor-pointer ${
              openPopover === 'tag'
                ? 'bg-[var(--bg-active)] text-[var(--ink)]'
                : 'text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
            }`}
          >
            <Tag className="h-3 w-3" />
            <span>{t('library.batchTagBtn')}</span>
          </button>

          {openPopover === 'tag' && (
            <form
              data-testid="batch-dock-tag-popover"
              onSubmit={(e) => void handleApplyTag(e)}
              className="absolute bottom-full left-0 z-[80] mb-2 flex w-60 items-center gap-1.5 rounded-[12px] border border-[var(--line-strong)] bg-[var(--bg-surface)] p-2 shadow-[var(--shadow-float)]"
            >
              <input
                autoFocus
                data-testid="batch-dock-tag-input"
                value={tagDraft}
                onChange={(e) => setTagDraft(e.target.value)}
                placeholder={t('library.batchTagPlaceholder')}
                className="h-7 min-w-0 flex-1 rounded-[7px] border border-[var(--line)] bg-[var(--bg-canvas)] px-2 text-[11px] text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--line-strong)] focus:outline-none"
              />
              <button
                type="submit"
                data-testid="batch-dock-tag-apply"
                disabled={!tagDraft.trim()}
                className="h-7 shrink-0 rounded-[7px] bg-[var(--accent)] px-2.5 text-[11px] font-medium text-[var(--accent-fg)] disabled:opacity-40 cursor-pointer"
              >
                {t('library.batchTagSubmit')}
              </button>
            </form>
          )}
        </div>

        {/* Batch Stage Popover */}
        <div className="relative">
          <button
            type="button"
            data-testid="batch-dock-stage-btn"
            aria-expanded={openPopover === 'stage'}
            onClick={() => {
              setConfirmDelete(false)
              setOpenPopover((curr) => (curr === 'stage' ? null : 'stage'))
            }}
            className={`inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[11px] font-medium transition-colors cursor-pointer ${
              openPopover === 'stage'
                ? 'bg-[var(--bg-active)] text-[var(--ink)]'
                : 'text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
            }`}
          >
            <Layers className="h-3 w-3" />
            <span>{t('library.batchStageBtn')}</span>
          </button>

          {openPopover === 'stage' && (
            <div
              data-testid="batch-dock-stage-popover"
              role="menu"
              className="absolute bottom-full left-0 z-[80] mb-2 w-40 rounded-[12px] border border-[var(--line-strong)] bg-[var(--bg-surface)] p-1 shadow-[var(--shadow-float)]"
            >
              {STAGES.map((st) => (
                <button
                  key={st}
                  type="button"
                  role="menuitem"
                  data-testid={`batch-dock-stage-${st}`}
                  onClick={() => void handleApplyStage(st)}
                  className="flex w-full items-center rounded-[8px] px-2.5 py-1.5 text-left text-[11px] font-medium text-[var(--ink)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  {t(`stage.${st}` as const)}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Batch Export ZIP */}
        <button
          type="button"
          data-testid="batch-dock-zip-btn"
          disabled={Boolean(zipProgress)}
          onClick={() => void handleExportZip()}
          className="inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[11px] font-medium text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] disabled:opacity-45 cursor-pointer"
        >
          {zipProgress ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : (
            <Download className="h-3 w-3" />
          )}
          <span>
            {zipProgress
              ? v('zip.exporting', { done: zipProgress.done, total: zipProgress.total })
              : v('zip.exportBtn')}
          </span>
        </button>

        {/* Send to Spatial Canvas */}
        <button
          type="button"
          data-testid="batch-dock-canvas-btn"
          disabled={sending}
          onClick={() => {
            setOpenPopover(null)
            setConfirmDelete(false)
            void sendToCanvas(selectedAssets)
          }}
          className="inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[11px] font-medium text-[var(--signal)] transition-colors hover:bg-[var(--signal-bg)] disabled:opacity-45 cursor-pointer"
        >
          {sending ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : (
            <LayoutGrid className="h-3 w-3" />
          )}
          <span>{t('library.batchSendToCanvas')}</span>
        </button>

        <span className="h-3.5 w-px bg-[var(--line)]" />

        {/* Batch Delete with 2-step confirmation + undo notice */}
        <button
          type="button"
          data-testid="batch-dock-delete-btn"
          title={t('library.batchDeleteUndoHint')}
          onClick={() => void handleDeleteClick()}
          className={`inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[11px] font-medium transition-colors cursor-pointer ${
            confirmDelete
              ? 'bg-[var(--danger)] text-white'
              : 'text-[var(--danger)] hover:bg-[var(--danger-bg)]'
          }`}
        >
          <Trash2 className="h-3 w-3" />
          <span>
            {confirmDelete
              ? t('library.batchDeleteConfirm', { count })
              : t('library.batchDeleteBtn')}
          </span>
        </button>

        {/* Clear Selection */}
        <button
          type="button"
          data-testid="batch-dock-clear-btn"
          title={t('library.deselect')}
          aria-label={t('library.deselect')}
          onClick={onClearSelection}
          className="inline-flex h-7 items-center gap-1 rounded-full px-2 text-[11px] text-[var(--ink-3)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">{t('library.deselect')}</span>
        </button>
      </div>
    </div>
  )
}
