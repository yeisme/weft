import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowLeft, ChevronDown, RotateCcw } from 'lucide-react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import type { AutoClearDays, TrashFolderDTO } from '../../../api/endpoints/trash'
import type { AssetDTO } from '../../../api/types.gen'
import { InspectorContent } from '../../../app/InspectorSelection'
import { TrashGlyph } from '../../../components/icons/places'
import { AsyncState } from '../../../components/ui/AsyncState'
import { Button } from '../../../components/ui/Button'
import { ContextMenu, useContextMenu } from '../../../components/ui/ContextMenu'
import { useI18n } from '../../../i18n'
import { ago } from '../../../i18n/ago'
import { useUIStore } from '../../../state/ui'
import { markInternalDragEnd, markInternalDragStart } from '../dragPayload'
import { beginDrag } from '../dragSession'
import { fileSize } from '../FileCard'
import { FolderPocket } from '../folders/FolderPocket'
import { isEditableTarget } from '../gridMetrics'
import { LibraryLightboxHost } from '../LibraryLightboxHost'
import { ObjectWall } from '../objects/ObjectWall'
import { TrashDockBar } from './TrashDockBar'
import { TrashPanel } from './TrashPanel'
import { askDestroy } from './useEmptyTrash'
import { useTrash } from './useTrash'
import { useTrashPages } from './useTrashPages'
import './trash.css'

const CLEAR: readonly AutoClearDays[] = [0, 7, 30, 90]
const none = () => {}

