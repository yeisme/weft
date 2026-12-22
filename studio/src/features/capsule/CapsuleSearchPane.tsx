import type { KeyboardEvent, RefObject } from 'react'
import { Plus, Search, X } from 'lucide-react'
import type { AssetDTO } from '../../api/types.gen'
import { CapsuleResultRow } from './CapsuleResultRow'

export interface CapsuleSearchPaneProps {
  inputRef: RefObject<HTMLInputElement | null>
  query: string
  trimmed: string
  expanded: boolean
  items: AssetDTO[]
  safeIndex: number
  hostKind: 'browser' | 'mygo'
  onFocus: () => void
  onQueryChange: (value: string) => void
  onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => void
  onCaptureThought: () => void
  onHoverItem: (index: number) => void
  onCopyRef: (asset: AssetDTO) => void
  onCopyAsset: (assetId: string) => void
  onOpenMain: (route: string) => void
}

export function CapsuleSearchPane({
  inputRef,
  query,
  trimmed,
  expanded,
  items,
  safeIndex,
  hostKind,
  onFocus,
  onQueryChange,
  onKeyDown,
  onCaptureThought,
  onHoverItem,
  onCopyRef,
  onCopyAsset,
  onOpenMain,
}: CapsuleSearchPaneProps) {
  return (
    <>
      <div className="flex h-[32px] shrink-0 items-center gap-1.5 px-2">
        <div className="relative flex min-w-0 flex-1 items-center">
          <Search className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-[var(--ink-3)]" />
          <input
            ref={inputRef}
            aria-label="Search Weft assets or capture a Spark"
            value={query}
            onFocus={onFocus}
            onChange={(e) => onQueryChange(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Search tag:ai or Shift+Enter to save Spark…"
            className="h-7 w-full rounded-[7px] bg-[var(--bg-canvas)] pl-7 pr-6 text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:outline-none"
          />
          {query && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => onQueryChange('')}
              className="absolute right-1.5 cursor-pointer text-[var(--ink-3)] hover:text-[var(--ink)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        {trimmed && (
          <button
            type="button"
            aria-label="Save query as Spark"
            onClick={onCaptureThought}
            className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[7px] bg-[var(--accent)] text-[var(--accent-fg)] hover:opacity-90"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {expanded && (
        <div className="flex min-h-0 flex-1 flex-col border-t border-[var(--line)]">
          <div className="flex-1 space-y-0.5 overflow-y-auto p-1.5">
            {items.length === 0 ? (
              <div className="py-10 text-center text-[11px] text-[var(--ink-3)]">
                Type to search assets, or press Shift+Enter to save as a Spark.
              </div>
            ) : (
              items.map((asset, idx) => (
                <CapsuleResultRow
                  key={asset.id}
                  asset={asset}
                  active={idx === safeIndex}
                  hostKind={hostKind}
                  onHover={() => onHoverItem(idx)}
                  onCopyRef={() => onCopyRef(asset)}
                  onCopyAsset={(id) => onCopyAsset(id)}
                  onOpenMain={(route) => onOpenMain(route)}
                />
              ))
            )}
          </div>
        </div>
      )}
    </>
  )
}
