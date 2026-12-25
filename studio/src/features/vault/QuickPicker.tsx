import { useEffect, useRef, useState } from 'react'
import type { AssetDTO } from '../../api/types.gen'
import { FolderPicker } from './folders/FolderPicker'
import { isEditableTarget } from './gridMetrics'
import { TagPicker } from './place/TagPicker'
import { QUICK_PICK, type QuickPick } from './quickPick'

const BUSY = '[data-popover-open="true"], [role="menu"], [data-testid="asset-lightbox"], [aria-modal="true"]'
const KEYS: Record<string, QuickPick> = { f: 'folder', t: 'tag' }

/** F files what is picked and T tags it, wherever the pointer is: the list opens right at the picture. */
export function QuickPicker({ assets }: { assets: readonly AssetDTO[] }) {
  const [open, setOpen] = useState<QuickPick | null>(null)
  const anchorRef = useRef<HTMLElement | null>(null)
  const last = assets.at(-1)?.id
  useEffect(() => {
    if (!last) return
    const show = (what: QuickPick) => {
      anchorRef.current = document.querySelector<HTMLElement>(`[data-testid="asset-tile-${CSS.escape(last)}"] [role="button"]`) ?? document.querySelector<HTMLElement>(`[data-testid="asset-row-${CSS.escape(last)}"]`) ?? document.querySelector<HTMLElement>('[data-testid="batch-dock-folder-btn"]')
      setOpen(what)
    }
    const onKey = (e: KeyboardEvent) => {
      const what = KEYS[e.key.toLowerCase()]
      if (!what || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.isComposing || e.defaultPrevented || isEditableTarget(e.target) || document.querySelector(BUSY)) return
      e.preventDefault()
      show(what)
    }
    const onAsk = (e: Event) => show((e as CustomEvent<QuickPick>).detail)
    window.addEventListener('keydown', onKey)
    window.addEventListener(QUICK_PICK, onAsk)
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener(QUICK_PICK, onAsk) }
  }, [last])
  const close = () => setOpen(null)
  return (
    <>
      <FolderPicker open={open === 'folder' && assets.length > 0} assets={assets} anchorRef={anchorRef} onClose={close} testId="quick-folder-picker" />
      <TagPicker open={open === 'tag' && assets.length > 0} assets={assets} anchorRef={anchorRef} onClose={close} testId="quick-tag-picker" />
    </>
  )
}
