import { expect, it } from 'vitest'
import { whiteBoard } from './whiteBoard'

const sample = (color: number[], count = 100) => new Uint8ClampedArray(Array.from({ length: count }, () => color).flat())

it('recognises bright sheets even with a little dark type', () => {
  const page = sample([254, 252, 250, 255])
  page.set(sample([12, 14, 15, 255], 9))
  expect(whiteBoard(page)).toBe(true)
  page.set(sample([12, 14, 15, 255], 38))
  expect(whiteBoard(page)).toBe(false)
})

it('leaves empty, transparent, coloured and midtone thumbnails alone', () => {
  for (const pixels of [new Uint8ClampedArray(), sample([255, 255, 255, 0]), sample([245, 249, 255, 255]), sample([200, 200, 200, 255])]) {
    expect(whiteBoard(pixels)).toBe(false)
  }
})
