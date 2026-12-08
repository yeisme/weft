import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Layers, LayoutGrid, Loader2, Tag, Trash2, X } from 'lucide-react'
import { canvasQueryKeys, createCanvasNode, deleteCanvasNode } from '../../api/endpoints/canvas'
import type { AssetDTO, AssetStage, BatchAssetsRequest } from '../../api/types.gen'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { emitWeftUndo } from './undoEvent'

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
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const inspectorOpen = useUIStore((s) => s.inspectorOpen)
  const rightDrawerMode = useUIStore((s) => s.rightDrawerMode)
  const rightDrawerPeeking = useUIStore((s) => s.rightDrawerPeeking)
  const inspectorTab = useUIStore((s) => s.inspectorTab)

  const [openPopover, setOpenPopover] = useState<DockPopover>(null)
  const [tagDraft, setTagDraft] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [sendingCanvas, setSendingCanvas] = useState(false)
  const dockRef = useRef<HTMLDivElement>(null)

  const count = selectedAssets.length
  const floatingAgentVisible = !(
    inspectorTab === 'ai' &&
    ((rightDrawerMode === 'pinned' && inspectorOpen) || rightDrawerPeeking)
  )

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

  const handleSendToCanvas = async () => {
    if (sendingCanvas || selectedAssets.length === 0) return
    setSendingCanvas(true)
    setOpenPopover(null)
    setConfirmDelete(false)
    try {
      const specs = selectedAssets.map((asset, idx) => ({
        board_id: 'default',
        kind: 'asset' as const,
        ref_id: asset.id,
        title: asset.title || asset.id,
        body_md: asset.summary || asset.excerpt || '',
        x: 120 + (idx % 4) * 288,
        y: 120 + Math.floor(idx / 4) * 232,
        w: 256,
        h: 196,
      }))
      let currentIds: string[] = []
      for (const spec of specs) {
        const node = await createCanvasNode(spec)
        currentIds.push(node.id)
      }
      void qc.invalidateQueries({ queryKey: canvasQueryKeys.board('default') })
      void qc.invalidateQueries({ queryKey: canvasQueryKeys.boards })
      pushToast({
        tone: 'success',
        title: t('library.batchAddedToCanvasToast', { count: currentIds.length }),
      })
      emitWeftUndo({
        label: t('library.batchUndoCanvasLabel', { count: currentIds.length }),
        undo: async () => {
          for (const id of currentIds) {
            await deleteCanvasNode(id)
          }
          void qc.invalidateQueries({ queryKey: canvasQueryKeys.board('default') })
          void qc.invalidateQueries({ queryKey: canvasQueryKeys.boards })
        },
        redo: async () => {
          const recreated: string[] = []
          for (const spec of specs) {
            const node = await createCanvasNode(spec)
            recreated.push(node.id)
          }
          currentIds = recreated
          void qc.invalidateQueries({ queryKey: canvasQueryKeys.board('default') })
          void qc.invalidateQueries({ queryKey: canvasQueryKeys.boards })
        },
      })
      onClearSelection()
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    } finally {
      setSendingCanvas(false)
    }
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

  return (
    <div
      className={`pointer-events-none absolute inset-x-0 z-[45] flex justify-center px-4 transition-all duration-200 ${
        floatingAgentVisible ? 'bottom-[68px]' : 'bottom-4'
      }`}
    >
      <div
        ref={dockRef}
        data-testid="library-batch-dock"
        data-offset={floatingAgentVisible ? 'above-agent' : 'bottom'}
        className="pointer-events-auto relative flex flex-wrap items-center gap-1.5 rounded-full border border-[var(--line-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs shadow-[var(--shadow-float)]"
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

        {/* Send to Spatial Canvas */}
        <button
          type="button"
          data-testid="batch-dock-canvas-btn"
          disabled={sendingCanvas}
          onClick={() => void handleSendToCanvas()}
          className="inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[11px] font-medium text-[var(--signal)] transition-colors hover:bg-[var(--signal-bg)] disabled:opacity-45 cursor-pointer"
        >
          {sendingCanvas ? (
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
