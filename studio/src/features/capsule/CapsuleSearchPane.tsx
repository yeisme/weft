import { useEffect, useRef } from 'react'
import type { KeyboardEvent, ReactNode, RefObject } from 'react'
import { PencilLine, Search, X } from 'lucide-react'
import type { AssetDTO } from '../../api/types.gen'
import { CapsuleResultRow } from './CapsuleResultRow'
import { useCapsuleWords } from './capsuleWords'

export interface CapsuleSearchPaneProps {
  inputRef: RefObject<HTMLInputElement | null>
  query: string
  trimmed: string
  expanded: boolean
  items: AssetDTO[]
  searchState: 'pending' | 'ready' | 'error'
  safeIndex: number
  hostKind: 'browser' | 'mygo'
  /** What was copied or sent here, between the field and the results. */
  offers?: ReactNode
  /** What has just happened, said on the field's line while the window is closed and has no foot. */
  said?: string | null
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
  searchState,
  safeIndex,
  hostKind,
  offers,
  said,
  onFocus,
  onQueryChange,
  onKeyDown,
  onCaptureThought,
  onHoverItem,
  onCopyRef,
  onCopyAsset,
  onOpenMain,
}: CapsuleSearchPaneProps) {
  const words = useCapsuleWords()
  const list = useRef<HTMLDivElement>(null)
  // The list follows the keyboard only. Following the pointer would move the lines under it.
  const byKey = useRef(false)

  useEffect(() => {
    if (!byKey.current) return
    byKey.current = false
    list.current?.querySelector('[data-current]')?.scrollIntoView?.({ block: 'nearest' })
  }, [safeIndex])

  return (
    <>
      <div className="weft-capsule-find">
        <Search size={15} aria-hidden />
        <input
          ref={inputRef}
          aria-label={words.findLabel}
          value={query}
          onFocus={onFocus}
          onChange={(e) => onQueryChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') byKey.current = true
            onKeyDown(e)
          }}
          placeholder={words.findHint}
          className="weft-bare-input"
        />
        {said && <span data-testid="capsule-status" role="status" className="weft-capsule-said">{said}</span>}
        {query && (
          <button type="button" className="weft-icon-btn" data-size="sm" aria-label={words.clear} title={words.clear} onClick={() => onQueryChange('')}>
            <X size={14} />
          </button>
        )}
        {trimmed && (
          <button type="button" className="weft-icon-btn" data-size="sm" aria-label={words.writeDown} title={words.writeDown} onClick={onCaptureThought}>
            <PencilLine size={15} />
          </button>
        )}
      </div>

      {expanded && (
        <>
          {offers}
          <div ref={list} className="weft-capsule-list">
            {items.length === 0 ? (
              <p className="weft-capsule-none" role="status">
                {searchState === 'error' ? words.searchFailed
                  : searchState === 'pending' ? words.looking
                  : trimmed ? words.nothingFound
                  : words.nothingYet}
              </p>
            ) : (
              items.map((asset, idx) => (
                <CapsuleResultRow
                  key={asset.id}
                  asset={asset}
                  active={idx === safeIndex}
                  hostKind={hostKind}
                  onHover={() => onHoverItem(idx)}
                  onCopyRef={() => onCopyRef(asset)}
                  onCopyAsset={onCopyAsset}
                  onOpenMain={onOpenMain}
                />
              ))
            )}
          </div>
        </>
      )}
    </>
  )
}
