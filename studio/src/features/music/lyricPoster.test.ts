import { describe, expect, it } from 'vitest'
import type { AudioTrackDTO } from '../../api/endpoints/audio'
import { breakLines, buildLyricPosterSvg, estimateWidth, type Measure } from './lyricPoster'

const TRACK = { asset_id: 'ast', title: 'Warm Chords', artist: 'Weft', album: 'Night', accent_color: '#D95D39' } as AudioTrackDTO
const COVER = 'data:image/png;base64,AAAA'
/** Every character ten wide, so the sums are easy to follow. */
const ten = (run: string) => [...run].length * 10
/** Every character as wide as it is high. */
const square: Measure = (text, size) => [...text].length * size

const line = (text: string, subText?: string) => ({ timeSec: 0, text, subText })

function poster(params: Partial<Parameters<typeof buildLyricPosterSvg>[0]> & { lines: Array<ReturnType<typeof line>> }) {
  const svg = new DOMParser().parseFromString(buildLyricPosterSvg({ track: TRACK, measure: square, ...params }), 'image/svg+xml')
  const texts = [...svg.querySelectorAll('text')].map((node) => ({ words: node.textContent ?? '', y: Number(node.getAttribute('y')), size: Number(node.getAttribute('font-size')) }))
  // What stands over the rule are the words of the song; under it are its name and who it is by.
  return { svg, words: texts.filter((text) => text.y < 1176), foot: texts.filter((text) => text.y > 1176), image: svg.querySelector('image') }
}

describe('breaking the words of a poster into lines', () => {
  it('breaks English between words and leaves no word alone on the last line', () => {
    expect(breakLines('aaaa bbbb cccc dd', 150, ten)).toEqual(['aaaa bbbb', 'cccc dd'])
    expect(breakLines('one two', 150, ten)).toEqual(['one two'])
  })

  it('breaks Chinese between characters, into lines about equally long', () => {
    expect(breakLines('暖纸桌面与钨丝灯下的深夜草图', 80, ten)).toEqual(['暖纸桌面与钨丝', '灯下的深夜草图'])
  })

  it('never begins a line with a closing mark or ends one with an opening mark', () => {
    for (const max of [30, 40, 50, 60, 70]) {
      const lines = breakLines('一二三四，五六七八。他说（好）！', max, ten)
      expect(lines.join('')).toBe('一二三四，五六七八。他说（好）！')
      for (const text of lines) {
        expect(text).not.toMatch(/^[，。）！]/)
        expect(text).not.toMatch(/（$/)
      }
    }
  })

  it('cuts a word that no line could hold, and loses none of it', () => {
    expect(breakLines('abcdefghij', 40, ten)).toEqual(['abcd', 'efgh', 'ij'])
    const long = 'Warm paper desk under tungsten light and the long night that comes after it'
    const lines = breakLines(long, 200, ten)
    expect(lines.join(' ')).toBe(long)
    expect(Math.max(...lines.map(ten))).toBeLessThanOrEqual(200)
  })

  it('estimates Chinese as square and Latin letters as narrower', () => {
    expect(estimateWidth('暖纸', 10, 'serif', 400)).toBe(20)
    expect(estimateWidth('il', 10, 'serif', 400)).toBeLessThan(estimateWidth('mw', 10, 'serif', 400))
  })
})

