import { ExternalLink, Image as ImageIcon, Lock } from 'lucide-react'
import type { AssetDTO } from '../../api/types.gen'
import { useI18n } from '../../i18n'
import { CapsuleThumbnail } from './CapsuleThumbnail'
import { copiesAsPicture, nameOf, useCapsuleWords } from './capsuleWords'

interface CapsuleResultRowProps {
  asset: AssetDTO
  active: boolean
  hostKind: 'browser' | 'mygo'
  onHover: () => void
  onCopyRef: () => void
  onCopyAsset: (assetId: string) => void
  onOpenMain: (route: string) => void
}

function siteOf(url: string | undefined): string {
  if (!url || !/^https?:/i.test(url)) return ''
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

/** One result: its picture, its name, where it is from. The line copies a reference to it. */
export function CapsuleResultRow({ asset, active, hostKind, onHover, onCopyRef, onCopyAsset, onOpenMain }: CapsuleResultRowProps) {
  const { t } = useI18n()
  const words = useCapsuleWords()
  const isRestricted = asset.sensitivity === 'restricted'
  const name = nameOf(asset, words)
  const route = `/library?asset=${encodeURIComponent(asset.id)}`
  const from = [isRestricted && words.restricted, t(`stage.${asset.stage}`), siteOf(asset.source_url) || t(`source.${asset.source_type}`)]
    .filter(Boolean)
    .join(' · ')

  return (
    <div data-testid={`capsule-item-${asset.id}`} data-current={active || undefined} onMouseEnter={onHover} className="weft-capsule-hit">
      {/* STRICT PRIVACY: sensitivity=restricted assets NEVER render an <img> in Capsule */}
      {isRestricted ? (
        <span data-testid={`capsule-redacted-${asset.id}`} title={words.restrictedPicture} className="weft-capsule-face">
          <Lock size={15} aria-hidden />
        </span>
      ) : (
        <span className="weft-capsule-face">
          <CapsuleThumbnail asset={asset} hostKind={hostKind} />
        </span>
      )}

      <button type="button" title={words.copyRef} onClick={onCopyRef} className="weft-capsule-words">
        <span className="weft-capsule-name">{name}</span>
        <span className="weft-capsule-from">{from}</span>
      </button>

      <span className="weft-capsule-acts">
        {copiesAsPicture(asset) && (
          <button type="button" className="weft-icon-btn" data-size="sm" title={words.copyPicture} aria-label={words.copyPictureOf(name)} onClick={() => onCopyAsset(asset.id)}>
            <ImageIcon size={15} />
          </button>
        )}
        <button type="button" className="weft-icon-btn" data-size="sm" title={words.openThere} aria-label={words.openNamed(name)} onClick={() => onOpenMain(route)}>
          <ExternalLink size={15} />
        </button>
      </span>
    </div>
  )
}
