import { useCallback, useRef, useState } from 'react'
import { Minus, Plus, SlidersHorizontal } from 'lucide-react'
import type { AssetSortMode } from '../../api/types.gen'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { Popover } from '../../components/ui/Popover'
import { Switch } from '../../components/ui/Switch'
import { useI18n } from '../../i18n'
import { useLibraryCraftT } from '../../i18n/libraryCraftCopy'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { useShellT } from '../../i18n/m18ShellCopy'
import { useM20VaultT } from '../../i18n/m20VaultCopy'
import { TILE_SIZE_MAX, TILE_SIZE_MIN, useLibraryZoomStore } from '../../state/libraryZoom'
import type { LibraryViewMode } from '../../state/ui'

export interface LibraryDisplayMenuProps {
  viewMode: LibraryViewMode
  sort: AssetSortMode
  onChangeSort: (sort: AssetSortMode) => void
  reverse: boolean
  onReverse: (on: boolean) => void
  /** Whether what lies further down is shown, too. Undefined where there is nothing further down. */
  deep?: boolean
  onDeep: (on: boolean) => void
  names: boolean
  onToggleNames: () => void
  kbdHintOpen: boolean
  onToggleKbdHint: () => void
}

const row = 'flex min-h-8 items-center justify-between gap-4 text-[13px] text-[var(--ink)]'

/** How the files are shown: order, size and names. Nothing in here changes which files there are. */
export function LibraryDisplayMenu({ viewMode, sort, onChangeSort, reverse, onReverse, deep, onDeep, names, onToggleNames, kbdHintOpen, onToggleKbdHint }: LibraryDisplayMenuProps) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const st = useShellT()
  const v = useM20VaultT()
  const { lct } = useLibraryCraftT()
  const { st: spatial } = useM13SpatialT()
  const button = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  const tile = useLibraryZoomStore((s) => s.tileSizePx)
  const setTile = useLibraryZoomStore((s) => s.setTileSizePx)
  const step = useLibraryZoomStore((s) => s.stepZoom)
  const wall = viewMode === 'justified' || viewMode === 'grid'
  const share = (tile - TILE_SIZE_MIN) / (TILE_SIZE_MAX - TILE_SIZE_MIN)

  return (
    <>
      <button ref={button} type="button" data-testid="top-display-btn" aria-label={st('displayButton')} aria-haspopup="dialog" aria-expanded={open}
        onClick={() => setOpen((was) => !was)} className="weft-tool">
        <SlidersHorizontal className="h-4 w-4" /><span>{st('displayButton')}</span>
      </button>
      <Popover open={open} anchorRef={button} onClose={close} name="display" label={st('displayTitle')} width={288} testId="top-display-popover" className="p-4">
        <div className="space-y-2.5">
          <div className={row}>
            <span>{spatial('filter.sort')}</span>
            <div className="w-36">
              <CustomSelect value={sort} onChange={(next) => onChangeSort(next as AssetSortMode)} variant="compact" align="right"
                ariaLabel={lct('library.sortAssetsAria')} dataTestId="library-sort-select"
                options={[
                  { value: 'newest', label: t('query.sortNewest') },
                  { value: 'updated', label: t('query.sortUpdated') },
                  { value: 'rating', label: t('query.sortRating') },
                  { value: 'title', label: t('query.sortTitle') },
                  { value: 'recent', label: t('query.sortRecent') },
                  { value: 'size', label: zh ? '大小' : 'Size' },
                  { value: 'format', label: zh ? '种类' : 'Kind' },
                ]} />
            </div>
          </div>
          <div className={row}>
            <span>{zh ? '倒过来排' : 'From the other end'}</span>
            <Switch checked={reverse} ariaLabel={zh ? '倒过来排' : 'From the other end'} dataTestId="library-reverse-toggle" onCheckedChange={() => onReverse(!reverse)} />
          </div>
          {deep !== undefined && (
            <div className={row}>
              <span>{zh ? '包含子文件夹里的' : 'With what is in subfolders'}</span>
              <Switch checked={deep} ariaLabel={zh ? '包含子文件夹里的' : 'With what is in subfolders'} dataTestId="library-deep-toggle" onCheckedChange={() => onDeep(!deep)} />
            </div>
          )}
          {(wall || viewMode === 'deck') && (
            <div className={row}>
              <span>{zh ? '大小' : 'Size'}</span>
              <div className="flex w-36 items-center gap-1">
                <button type="button" aria-label={spatial('zoom.zoomOut')} disabled={tile <= TILE_SIZE_MIN} onClick={() => step(-28)} className="weft-icon-btn"><Minus className="h-3.5 w-3.5" /></button>
                <input type="range" min={TILE_SIZE_MIN} max={TILE_SIZE_MAX} step={4} value={tile} aria-label={spatial('zoom.sliderAria')}
                  data-testid="display-zoom-slider" onChange={(e) => setTile(Number(e.target.value))} className="weft-range min-w-0 flex-1" style={{ '--share': `${share * 100}%` } as React.CSSProperties} />
                <button type="button" aria-label={spatial('zoom.zoomIn')} disabled={tile >= TILE_SIZE_MAX} onClick={() => step(28)} className="weft-icon-btn"><Plus className="h-3.5 w-3.5" /></button>
              </div>
            </div>
          )}
          {wall && (
            <div className={row}>
              <span>{zh ? '图片下显示名称' : 'Names under pictures'}</span>
              <Switch checked={names} ariaLabel={zh ? '图片下显示名称' : 'Names under pictures'} dataTestId="library-names-toggle" onCheckedChange={onToggleNames} />
            </div>
          )}
          <div className={row}>
            <span>{v('kbd.toggleHint')}</span>
            <Switch checked={kbdHintOpen} ariaLabel={v('kbd.toggleHint')} dataTestId="vault-kbd-hint-toggle" onCheckedChange={onToggleKbdHint} />
          </div>
        </div>
      </Popover>
    </>
  )
}

/** The keys of the library in one line, for as long as somebody wants to see them. */
export function VaultKeyboardHintBar() {
  const v = useM20VaultT()
  const keys = [
    ['j / k', v('kbd.moveFocus')], ['Space', v('kbd.preview')], ['1–5', v('kbd.rate')], ['x', v('kbd.toggleSelect')], ['/', v('kbd.focusSearch')],
  ] as const
  return (
    <div data-testid="vault-kbd-hint-pill" className="mx-6 mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-[var(--ink-3)] max-md:hidden">
      {keys.map(([key, label]) => <span key={key} className="inline-flex items-center gap-1.5"><kbd className="weft-kbd">{key}</kbd>{label}</span>)}
    </div>
  )
}
