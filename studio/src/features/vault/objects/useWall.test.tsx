import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { useWall } from './useWall'

function box(width: number, height: number, top = 0) {
  const el = document.createElement('div')
  Object.defineProperties(el, {
    clientWidth: { configurable: true, value: width },
    clientHeight: { configurable: true, value: height },
    offsetTop: { configurable: true, value: top },
  })
  return el
}

afterEach(cleanup)

describe('useWall', () => {
  it('draws only rows near an 800px window and draws later rows after scrolling', () => {
    const scroller = box(1000, 800)
    const canvas = box(1000, 0)
    const ids = Array.from({ length: 400 }, (_, i) => `asset-${i}`)
    const refs = { current: scroller as HTMLElement }
    const canvasRef = { current: canvas as HTMLElement }
    const lay = (width: number) => ({
      rows: ids.map((_, i) => ({ from: i, to: i + 1, top: i * 180, height: Math.min(width, 100) })),
      height: ids.length * 180,
    })

    const { result, rerender } = renderHook(() => useWall(refs, canvasRef, { lay, ids, picked: -1, scope: 'all' }))
    expect(result.current.ready).toBe(true)
    expect(result.current.to).toBeLessThan(ids.length)

    act(() => {
      scroller.scrollTop = 18_000
      scroller.dispatchEvent(new Event('scroll'))
    })
    rerender()
    expect(result.current.from).toBeGreaterThan(0)
    expect(result.current.from).toBeLessThan(result.current.to)
  })

  it('starts a new scope at the top', () => {
    const scroller = box(1000, 800)
    const canvas = box(1000, 0)
    const ids = ['a', 'b', 'c']
    const refs = { current: scroller as HTMLElement }
    const canvasRef = { current: canvas as HTMLElement }
    const lay = () => ({ rows: ids.map((_, i) => ({ from: i, to: i + 1, top: i * 180, height: 100 })), height: 540 })
    const { rerender } = renderHook(({ scope }) => useWall(refs, canvasRef, { lay, ids, picked: -1, scope }), { initialProps: { scope: 'first' } })
    scroller.scrollTop = 220
    rerender({ scope: 'second' })
    expect(scroller.scrollTop).toBe(0)
  })

  it('keeps the held object close to the same top distance when the layout changes', () => {
    const scroller = box(1000, 800)
    const canvas = box(1000, 0)
    const ids = ['a', 'b', 'c']
    const refs = { current: scroller as HTMLElement }
    const canvasRef = { current: canvas as HTMLElement }
    let rowTop = 220
    const makeLay = () => () => ({ rows: [{ from: 0, to: 1, top: 0, height: 100 }, { from: 1, to: 2, top: rowTop, height: 100 }, { from: 2, to: 3, top: rowTop + 120, height: 100 }], height: rowTop + 220 })
    const { result, rerender } = renderHook(({ lay }) => useWall(refs, canvasRef, { lay, ids, picked: -1, scope: 'all' }), { initialProps: { lay: makeLay() } })
    const tile = document.createElement('div')
    tile.getBoundingClientRect = () => ({ top: 140 } as DOMRect)
    scroller.getBoundingClientRect = () => ({ top: 20 } as DOMRect)
    act(() => result.current.holdOn(tile, 'b'))
    scroller.scrollTop = 100
    rowTop = 320
    rerender({ lay: makeLay() })
    expect(scroller.scrollTop).toBe(200)
  })
})
