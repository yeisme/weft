import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowDown, ArrowUp, Pin, RotateCcw, X } from 'lucide-react'
import { useM20VaultT, type M20VaultKey } from '../../i18n/m20VaultCopy'

const PINNED_STORAGE_KEY = 'weft-welcome-pinned-v1'

export interface PinnedSpaceItem {
  id: string
  labelKey: M20VaultKey
  route: string
}

const DEFAULT_PINNED: readonly PinnedSpaceItem[] = [
  { id: 'all', labelKey: 'pinned.libraryAll', route: '/library' },
  { id: 'curated', labelKey: 'pinned.curated', route: '/library?q=stage:curated' },
  { id: 'top-rated', labelKey: 'pinned.topRated', route: '/library?q=rating:%3E%3D4' },
  { id: 'search', labelKey: 'pinned.search', route: '/search' },
]

function loadPinnedIds(): string[] {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(PINNED_STORAGE_KEY) : null
    if (!raw) return DEFAULT_PINNED.map((p) => p.id)
    const parsed = JSON.parse(raw)
    if (Array.isArray(parsed)) {
      const valid = parsed.filter((id): id is string => typeof id === 'string')
      return valid
    }
  } catch {
    // Ignore storage errors.
  }
  return DEFAULT_PINNED.map((p) => p.id)
}

function savePinnedIds(ids: string[]): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PINNED_STORAGE_KEY, JSON.stringify(ids))
    }
  } catch {
    // Ignore storage errors.
  }
}

export function WelcomePinnedSpaces() {
  const v = useM20VaultT()
  const navigate = useNavigate()
  const [pinnedIds, setPinnedIds] = useState<string[]>(loadPinnedIds)

  const byId = new Map(DEFAULT_PINNED.map((item) => [item.id, item]))
  const items = pinnedIds
    .map((id) => byId.get(id))
    .filter((item): item is PinnedSpaceItem => Boolean(item))

  const updateOrder = (next: string[]) => {
    setPinnedIds(next)
    savePinnedIds(next)
  }

  const move = (index: number, delta: -1 | 1) => {
    const target = index + delta
    if (target < 0 || target >= items.length) return
    const next = items.map((item) => item.id)
    const [removed] = next.splice(index, 1)
    next.splice(target, 0, removed)
    updateOrder(next)
  }

  const unpin = (id: string) => {
    updateOrder(items.filter((item) => item.id !== id).map((item) => item.id))
  }

  const restore = () => {
    updateOrder(DEFAULT_PINNED.map((item) => item.id))
  }

  const isDefault =
    items.length === DEFAULT_PINNED.length &&
    items.every((item, idx) => item.id === DEFAULT_PINNED[idx].id)

  return (
    <div
      data-testid="welcome-pinned-spaces"
      className="mt-4 w-full max-w-[568px] rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)] px-4 py-3"
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--ink-2)]">
          <Pin className="h-3 w-3 text-[var(--signal)]" />
          <span>{v('pinned.title')}</span>
        </span>
        {!isDefault && (
          <button
            type="button"
            data-testid="pinned-restore-btn"
            onClick={restore}
            className="inline-flex cursor-pointer items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]"
          >
            <RotateCcw className="h-2.5 w-2.5" />
            <span>{v('pinned.restore')}</span>
          </button>
        )}
      </div>

      {items.length === 0 ? (
        <div className="py-2 text-center text-[11px] text-[var(--ink-3)]">
          {v('pinned.empty')}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          {items.map((item, idx) => (
            <div
              key={item.id}
              data-testid={`pinned-item-${item.id}`}
              className="flex items-center justify-between gap-1 rounded-[9px] border border-[var(--line)] bg-[var(--bg-canvas)] px-2.5 py-1.5"
            >
              <button
                type="button"
                onClick={() => navigate(item.route)}
                className="min-w-0 flex-1 cursor-pointer truncate text-left text-[11.5px] font-medium text-[var(--ink)] hover:text-[var(--signal)]"
              >
                {v(item.labelKey)}
              </button>
              <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                <button
                  type="button"
                  data-testid={`pinned-up-${item.id}`}
                  disabled={idx === 0}
                  aria-label={v('pinned.moveUp')}
                  onClick={() => move(idx, -1)}
                  className="cursor-pointer rounded p-1 text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] disabled:opacity-30"
                >
                  <ArrowUp className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  data-testid={`pinned-down-${item.id}`}
                  disabled={idx === items.length - 1}
                  aria-label={v('pinned.moveDown')}
                  onClick={() => move(idx, 1)}
                  className="cursor-pointer rounded p-1 text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] disabled:opacity-30"
                >
                  <ArrowDown className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  data-testid={`pinned-unpin-${item.id}`}
                  aria-label={v('pinned.unpin')}
                  onClick={() => unpin(item.id)}
                  className="cursor-pointer rounded p-1 text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--danger)]"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
