import { useRef, useState } from 'react'
import { ArrowUpRight, AtSign, Copy, Download, Ellipsis, ExternalLink, FolderOpen, Maximize2, QrCode, SlidersHorizontal } from 'lucide-react'
import type { AssetDTO } from '../../api/types.gen'
import { TrashGlyph } from '../../components/icons/places'
import { ContextMenu, useContextMenu, type ContextMenuItem } from '../../components/ui/ContextMenu'
import { GrowingLine } from '../../components/ui/GrowingLine'
import { useI18n } from '../../i18n'
import { formatCopy } from '../../i18n/formatCopy'
import { useGalleryT } from '../../i18n/m18GalleryCopy'
import { useM20VaultT } from '../../i18n/m20VaultCopy'
import { useUIStore } from '../../state/ui'
import { AssetShareQrModal } from './AssetShareQrModal'
import { extractDomain } from './cardHelpers'
import { fileSize } from './FileCard'
import { ImageQuickAdjustModal } from './ImageQuickAdjustModal'
import { resolveAssetMediaKind } from './media/mediaKind'
import { opensInApp } from './media/opensInApp'
import { ObjectStand, useShares } from './objects/InspectorParts'
import { kindName } from './objects/objectFacts'
import { isLink } from './objects/objectKind'
import { ColorDots } from './place/ColorDots'
import { Stars } from './place/Stars'
import { useFileActions } from './useFileActions'

interface AssetInspectorHeaderProps {
  asset: AssetDTO
  beside?: boolean
  titleDraft: string
  readOnly: boolean
  onTitleChange: (val: string) => void
  onTitleCommit: () => void
  onRate: (rating: number) => void
  onOpenLightbox?: (asset: AssetDTO) => void
  onFilterByColor?: (hex: string) => void
  onDelete: () => void
}

/** The thing itself: its picture, its colours, its name, what kind of file it is, and what can be done with it. */
export function AssetInspectorHeader({ asset, beside, titleDraft, readOnly, onTitleChange, onTitleCommit, onRate, onOpenLightbox, onFilterByColor, onDelete }: AssetInspectorHeaderProps) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const g = useGalleryT()
  const v = useM20VaultT()
  const [qrOpen, setQrOpen] = useState(false)
  const [adjustOpen, setAdjustOpen] = useState(false)
  const more = useContextMenu()
  const moreRef = useRef<HTMLButtonElement>(null)
  const b = asset.blob
  const picture = resolveAssetMediaKind(asset) === 'image'
  const colors = (b?.palette ?? []).slice(0, 7)
  const shares = useShares(asset, colors)

  const file = useFileActions()
  const words = formatCopy(locale)
  const icon = (Glyph: typeof Copy) => <Glyph size={15} strokeWidth={1.8} />
  const items: ContextMenuItem[] = [
    ...(onOpenLightbox ? [{ id: 'open', label: t('inspector.openLightbox'), icon: icon(Maximize2), shortcut: zh ? '空格' : 'Space', onSelect: () => onOpenLightbox(asset) }] : []),
    ...(!readOnly && opensInApp(asset) ? [{ id: 'open-app', label: words.open, icon: icon(ExternalLink), onSelect: () => file.open(asset) }] : []),
    ...(file.canReveal ? [{ id: 'reveal', label: t('inspector.reveal'), icon: icon(FolderOpen), onSelect: () => file.reveal(asset) }] : []),
    { id: 'download', label: words.download, icon: icon(Download), onSelect: () => file.download([asset]) },
    { id: 'div-1', divider: true },
    { id: 'reference', label: zh ? '拷贝引用' : 'Copy reference', icon: icon(Copy), onSelect: () => file.copyReference(asset) },
    { id: 'qr', label: v('qr.trigger'), icon: icon(QrCode), onSelect: () => setQrOpen(true) },
    ...(picture ? [{ id: 'adjust', label: v('adjust.trigger'), icon: icon(SlidersHorizontal), onSelect: () => setAdjustOpen(true) }] : []),
    ...(readOnly ? [] : [{ id: 'div-2', divider: true }, { id: 'trash', label: zh ? '移到回收站' : 'Move to trash', icon: <TrashGlyph size={16} />, shortcut: '⌘⌫', onSelect: onDelete }]),
  ]
  const openMore = () => {
    const box = moreRef.current?.getBoundingClientRect()
    if (box) more.openAt(box.right - 196, box.bottom + 6)
  }

  return (
    <>
      {!beside && <ObjectStand asset={asset} onOpen={onOpenLightbox && (() => onOpenLightbox(asset))} />}
      {colors.length > 0 && <div className="weft-panel-colors"><ColorDots colors={colors} shares={shares} onFind={onFilterByColor} /></div>}
      <GrowingLine value={titleDraft} disabled={readOnly} aria-label={g('inspector.title')} onChange={onTitleChange} onBlur={onTitleCommit} className="weft-panel-name weft-panel-title" />
      <p className="weft-panel-sub">
        {[kindName(asset, zh), b?.width && b.height ? `${b.width} × ${b.height}` : '', b?.size && !isLink(asset) ? fileSize(b.size) : ''].filter(Boolean).join(' · ')}
        {asset.source_url && <> · <button type="button" title={asset.source_url} onClick={() => file.visit(asset.source_url!)}>{extractDomain(asset.source_url, asset.source_label)}<ArrowUpRight size={13} strokeWidth={2} /></button></>}
      </p>
      <div className="weft-panel-acts">
        <Stars value={asset.rating} readOnly={readOnly} onRate={onRate} />
        <span>
          <button type="button" className="weft-icon-btn" aria-label={zh ? '问 Agent' : 'Ask the Agent'} title={zh ? '问 Agent' : 'Ask the Agent'} onClick={() => useUIStore.getState().sendAssetToAgent(asset.id)}><AtSign size={16} strokeWidth={1.8} /></button>
          <button type="button" className="weft-icon-btn" aria-label={zh ? '拷贝' : 'Copy'} title={zh ? '拷贝  ⌘C' : 'Copy  ⌘C'} onClick={() => file.copy([asset])}><Copy size={15} strokeWidth={1.8} /></button>
          <button ref={moreRef} type="button" className="weft-icon-btn" data-testid="panel-more" aria-haspopup="menu" aria-expanded={more.menu.open} aria-label={zh ? '更多' : 'More'} title={zh ? '更多' : 'More'} onClick={() => (more.menu.open ? more.closeMenu() : openMore())}><Ellipsis size={17} strokeWidth={1.9} /></button>
        </span>
      </div>
      <ContextMenu open={more.menu.open} x={more.menu.x} y={more.menu.y} items={items} onClose={more.closeMenu} anchorRef={moreRef} ariaLabel={zh ? '更多操作' : 'More actions'} testId="panel-more-menu" />
      {qrOpen && <AssetShareQrModal open onClose={() => setQrOpen(false)} assetId={asset.id} title={asset.title} />}
      {picture && adjustOpen && <ImageQuickAdjustModal open onClose={() => setAdjustOpen(false)} asset={asset} readOnly={readOnly} />}
    </>
  )
}
