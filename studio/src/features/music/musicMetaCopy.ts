import { useCallback } from 'react'
import { useI18nStore, type StudioLocale } from '../../i18n'

/**
 * Self-contained bilingual copy for the M18 music metadata line (plays, last played, codec).
 * Kept local to `features/music` on purpose: `src/i18n/**` is owned by another lane, so new music
 * keys land here with the same "en is the source of truth, zh-CN is typed against it" contract as
 * m17MusicMobileCopy / m18MusicCopy. `musicMetaCopy.test.ts` re-checks parity at runtime.
 */
export const musicMetaCopy = {
  'zh-CN': {
    trackMeta: '歌曲信息',
    plays: '{count} 次播放',
    playsOnce: '播放 1 次',
    neverPlayed: '尚未播放',
    justNow: '刚刚',
    minutesAgo: '{count} 分钟前',
    hoursAgo: '{count} 小时前',
    yesterday: '昨天',
    daysAgo: '{count} 天前',
    monthsAgo: '{count} 个月前',
    bitrate: '{kbps} kbps',
  },
  en: {
    trackMeta: 'Track details',
    plays: '{count} plays',
    playsOnce: '1 play',
    neverPlayed: 'Never played',
    justNow: 'Just now',
    minutesAgo: '{count} min ago',
    hoursAgo: '{count} h ago',
    yesterday: 'Yesterday',
    daysAgo: '{count} d ago',
    monthsAgo: '{count} mo ago',
    bitrate: '{kbps} kbps',
  },
} as const

export type MusicMetaKey = keyof (typeof musicMetaCopy)['zh-CN']
export type MusicMetaT = (key: MusicMetaKey, params?: Record<string, string | number>) => string

export function translateMusicMeta(
  locale: StudioLocale,
  key: MusicMetaKey,
  params?: Record<string, string | number>,
): string {
  const dict = musicMetaCopy[locale] ?? musicMetaCopy.en
  let text: string = dict[key]
  if (params) {
    for (const [k, v] of Object.entries(params)) text = text.replaceAll(`{${k}}`, String(v))
  }
  return text
}

export function useMusicMetaT(): MusicMetaT {
  const locale = useI18nStore((s) => s.locale)
  return useCallback(
    (key: MusicMetaKey, params?: Record<string, string | number>) =>
      translateMusicMeta(locale, key, params),
    [locale],
  )
}

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/**
 * Localised relative time for `last_played_at`. Returns an empty string for missing / unparsable
 * timestamps so callers can drop the chip instead of rendering a placeholder.
 */
export function relativePlayedAt(iso: string | null | undefined, t: MusicMetaT, now = Date.now()): string {
  if (!iso) return ''
  const ts = Date.parse(iso)
  if (!Number.isFinite(ts)) return ''
  const delta = now - ts
  if (delta < MINUTE) return t('justNow')
  if (delta < HOUR) return t('minutesAgo', { count: Math.floor(delta / MINUTE) })
  if (delta < DAY) return t('hoursAgo', { count: Math.floor(delta / HOUR) })
  const days = Math.floor(delta / DAY)
  if (days === 1) return t('yesterday')
  if (days < 30) return t('daysAgo', { count: days })
  return t('monthsAgo', { count: Math.max(1, Math.round(days / 30)) })
}

/** `12 plays` / `1 play`, plus the relative last-played time when the API has one. */
export function playHistoryLabels(
  track: { play_count: number; last_played_at?: string },
  t: MusicMetaT,
  now = Date.now(),
): string[] {
  const labels: string[] = []
  if (track.play_count > 0) {
    labels.push(track.play_count === 1 ? t('playsOnce') : t('plays', { count: track.play_count }))
  }
  const played = relativePlayedAt(track.last_played_at, t, now)
  if (played) labels.push(played)
  return labels
}

/** `flac · 2800 kbps` — empty when the source carries no technical metadata. */
export function formatCodecRate(track: { codec: string; bitrate_kbps: number }): string {
  const codec = track.codec ? track.codec.toUpperCase() : ''
  const rate = track.bitrate_kbps > 0 ? `${Math.round(track.bitrate_kbps)} kbps` : ''
  return [codec, rate].filter(Boolean).join(' · ')
}
