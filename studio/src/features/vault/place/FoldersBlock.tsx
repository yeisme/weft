import { useMemo, useRef, useState } from 'react'
import { useInRouterContext, useNavigate } from 'react-router-dom'
import { Plus, X } from 'lucide-react'
import type { AssetDTO, CollectionDTO } from '../../../api/types.gen'
import { buildLibraryUrl } from '../../../app/router'
import { FolderGlyph } from '../../../components/icons/places'
import { useI18n } from '../../../i18n'
import { FolderPicker, heldBy, useFolders } from '../folders/FolderPicker'
import { useFolderActions } from '../folders/useFolderActions'
import { getFolderBreadcrumbLabel } from '../folderTree'

function OpenFolder({ folder, path, some, children }: { folder: CollectionDTO; path: string; some?: () => void; children: React.ReactNode }) {
  const navigate = useNavigate()
  return <button type="button" title={path} onClick={some ?? (() => navigate(buildLibraryUrl({ folder: folder.id })))}>{children}</button>
}

/** The folders one asset lies in, or several of them. */
export function FoldersBlock({ assets, readOnly }: { assets: readonly AssetDTO[]; readOnly: boolean }) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const actions = useFolderActions()
  const routed = useInRouterContext()
  const { folders, isError, refetch } = useFolders()
  const addRef = useRef<HTMLButtonElement>(null)
  const [picking, setPicking] = useState(false)
  const held = useMemo(() => heldBy(assets), [assets])
  const ids = assets.map((a) => a.id)
  const here = folders.filter((f) => held.has(f.id)).sort((a, b) => held.get(b.id)! - held.get(a.id)!)
  return (
    <section data-testid="inspector-folder-chips">
      <h3>{zh ? '文件夹' : 'Folders'}</h3>
      {isError ? (
        <p className="weft-panel-none">{t('inspector.foldersUnavailable')} <button type="button" data-testid="inspector-folders-retry" onClick={() => void refetch()}>{t('common.refresh')}</button></p>
      ) : (
        <div className="weft-panel-chips">
          {here.map((folder) => {
            const n = held.get(folder.id)!
            const some = n < assets.length
            const path = getFolderBreadcrumbLabel(folders, folder.id) || folder.name
            const inside = <><FolderGlyph size={16} color={folder.color} /><span>{folder.name}</span>{some && <small>{n}</small>}</>
            return (
              <span key={folder.id} data-testid={`inspector-folder-chip-${folder.id}`} className="weft-tagchip" data-some={some || undefined}>
                {routed ? <OpenFolder folder={folder} path={path} some={some && !readOnly ? () => void actions.file(ids, folder) : undefined}>{inside}</OpenFolder> : <button type="button" title={path}>{inside}</button>}
                {!readOnly && <button type="button" className="weft-tagchip-off" data-testid={`inspector-folder-remove-${folder.id}`} aria-label={`${t('folder.removeAsset')}: ${folder.name}`} onClick={() => void actions.takeOut(ids, folder)}><X size={10} strokeWidth={3} /></button>}
              </span>
            )
          })}
          {!readOnly && <button ref={addRef} type="button" className="weft-tagchip-add" data-testid="panel-add-folder" aria-label={zh ? '放进文件夹' : 'Put in a folder'} aria-expanded={picking} title={zh ? '放进文件夹（F）' : 'Put in a folder (F)'} onClick={() => setPicking((on) => !on)}><Plus size={14} strokeWidth={2} /></button>}
          {readOnly && !here.length && <span className="weft-panel-none">{zh ? '不在任何文件夹里' : 'In no folder'}</span>}
        </div>
      )}
      <FolderPicker open={picking} assets={assets} anchorRef={addRef} onClose={() => setPicking(false)} testId="panel-folder-picker" />
    </section>
  )
}
