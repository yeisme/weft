import { useRef, useState } from 'react'
import { ChevronDown, Columns2, Contrast, Copy, Download, Ellipsis, ExternalLink, FolderOpen, PanelRightClose, PanelRightOpen, Pipette, QrCode, SlidersHorizontal, SquareDashedMousePointer, TextCursorInput, X } from 'lucide-react'
import type { AssetDTO, QAStatus } from '../../../api/types.gen'
import { ContextMenu, useContextMenu, type ContextMenuItem } from '../../../components/ui/ContextMenu'
import { Tooltip } from '../../../components/ui/Tooltip'
import { useI18n } from '../../../i18n'
import { formatCopy } from '../../../i18n/formatCopy'
import { useGalleryT } from '../../../i18n/m18GalleryCopy'
import { useM20VaultT } from '../../../i18n/m20VaultCopy'
import { useRegionCompanionT } from '../../../i18n/regionCompanionCopy'
import { inTrash } from '../media/mediaKind'
import { opensInApp } from '../media/opensInApp'
import { formatName } from '../objects/objectFacts'
import { useFileActions } from '../useFileActions'

export type LookGround = 'plain' | 'checker' | 'dark' | 'light'
export type LookTool = 'view' | 'region' | 'loupe'

/** What only makes sense on a picture. */
export interface PictureTools {
  ground: LookGround
  onGround: (next: LookGround) => void
  tool: LookTool
  onTool: (next: LookTool) => void
  /** Two pictures are ticked: they can lie on top of each other. */
  compare?: { on: boolean; onToggle: () => void }
  onAdjust: () => void
}

interface LookBarProps {
  asset: AssetDTO
  position: { index: number; total: number } | null
  readOnly: boolean
  picture?: PictureTools
  /** The details beside it. Left out where nothing would open. */
  panel?: { open: boolean; label: string; onToggle: () => void }
  onQA?: (asset: AssetDTO, qa: QAStatus) => Promise<void> | void
  onQr: () => void
  onClose: () => void
  /** On a phone it covers the window, title buttons included. */
  covers: boolean
}

const QA = [['pending', 'inspector.qaPending'], ['approved', 'inspector.qaApproved'], ['rejected', 'inspector.qaRejected']] as const

