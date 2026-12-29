import { memo, useRef, type DragEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react'
import { ArrowUpRight, Check, Ellipsis, Sparkles } from 'lucide-react'
import type { AssetDTO } from '../../../api/types.gen'
import { useI18nStore } from '../../../i18n'
import { useLibraryCraftT } from '../../../i18n/libraryCraftCopy'
import { useGalleryT } from '../../../i18n/m18GalleryCopy'
import { useAudioPlayerStore } from '../../../state/audioPlayerStore'
import { useUIStore } from '../../../state/ui'
import { extractDomain } from '../domain'
import { dragAssets } from '../dragAssets'
import { markInternalDragEnd } from '../dragPayload'
import { pictureUrl } from '../media/mediaKind'
import { vars } from './objectMedia'
import { useWhiteBoard } from './whiteBoard'
import { speaksForItself, type ObjectKind } from './objectKind'
import { labelFacts } from './objectFacts'
import { LinkMark } from './LinkMark'
import { ObjectThing } from './ObjectThing'
import { pageTitle } from './texts'

/** How the things of a wall differ from those of the library: where they lie and what the first button does. */
export interface WallPlace {
  /** The folder on screen. Dragging out of it into another one moves. */
  folderId?: string
  /** They lie in the trash: they can be put back, but nothing else can take them. */
  trashed?: boolean
  /** The quiet half of the line under a thing. */
  note?: (asset: AssetDTO) => string
  /** The first button on a thing. Left out, it hands the thing to the Agent; `null` offers none. */
  action?: { label: string; icon: ReactNode; run: (asset: AssetDTO) => void } | null
}

export interface ObjectTileProps {
  asset: AssetDTO
  kind: ObjectKind
  /** Where it lies on the wall. Without them it stands in the flow of the page. */
  left?: number
  top?: number
  width: number
  height: number
  active: boolean
  checked: boolean
  anyChecked: boolean
  /** The one object of the wall that Tab stops at, together with its buttons. */
  tabStop: boolean
  dragSelection?: AssetDTO[]
  place?: WallPlace
  /** With the click, which may carry ⌘ or ⇧. */
  onSelect: (asset: AssetDTO, e?: ReactMouseEvent) => void
  onOpen: (asset: AssetDTO) => void
  onToggleCheck: (id: string) => void
  onContextMenu?: (e: ReactMouseEvent, asset: AssetDTO) => void
}

export const ObjectTile = memo(function ObjectTile({
  asset, kind, left, top, width, height, active, checked, anyChecked, tabStop, dragSelection, place, onSelect, onOpen, onToggleCheck, onContextMenu,
}: ObjectTileProps) {
  const { lct } = useLibraryCraftT()
  const g = useGalleryT()
  const zh = useI18nStore((s) => s.locale) === 'zh-CN'
  const ghost = useRef<(() => void) | null>(null)
  const pictureRef = useWhiteBoard()
  const playing = useAudioPlayerStore((s) => kind === 'audio' && s.playing && s.currentTrack()?.asset_id === asset.id)
  const seen = Boolean(pictureUrl(asset))
  const facts = place?.note ? place.note(asset) : labelFacts(asset, zh, kind)
  const action = place?.action !== undefined ? place.action : { label: lct('hover.sendToAgent'), icon: <Sparkles className="h-3.5 w-3.5" />, run: () => useUIStore.getState().sendAssetToAgent(asset.id) }

  const dragStart = (e: DragEvent<HTMLDivElement>) => {
    if (e.target instanceof Element && e.target.closest('[data-weft-no-drag]')) return e.preventDefault()
    const stack = dragSelection?.length ? dragSelection : [asset]
    ghost.current?.()
    ghost.current = dragAssets(e, asset, stack, place, g('drag.count', { count: stack.length }))
  }
  const quiet = (run: (e: ReactMouseEvent) => void) => ({
    tabIndex: tabStop ? 0 : -1,
    onClick: (e: ReactMouseEvent) => { e.stopPropagation(); run(e) },
    onDoubleClick: (e: ReactMouseEvent) => e.stopPropagation(),
  })

  return (
    <div
      draggable
      onDragStart={dragStart}
      onDragEnd={() => { markInternalDragEnd(); ghost.current?.(); ghost.current = null }}
      onContextMenu={(e) => onContextMenu?.(e, asset)}
      onClick={(e) => onSelect(asset, e)}
      onDoubleClick={() => onOpen(asset)}
      data-asset-tile="true"
      data-testid={`asset-tile-${asset.id}`}
      data-object={kind}
      data-selected={active || undefined}
      data-checked={checked || undefined}
      data-playing={playing || undefined}
      className="obj"
      style={left === undefined ? { ...vars({ '--h': `${height}px` }), width } : { ...vars({ '--h': `${height}px` }), position: 'absolute', left, top, width }}
    >
      <div
        role="button"
        tabIndex={tabStop ? 0 : -1}
        aria-label={[asset.title || asset.id, facts].join(', ')}
        className="obj-hit"
        onKeyDown={(e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return
          e.preventDefault()
          e.stopPropagation()
          onOpen(asset)
        }}
      />
      <div className="obj-body" ref={pictureRef}><ObjectThing asset={asset} kind={kind} height={height} />{asset.source_url && !place?.trashed && <LinkMark assetId={asset.id} />}</div>
      <button type="button" className="obj-round" data-spot="check" data-on={anyChecked || undefined} aria-pressed={checked}
        aria-label={lct('library.selectAssetAria', { title: asset.title || asset.id })} {...quiet(() => onToggleCheck(asset.id))}>
        <Check className="h-3.5 w-3.5 stroke-[3]" />
      </button>
      <div className="obj-tools">
        {action && <button type="button" className="obj-round" title={action.label} aria-label={action.label} {...quiet(() => action.run(asset))}>{action.icon}</button>}
        <button type="button" className="obj-round" title={zh ? '更多' : 'More'} aria-label={zh ? '更多操作' : 'More actions'} aria-haspopup="menu"
          {...quiet((e) => onContextMenu?.(e, asset))}>
          <Ellipsis className="h-3.5 w-3.5" />
        </button>
      </div>
      <p className="obj-label" aria-hidden="true">
        {kind === 'link' && <ArrowUpRight size={12} strokeWidth={2} />}
        {(!speaksForItself(kind) || (kind === 'link' && seen) || place?.note) && <b>{(kind === 'link' ? pageTitle(asset.title, extractDomain(asset.source_url, asset.source_label)) : asset.title) || asset.id}</b>}
        <span>{facts}</span>
      </p>
    </div>
  )
})
