import { useI18n } from '../../i18n'

/** The server writes these where a file does not say. They are nobody's name, so they are said in the language of whoever reads. */
const UNSAID: Record<string, { zh: string; en: string }> = {
  'Unknown Artist': { zh: '未知艺人', en: 'Unknown artist' },
  'Single & Demos': { zh: '单曲', en: 'Singles' },
}

/** The name of an artist or an album, for people. */
export function musicName(name: string, zh: boolean): string {
  const unsaid = UNSAID[name]
  return unsaid ? (zh ? unsaid.zh : unsaid.en) : name
}

export function useMusicName(): (name: string) => string {
  const zh = useI18n().locale === 'zh-CN'
  return (name) => musicName(name, zh)
}

/** Only what the file says itself: for a poster, a lock screen, a line that is better empty. */
export const givenName = (name: string): string => (UNSAID[name] ? '' : name)

/** Who made it, where somebody is named; else the album; else nothing. */
export const trackArtist = ({ artist, album }: { artist: string; album: string }): string => givenName(artist) || givenName(album)
