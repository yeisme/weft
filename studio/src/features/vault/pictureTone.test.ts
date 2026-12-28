import { describe, expect, it } from 'vitest'
import { applyTone, type PictureTone } from './pictureTone'

const after = (tone: PictureTone, ...pixel: number[]) => {
  const pixels = new Uint8ClampedArray([...pixel, 200])
  applyTone(pixels, tone)
  return [...pixels]
}

describe('the tone of a picture', () => {
  it('leaves the original and what is see-through alone', () => {
    expect(after('original', 12, 34, 56)).toEqual([12, 34, 56, 200])
    expect(after('bw', 12, 34, 56)[3]).toBe(200)
  })

  it('takes the colour out for black and white, and keeps the middle in the middle', () => {
    const [r, g, b] = after('bw', 200, 40, 90)
    expect([g, b]).toEqual([r, r])
    expect(after('bw', 128, 128, 128)[0]).toBeCloseTo(128, -1)
  })

  it('pulls light and dark apart for contrast', () => {
    expect(after('contrast', 200, 200, 200)[0]).toBeGreaterThan(200)
    expect(after('contrast', 50, 50, 50)[0]).toBeLessThan(50)
  })

  it('warms white to the colour of paper', () => {
    const [r, , b] = after('paper', 230, 230, 230)
    expect(r).toBeGreaterThan(b)
  })
})
