import type { AssetDTO } from '../../../api/types.gen'
import { familyOf } from '../../../formats/registry'
import { pictureUrl, resolveAssetMediaKind } from '../media/mediaKind'

/** What a file is on the wall. Each family of formats is one thing you can recognise from across the room. */
export type ObjectKind =
  | 'print' | 'drawing' | 'acetate' | 'film' | 'sleeve' | 'specimen' | 'turntable' | 'booklet' | 'slides'
  | 'ledger' | 'card' | 'sheet' | 'code' | 'clipping' | 'box'

/** Notes of up to this many characters are written on an index card, large enough to read from afar. */
export const CARD_CHARS = 56

export const isClip = (asset: AssetDTO) => Boolean(asset.source_url) && asset.blob?.format !== 'pdf'

/** The text a paper object shows: the note itself, without Markdown marks at the start of a line. */
export function objectText(asset: AssetDTO): string {
  return (asset.excerpt || asset.summary || asset.note || '').trim()
}

export function objectKind(asset: AssetDTO): ObjectKind {
  const b = asset.blob
  const media = resolveAssetMediaKind(asset)
  const seen = Boolean(pictureUrl(asset))
  const family = b?.family || (b?.format ? familyOf(b.format) : '')
  switch (family || media) {
    case 'photo': case 'raw': case 'image': return seen ? 'print' : 'box'
    case 'vector': return 'drawing'
    case 'design': return seen ? 'acetate' : 'box'
    case 'video': return 'film'
    case 'audio': return 'sleeve'
    case 'font': return seen ? 'specimen' : 'box'
    case 'model': return seen ? 'turntable' : 'box'
    case 'book': return seen ? 'booklet' : 'box'
    case 'slides': return seen ? 'slides' : 'box'
    case 'sheet': return b?.facts?.grid?.length ? 'ledger' : seen ? 'sheet' : 'box'
    case 'code': return 'code'
    case 'doc': case 'web': case 'document': case 'interactive': {
      if (isClip(asset)) return 'clipping'
      const text = objectText(asset)
      if (!text) return seen ? 'sheet' : 'box'
      return text.replace(/^[#>\-*\s]+/, '').length <= CARD_CHARS && !/\n\s*\S+[\s\S]*\n/.test(text) ? 'card' : 'sheet'
    }
    default: return 'box'
  }
}

const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n))

/** Width over height of the picture itself, as it is shown. */
export function pictureAspect(asset: AssetDTO, fallback = 4 / 3): number {
  const b = asset.blob
  const w = b?.preview_width || b?.width
  const h = b?.preview_height || b?.height
  return w && h ? clamp(w / h, 0.42, 3.6) : fallback
}

/** Shares of the row height that an object spends on its own material. objects.css uses the same numbers. */
export const PRINT_EDGE = 0.026
export const PILE = 0.05
export const FILM_BAND = 0.155

/** How many frames of a film are in view: always a whole one, with its neighbours cut off at the ends. */
export function framesInView(aspect: number): number {
  return clamp(1.86 / (aspect * (1 - 2 * FILM_BAND)), 1.42, 4.2)
}

/** Width of the whole object for a height of 1. Pictures keep their proportions, writing gets the room it needs. */
export function objectRatio(asset: AssetDTO, kind = objectKind(asset)): number {
  const a = pictureAspect(asset)
  switch (kind) {
    case 'print': return a * (1 - 2 * PRINT_EDGE) + 2 * PRINT_EDGE
    case 'drawing': return clamp(a, 0.7, 1.7)
    case 'acetate': return a * 0.835 + 0.06 + PILE
    case 'film': {
      const frame = pictureAspect(asset, 16 / 9)
      return framesInView(frame) * frame * (1 - 2 * FILM_BAND)
    }
    case 'sleeve': return 1.13
    case 'specimen': return 1.4
    case 'turntable': return 4 / 3
    case 'booklet': return pictureAspect(asset, 0.72) * 0.97 + 0.05
    case 'slides': return pictureAspect(asset, 16 / 9) * 0.94 + 0.03
    case 'ledger': return clamp(0.5 + (asset.blob?.facts?.grid?.[0]?.length ?? 3) * 0.24, 0.98, 1.7)
    case 'card': return 1.5
    case 'sheet': return clamp(0.7 + objectText(asset).length / 900, 0.74, 1.02)
    case 'code': return 1.32
    case 'clipping': return clamp(0.78 + objectText(asset).length / 500, 0.82, 1.14)
    default: return 1.06
  }
}
