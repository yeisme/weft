import { describe, expect, it } from 'vitest'
import {
  formatCodecRate,
  musicMetaCopy,
  playHistoryLabels,
  relativePlayedAt,
  translateMusicMeta,
  type MusicMetaT,
} from './musicMetaCopy'

const en = (key: Parameters<MusicMetaT>[0], params?: Record<string, string | number>) =>
  translateMusicMeta('en', key, params)
const zh = (key: Parameters<MusicMetaT>[0], params?: Record<string, string | number>) =>
  translateMusicMeta('zh-CN', key, params)

const NOW = Date.parse('2026-12-01T12:00:00Z')

describe('musicMetaCopy', () => {
  it('keeps zh-CN / en key parity (same keys, no empty strings)', () => {
    const enKeys = Object.keys(musicMetaCopy.en).sort()
    const zhKeys = Object.keys(musicMetaCopy['zh-CN']).sort()
    expect(zhKeys).toEqual(enKeys)
    for (const key of enKeys) {
      expect(en(key as Parameters<MusicMetaT>[0])).not.toBe('')
      expect(zh(key as Parameters<MusicMetaT>[0])).not.toBe('')
    }
  })

  it('interpolates the count / bitrate placeholders in both locales', () => {
    expect(en('plays', { count: 7 })).toBe('7 plays')
    expect(zh('plays', { count: 7 })).toBe('7 次播放')
    expect(en('bitrate', { kbps: 2800 })).toBe('2800 kbps')
    expect(zh('bitrate', { kbps: 2800 })).toBe('2800 kbps')
  })
})

describe('relativePlayedAt', () => {
  const at = (iso: string | undefined) => relativePlayedAt(iso, en, NOW)

  it('returns an empty string for missing / unparsable timestamps', () => {
    expect(at(undefined)).toBe('')
    expect(at('not-a-date')).toBe('')
  })

  it('buckets minutes, hours, yesterday, days and months', () => {
    expect(at(new Date(NOW - 20_000).toISOString())).toBe('Just now')
    expect(at(new Date(NOW - 5 * 60_000).toISOString())).toBe('5 min ago')
    expect(at(new Date(NOW - 3 * 3_600_000).toISOString())).toBe('3 h ago')
    expect(at(new Date(NOW - 24 * 3_600_000).toISOString())).toBe('Yesterday')
    expect(at(new Date(NOW - 4 * 86_400_000).toISOString())).toBe('4 d ago')
    expect(at(new Date(NOW - 95 * 86_400_000).toISOString())).toBe('3 mo ago')
  })

  it('localises the same buckets into zh-CN', () => {
    const ago = (ms: number) => relativePlayedAt(new Date(NOW - ms).toISOString(), zh, NOW)
    expect(ago(10_000)).toBe('刚刚')
    expect(ago(5 * 60_000)).toBe('5 分钟前')
    expect(ago(3 * 3_600_000)).toBe('3 小时前')
    expect(ago(24 * 3_600_000)).toBe('昨天')
  })
})

describe('playHistoryLabels', () => {
  it('omits everything when the track has never been played', () => {
    expect(playHistoryLabels({ play_count: 0 }, en, NOW)).toEqual([])
  })

  it('uses the singular copy for a single play and appends the relative time', () => {
    expect(
      playHistoryLabels(
        { play_count: 1, last_played_at: new Date(NOW - 2 * 86_400_000).toISOString() },
        en,
        NOW,
      ),
    ).toEqual(['1 play', '2 d ago'])
  })

  it('lists play count then last played', () => {
    expect(
      playHistoryLabels(
        { play_count: 12, last_played_at: new Date(NOW - 3 * 3_600_000).toISOString() },
        en,
        NOW,
      ),
    ).toEqual(['12 plays', '3 h ago'])
  })
})

describe('formatCodecRate', () => {
  it('joins the upper-cased codec and the rounded bitrate', () => {
    expect(formatCodecRate({ codec: 'flac', bitrate_kbps: 2800 })).toBe('FLAC · 2800 kbps')
  })

  it('drops whichever half is missing', () => {
    expect(formatCodecRate({ codec: 'aac', bitrate_kbps: 0 })).toBe('AAC')
    expect(formatCodecRate({ codec: '', bitrate_kbps: 320 })).toBe('320 kbps')
    expect(formatCodecRate({ codec: '', bitrate_kbps: 0 })).toBe('')
  })
})
