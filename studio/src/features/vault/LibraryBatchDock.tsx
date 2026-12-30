import { useContext, useEffect, useRef, useState } from 'react'
import { Ellipsis, AtSign, Columns2, FolderInput, Layers, LayoutGrid, Loader2, Package, Tag, Trash2, X } from 'lucide-react'
import type { AssetDTO, AssetStage } from '../../api/types.gen'
import { useIsMobile } from '../../app/useIsMobile'
import { Popover } from '../../components/ui/Popover'
import { Tooltip } from '../../components/ui/Tooltip'
import { useDockStack } from '../../components/ui/useDockStack'
import { useI18n } from '../../i18n'
import { useGalleryCraftT } from '../../i18n/galleryCraftCopy'
import { useUIStore } from '../../state/ui'
import { mergeEntities } from '../ai/agentEntities'
import { AgentDraftContext, useAgentThreadDraft } from '../ai/useAgentThreadDraft'
import { assetMention } from './assetMention'
import { FolderPicker } from './folders/FolderPicker'
import { isEditableTarget } from './editable'
import { buildSelectedAgentEntities, packSelectedAssets, triggerZipDownload, type PackProgress } from './packSelectedAssets'
import { TagPicker } from './place/TagPicker'
import { useChange } from './place/useChange'
import { useTrash } from './trash/useTrash'
import { useSendAssetsToCanvas } from './useSendAssetsToCanvas'
import '../../components/page/page.css'
import './place/place.css'

const STAGES: readonly AssetStage[] = ['spark', 'curated', 'building', 'realized', 'monetized']
const RING_R = 5.5
const RING_C = 2 * Math.PI * RING_R
/** Anything that has to close before Escape lets go of the selection. */
const OPEN_ABOVE = '[data-popover-open="true"], [role="menu"], [data-testid="asset-lightbox"], [aria-modal="true"]'

export interface LibraryBatchDockProps {
  selectedAssets: AssetDTO[]
  /** Selected things it takes to show up. */
  from?: number
  onClearSelection: () => void
}

function PackProgressRing({ ratio }: { ratio: number }) {
  const clamped = Math.max(0.06, Math.min(1, ratio))
  return (
    <svg data-testid="pack-progress-ring" data-progress={Math.round(clamped * 100)} width="16" height="16" viewBox="0 0 14 14" aria-hidden="true" className="-rotate-90">
      <circle cx="7" cy="7" r={RING_R} fill="none" stroke="var(--line-strong)" strokeWidth="1.75" />
      <circle cx="7" cy="7" r={RING_R} fill="none" stroke="var(--signal)" strokeWidth="1.75" strokeLinecap="round" strokeDasharray={RING_C} strokeDashoffset={RING_C * (1 - clamped)} />
    </svg>
  )
}

