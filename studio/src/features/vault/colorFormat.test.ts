import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  clusterHueBuckets,
  COLOR_FORMAT_STORAGE_KEY,
  COLOR_RIBBON_STORAGE_KEY,
  formatColor,
  hexToOklch,
  hueOf,
  loadColorFormat,
  loadColorRibbonOpen,
  RIBBON_HUES,
  saveColorFormat,
  saveColorRibbonOpen,
} from './colorFormat'
import { ASSET_ID_MIME, ASSET_IDS_MIME, decodeAssetIdsPayload, encodeAssetIdsPayload } from './dragPayload'

beforeEach(() => {
  localStorage.clear()
})

afterEach(() => {
  localStorage.clear()
})

describe('colorFormat (#14)', () => {
  it('formats a swatch as HEX, RGB and OKLCH matching the design system §2.7 table', () => {
    // Terracotta #ab5a4a is listed as OKLCH 0.560 0.110 32°.
    expect(formatColor('#ab5a4a', 'hex')).toBe('#AB5A4A')
    expect(formatColor('#ab5a4a', 'rgb')).toBe('rgb(171 90 74)')
    const [l, c, h] = hexToOklch('#ab5a4a') as [number, number, number]
    expect(l).toBeCloseTo(0.56, 2)
    expect(c).toBeCloseTo(0.11, 2)
    expect(h).toBeCloseTo(32, 0)
    expect(formatColor('#ab5a4a', 'oklch')).toMatch(/^oklch\(56\.0% 0\.\d{3} 32\)$/)
    // Azurite #5e6fb5 is listed as 0.560 0.110 272°.
    const [, c2, h2] = hexToOklch('#5e6fb5') as [number, number, number]
    expect(c2).toBeCloseTo(0.11, 2)
    expect(h2).toBeCloseTo(272, 0)
  })

  it('passes non-colour input through untouched', () => {
    expect(formatColor('not-a-color', 'rgb')).toBe('not-a-color')
    expect(hueOf('nope')).toBeNull()
    expect(hueOf(undefined)).toBeNull()
  })

  it('reports the OKLCH hue of a colour and treats near-greys as achromatic', () => {
    // The paper swatch table (§2.7) lists Terracotta at 32° and Azurite at 272°.
    expect(hueOf('#ab5a4a')).toBeCloseTo(32, 0)
    expect(hueOf('#5e6fb5')).toBeCloseTo(272, 0)
    expect(hueOf('#808080')).toBeNull()
    expect(hueOf('#c8c8c4')).toBeNull()
  })

  it('clusters real extracted colours into 30° hue buckets and hides empty buckets', () => {
    const buckets = clusterHueBuckets(['#e0862a', '#ab5a4a', '#3a8753', '#5e6fb5', '#808080', '#3a8753'])
    const hues = buckets.map((b) => b.hue)
    expect(hues).toEqual([...hues].sort((a, b) => a - b))
    for (const hue of hues) expect(RIBBON_HUES).toContain(hue)
    expect(hues).toEqual([30, 60, 150, 270])
    // The bucket representative is the first real colour that landed in it, never a palette value.
    expect(buckets.find((b) => b.hue === 30)?.hex).toBe('#ab5a4a')
    expect(buckets.find((b) => b.hue === 60)?.hex).toBe('#e0862a')
    // Grey belongs to color:mono and never shows as a hue dot.
    expect(buckets.some((b) => b.hex === '#808080')).toBe(false)
    expect(clusterHueBuckets([])).toEqual([])
  })

  it('persists the colour format and the ribbon open state under versioned keys', () => {
    expect(loadColorFormat()).toBe('hex')
    expect(loadColorRibbonOpen()).toBe(false)

    saveColorFormat('oklch')
    saveColorRibbonOpen(true)
    expect(JSON.parse(localStorage.getItem(COLOR_FORMAT_STORAGE_KEY) ?? '{}')).toEqual({ v: 1, format: 'oklch' })
    expect(JSON.parse(localStorage.getItem(COLOR_RIBBON_STORAGE_KEY) ?? '{}')).toEqual({ v: 1, open: true })
    expect(loadColorFormat()).toBe('oklch')
    expect(loadColorRibbonOpen()).toBe(true)

    // Unknown versions or corrupted values fall back to the defaults.
    localStorage.setItem(COLOR_FORMAT_STORAGE_KEY, JSON.stringify({ v: 2, format: 'pantone' }))
    localStorage.setItem(COLOR_RIBBON_STORAGE_KEY, '{not json')
    expect(loadColorFormat()).toBe('hex')
    expect(loadColorRibbonOpen()).toBe(false)
  })
})

describe('drag payload contract (#15)', () => {
  it('round-trips the JSON array of asset ids', () => {
    const raw = encodeAssetIdsPayload(['a1', 'a2', 'a3'])
    expect(raw).toBe('["a1","a2","a3"]')
    expect(decodeAssetIdsPayload(raw)).toEqual(['a1', 'a2', 'a3'])
    expect(ASSET_ID_MIME).toBe('application/x-weft-asset-id')
    expect(ASSET_IDS_MIME).toBe('application/x-weft-asset-ids')
  })

  it('rejects malformed payloads instead of throwing', () => {
    expect(decodeAssetIdsPayload(null)).toBeNull()
    expect(decodeAssetIdsPayload('')).toBeNull()
    expect(decodeAssetIdsPayload('{')).toBeNull()
    expect(decodeAssetIdsPayload('{"id":"a1"}')).toBeNull()
    expect(decodeAssetIdsPayload('[1, 2]')).toBeNull()
    expect(decodeAssetIdsPayload('[1, "a1"]')).toEqual(['a1'])
  })
})
