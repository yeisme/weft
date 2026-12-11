import { useEffect, useRef } from 'react'
import type { AssetDTO } from '../../api/types.gen'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import { useGalleryT } from '../../i18n/m18GalleryCopy'
import { localizeMediaBadge, useLibraryCraftT } from '../../i18n/libraryCraftCopy'
import { resolveAssetMediaKind } from './media/mediaKind'

/** Thumbnails shown on each side of the current asset. */
const FILMSTRIP_RANGE = 6
const SLOT_OFFSETS = Array.from({ length: FILMSTRIP_RANGE * 2 + 1 }, (_, i) => i - FILMSTRIP_RANGE)

interface LightboxFilmstripProps {
  items: AssetDTO[]
  currentIndex: number
  onSelect: (assetId: string) => void
}

/**
 * Bottom filmstrip (#16): 56px thumbnails, ±6 around the current asset, current item centred.
 * Hidden when the asset was deep-linked and is not part of the listed siblings.
 */
export function LightboxFilmstrip({ items, currentIndex, onSelect }: LightboxFilmstripProps) {
  const g = useGalleryT()
  const { locale } = useLibraryCraftT()
  const stripRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = stripRef.current
    if (!el) return
    const active = el.querySelector<HTMLElement>('[data-current="true"]')
    if (active && typeof active.scrollIntoView === 'function') {
      active.scrollIntoView({ block: 'nearest', inline: 'center' })
    }
  }, [currentIndex])

  if (currentIndex < 0 || items.length < 2) return null

  return (
    <div
      ref={stripRef}
      data-testid="lightbox-filmstrip"
      role="group"
      aria-label={g('lightbox.filmstrip')}
      className="absolute inset-x-0 bottom-[68px] z-10 hidden justify-center overflow-hidden px-3 py-1.5 md:flex"
    >
      <div className="flex shrink-0 items-center gap-1.5">
        {SLOT_OFFSETS.map((offset) => {
          const position = currentIndex + offset
          const asset = items[position]
          if (!asset) return <span key={offset} aria-hidden="true" className="h-14 w-14 shrink-0" />
          const current = offset === 0
          const kind = resolveAssetMediaKind(asset)
          const title = asset.title || asset.id
          return (
            <button
              key={asset.id}
              type="button"
              data-testid={`lightbox-filmstrip-${asset.id}`}
              data-current={current ? 'true' : undefined}
              aria-current={current ? 'true' : undefined}
              aria-label={g('lightbox.filmstripItem', { title })}
              title={title}
              onClick={() => onSelect(asset.id)}
              className={`h-14 w-14 shrink-0 cursor-pointer overflow-hidden rounded-[8px] transition-all duration-[var(--dur-micro)] ease-[var(--ease-spring)] ${
                current
                  ? 'ring-2 ring-[var(--signal)] ring-offset-2 ring-offset-[var(--bg-glass-strong)]'
                  : 'opacity-65 hover:opacity-100'
              }`}
            >
              {kind === 'image' || kind === 'video' ? (
                <img
                  src={asset.thumb_url || resolveAssetMediaUrl(asset.id, 'thumb256')}
                  alt=""
                  loading="lazy"
                  className="h-full w-full object-cover"
                />
              ) : (
                <span className="flex h-full w-full items-center justify-center bg-[var(--bg-well)] px-1 text-center text-[9px] font-medium text-[var(--ink-2)]">
                  {localizeMediaBadge(locale, kind)}
                </span>
              )}
            </button>
          )
        })}
      </div>
    </div>
  )
}