/** One line above the thing: its name and size on the left, what can be done while looking at it on the right. */
export function LookBar({ asset, position, readOnly, picture, panel, onQA, onQr, onClose, covers }: LookBarProps) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const g = useGalleryT()
  const v = useM20VaultT()
  const rc = useRegionCompanionT()
  const file = useFileActions()
  const menu = useContextMenu()
  const anchorRef = useRef<HTMLElement | null>(null)
  const [which, setWhich] = useState<'more' | 'ground' | 'qa'>('more')
  const b = asset.blob
  const words = formatCopy(locale)
  const icon = (Glyph: typeof Copy) => <Glyph size={15} strokeWidth={1.8} />

  const show = (what: typeof which, button: HTMLElement) => {
    if (menu.menu.open && which === what) return menu.closeMenu()
    const box = button.getBoundingClientRect()
    anchorRef.current = button
    setWhich(what)
    menu.openAt(box.right - 208, box.bottom + 6)
  }
  const items: Record<typeof which, (ContextMenuItem | false)[]> = {
    ground: ([['plain', zh ? '跟随外观' : 'As the theme'], ['light', t('lightbox.backdropLight')], ['dark', t('lightbox.backdropDark')], ['checker', t('lightbox.backdropChecker')]] as const)
      .map(([id, label]) => ({ id: `ground-${id}`, label, checked: picture?.ground === id, onSelect: () => picture?.onGround(id) })),
    qa: QA.map(([id, label]) => ({ id: `qa-${id}`, label: t(label), checked: asset.qa_status === id, onSelect: () => void onQA?.(asset, id) })),
    more: [
      { id: 'copy', label: zh ? '拷贝' : 'Copy', icon: icon(Copy), onSelect: () => file.copy([asset]) },
      file.offersWords(asset) && { id: 'copy-words', label: zh ? '拷贝全文' : 'Copy the text', icon: icon(TextCursorInput), onSelect: () => file.copyWords(asset) },
      { id: 'download', label: words.download, icon: icon(Download), onSelect: () => file.download([asset]) },
      !readOnly && opensInApp(asset) && { id: 'open-app', label: words.open, icon: icon(ExternalLink), onSelect: () => file.open(asset) },
      file.canReveal && !inTrash(asset) && { id: 'reveal', label: t('inspector.reveal'), icon: icon(FolderOpen), onSelect: () => file.reveal(asset) },
      // Nobody can open the address of something that was thrown away.
      !inTrash(asset) && { id: 'line', divider: true },
      !inTrash(asset) && { id: 'qr', label: v('qr.trigger'), icon: icon(QrCode), onSelect: onQr },
      Boolean(picture) && !readOnly && { id: 'adjust', label: v('adjust.trigger'), icon: icon(SlidersHorizontal), onSelect: () => picture?.onAdjust() },
    ],
  }
  const tool = (id: LookTool, label: string, Glyph: typeof Copy, testId: string) => (
    <Tooltip label={label}>
      <button type="button" className="weft-icon-btn" data-wide="" data-testid={testId} aria-label={label} aria-pressed={picture?.tool === id} onClick={() => picture?.onTool(picture.tool === id ? 'view' : id)}><Glyph size={16} strokeWidth={1.8} /></button>
    </Tooltip>
  )

  return (
    <header className={`weft-look-bar ${covers ? 'weft-lightbox-meta weft-lightbox-actions weft-titlebar-drag' : ''}`} data-testid="lightbox-bar">
      <span className="weft-look-name" data-testid="lightbox-name" title={asset.title}>{asset.title || asset.id}</span>
      <span className="weft-look-facts">
        {[formatName(asset), b?.width && b.height ? `${b.width} × ${b.height}` : ''].filter(Boolean).join(' · ')}
        {position && <span aria-label={g('lightbox.position', { index: position.index, total: position.total })}> · {position.index.toLocaleString()} / {position.total.toLocaleString()}</span>}
      </span>
      {onQA && !readOnly && (
        <button type="button" className="weft-tool" data-wide="" data-testid="lightbox-qa" aria-haspopup="menu" aria-label={t('inspector.qaStatus')} onClick={(e) => show('qa', e.currentTarget)}>
          <span>{t(QA.find(([id]) => id === asset.qa_status)?.[1] ?? 'inspector.qaPending')}</span><ChevronDown size={13} />
        </button>
      )}
      {picture && (
        <>
          {picture.compare && (
            <Tooltip label={t('lightbox.compareSlider')}>
              <button type="button" className="weft-icon-btn" data-wide="" data-testid="image-compare-toggle" aria-label={t('lightbox.compareSlider')} aria-pressed={picture.compare.on} onClick={picture.compare.onToggle}><Columns2 size={16} strokeWidth={1.8} /></button>
            </Tooltip>
          )}
          <Tooltip label={g('lightbox.backdropAria')}>
            <button type="button" className="weft-icon-btn" data-wide="" data-testid="lightbox-ground" aria-haspopup="menu" aria-label={g('lightbox.backdropAria')} onClick={(e) => show('ground', e.currentTarget)}><Contrast size={16} strokeWidth={1.8} /></button>
          </Tooltip>
          {!picture.compare?.on && tool('loupe', rc('tools.loupeToggle'), Pipette, 'image-loupe-mode-btn')}
          {!picture.compare?.on && !readOnly && tool('region', rc('tools.regionToggle'), SquareDashedMousePointer, 'image-region-mode-btn')}
        </>
      )}
      <Tooltip label={zh ? '更多' : 'More'}>
        <button type="button" className="weft-icon-btn" data-testid="lightbox-more" aria-haspopup="menu" aria-label={zh ? '更多操作' : 'More actions'} onClick={(e) => show('more', e.currentTarget)}><Ellipsis size={17} strokeWidth={1.9} /></button>
      </Tooltip>
      <i aria-hidden="true" />
      {panel && (
        <Tooltip label={panel.label}>
          <button type="button" className="weft-icon-btn" data-testid="lightbox-toggle-inspector" aria-label={panel.label} aria-pressed={panel.open} onClick={panel.onToggle}>{panel.open ? <PanelRightClose size={16} strokeWidth={1.8} /> : <PanelRightOpen size={16} strokeWidth={1.8} />}</button>
        </Tooltip>
      )}
      <Tooltip label={g('lightbox.close')} keys={['Esc']}>
        <button type="button" className="weft-icon-btn" data-testid="lightbox-close" aria-label={g('lightbox.close')} onClick={onClose}><X size={17} strokeWidth={1.9} /></button>
      </Tooltip>
      <ContextMenu open={menu.menu.open} x={menu.menu.x} y={menu.menu.y} items={items[which].filter((item): item is ContextMenuItem => Boolean(item))} onClose={menu.closeMenu} anchorRef={anchorRef} ariaLabel={which === 'ground' ? g('lightbox.backdropAria') : which === 'qa' ? t('inspector.qaStatus') : zh ? '更多操作' : 'More actions'} testId={`lightbox-${which}-menu`} />
    </header>
  )
}