/** What was thrown away, newest first. Everything here can be looked at, put back, or deleted for good. */
export function TrashPage() {
  const zh = useI18n().locale === 'zh-CN'
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const inside = params.get('in') ?? undefined
  const readOnly = useUIStore((s) => s.daemonReadonly)
  const { query, items, folders, about, loadAhead } = useTrashPages(inside)
  const trash = useTrash()
  const [picked, setPicked] = useState<string[]>([])
  const [pickedFolders, setPickedFolders] = useState<string[]>([])
  const [look, setLook] = useState<string | null>(null)
  const clearMenu = useContextMenu()
  const menu = useContextMenu<{ assets: string[]; folders: string[] }>()

  const byId = useMemo(() => new Map(items.map((item) => [item.id, item])), [items])
  const assets = useMemo(() => items.map((item) => item.asset), [items])
  // What has gone in the meantime cannot stay picked.
  const chosen = picked.filter((id) => byId.has(id))
  const chosenFolders = folders.filter((folder) => pickedFolders.includes(folder.id))
  const count = chosen.length + chosenFolders.length

  const pick = useCallback((ids: string[], folderIds: string[] = []) => { setPicked(ids); setPickedFolders(folderIds) }, [])
  const nameOf = (ids: string[], some: TrashFolderDTO[]) => (ids.length + some.length === 1 ? byId.get(ids[0])?.title ?? some[0]?.name : undefined)
  const putBack = (ids: string[], some: TrashFolderDTO[]) => { pick([]); void trash.restore({ asset_ids: ids, folder_ids: some.map((f) => f.id) }, nameOf(ids, some)) }
  const destroy = (ids: string[], some: TrashFolderDTO[]) => askDestroy({ assetIds: ids, folderIds: some.map((f) => f.id), name: nameOf(ids, some) })
  const restoreOne = trash.restore

  // ⌘⌫ puts back, as in the Finder. With ⌥ it deletes for good, with ⇧ it empties the whole trash.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isEditableTarget(e.target) || document.querySelector('[role="dialog"][aria-modal="true"], [data-popover-open="true"]')) return
      const mod = e.metaKey || e.ctrlKey
      if (mod && e.key === 'Backspace' && !readOnly) {
        e.preventDefault()
        if (e.shiftKey) return askDestroy({ all: true })
        if (count) return e.altKey ? destroy(chosen, chosenFolders) : putBack(chosen, chosenFolders)
      }
      if (mod && e.key.toLowerCase() === 'a' && !(e.target instanceof Element && e.target.closest('aside'))) { e.preventDefault(); pick(items.map((item) => item.id), folders.map((f) => f.id)) }
      if (e.key === 'Escape' && count) pick([])
      if (e.key === ' ' && chosen.length === 1 && !look) { e.preventDefault(); setLook(chosen[0]) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const place = useMemo(() => ({
    trashed: true,
    note: (asset: AssetDTO) => ago(byId.get(asset.id)?.deleted_at, zh),
    action: { label: zh ? '放回原处' : 'Put back', icon: <RotateCcw className="h-3.5 w-3.5" />, run: (asset: AssetDTO) => void restoreOne({ asset_ids: [asset.id] }, asset.title) },
  }), [byId, restoreOne, zh])

  const pockets = folders.length > 0 && (
    <div className="weft-pockets" data-testid="trash-folders">
      {folders.map((folder) => (
        <FolderPocket key={folder.id} testId={`trash-folder-${folder.id}`} name={folder.name} color={folder.color} smart={folder.kind === 'smart'} pictures={folder.preview_urls}
          note={[ago(folder.deleted_at, zh), folder.asset_count > 0 && (zh ? `连同 ${folder.asset_count} 个素材` : `with ${folder.asset_count} items`)].filter(Boolean).join(' · ')}
          label={`${zh ? '文件夹' : 'Folder'} ${folder.name}`} picked={pickedFolders.includes(folder.id)}
          onPick={(e) => (e.metaKey || e.ctrlKey || e.shiftKey ? setPickedFolders((was) => (was.includes(folder.id) ? was.filter((id) => id !== folder.id) : [...was, folder.id])) : pick([], [folder.id]))}
          onOpen={() => { if (folder.asset_count + folder.folder_count > 0) navigate(`/trash?in=${encodeURIComponent(folder.id)}`) }}
          onContextMenu={(e) => { const all = pickedFolders.includes(folder.id); if (!all) pick([], [folder.id]); menu.openMenu(e, all ? { assets: chosen, folders: pickedFolders } : { assets: [], folders: [folder.id] }) }}
          draggable={!readOnly} onDragEnd={markInternalDragEnd}
          onDragStart={(e) => {
            markInternalDragStart()
            e.dataTransfer.setData('text/plain', folder.name)
            e.dataTransfer.effectAllowed = 'move'
            beginDrag({ kind: 'trashed', assetIds: [], folderIds: [folder.id] })
          }} />
      ))}
    </div>
  )

  const of = menu.menu.data ?? { assets: [], folders: [] }
  const ofFolders = folders.filter((f) => of.folders.includes(f.id))
  const at = look ? assets.findIndex((asset) => asset.id === look) : -1
  const days = (about?.auto_clear_days ?? 0) as AutoClearDays
  const clearName = (n: AutoClearDays) => (n === 0 ? (zh ? '从不' : 'Never') : zh ? `${n} 天后` : `After ${n} days`)
  const nothing = query.isSuccess && !items.length && !folders.length

  return (
    <div className="relative flex h-full min-h-0 flex-col bg-[var(--bg-canvas)]" data-testid="trash-page">
      {!nothing && about && (
        <div className="weft-library-bar">
          <div className="flex min-w-0 items-center gap-2 text-[13px] text-[var(--ink-3)]">
            {inside ? (
              <button type="button" className="weft-tool" onClick={() => navigate('/trash')}><ArrowLeft className="h-4 w-4" /><span>{zh ? '回收站' : 'Trash'}</span></button>
            ) : (
              <span data-testid="trash-numbers" className="truncate">{[zh ? `${about.entry_count.toLocaleString()} 项` : `${about.entry_count.toLocaleString()} item${about.entry_count === 1 ? '' : 's'}`, about.frees_bytes > 0 && (zh ? `占 ${fileSize(about.frees_bytes)}` : fileSize(about.frees_bytes))].filter(Boolean).join(' · ')}</span>
            )}
          </div>
          {!inside && !readOnly && (
            <div className="library-tools">
              <button type="button" className="weft-tool" data-testid="trash-auto-clear" aria-haspopup="menu" onClick={(e) => { const box = e.currentTarget.getBoundingClientRect(); clearMenu.openAt(box.left, box.bottom + 5) }}>
                <span className="text-[var(--ink-3)]">{zh ? '自动清除' : 'Clear by itself'}</span><span>{clearName(days)}</span><ChevronDown className="h-3.5 w-3.5" />
              </button>
              <button type="button" className="weft-tool" data-testid="trash-restore-all" onClick={() => void trash.restore({ all: true })}>{zh ? '全部放回' : 'Put all back'}</button>
              <Button size="sm" variant="secondary" data-testid="trash-empty-all" onClick={() => askDestroy({ all: true })}>{zh ? '清空回收站' : 'Empty the trash'}</Button>
            </div>
          )}
        </div>
      )}

      <AsyncState isLoading={query.isLoading} error={query.isError && !items.length ? query.error : undefined} onRetry={() => void query.refetch()} className="flex-1">
        {nothing ? (
          <div data-testid="trash-nothing" className="flex flex-1 flex-col items-center justify-center gap-2 px-8 pb-40 text-center">
            <TrashGlyph size={72} className="mb-2 text-[var(--ink-3)]" style={{ '--ground': 'var(--bg-canvas)' } as React.CSSProperties} />
            <h2 className="text-[17px] leading-6 font-semibold text-[var(--ink)]">{inside ? (zh ? '这个文件夹里没有东西跟着进来' : 'Nothing went along with this folder') : zh ? '回收站是空的' : 'The trash is empty'}</h2>
            <p className="max-w-[340px] text-[14px] leading-[22px] text-[var(--ink-2)]">{zh ? '把素材或文件夹拖到左下角就会进来，也可以选中后按 ⌘⌫。放回来之前，它们都不会丢。' : 'Drag assets or folders to the bottom left, or press ⌘⌫. Nothing is lost until you delete it here.'}</p>
          </div>
        ) : items.length ? (
          <ObjectWall items={assets} scope={inside ?? 'trash'} place={place} selectedAssetId={chosen.length === 1 ? chosen[0] : null} selectedAssetIds={chosen.length > 1 ? chosen : []}
            onSelectAsset={(asset) => pick([asset.id])} onOpenAsset={(asset) => setLook(asset.id)} onPickMany={(ids) => pick(ids)}
            onToggleCheck={(id) => setPicked((was) => (was.includes(id) ? was.filter((one) => one !== id) : [...was, id]))}
            onContextMenuAsset={(e, asset) => { const all = chosen.includes(asset.id); if (!all) pick([asset.id]); menu.openMenu(e, all ? { assets: chosen, folders: pickedFolders } : { assets: [asset.id], folders: [] }) }}
            onColumnsChange={none} onNearEnd={loadAhead} header={pockets || undefined} />
        ) : <div className="obj-wall">{pockets}</div>}
      </AsyncState>

      {count > 1 && !readOnly && <TrashDockBar count={count} onPutBack={() => putBack(chosen, chosenFolders)} onDestroy={() => destroy(chosen, chosenFolders)} onClear={() => pick([])} />}

      <ContextMenu open={clearMenu.menu.open} x={clearMenu.menu.x} y={clearMenu.menu.y} onClose={clearMenu.closeMenu} ariaLabel={zh ? '自动清除' : 'Clear by itself'} testId="trash-clear-menu"
        items={CLEAR.map((n) => ({ id: String(n), label: clearName(n), checked: n === days, onSelect: () => void trash.clearAfter(n) }))} />
      <ContextMenu open={menu.menu.open} x={menu.menu.x} y={menu.menu.y} onClose={menu.closeMenu} ariaLabel={zh ? '操作' : 'Actions'} testId="trash-item-menu"
        items={[
          { id: 'look', label: zh ? '快速查看' : 'Quick Look', shortcut: zh ? '空格' : 'Space', disabled: of.assets.length !== 1 || of.folders.length > 0, onSelect: () => setLook(of.assets[0]) },
          { id: 'back', label: zh ? '放回原处' : 'Put back', icon: <RotateCcw size={15} />, shortcut: '⌘⌫', disabled: readOnly, onSelect: () => putBack(of.assets, ofFolders) },
          { id: 'line', divider: true },
          { id: 'destroy', label: zh ? '永久删除…' : 'Delete for good…', icon: <TrashGlyph size={16} state="open" />, shortcut: '⌥⌘⌫', danger: true, disabled: readOnly, onSelect: () => destroy(of.assets, ofFolders) },
        ]} />
      <InspectorContent title={zh ? '回收站' : 'Trash'} activate={false}>
        <TrashPanel items={chosen.map((id) => byId.get(id)!)} folders={chosenFolders} about={about} readOnly={readOnly}
          onPutBack={() => putBack(chosen, chosenFolders)} onDestroy={() => destroy(chosen, chosenFolders)} onLook={(id) => setLook(id)} />
      </InspectorContent>
      <LibraryLightboxHost asset={at >= 0 ? assets[at] : undefined} siblings={assets} total={about?.total} selectedAssets={[]} readOnly query=""
        onClose={() => setLook(null)} onPrev={() => setLook(assets[Math.max(0, at - 1)]?.id ?? null)} onNext={() => setLook(assets[Math.min(assets.length - 1, at + 1)]?.id ?? null)}
        onSelectAssetId={setLook} onQuickQA={none} onQuickRate={none} onUpdated={none} onDeleted={none} onExitToQuery={none} />
    </div>
  )
}
