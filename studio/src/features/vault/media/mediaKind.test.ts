import { describe, expect, it } from 'vitest'
import type { AssetDTO } from '../../../api/types.gen'
import { isLottieAnimationData, isLottieJsonAsset, isSvgAsset } from './mediaKind'

const VALID_LOTTIE_JSON = {
  v: '5.12.2',
  fr: 60,
  ip: 0,
  op: 120,
  w: 256,
  h: 256,
  layers: [{ ind: 1, ty: 4, nm: 'Shape' }],
}

const LOTTIE_ASSET = {
  id: 'ast_lottie_01',
  title: 'Button Micro.json',
  excerpt: JSON.stringify(VALID_LOTTIE_JSON),
  blob: {
    sha256: 'f'.repeat(64),
    size: 2048,
    mime: 'application/json',
    media_kind: 'document',
    created_at: '2026-12-18T00:00:00Z',
  },
} as AssetDTO

describe('Files that say what they are inside', () => {
  it('knows an animation by its first words, even when they are cut off, and no other JSON', () => {
    expect(isLottieAnimationData(VALID_LOTTIE_JSON)).toBe(true)
    expect(isLottieAnimationData({ name: 'pkg', version: '1.0.0' })).toBe(false)
    expect(isLottieJsonAsset(LOTTIE_ASSET)).toBe(true)
    expect(
      isLottieJsonAsset({
        ...LOTTIE_ASSET,
        title: 'truncated.json',
        excerpt: '{"v":"5.9.0","fr":30,"ip":0,"op":60,"layers":[{"ind":1',
      }),
    ).toBe(true)
    expect(
      isLottieJsonAsset({
        ...LOTTIE_ASSET,
        title: 'config.json',
        excerpt: '{"theme":"paper","fps":60}',
      }),
    ).toBe(false)
  })

  it('knows a drawing by its format, its type or its name', () => {
    expect(isSvgAsset({ title: 'logo', blob: { format: 'svg' } as AssetDTO['blob'] })).toBe(true)
    expect(isSvgAsset({ title: 'logo.svg', blob: undefined })).toBe(true)
    expect(isSvgAsset({ title: 'logo.svg', blob: { format: 'png' } as AssetDTO['blob'] })).toBe(false)
  })
})
