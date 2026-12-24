import { useEffect, useMemo, useRef, useState, type DragEvent, type PointerEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { formatActionError } from '../../../api/errorMessage'
import { resolveAssetMediaUrl } from '../../../api/endpoints/vault'
import type { AssetDTO, CollectionDTO } from '../../../api/types.gen'
import { useI18n } from '../../../i18n'
import { useUIStore } from '../../../state/ui'
import { ASSET_ID_MIME, ASSET_IDS_MIME, readDraggedAssetIds } from '../dragPayload'
import { extractFolderPreviewIds } from '../FanningFolderCard'
import { fileAssetsIntoFolder } from '../folderUndo'
import { DrawerLabel, OpenDrawer, type OpenDrawerProps } from './OpenDrawer'
import './cabinet.css'

export interface DrawerCabinetProps {
  folders: CollectionDTO[]
  readOnly?: boolean
  onOpenAsset: (asset: AssetDTO) => void
  /** Show a folder on the wall. */
  onSpread: (folderId: string) => void
}

/** Pulling a drawer this far, in pixels, opens it. */
const REACH = 190

/** The library as a card cabinet: a drawer for every folder. Pull one towards you, by hand or with Enter. */
export function DrawerCabinet({ folders, readOnly = false, onOpenAsset, onSpread }: DrawerCabinetProps) {
  const { t } = useI18n()
  const qc = useQueryClient()
  const room = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState<Pick<OpenDrawerProps, 'folder' | 'slot' | 'from'> | null>(null)
  const [over, setOver] = useState('')
  const pull = useRef<{ id: string; y: number; by: number } | null>(null)
  const top = useMemo(() => folders.filter((f) => !f.parent_id), [folders])
  // The front is hidden while its drawer is out, so it can only take the focus back once the drawer is in.
  const front = useRef<HTMLElement | null>(null)
  useEffect(() => { if (!open) front.current?.focus({ preventScroll: true }) }, [open])

  const start = (folder: CollectionDTO, el: HTMLElement, from: number) => {
    const stage = room.current?.getBoundingClientRect()
    const box = el.getBoundingClientRect()
    front.current = el
    if (stage) setOpen({ folder, from, slot: { left: box.left - stage.left, top: box.top - stage.top, width: box.width, height: box.height } })
  }
  const slide = (el: HTMLElement, by: number) => el.style.setProperty('--out', `${Math.max(0, by)}px`)

  const hold = (folder: CollectionDTO) => ({
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
      if (e.button) return
      pull.current = { id: folder.id, y: e.clientY, by: 0 }
      e.currentTarget.setPointerCapture?.(e.pointerId)
    },
    onPointerMove: (e: PointerEvent<HTMLButtonElement>) => {
      if (pull.current?.id !== folder.id) return
      pull.current.by = e.clientY - pull.current.y
      slide(e.currentTarget, Math.min(REACH, pull.current.by) * 0.32)
    },
    onPointerUp: (e: PointerEvent<HTMLButtonElement>) => {
      const by = pull.current?.by ?? 0
      e.currentTarget.style.removeProperty('--out')
      if (by > 26) start(folder, e.currentTarget, Math.min(0.5, by / REACH / 2))
      setTimeout(() => { pull.current = null })
    },
    onPointerCancel: (e: PointerEvent<HTMLButtonElement>) => { pull.current = null; e.currentTarget.style.removeProperty('--out') },
  })

  const accepts = (e: DragEvent) => !readOnly && (e.dataTransfer.types.includes(ASSET_IDS_MIME) || e.dataTransfer.types.includes(ASSET_ID_MIME))
  const file = async (folder: CollectionDTO, ids: string[]) => {
    const message = t('library.droppedToFolder', { name: folder.name })
    try {
      await fileAssetsIntoFolder(qc, folder.id, ids, message)
      useUIStore.getState().pushToast({ tone: 'success', title: message })
    } catch (err) {
      useUIStore.getState().pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
    }
  }

  return (
    <div ref={room} className="cab-room" data-testid="drawer-cabinet" data-pulled={open ? 'true' : undefined}>
      <div className="cab-body">
        {top.map((folder) => (
          <div key={folder.id} className="cab-slot" data-empty={open?.folder.id === folder.id || undefined}>
            <span className="cab-peek" aria-hidden="true">
              {extractFolderPreviewIds(folder).map((id) => <img key={id} src={resolveAssetMediaUrl(id, 'thumb256')} alt="" loading="lazy" draggable={false} />)}
            </span>
            <button type="button" className="cab-front" data-over={over === folder.id || undefined}
              style={folder.color ? { '--paint': folder.color } as React.CSSProperties : undefined}
              onClick={(e) => { if (Math.abs(pull.current?.by ?? 0) < 5) start(folder, e.currentTarget, 0) }}
              {...hold(folder)}
              onDragOver={(e) => { if (accepts(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; setOver(folder.id) } }}
              onDragLeave={() => setOver((id) => (id === folder.id ? '' : id))}
              onDrop={(e) => { setOver(''); if (accepts(e)) { e.preventDefault(); void file(folder, readDraggedAssetIds(e.dataTransfer)) } }}>
              <DrawerLabel folder={folder} count={folder.item_count} />
            </button>
          </div>
        ))}
      </div>
      {open && (
        <OpenDrawer key={open.folder.id} {...open} onClosed={() => setOpen(null)} onOpenAsset={onOpenAsset} onSpread={() => onSpread(open.folder.id)} />
      )}
    </div>
  )
}
