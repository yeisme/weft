import { useRef, useState } from 'react'
import { AtSign, Copy, Download, Ellipsis, ExternalLink, FolderOpen, Maximize2, QrCode, SlidersHorizontal } from 'lucide-react'
import { formatWeftAssetRef, openAsset, resolveAssetMediaUrl } from '../../api/endpoints/vault'
import { formatActionError } from '../../api/errorMessage'
import type { AssetDTO } from '../../api/types.gen'
import { TrashGlyph } from '../../components/icons/places'
import { ContextMenu, useContextMenu, type ContextMenuItem } from '../../components/ui/ContextMenu'
import { GrowingLine } from '../../components/ui/GrowingLine'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { formatCopy } from '../../i18n/formatCopy'
import { useGalleryT } from '../../i18n/m18GalleryCopy'
import { useM20VaultT } from '../../i18n/m20VaultCopy'
import { useUIStore } from '../../state/ui'
import { AssetShareQrModal } from './AssetShareQrModal'
import { copyAsset } from './copyAsset'
import { fileSize } from './FileCard'
import { ImageQuickAdjustModal } from './ImageQuickAdjustModal'
import { resolveAssetMediaKind } from './media/mediaKind'
import { opensInApp } from './media/opensInApp'
import { ObjectStand, useShares } from './objects/InspectorParts'
import { formatName } from './objects/objectFacts'
import { ColorDots } from './place/ColorDots'
import { Stars } from './place/Stars'

interface AssetInspectorHeaderProps {
  asset: AssetDTO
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
export function AssetInspectorHeader({ asset, titleDraft, readOnly, onTitleChange, onTitleCommit, onRate, onOpenLightbox, onFilterByColor, onDelete }: AssetInspectorHeaderProps) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const g = useGalleryT()
  const v = useM20VaultT()
  const pushToast = useUIStore((s) => s.pushToast)
  const [qrOpen, setQrOpen] = useState(false)
  const [adjustOpen, setAdjustOpen] = useState(false)
  const more = useContextMenu()
  const moreRef = useRef<HTMLButtonElement>(null)
  const b = asset.blob
  const picture = resolveAssetMediaKind(asset) === 'image'
  const colors = (b?.palette ?? []).slice(0, 7)
  const shares = useShares(asset, colors)

  const attempt = (what: Promise<unknown>) => void what.catch((err: unknown) => pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) }))
  const copy = () => attempt(copyAsset(asset).then((how) => pushToast({
    tone: 'success',
    title: { file: zh ? '已复制文件' : 'File copied', picture: zh ? '已复制图片' : 'Picture copied', link: zh ? '已复制链接' : 'Link copied' }[how],
  })))
  const copyReference = () => attempt(host.copyText(formatWeftAssetRef(asset.id)).then(() => pushToast({ tone: 'success', title: t('common.copied') })))
  const download = () => {
    const original = asset.content_url || resolveAssetMediaUrl(asset.id, 'original')
    const link = document.createElement('a')
    link.href = `${original}${original.includes('?') ? '&' : '?'}download=1`
    link.download = asset.original_name || asset.title
    link.click()
  }
  const words = formatCopy(locale)
  const icon = (Glyph: typeof Copy) => <Glyph size={15} strokeWidth={1.8} />
  const items: ContextMenuItem[] = [
    ...(onOpenLightbox ? [{ id: 'open', label: t('inspector.openLightbox'), icon: icon(Maximize2), shortcut: 'Space', onSelect: () => onOpenLightbox(asset) }] : []),
    ...(!readOnly && opensInApp(asset) ? [{ id: 'open-app', label: words.open, icon: icon(ExternalLink), onSelect: () => void openAsset(asset.id).catch(() => pushToast({ tone: 'error', title: words.unavailable })) }] : []),
    ...(host.caps.reveal && host.reveal ? [{ id: 'reveal', label: t('inspector.reveal'), icon: icon(FolderOpen), onSelect: () => attempt(Promise.resolve(host.reveal?.({ kind: 'asset', assetId: asset.id }))) }] : []),
    { id: 'download', label: words.download, icon: icon(Download), onSelect: download },
    { id: 'div-1', divider: true },
    { id: 'reference', label: zh ? '复制引用' : 'Copy reference', icon: icon(Copy), onSelect: copyReference },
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
      <ObjectStand asset={asset} onOpen={onOpenLightbox && (() => onOpenLightbox(asset))} />
      {colors.length > 0 && <div className="weft-panel-colors"><ColorDots colors={colors} shares={shares} onFind={onFilterByColor} /></div>}
      <GrowingLine value={titleDraft} disabled={readOnly} aria-label={g('inspector.title')} onChange={onTitleChange} onBlur={onTitleCommit} className="weft-panel-name weft-panel-title" />
      <p className="weft-panel-sub">{[formatName(asset), b?.width && b.height ? `${b.width} × ${b.height}` : '', b?.size ? fileSize(b.size) : ''].filter(Boolean).join(' · ')}</p>
      <div className="weft-panel-acts">
        <Stars value={asset.rating} readOnly={readOnly} onRate={onRate} />
        <span>
          <button type="button" className="weft-icon-btn" aria-label={zh ? '问 Agent' : 'Ask the Agent'} title={zh ? '问 Agent' : 'Ask the Agent'} onClick={() => useUIStore.getState().sendAssetToAgent(asset.id)}><AtSign size={16} strokeWidth={1.8} /></button>
          <button type="button" className="weft-icon-btn" aria-label={t('common.copy')} title={t('common.copy')} onClick={copy}><Copy size={15} strokeWidth={1.8} /></button>
          <button ref={moreRef} type="button" className="weft-icon-btn" data-testid="panel-more" aria-haspopup="menu" aria-expanded={more.menu.open} aria-label={zh ? '更多' : 'More'} title={zh ? '更多' : 'More'} onClick={() => (more.menu.open ? more.closeMenu() : openMore())}><Ellipsis size={17} strokeWidth={1.9} /></button>
        </span>
      </div>
      <ContextMenu open={more.menu.open} x={more.menu.x} y={more.menu.y} items={items} onClose={more.closeMenu} anchorRef={moreRef} ariaLabel={zh ? '更多操作' : 'More actions'} testId="panel-more-menu" />
      {qrOpen && <AssetShareQrModal open onClose={() => setQrOpen(false)} assetId={asset.id} title={asset.title} />}
      {picture && adjustOpen && <ImageQuickAdjustModal open onClose={() => setAdjustOpen(false)} asset={asset} readOnly={readOnly} />}
    </>
  )
}