describe('the lyric poster', () => {
  it('prints the same text and cover on darkroom paper with light ink', () => {
    const content = { lines: [line('侧光', 'Window light')], coverDataUrl: COVER }
    const dark = poster({ ...content, paper: 'darkroom' })
    expect(dark.words).toEqual(poster(content).words)
    expect(dark.image?.getAttribute('href')).toBe(COVER)
    expect(dark.svg.querySelector('rect')?.getAttribute('fill')).toBe('#171716')
    expect(dark.svg.querySelector('text')?.getAttribute('fill')).toBe('#f5f2ea')
    expect(dark.svg.querySelectorAll('text')[1].getAttribute('fill')).toBe('#cac6bd')
    expect(poster({ ...content, paper: 'darkroom', layout: 'words' }).image).toBeNull()
  })

  it('keeps a long line inside the page', () => {
    const { words } = poster({ lines: [line('Warm paper desk under tungsten light')] })
    expect(words.length).toBeGreaterThan(1)
    for (const row of words) expect(row.words.length * row.size).toBeLessThanOrEqual(888)
    expect(words.map((row) => row.words).join(' ')).toBe('Warm paper desk under tungsten light')
  })

  it('sets fewer words larger', () => {
    const few = poster({ lines: [line('晨雾')] }).words[0].size
    const many = poster({ lines: Array.from({ length: 4 }, () => line('清晨的雾还没有散我们在窗边把昨天的草图又看了一遍')) }).words[0].size
    expect(few).toBeGreaterThan(many)
  })

  it('puts the cover over the words as a picture, or leaves it out', () => {
    const lines = [line('清晨的雾还没有散', 'The morning mist has not lifted')]
    const withCover = poster({ lines, coverDataUrl: COVER })
    const tall = Number(withCover.image!.getAttribute('height'))
    expect(tall).toBeGreaterThanOrEqual(360)
    for (const row of withCover.words) expect(row.y - row.size).toBeGreaterThan(96 + tall)
    // With few words it takes the whole column; squeezed by many, it stays a square at the left.
    const size = (image: Element) => [Number(image.getAttribute('width')), Number(image.getAttribute('height'))]
    const [wide, high] = size(poster({ lines: [line('晨雾')], coverDataUrl: COVER }).image!)
    expect(wide).toBe(888)
    expect(high).toBeGreaterThan(666)
    const [narrow, low] = size(poster({ lines: Array.from({ length: 4 }, () => line('很长的一句歌词'.repeat(8))), coverDataUrl: COVER }).image!)
    expect(narrow).toBe(low)
    expect(narrow).toBeLessThan(666)

    expect(poster({ lines, coverDataUrl: COVER, layout: 'words' }).image).toBeNull()
    expect(poster({ lines }).image).toBeNull()
  })

  it('ends in a mark what no size could hold, and never runs under the name of the song', () => {
    const endless = Array.from({ length: 4 }, () => line('很长的一句歌词'.repeat(90)))
    for (const coverDataUrl of [COVER, null]) {
      const { words, image } = poster({ lines: endless, coverDataUrl })
      expect(words.at(-1)!.words.endsWith('…')).toBe(true)
      expect(Math.max(...words.map((row) => row.y))).toBeLessThanOrEqual(1112)
      if (image) for (const row of words) expect(row.y - row.size).toBeGreaterThan(96 + Number(image.getAttribute('height')))
    }
  })

  it('does not let a remote cover or invalid XML controls into the downloadable poster', () => {
    const { image, svg } = poster({ lines: [line('before\u0003after')], coverDataUrl: 'https://example.test/cover' })
    expect(image).toBeNull()
    expect(svg.querySelector('parsererror')).toBeNull()
    expect([...svg.querySelectorAll('text')].map((node) => node.textContent).join('')).toContain('beforeafter')
  })

  it('bounds the work of fitting long track names and keeps runs of punctuation in the column', () => {
    let calls = 0
    buildLyricPosterSvg({ track: { ...TRACK, title: 't'.repeat(2000) }, lines: [line('Hi')], measure: (...args) => { calls += 1; return square(...args) } })
    expect(calls).toBeLessThan(100)
    const lines = breakLines('甲' + '。'.repeat(22), 60, ten)
    expect(lines.every((text) => ten(text) <= 60)).toBe(true)
  })

  it('writes the name of the song small at the foot, shortened when it is very long', () => {
    const { foot, svg } = poster({ lines: [line('hi')], track: { ...TRACK, title: `<Night> & ${'very long '.repeat(20)}` } as AudioTrackDTO })
    expect(svg.querySelector('parsererror')).toBeNull()
    expect(foot[0].words.startsWith('<Night> & very')).toBe(true)
    expect(foot[0].words.endsWith('…')).toBe(true)
    expect(foot[1].words).toBe('Weft · Night')
    expect(foot[0].size).toBeLessThan(poster({ lines: [line('hi')] }).words[0].size)
  })
})
