import { useContext, useEffect, useRef, useState } from 'react'
import { AtSign, Columns2, FolderMinus, FolderPlus, Layers, LayoutGrid, Loader2, Package, Tag, Trash2, X } from 'lucide-react'
import type { AssetDTO, AssetStage, BatchAssetsRequest, CollectionDTO } from '../../api/types.gen'
import { useDockStack } from '../../components/ui/useDockStack'
import { useI18n } from '../../i18n'
import { useGalleryCraftT } from '../../i18n/galleryCraftCopy'
import { useUIStore } from '../../state/ui'
import { mergeEntities } from '../ai/agentEntities'
import { AgentDraftContext, useAgentThreadDraft } from '../ai/useAgentThreadDraft'
import { buildFolderPathOptions } from './folderTree'
import { isEditableTarget } from './gridMetrics'
import {
  buildSelectedAgentEntities,
  packSelectedAssets,
  triggerZipDownload,
  type PackProgress,
} from './packSelectedAssets'
import { MARQUEE_SETTLED_EVENT } from './useMarqueeSelection'
import { useSendAssetsToCanvas } from './useSendAssetsToCanvas'

const STAGES: readonly AssetStage[] = ['spark', 'curated', 'building', 'realized', 'monetized']
const RING_R = 5.5
const RING_C = 2 * Math.PI * RING_R

export interface LibraryBatchDockProps {
  selectedAssets: AssetDTO[]
  /** Selected things it takes to show up. */
  from?: number
  folders?: CollectionDTO[]
  activeFolderId?: string
  settledNonce?: number
  onRunBatch: (body: Omit<BatchAssetsRequest, 'asset_ids'>, label: string) => Promise<void>
  onClearSelection: () => void
}

type DockPopover = 'tag' | 'stage' | 'folder' | null

function PackProgressRing({ ratio }: { ratio: number }) {
  const clamped = Math.max(0.06, Math.min(1, ratio))
  return (
    <svg
      data-testid="pack-progress-ring"
      data-progress={Math.round(clamped * 100)}
      width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"
      className="h-3.5 w-3.5 shrink-0 -rotate-90"
    >
      <circle cx="7" cy="7" r={RING_R} fill="none" stroke="var(--line-strong)" strokeWidth="1.75" />
      <circle
        cx="7" cy="7" r={RING_R} fill="none" stroke="var(--signal)" strokeWidth="1.75"
        strokeLinecap="round" strokeDasharray={RING_C} strokeDashoffset={RING_C * (1 - clamped)}
      />
    </svg>
  )
}

