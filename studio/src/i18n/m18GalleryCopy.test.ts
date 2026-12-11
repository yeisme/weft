import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { setStudioLocale } from './index'
import { m18GalleryCopy, translateGallery, useGalleryT, type M18GalleryKey } from './m18GalleryCopy'

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()

afterEach(() => {
  setStudioLocale('zh-CN')
})

describe('M18 gallery copy (Lane 2)', () => {
  const zh = m18GalleryCopy['zh-CN']
  const en = m18GalleryCopy.en

  it('keeps zh-CN and en dictionaries at 100% key parity', () => {
    expect(Object.keys(zh).sort()).toEqual(Object.keys(en).sort())
    expect(Object.keys(en).length).toBeGreaterThanOrEqual(50)
  })

  it('has no empty strings and identical {placeholder} sets in both locales', () => {
    for (const key of Object.keys(en) as M18GalleryKey[]) {
      expect(en[key].trim().length, `empty en.${key}`).toBeGreaterThan(0)
      expect(zh[key].trim().length, `empty zh-CN.${key}`).toBeGreaterThan(0)
      expect(placeholders(zh[key]), `placeholder mismatch for ${key}`).toEqual(
        placeholders(en[key]),
      )
    }
  })

  it('does not leak CJK characters into the English dictionary', () => {
    for (const [key, value] of Object.entries(en)) {
      expect(/[\u4e00-\u9fff]/.test(value), `CJK in en.${key}`).toBe(false)
    }
  })

  it('uses Sentence case for English labels (no Title Case inside a phrase)', () => {
    // Product names from the terminology table that keep their capitalisation.
    const properNouns = new Set(['Quick', 'Look'])
    for (const [key, value] of Object.entries(en)) {
      const segments = value.split(/[.·:(]/)
      for (const segment of segments) {
        const words = segment.split(/\s+/).filter((word) => /^[A-Z][a-z]{3,}$/.test(word))
        const stray = words.filter(
          (word, idx) => idx > 0 && !properNouns.has(word) && !properNouns.has(words[idx - 1] ?? ''),
        )
        expect(stray, `Title Case in en.${key}: ${value}`).toEqual([])
      }
    }
  })

  it('interpolates parameters and follows the studio locale', () => {
    expect(translateGallery('zh-CN', 'ribbon.hueAria', { deg: 30, count: 124 })).toBe(
      '色相 30°，约 124 项',
    )
    expect(translateGallery('en', 'ribbon.hueAria', { deg: 30, count: 124 })).toBe(
      'Hue 30°, about 124 items',
    )
    expect(translateGallery('en', 'swatch.copied', { value: '#ab5a4a' })).toBe('Copied #ab5a4a')
    expect(translateGallery('en', 'lightbox.zoomPill')).toBe(
      'Zoom {percent}%. Press ⌘0 to reset.',
    )

    const { result } = renderHook(() => useGalleryT())
    expect(result.current('ribbon.toggle')).toBe('色谱')
    act(() => setStudioLocale('en'))
    expect(result.current('ribbon.toggle')).toBe('Colour spectrum')
  })
})
