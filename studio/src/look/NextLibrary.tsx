import { lazy, Suspense, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import type { AssetDTO, CollectionDTO } from '../api/types.gen'
import { LibraryLayoutHost, type LibraryLayoutHostProps } from '../features/vault/LibraryLayoutHost'
import { ObjectWall } from '../features/vault/objects/ObjectWall'
import { PaletteFan } from '../features/vault/objects/things'
import { useI18nStore } from '../i18n'
import { useLookStore } from './lookStore'

const DrawerCabinet = lazy(() => import('../features/vault/drawers/DrawerCabinet').then((m) => ({ default: m.DrawerCabinet })))
const RunSample = lazy(() => import('../features/ai/crew/RunSample').then((m) => ({ default: m.RunSample })))

export interface NextLibraryProps extends LibraryLayoutHostProps {
  folders: CollectionDTO[]
  header?: ReactNode
  onNearEnd?: () => void
  onShowFolder: (folderId: string) => void
}

/** The one object that has no files behind it yet, shown with the colours of real pictures and marked as a sample. */
function SampleShelf({ items }: { items: AssetDTO[] }) {
  const zh = useI18nStore((s) => s.locale) === 'zh-CN'
  const pictures = items.filter((a) => a.blob?.media_kind === 'image' && (a.blob.palette?.length ?? 0) >= 5).slice(0, 3)
  if (pictures.length === 0) return null
  return (
    <aside className="look-shelf">
      <p>{zh ? '样例：配色会是一把色卡扇。取色和存色卡在第 3 批接上，这里先用你图片里的真实颜色。' : 'Sample: a palette will be a fan of paint cards. Picking and keeping colours arrives with batch 3. These are the real colours of your pictures.'}</p>
      <div>
        {pictures.map((a) => (
          <figure key={a.id}>
            <div className="obj" style={{ '--h': '190px' } as React.CSSProperties}><div className="obj-body"><PaletteFan colors={[...new Set(a.blob!.palette!)].slice(0, 6)} /></div></div>
            <figcaption>{zh ? `取自“${a.title}”` : `From “${a.title}”`}</figcaption>
          </figure>
        ))}
      </div>
    </aside>
  )
}

/** The library page in the new look: the wall, the card cabinet and one agent run. */
export function NextLibrary({ folders, header, onShowFolder, onNearEnd, ...props }: NextLibraryProps) {
  const surface = useLookStore((s) => s.surface)
  const show = useLookStore((s) => s.show)
  const [params] = useSearchParams()
  const scope = ['q', 'folder', 'sort'].map((key) => params.get(key) ?? '').join('\n')
  const wall = props.viewMode === 'justified' || props.viewMode === 'grid'
  return (
    <Suspense fallback={null}>
      {surface === 'run' ? <RunSample /> : surface === 'drawers' ? (
        <DrawerCabinet folders={folders} readOnly={props.readOnly} onOpenAsset={props.onOpenAsset}
          onSpread={(id) => { show('wall'); onShowFolder(id) }} />
      ) : wall ? <ObjectWall {...props} scope={scope} onNearEnd={onNearEnd} header={header} footer={<>{props.footer}<SampleShelf items={props.items} /></>} /> : <div className="look-room">{header}<LibraryLayoutHost {...props} /></div>}
    </Suspense>
  )
}