export function LibraryBatchDock({
  selectedAssets,
  from = 2,
  folders = [],
  activeFolderId,
  settledNonce = 0,
  onRunBatch,
  onClearSelection,
}: LibraryBatchDockProps) {
  const { t, locale } = useI18n()
  const gc = useGalleryCraftT()
  const pushToast = useUIStore((s) => s.pushToast)
  const inspectorOpen = useUIStore((s) => s.inspectorOpen)
  const rightDrawerMode = useUIStore((s) => s.rightDrawerMode)
  const rightDrawerPeeking = useUIStore((s) => s.rightDrawerPeeking)
  const inspectorTab = useUIStore((s) => s.inspectorTab)
  const activeSessionId = useUIStore((s) => s.activeSessionId)
  const hasDraftCtx = Boolean(useContext(AgentDraftContext))
  const { setEntities } = useAgentThreadDraft(activeSessionId)

  const [openPopover, setOpenPopover] = useState<DockPopover>(null)
  const [tagDraft, setTagDraft] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [packProgress, setPackProgress] = useState<PackProgress | null>(null)
  const [justSettled, setJustSettled] = useState(false)
  const dockRef = useRef<HTMLDivElement>(null)

  const count = selectedAssets.length
  const floatingAgentVisible = !(
    inspectorTab === 'ai' &&
    ((rightDrawerMode === 'pinned' && inspectorOpen) || rightDrawerPeeking)
  )
  const { batchDock } = useDockStack({ floatingAgentVisible })
  const { sending, sendToCanvas } = useSendAssetsToCanvas(onClearSelection)

  useEffect(() => {
    let settleTimer: number | null = null
    let startRaf: number | null = null
    const pulse = () => {
      setJustSettled(true)
      if (settleTimer !== null) window.clearTimeout(settleTimer)
      settleTimer = window.setTimeout(() => setJustSettled(false), 280)
    }
    if (settledNonce > 0) startRaf = requestAnimationFrame(pulse)
    window.addEventListener(MARQUEE_SETTLED_EVENT, pulse)
    return () => {
      window.removeEventListener(MARQUEE_SETTLED_EVENT, pulse)
      if (startRaf !== null) cancelAnimationFrame(startRaf)
      if (settleTimer !== null) window.clearTimeout(settleTimer)
    }
  }, [settledNonce])

  useEffect(() => {
    if (!openPopover && !confirmDelete) return
    const onPointerDown = (e: MouseEvent) => {
      if (!dockRef.current?.contains(e.target as Node)) {
        setOpenPopover(null)
        setConfirmDelete(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setOpenPopover(null)
      setConfirmDelete(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [confirmDelete, openPopover])

  // Escape first closes what is open, then lets go of the selection.
  useEffect(() => {
    if (openPopover || confirmDelete || count < from) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || isEditableTarget(e.target)) return
      if (!document.querySelector('[data-popover-open="true"], [role="menu"], [data-testid="asset-lightbox"], [aria-modal="true"]')) onClearSelection()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [confirmDelete, count, from, onClearSelection, openPopover])

  if (count < from) return null
  // One thing is no batch.
  const word = (text: string) => (count === 1 ? text.replace('批量', '') : text)

  const dockBtn =
    'inline-flex min-h-7 items-center gap-1 rounded-[var(--radius-control-sm)] px-2.5 text-[11px] font-medium transition-colors cursor-pointer'
  const idleBtn = `${dockBtn} text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]`
  const tabBtn = (active: boolean) =>
    `${dockBtn} ${active ? 'bg-[var(--bg-active)] text-[var(--ink)]' : 'text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'}`
  const togglePop = (next: Exclude<DockPopover, null>) => {
    setConfirmDelete(false)
    setOpenPopover((curr) => (curr === next ? null : next))
  }

  const handleApplyTag = async (e: React.FormEvent) => {
    e.preventDefault()
    const clean = tagDraft.trim().replace(/^#/, '')
    if (!clean) return
    setTagDraft('')
    setOpenPopover(null)
    await onRunBatch({ add_tags: [clean] }, `+#${clean}`)
  }

  const handleDeleteClick = async () => {
    setOpenPopover(null)
    if (!confirmDelete) { setConfirmDelete(true); return }
    setConfirmDelete(false)
    await onRunBatch({ delete: true }, t('common.delete'))
  }

  const handlePackZip = async () => {
    if (packProgress) return
    setOpenPopover(null)
    setConfirmDelete(false)
    setPackProgress({ done: 0, total: selectedAssets.length, ratio: 0.08 })
    try {
      const res = await packSelectedAssets(selectedAssets, {
        note: gc('pack.manifestNote'),
        onProgress: setPackProgress,
      })
      if (res.bundledCount === 0 && res.totalCount > 0) {
        pushToast({ tone: 'error', title: gc('pack.emptyBinaries') })
        return
      }
      triggerZipDownload(res.blob, res.filename)
      if (res.failedCount > 0) {
        pushToast({
          tone: 'warning',
          title: gc('pack.partial', {
            bundled: res.bundledCount,
            total: res.totalCount,
            failed: res.failedCount,
          }),
        })
      } else {
        pushToast({ tone: 'success', title: gc('pack.done', { count: res.bundledCount }) })
      }
    } catch {
      pushToast({ tone: 'error', title: gc('pack.failed') })
    } finally {
      setPackProgress(null)
    }
  }

  const handleSendToAgent = () => {
    setOpenPopover(null)
    setConfirmDelete(false)
    if (hasDraftCtx) {
      setEntities((prev) => mergeEntities(prev, buildSelectedAgentEntities(selectedAssets)))
      useUIStore.getState().sendAssetToAgent(selectedAssets[0].id)
    } else {
      const refs = selectedAssets.map((a) => `weft://asset/${a.id}`).join(' ')
      useUIStore.getState().sendAssetToAgent(selectedAssets[0].id, refs)
    }
    pushToast({ tone: 'success', title: gc('pack.agentToast', { count: selectedAssets.length }) })
  }

  const popCls =
    'absolute bottom-full left-0 z-[80] mb-2 weft-popover rounded-[var(--radius-card)]'

  return (
    <div className={`pointer-events-none absolute inset-x-0 flex justify-center px-4 ${batchDock.className}`}>
      <div
        ref={dockRef}
        data-testid="library-batch-dock"
        data-offset={batchDock.offset}
        data-settled={justSettled ? 'true' : undefined}
        className={`pointer-events-auto at-card at-float weft-batch-dock relative flex flex-wrap items-center gap-1.5 px-3 py-1.5 text-xs ${
          justSettled ? 'ring-1 ring-[var(--signal-border)]' : ''
        }`}
      >
        <span
          data-testid="batch-dock-count"
          className="inline-flex items-center justify-center rounded-[var(--radius-control-sm)] bg-[var(--bg-well)] px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[var(--ink)]"
        >
          {t('library.selectedCount', { count })}
        </span>
        <span className="h-3.5 w-px bg-[var(--line)]" />

        {count > 1 && (
          <button
            type="button" data-testid="batch-compare"
            className="inline-flex min-h-7 items-center gap-1 rounded-md px-2 text-[11px] font-medium text-[var(--signal)] hover:bg-[var(--signal-bg)] cursor-pointer"
            onClick={() => { setOpenPopover(null); setConfirmDelete(false); useUIStore.getState().openAssetComparison(selectedAssets) }}
          >
            <Columns2 size={13} />
            {locale === 'zh-CN' ? '对照' : 'Compare'}
          </button>
        )}

        <div className="relative">
          <button type="button" data-testid="batch-dock-tag-btn" aria-expanded={openPopover === 'tag'} onClick={() => togglePop('tag')} className={tabBtn(openPopover === 'tag')}>
            <Tag className="h-3 w-3" /><span>{word(t('library.batchTagBtn'))}</span>
          </button>
          {openPopover === 'tag' && (
            <form data-testid="batch-dock-tag-popover" onSubmit={(e) => void handleApplyTag(e)} className={`${popCls} flex w-60 items-center gap-1.5 p-2`}>
              <input
                autoFocus data-testid="batch-dock-tag-input" value={tagDraft}
                onChange={(e) => setTagDraft(e.target.value)} placeholder={t('library.batchTagPlaceholder')}
                className="h-7 min-w-0 flex-1 weft-field rounded-[var(--radius-control-sm)] px-2 text-[11px] placeholder:text-[var(--ink-3)]"
              />
              <button type="submit" data-testid="batch-dock-tag-apply" disabled={!tagDraft.trim()} className="h-7 shrink-0 rounded-[7px] bg-[var(--accent)] px-2.5 text-[11px] font-medium text-[var(--accent-fg)] disabled:opacity-40 cursor-pointer">
                {t('library.batchTagSubmit')}
              </button>
            </form>
          )}
        </div>

        <div className="relative">
          <button type="button" data-testid="batch-dock-stage-btn" aria-expanded={openPopover === 'stage'} onClick={() => togglePop('stage')} className={tabBtn(openPopover === 'stage')}>
            <Layers className="h-3 w-3" /><span>{word(t('library.batchStageBtn'))}</span>
          </button>
          {openPopover === 'stage' && (
            <div data-testid="batch-dock-stage-popover" role="menu" className={`${popCls} w-40 p-1`}>
              {STAGES.map((st) => (
                <button
                  key={st} type="button" role="menuitem" data-testid={`batch-dock-stage-${st}`}
                  onClick={() => { setOpenPopover(null); void onRunBatch({ stage: st }, t(`stage.${st}` as const)) }}
                  className="flex w-full items-center rounded-[8px] px-2.5 py-1.5 text-left text-[11px] font-medium text-[var(--ink)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  {t(`stage.${st}` as const)}
                </button>
              ))}
            </div>
          )}
        </div>

        {folders.length > 0 && (
          <div className="relative">
            <button type="button" data-testid="batch-dock-folder-btn" aria-expanded={openPopover === 'folder'} onClick={() => togglePop('folder')} className={tabBtn(openPopover === 'folder')}>
              <FolderPlus className="h-3 w-3" /><span>{t('folder.addToFolder')}</span>
            </button>
            {openPopover === 'folder' && (
              <div data-testid="batch-dock-folder-popover" role="menu" className={`${popCls} max-h-56 w-52 overflow-y-auto p-1`}>
                {buildFolderPathOptions(folders).map((opt) => (
                  <button
                    key={opt.value} type="button" role="menuitem"
                    onClick={() => { setOpenPopover(null); void onRunBatch({ add_collection_id: opt.value }, opt.pathLabel) }}
                    className="flex w-full items-center truncate rounded-[8px] px-2.5 py-1.5 text-left text-[11px] font-medium text-[var(--ink)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <span className="truncate">{opt.label}</span>
                  </button>
                ))}
                {activeFolderId && (
                  <button
                    type="button" role="menuitem"
                    onClick={() => { setOpenPopover(null); void onRunBatch({ remove_collection_id: activeFolderId }, t('folder.removeAsset')) }}
                    className="mt-1 flex w-full items-center gap-1.5 border-t border-[var(--line)] px-2.5 pt-2 pb-1.5 text-left text-[11px] font-medium text-[var(--danger)] transition-colors hover:bg-[var(--danger-bg)] cursor-pointer"
                  >
                    <FolderMinus className="h-3 w-3" /><span>{t('folder.removeAsset')}</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        <button
          type="button" data-testid="batch-dock-zip-btn" disabled={Boolean(packProgress)} aria-busy={Boolean(packProgress)}
          onClick={() => void handlePackZip()} className={`${idleBtn} disabled:opacity-60`}
        >
          {packProgress ? <PackProgressRing ratio={packProgress.ratio} /> : <Package className="h-3 w-3" />}
          <span className="tabular-nums">
            {packProgress ? gc('pack.packing', { done: packProgress.done, total: packProgress.total }) : gc('pack.btn')}
          </span>
        </button>

        <button
          type="button" data-testid="batch-dock-canvas-btn" disabled={sending}
          onClick={() => { setOpenPopover(null); setConfirmDelete(false); void sendToCanvas(selectedAssets) }}
          className={`${dockBtn} text-[var(--signal)] hover:bg-[var(--signal-bg)] disabled:opacity-45`}
        >
          {sending ? <Loader2 className="h-3 w-3 animate-spin" /> : <LayoutGrid className="h-3 w-3" />}
          <span>{t('library.batchSendToCanvas')}</span>
        </button>

        <button type="button" data-testid="batch-dock-agent-btn" aria-label={gc('pack.agentAria', { count })} onClick={handleSendToAgent} className={idleBtn}>
          <AtSign className="h-3 w-3" /><span>{gc('pack.agentBtn')}</span>
        </button>

        <span className="h-3.5 w-px bg-[var(--line)]" />

        <button
          type="button" data-testid="batch-dock-delete-btn" aria-label={t('library.batchDeleteUndoHint')}
          onClick={() => void handleDeleteClick()}
          className={`${dockBtn} ${confirmDelete ? 'bg-[var(--danger)] text-[var(--accent-fg)]' : 'text-[var(--danger)] hover:bg-[var(--danger-bg)]'}`}
        >
          <Trash2 className="h-3 w-3" />
          <span>{confirmDelete ? t('library.batchDeleteConfirm', { count }) : word(t('library.batchDeleteBtn'))}</span>
        </button>

        <button
          type="button" data-testid="batch-dock-clear-btn" aria-label={t('library.deselect')} onClick={onClearSelection}
          className={`${dockBtn} text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]`}
        >
          <X className="h-3.5 w-3.5" /><span>{t('library.deselect')}</span>
        </button>
      </div>
    </div>
  )
}
