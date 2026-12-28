import { describe, expect, it } from 'vitest'
import { besideMark } from './RegionEditorPopover'

const seen = { left: 240, top: 100, right: 1100, bottom: 720 }
const size = { width: 272, height: 290 }

describe('besideMark', () => {
  it('stands to the right of the mark, level with its middle', () => {
    expect(besideMark({ left: 500, top: 300, right: 640, bottom: 400 }, seen, size)).toEqual({ x: 654, y: 205 })
  })

  it('goes to the left when there is no room on the right', () => {
    expect(besideMark({ left: 850, top: 300, right: 1000, bottom: 400 }, seen, size)).toEqual({ x: 564, y: 205 })
  })

  it('never leaves what can be seen, not even with a mark over the whole picture', () => {
    const place = besideMark({ left: 260, top: 110, right: 1090, bottom: 715 }, seen, size)
    expect(place.x).toBe(1100 - 8 - 272)
    expect(place.y).toBeGreaterThanOrEqual(108)
    expect(besideMark({ left: 500, top: 690, right: 510, bottom: 700 }, seen, size).y).toBe(720 - 8 - 290)
    expect(besideMark({ left: 500, top: 101, right: 510, bottom: 104 }, seen, size).y).toBe(108)
  })
})
