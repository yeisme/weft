import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { BarChart3, ChevronDown } from 'lucide-react'
import type { AssetDTO } from '../../api/types.gen'
import { useM20VaultT } from '../../i18n/m20VaultCopy'
import { resolveAssetMediaKind } from './media/mediaKind'

interface LibraryStatsStripProps {
  items: readonly AssetDTO[]
}

export function LibraryStatsStrip({ items }: LibraryStatsStripProps) {
  const v = useM20VaultT()
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)

  const stats = useMemo(() => {
    let images = 0
    let audio = 0
    let video = 0
    let interactive = 0
    let docs = 0
    let bytes = 0
    for (const item of items) {
      const kind = resolveAssetMediaKind(item)
      if (kind === 'image') images += 1
      else if (kind === 'audio') audio += 1
      else if (kind === 'video') video += 1
      else if (kind === 'interactive') interactive += 1
      else docs += 1
      bytes += item.blob?.size ?? 0
    }
    const mb = (bytes / (1024 * 1024)).toFixed(1)
    return { images, audio, video, interactive, docs, mb, total: items.length }
  }, [items])

  useLayoutEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (rootRef.current?.contains(e.target as Node)) return
      setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    const onClosePopovers = (e: Event) => {
      if ((e as CustomEvent<{ except?: string }>).detail?.except !== 'stats') setOpen(false)
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    window.addEventListener('weft:close-popovers', onClosePopovers)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('weft:close-popovers', onClosePopovers)
    }
  }, [open])

  const toggle = () => {
    const next = !open
    if (next && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('weft:close-popovers', { detail: { except: 'stats' } }))
    }
    setOpen(next)
  }

  return (
    <div ref={rootRef} data-testid="library-stats-strip" className="relative inline-flex items-center">
      <button
        ref={triggerRef}
        type="button"
        data-testid="library-stats-toggle"
        title={v('stats.toggle')}
        aria-label={v('stats.toggle')}
        aria-expanded={open}
        onClick={toggle}
        className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 text-[11px] font-medium text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]"
      >
        <BarChart3 className="h-3 w-3 text-[var(--ink-3)]" />
        <span>{v('stats.toggle')}</span>
        <span className="font-mono text-[10px] tabular-nums text-[var(--ink-3)]">
          {stats.mb} MB
        </span>
        <ChevronDown className={`h-3 w-3 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div
          data-testid="library-stats-breakdown"
          className="absolute left-0 top-full z-[var(--z-nested-popover)] mt-1.5 inline-flex w-max max-w-[90vw] flex-wrap items-center gap-1.5 rounded-[10px] border border-[var(--line-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-[11px] text-[var(--ink-2)] shadow-[var(--shadow-popover)]"
        >
          <span className="font-mono tabular-nums">{v('stats.items', { count: stats.total })}</span>
          <span className="text-[var(--line-strong)]">·</span>
          {stats.images > 0 && <span>{v('stats.images', { count: stats.images })}</span>}
          {stats.audio > 0 && <span>{v('stats.audio', { count: stats.audio })}</span>}
          {stats.video > 0 && <span>{v('stats.video', { count: stats.video })}</span>}
          {stats.interactive > 0 && <span>{v('stats.interactive', { count: stats.interactive })}</span>}
          {stats.docs > 0 && <span>{v('stats.docs', { count: stats.docs })}</span>}
          <span className="text-[var(--line-strong)]">·</span>
          <span className="font-mono font-medium tabular-nums text-[var(--ink)]">
            {v('stats.totalSize', { mb: stats.mb })}
          </span>
        </div>
      )}
    </div>
  )
}
