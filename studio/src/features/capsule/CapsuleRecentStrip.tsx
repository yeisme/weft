import { useEffect, useState } from 'react'
import { ExternalLink, Image as ImageIcon, Link2, Lock } from 'lucide-react'
import type { AssetDTO, ListAssetsResponse } from '../../api/types.gen'
import { capsuleAuthHeaders } from './capsuleCaptureApi'

function thumbUrlFor(assetId: string, hostKind: 'browser' | 'mygo'): string {
  const id = encodeURIComponent(assetId)
  return hostKind === 'mygo'
    ? `/media/${id}/thumb256`
    : `/api/v1/vault/assets/${id}/content?variant=thumb256`
}

export interface CapsuleRecentStripProps {
  hostKind: 'browser' | 'mygo'
  reloadSeq: number
  onCopyRef: (asset: AssetDTO) => void
  onCopyAsset: (assetId: string) => void
  onOpenMain: (route: string) => void
}

export function CapsuleRecentStrip({
  hostKind,
  reloadSeq,
  onCopyRef,
  onCopyAsset,
  onOpenMain,
}: CapsuleRecentStripProps) {
  const [items, setItems] = useState<AssetDTO[]>([])
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    void fetch('/api/v1/vault/assets?limit=12', {
      credentials: 'same-origin',
      headers: capsuleAuthHeaders({ Accept: 'application/json' }),
      signal: controller.signal,
    })
      .then((res) => (res.ok ? (res.json() as Promise<ListAssetsResponse>) : { items: [], total: 0 }))
      .then((data) => {
        setItems((data.items ?? []).slice(0, 12))
        setLoaded(true)
      })
      .catch(() => {
        setLoaded(true)
      })
    return () => controller.abort()
  }, [reloadSeq])

  if (!loaded) {
    return (
      <div data-testid="capsule-recent-strip" className="grid flex-1 grid-cols-3 gap-2 overflow-y-auto p-2.5">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="aspect-square rounded-[10px] bg-[var(--bg-well)]" />
        ))}
      </div>
    )
  }

  if (items.length === 0) {
    return (
      <div
        data-testid="capsule-recent-strip"
        className="flex flex-1 flex-col items-center justify-center px-6 text-center text-[11px] text-[var(--ink-3)]"
      >
        No recent captures yet. Take a screenshot, paste an image, or drop files to start.
      </div>
    )
  }

  return (
    <div
      data-testid="capsule-recent-strip"
      className="grid min-h-0 flex-1 grid-cols-3 content-start gap-2 overflow-y-auto p-2.5"
    >
      {items.map((asset) => {
        const isRestricted = asset.sensitivity === 'restricted'
        const route = `/library?asset=${encodeURIComponent(asset.id)}`
        const label = asset.title || asset.id

        return (
          <div
            key={asset.id}
            data-testid={`capsule-recent-item-${asset.id}`}
            className="group relative aspect-square overflow-hidden rounded-[10px] bg-[var(--bg-well)] shadow-[var(--shadow-card)]"
          >
            <button
              type="button"
              aria-label={`Copy weft reference for ${label}`}
              onClick={() => onCopyRef(asset)}
              className="block h-full w-full cursor-pointer text-left focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]"
            >
              {/* STRICT PRIVACY: sensitivity=restricted assets NEVER render an <img> in Capsule */}
              {isRestricted ? (
                <div
                  data-testid={`capsule-recent-redacted-${asset.id}`}
                  className="flex h-full w-full flex-col items-center justify-center gap-1 bg-[var(--star-bg)] px-1.5 text-center text-[var(--star)]"
                >
                  <Lock className="h-4 w-4" />
                  <span className="line-clamp-1 text-[10px] font-medium">Restricted</span>
                </div>
              ) : (
                <img
                  src={thumbUrlFor(asset.id, hostKind)}
                  alt={label}
                  loading="lazy"
                  className="h-full w-full object-cover"
                />
              )}
            </button>

            <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 via-black/35 to-transparent px-1.5 pb-1 pt-4 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
              <div className="truncate text-[10px] font-medium text-[#fffefb]">{label}</div>
              <div className="pointer-events-auto mt-1 flex items-center justify-end gap-1">
                <button
                  type="button"
                  aria-label={`Copy ref ${asset.id}`}
                  onClick={() => onCopyRef(asset)}
                  className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-[4px] bg-black/55 text-[#fffefb] hover:bg-black/80"
                >
                  <Link2 className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  aria-label={`Copy recent image ${asset.id}`}
                  onClick={() => onCopyAsset(asset.id)}
                  className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-[4px] bg-black/55 text-[#fffefb] hover:bg-black/80"
                >
                  <ImageIcon className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  aria-label={`Open recent ${label} in Weft`}
                  onClick={() => onOpenMain(route)}
                  className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-[4px] bg-black/55 text-[#fffefb] hover:bg-black/80"
                >
                  <ExternalLink className="h-3 w-3" />
                </button>
              </div>
            </div>
          </div>
        )
      })}
    </div>
  )
}
