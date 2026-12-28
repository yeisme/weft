import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { setStudioLocale } from './index'
import {
  m17MusicMobileCopy,
  translateMusic,
  useMusicMobileT,
  type MusicMobileKey,
} from './m17MusicMobileCopy'

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()

afterEach(() => {
  setStudioLocale('zh-CN')
})

describe('M17 music & mobile copy', () => {
  const zh = m17MusicMobileCopy['zh-CN']
  const en = m17MusicMobileCopy.en

  it('keeps the zh-CN and en dictionaries at 100% key parity', () => {
    expect(Object.keys(zh).sort()).toEqual(Object.keys(en).sort())
    expect(Object.keys(en).length).toBeGreaterThan(100)
  })

  it('has no empty strings and identical {placeholder} sets in both locales', () => {
    for (const key of Object.keys(en) as MusicMobileKey[]) {
      expect(en[key].trim().length, `empty en.${key}`).toBeGreaterThan(0)
      expect(zh[key].trim().length, `empty zh-CN.${key}`).toBeGreaterThan(0)
      expect(placeholders(zh[key]), `placeholder mismatch for ${key}`).toEqual(
        placeholders(en[key]),
      )
    }
  })

  it('ships the Sosu-style labels the brief calls out, verbatim', () => {
    expect(zh.synced).toBe('同步于 {device}')
    expect(zh.closeLyrics).toBe('× 关闭歌词')
    expect(en.closeLyrics).toBe('× Close lyrics')
    expect(zh.editLyrics).toBe('✏️ 编辑歌词 / 笔记')
    expect(en.editLyrics).toBe('✏️ Edit Lyrics / Notes')
  })

  it('does not let CJK leak into the English dictionary', () => {
    for (const [key, value] of Object.entries(en)) {
      expect(/[一-鿿]/.test(value), `CJK in en.${key}`).toBe(false)
    }
  })

  it('interpolates params and leaves unknown tokens intact', () => {
    expect(translateMusic('zh-CN', 'synced', { device: 'DESKTOP' })).toBe('同步于 DESKTOP')
    expect(translateMusic('en', 'synced', { device: 'DESKTOP' })).toBe('Synced to DESKTOP')
    expect(translateMusic('en', 'synced')).toBe('Synced to {device}')
    expect(translateMusic('en', 'loopRange', { a: '0:10', b: '0:25' })).toBe(
      '0:10 to 0:25, over and over',
    )
  })

  it('falls back to English for an unknown locale at runtime', () => {
    expect(translateMusic('fr' as never, 'music')).toBe('Music')
  })

  it('useMusicMobileT follows the studio locale and keeps a stable identity per locale', () => {
    setStudioLocale('en')
    const { result, rerender } = renderHook(() => useMusicMobileT())
    const first = result.current
    expect(first('songs')).toBe('Songs')

    rerender()
    expect(result.current).toBe(first)

    act(() => setStudioLocale('zh-CN'))
    expect(result.current).not.toBe(first)
    expect(result.current('songs')).toBe('歌曲')
  })
})
