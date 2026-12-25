import { memo, useRef, type DragEvent, type MouseEvent as ReactMouseEvent } from 'react'
import { Check, Ellipsis, Sparkles } from 'lucide-react'
import type { AssetDTO } from '../../../api/types.gen'
import { useI18nStore } from '../../../i18n'
import { useLibraryCraftT } from '../../../i18n/libraryCraftCopy'
import { useGalleryT } from '../../../i18n/m18GalleryCopy'
import { useAudioPlayerStore } from '../../../state/audioPlayerStore'
import { useUIStore } from '../../../state/ui'
import { attachDragStackGhost } from '../DragStackGhost'
import { markInternalDragEnd, writeAssetDragPayload } from '../dragPayload'
import { vars } from './objectMedia'
import { speaksForItself, type ObjectKind } from './objectKind'
import { labelFacts } from './objectFacts'
import { LinkMark } from './LinkMark'
import { ObjectThing } from './ObjectThing'

export interface ObjectTileProps {
  asset: AssetDTO
  kind: ObjectKind
  left: number
  top: number
  width: number
  height: number
  active: boolean
  checked: boolean
  anyChecked: boolean
  /** The one object of the wall that Tab stops at, together with its buttons. */
  tabStop: boolean
  dragSelection?: AssetDTO[]
  onSelect: (asset: AssetDTO) => void
  onOpen: (asset: AssetDTO) => void
  onToggleCheck: (id: string) => void
  onContextMenu?: (e: ReactMouseEvent, asset: AssetDTO) => void
}

export const ObjectTile = memo(function ObjectTile({
  asset, kind, left, top, width, height, active, checked, anyChecked, tabStop, dragSelection, onSelect, onOpen, onToggleCheck, onContextMenu,
}: ObjectTileProps) {
  const { lct } = useLibraryCraftT()
  const g = useGalleryT()
  const zh = useI18nStore((s) => s.locale) === 'zh-CN'
  const ghost = useRef<(() => void) | null>(null)
  const playing = useAudioPlayerStore((s) => kind === 'audio' && s.playing && s.currentTrack()?.asset_id === asset.id)
  const facts = labelFacts(asset, zh, kind)

  const dragStart = (e: DragEvent<HTMLDivElement>) => {
    if (e.target instanceof Element && e.target.closest('[data-weft-no-drag]')) return e.preventDefault()
    const stack = dragSelection?.length ? dragSelection : [asset]
    writeAssetDragPayload(e.dataTransfer, stack.map((item) => item.id), asset.id)
    ghost.current?.()
    ghost.current = attachDragStackGhost(e, [asset, ...stack.filter((item) => item.id !== asset.id)], g('drag.count', { count: stack.length }))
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
      onClick={() => onSelect(asset)}
      onDoubleClick={() => onOpen(asset)}
      data-asset-tile="true"
      data-testid={`asset-tile-${asset.id}`}
      data-object={kind}
      data-selected={active || undefined}
      data-checked={checked || undefined}
      data-playing={playing || undefined}
      className="obj"
      style={{ ...vars({ '--h': `${height}px` }), position: 'absolute', left, top, width }}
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
          onSelect(asset)
          onOpen(asset)
        }}
      />
      <div className="obj-body"><ObjectThing asset={asset} kind={kind} height={height} />{asset.source_url && <LinkMark assetId={asset.id} />}</div>
      <button type="button" className="obj-round" data-spot="check" data-on={anyChecked || undefined} aria-pressed={checked}
        aria-label={lct('library.selectAssetAria', { title: asset.title || asset.id })} {...quiet(() => onToggleCheck(asset.id))}>
        <Check className="h-3.5 w-3.5 stroke-[3]" />
      </button>
      <div className="obj-tools">
        <button type="button" className="obj-round" title={lct('hover.sendToAgent')} aria-label={lct('hover.sendToAgent')}
          {...quiet(() => useUIStore.getState().sendAssetToAgent(asset.id))}>
          <Sparkles className="h-3.5 w-3.5" />
        </button>
        <button type="button" className="obj-round" title={zh ? '更多' : 'More'} aria-label={zh ? '更多操作' : 'More actions'} aria-haspopup="menu"
          {...quiet((e) => onContextMenu?.(e, asset))}>
          <Ellipsis className="h-3.5 w-3.5" />
        </button>
      </div>
      <p className="obj-label" aria-hidden="true">{!speaksForItself(kind) && <b>{asset.title || asset.id}</b>}<span>{facts}</span></p>
    </div>
  )
})
