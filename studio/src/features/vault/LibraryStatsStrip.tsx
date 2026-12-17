import { useMemo, useState } from 'react'
import { BarChart3, ChevronDown } from 'lucide-react'
import type { AssetDTO } from '../../api/types.gen'
import { useM20VaultT } from '../../i18n/m20VaultCopy'
import { resolveAssetMediaKind } from './media/mediaKind'

const STATS_STORAGE_KEY = 'weft-vault-stats-open'

function loadStatsOpen(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(STATS_STORAGE_KEY) === 'true'
  } catch {
    return false
  }
}

interface LibraryStatsStripProps {
  items: readonly AssetDTO[]
}

export function LibraryStatsStrip({ items }: LibraryStatsStripProps) {
  const v = useM20VaultT()
  const [open, setOpen] = useState(loadStatsOpen)

  const stats = useMemo(() => {
    let images = 0
    let audio = 0
    let video = 0
    let docs = 0
    let bytes = 0
    for (const item of items) {
      const kind = resolveAssetMediaKind(item)
      if (kind === 'image') images += 1
      else if (kind === 'audio') audio += 1
      else if (kind === 'video') video += 1
      else docs += 1
      bytes += item.blob?.size ?? 0
    }
    const mb = (bytes / (1024 * 1024)).toFixed(1)
    return { images, audio, video, docs, mb, total: items.length }
  }, [items])

  const toggle = () => {
    const next = !open
    setOpen(next)
    try {
      localStorage.setItem(STATS_STORAGE_KEY, String(next))
    } catch {
      // Ignore storage errors.
    }
  }

  return (
    <div data-testid="library-stats-strip" className="relative inline-flex items-center">
      <button
        type="button"
        data-testid="library-stats-toggle"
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