/** What can be done with everything that is picked. The two things done most say their name, the rest are signs with a name on hover. */
export function LibraryBatchDock({ selectedAssets, from = 2, onClearSelection }: LibraryBatchDockProps) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const gc = useGalleryCraftT()
  const pushToast = useUIStore((s) => s.pushToast)
  const inspectorOpen = useUIStore((s) => s.inspectorOpen)
  const rightDrawerMode = useUIStore((s) => s.rightDrawerMode)
  const rightDrawerPeeking = useUIStore((s) => s.rightDrawerPeeking)
  const inspectorTab = useUIStore((s) => s.inspectorTab)
  const activeSessionId = useUIStore((s) => s.activeSessionId)
  const hasDraftCtx = Boolean(useContext(AgentDraftContext))
  const { setEntities } = useAgentThreadDraft(activeSessionId)
  const change = useChange()
  const trash = useTrash()

  const [open, setOpen] = useState<'tag' | 'stage' | 'folder' | 'more' | null>(null)
  const [packProgress, setPackProgress] = useState<PackProgress | null>(null)
  const mobile = useIsMobile()
  const moreRef = useRef<HTMLButtonElement>(null)
  const tagRef = useRef<HTMLButtonElement>(null)
  const stageRef = useRef<HTMLButtonElement>(null)
  const folderRef = useRef<HTMLButtonElement>(null)

  const count = selectedAssets.length
  const ids = selectedAssets.map((a) => a.id)
  const floatingAgentVisible = !(inspectorTab === 'ai' && ((rightDrawerMode === 'pinned' && inspectorOpen) || rightDrawerPeeking))
  const { batchDock } = useDockStack({ floatingAgentVisible })
  const { sending, sendToCanvas } = useSendAssetsToCanvas(onClearSelection)

  // Escape first closes what is open, then lets go of the selection.
  useEffect(() => {
    if (count < from) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !isEditableTarget(e.target) && !document.querySelector(OPEN_ABOVE)) onClearSelection()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [count, from, onClearSelection])

  if (count < from) return null
  const toggle = (what: NonNullable<typeof open>) => setOpen((now) => (now === what ? null : what))
  const close = () => setOpen(null)

  const handlePackZip = async () => {
    if (packProgress) return
    close()
    setPackProgress({ done: 0, total: count, ratio: 0.08 })
    try {
      const res = await packSelectedAssets(selectedAssets, { note: gc('pack.manifestNote'), onProgress: setPackProgress })
      if (res.bundledCount === 0 && res.totalCount > 0) return void pushToast({ tone: 'error', title: gc('pack.emptyBinaries') })
      triggerZipDownload(res.blob, res.filename)
      pushToast(res.failedCount > 0
        ? { tone: 'warning', title: gc('pack.partial', { bundled: res.bundledCount, total: res.totalCount, failed: res.failedCount }) }
        : { tone: 'success', title: gc('pack.done', { count: res.bundledCount }) })
    } catch {
      pushToast({ tone: 'error', title: gc('pack.failed') })
    } finally {
      setPackProgress(null)
    }
  }

  const handleSendToAgent = () => {
    close()
    const { sendAssetToAgent } = useUIStore.getState()
    if (hasDraftCtx) {
      setEntities((prev) => mergeEntities(prev, buildSelectedAgentEntities(selectedAssets)))
      sendAssetToAgent(ids[0])
    } else {
      sendAssetToAgent(ids[0], selectedAssets.map(assetMention).join(' '))
    }
  }
  const packing = packProgress && gc('pack.packing', { done: packProgress.done, total: packProgress.total })
  const discard = zh ? '移到回收站' : 'Move to trash'

  return (
    <div className={`pointer-events-none absolute inset-x-0 flex justify-center px-2.5 sm:px-4 ${batchDock.className}`}>
      <div data-testid="library-batch-dock" data-offset={batchDock.offset} role="toolbar" aria-label={t('library.selectedCount', { count })} className="weft-pick-bar">
        <span data-testid="batch-dock-count" className="weft-pick-count">{t('library.selectedCount', { count })}</span>
        <button aria-label={zh ? '标签' : 'Tag'} ref={tagRef} type="button" className="weft-tool" data-testid="batch-dock-tag-btn" aria-expanded={open === 'tag'} onClick={() => toggle('tag')}><Tag size={15} strokeWidth={1.8} aria-hidden="true" /><span>{zh ? '标签' : 'Tag'}</span></button>
        <button aria-label={zh ? '文件夹' : 'Folder'} ref={folderRef} type="button" className="weft-tool" data-testid="batch-dock-folder-btn" aria-expanded={open === 'folder'} onClick={() => toggle('folder')}><FolderInput size={16} strokeWidth={1.8} aria-hidden="true" /><span>{zh ? '文件夹' : 'Folder'}</span></button>
        <button aria-label={zh ? '状态' : 'Status'} ref={stageRef} type="button" className="weft-tool" data-testid="batch-dock-stage-btn" aria-haspopup="menu" aria-expanded={open === 'stage'} onClick={() => toggle('stage')}><Layers size={15} strokeWidth={1.8} aria-hidden="true" /><span>{zh ? '状态' : 'Status'}</span></button>
        <hr />
        {mobile ? <button type="button" ref={moreRef} className="weft-icon-btn" aria-label={zh ? '更多操作' : 'More actions'} aria-expanded={open === 'more'} onClick={() => toggle('more')}><Ellipsis size={16} /></button> : <>
        {count > 1 && <Tooltip label={zh ? '并排对照' : 'Compare'}><button type="button" className="weft-icon-btn" data-testid="batch-compare" aria-label={zh ? '并排对照' : 'Compare'} onClick={() => { close(); useUIStore.getState().openAssetComparison(selectedAssets) }}><Columns2 size={16} strokeWidth={1.8} /></button></Tooltip>}
        <Tooltip label={gc('pack.agentAria', { count })}><button type="button" className="weft-icon-btn" data-testid="batch-dock-agent-btn" aria-label={gc('pack.agentAria', { count })} onClick={handleSendToAgent}><AtSign size={16} strokeWidth={1.8} /></button></Tooltip>
        <Tooltip label={t('library.batchSendToCanvas')}><button type="button" className="weft-icon-btn" data-testid="batch-dock-canvas-btn" aria-label={t('library.batchSendToCanvas')} disabled={sending} onClick={() => { close(); void sendToCanvas(selectedAssets) }}>{sending ? <Loader2 size={16} className="animate-spin" /> : <LayoutGrid size={16} strokeWidth={1.8} />}</button></Tooltip>
        <Tooltip label={packing || gc('pack.btn')}><button type="button" className="weft-icon-btn" data-testid="batch-dock-zip-btn" aria-label={packing || gc('pack.btn')} disabled={Boolean(packProgress)} aria-busy={Boolean(packProgress)} onClick={() => void handlePackZip()}>{packProgress ? <PackProgressRing ratio={packProgress.ratio} /> : <Package size={16} strokeWidth={1.8} />}</button></Tooltip>
        </>}
        <Tooltip label={discard} keys={['⌘', '⌫']}><button type="button" className="weft-icon-btn" data-testid="batch-dock-delete-btn" aria-label={discard} onClick={() => void trash.put({ asset_ids: ids }, count === 1 ? selectedAssets[0].title : undefined)}><Trash2 size={16} strokeWidth={1.8} /></button></Tooltip>
        <hr />
        <Tooltip label={t('library.deselect')} keys={['Esc']}><button type="button" className="weft-icon-btn" data-testid="batch-dock-clear-btn" aria-label={t('library.deselect')} onClick={onClearSelection}><X size={16} strokeWidth={1.9} /></button></Tooltip>
      </div>
      <Popover open={mobile && open === 'more'} anchorRef={moreRef} onClose={close} name="batch-more" role="menu" label={zh ? '更多操作' : 'More actions'} side="top" width={216}>
        {count > 1 && <button role="menuitem" className="weft-menu-row" onClick={() => { close(); useUIStore.getState().openAssetComparison(selectedAssets) }}>{zh ? '并排对照' : 'Compare'}</button>}
        <button role="menuitem" className="weft-menu-row" onClick={handleSendToAgent}>{gc('pack.agentAria', { count })}</button>
        <button role="menuitem" className="weft-menu-row" disabled={sending} onClick={() => { close(); void sendToCanvas(selectedAssets) }}>{t('library.batchSendToCanvas')}</button>
        <button role="menuitem" className="weft-menu-row" disabled={Boolean(packProgress)} onClick={() => void handlePackZip()}>{packing || gc('pack.btn')}</button>
      </Popover>
      <TagPicker open={open === 'tag'} assets={selectedAssets} anchorRef={tagRef} onClose={close} side="top" testId="batch-dock-tag-popover" />
      <FolderPicker open={open === 'folder'} assets={selectedAssets} anchorRef={folderRef} onClose={close} align="start" side="top" testId="batch-dock-folder-popover" />
      <Popover open={open === 'stage'} anchorRef={stageRef} onClose={close} name="stage" role="menu" label={t('inspector.stage')} align="start" side="top" width={176} className="p-1.5" testId="batch-dock-stage-popover">
        {STAGES.map((stage) => <button key={stage} type="button" role="menuitem" className="weft-menu-row" data-testid={`batch-dock-stage-${stage}`} onClick={() => { close(); void change(ids, { stage }, t(`stage.${stage}` as const)) }}>{t(`stage.${stage}` as const)}</button>)}
      </Popover>
    </div>
  )
}
