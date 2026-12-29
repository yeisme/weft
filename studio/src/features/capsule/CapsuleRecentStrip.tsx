import { useEffect, useState } from 'react'
import { ExternalLink, Image as ImageIcon, Link2, Lock } from 'lucide-react'
import type { AssetDTO, ListAssetsResponse } from '../../api/types.gen'
import { capsuleAuthHeaders } from './capsuleCaptureApi'
import { CapsuleThumbnail } from './CapsuleThumbnail'
import { copiesAsPicture, nameOf, useCapsuleWords } from './capsuleWords'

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
  const words = useCapsuleWords()
  const [items, setItems] = useState<AssetDTO[]>([])
  const [loaded, setLoaded] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    void fetch('/api/v1/vault/assets?limit=12', {
      credentials: 'same-origin',
      headers: capsuleAuthHeaders({ Accept: 'application/json' }),
      signal: controller.signal,
    })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return res.json() as Promise<ListAssetsResponse>
      })
      .then((data) => {
        setItems((data.items ?? []).slice(0, 12))
        setFailed(false)
        setLoaded(true)
      })
      .catch(() => {
        if (controller.signal.aborted) return
        // A library that could not be read is not an empty one.
        setFailed(true)
        setLoaded(true)
      })
    return () => controller.abort()
  }, [reloadSeq])

  if (!loaded) {
    return (
      <div data-testid="capsule-recent-strip" className="weft-capsule-recent" aria-busy="true">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="weft-capsule-shot" />
        ))}
      </div>
    )
  }

  if (items.length === 0) {
    return (
      <div data-testid="capsule-recent-strip" className="weft-capsule-empty">
        <p role="status">{failed ? words.recentFailed : words.recentEmpty}</p>
      </div>
    )
  }

  return (
    <div data-testid="capsule-recent-strip" className="weft-capsule-recent">
      {items.map((asset) => {
        const isRestricted = asset.sensitivity === 'restricted'
        const route = `/library?asset=${encodeURIComponent(asset.id)}`
        const name = nameOf(asset, words)

        return (
          <div key={asset.id} data-testid={`capsule-recent-item-${asset.id}`} className="weft-capsule-shot">
            <button type="button" aria-label={words.copyRefOf(name)} onClick={() => onCopyRef(asset)} className="weft-capsule-shot-face">
              {/* STRICT PRIVACY: sensitivity=restricted assets NEVER render an <img> in Capsule */}
              {isRestricted ? (
                <span data-testid={`capsule-recent-redacted-${asset.id}`} title={words.restrictedPicture} className="weft-capsule-sign">
                  <Lock size={18} aria-hidden />
                  <span>{words.restricted}</span>
                </span>
              ) : (
                <CapsuleThumbnail asset={asset} hostKind={hostKind} showName />
              )}
            </button>

            <div className="weft-capsule-over">
              <span className="weft-capsule-over-name">{name}</span>
              <span className="weft-capsule-over-acts">
                <button type="button" className="weft-icon-btn" data-size="sm" title={words.copyRef} aria-label={words.copyRefNamed(name)} onClick={() => onCopyRef(asset)}>
                  <Link2 size={14} />
                </button>
                {copiesAsPicture(asset) && (
                  <button type="button" className="weft-icon-btn" data-size="sm" title={words.copyPicture} aria-label={words.copyPictureOf(name)} onClick={() => onCopyAsset(asset.id)}>
                    <ImageIcon size={14} />
                  </button>
                )}
                <button type="button" className="weft-icon-btn" data-size="sm" title={words.openThere} aria-label={words.openNamed(name)} onClick={() => onOpenMain(route)}>
                  <ExternalLink size={14} />
                </button>
              </span>
            </div>
          </div>
        )
      })}
    </div>
  )
}
