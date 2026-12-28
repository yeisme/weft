import type { AssetDTO } from '../../../api/types.gen'
import { familyOf } from '../../../formats/registry'
import { htmlToPreviewText } from '../cardText'
import { isLottieJsonAsset, pictureUrl, resolveAssetMediaKind } from '../media/mediaKind'

/** How a file is laid out on the wall. The layout tells the format, so no badge has to. */
export type ObjectKind =
  | 'photo' | 'vector' | 'motion' | 'design' | 'video' | 'audio' | 'font' | 'model' | 'book' | 'slides'
  | 'table' | 'quote' | 'note' | 'code' | 'link' | 'file'

/** Notes of up to this many characters are set large, so they can be read from afar. */
export const QUOTE_CHARS = 56

export const isLink = (asset: AssetDTO) => Boolean(asset.source_url) && asset.blob?.format !== 'pdf'

/** The text a tile shows: the note itself, without Markdown marks at the start of a line. Of a page it is what a visitor reads, or what was said about it, never its source. */
export function objectText(asset: AssetDTO): string {
  const page = asset.blob?.mime === 'text/html' && !asset.source_url
  return ((page ? htmlToPreviewText(asset.excerpt ?? '') : asset.excerpt) || asset.summary || asset.note || '').trim()
}

export function objectKind(asset: AssetDTO): ObjectKind {
  if (isLottieJsonAsset(asset)) return 'motion'
  const b = asset.blob
  const media = resolveAssetMediaKind(asset)
  const seen = Boolean(pictureUrl(asset))
  const family = b?.family || (b?.format ? familyOf(b.format) : '')
  switch (family || media) {
    case 'photo': case 'raw': case 'image': return seen ? 'photo' : 'file'
    case 'vector': return 'vector'
    case 'design': return seen ? 'design' : 'file'
    case 'video': return 'video'
    case 'audio': return 'audio'
    case 'font': return seen ? 'font' : 'file'
    case 'model': return seen ? 'model' : 'file'
    case 'book': return seen ? 'book' : 'file'
    case 'slides': return seen ? 'slides' : 'file'
    case 'sheet': return b?.facts?.grid?.length ? 'table' : seen ? 'note' : 'file'
    case 'code': return 'code'
    case 'doc': case 'web': case 'document': case 'interactive': {
      if (isLink(asset)) return 'link'
      const text = objectText(asset)
      if (!text) return seen ? 'book' : 'file'
      return text.replace(/^[#>\-*\s]+/, '').length <= QUOTE_CHARS && !/\n\s*\S+[\s\S]*\n/.test(text) ? 'quote' : 'note'
    }
    default: return 'file'
  }
}

/** These carry their own title or words inside, so the line under them says what they are instead. */
export const speaksForItself = (kind: ObjectKind) =>
  kind === 'quote' || kind === 'note' || kind === 'code' || kind === 'link' || kind === 'file' || kind === 'audio'

const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n))

/** Width over height of the picture itself, as it is shown. */
export function pictureAspect(asset: AssetDTO, fallback = 4 / 3): number {
  const b = asset.blob
  const w = b?.preview_width || b?.width
  const h = b?.preview_height || b?.height
  return w && h ? clamp(w / h, 0.42, 3.6) : fallback
}

/** Width of a tile for a height of 1. Pictures keep their proportions, writing gets the room it needs. */
export function objectRatio(asset: AssetDTO, kind = objectKind(asset)): number {
  const a = pictureAspect(asset)
  switch (kind) {
    case 'photo': case 'design': return a
    case 'vector': return clamp(a, 0.75, 1.7)
    case 'motion': {
      const [w, h] = ['w', 'h'].map((side) => Number(new RegExp(`"${side}"\\s*:\\s*(\\d+)`).exec(asset.excerpt ?? '')?.[1]))
      return w && h ? clamp(w / h, 0.75, 1.7) : 1
    }
    case 'video': return pictureAspect(asset, 16 / 9)
    case 'audio': return pictureUrl(asset) ? 1 : 1.62
    case 'font': return 1.4
    case 'model': return 4 / 3
    case 'book': return clamp(pictureAspect(asset, 0.72) * 1.16, 0.8, 1.5)
    case 'slides': return clamp(pictureAspect(asset, 16 / 9) * 0.94, 1.2, 1.7)
    case 'table': return clamp(0.5 + (asset.blob?.facts?.grid?.[0]?.length ?? 3) * 0.26, 1.05, 1.8)
    case 'quote': return 1.42
    case 'note': return clamp(0.8 + objectText(asset).length / 700, 0.86, 1.2)
    case 'code': return 1.36
    case 'link': return pictureUrl(asset) ? 1.18 : clamp(0.96 + objectText(asset).length / 800, 1, 1.3)
    default: return 1.06
  }
}
