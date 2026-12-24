import { afterEach, describe, expect, it, vi } from 'vitest'
import { Spring } from './spring'

describe('drawer spring', () => {
  afterEach(() => vi.restoreAllMocks())

  it('arrives at its target and draws the values on the way', () => {
    let frame = 0
    const frames = new Map<number, FrameRequestCallback>()
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { const id = ++frame; frames.set(id, callback); return id })
    vi.stubGlobal('cancelAnimationFrame', (id: number) => { frames.delete(id) })
    vi.spyOn(performance, 'now').mockReturnValue(0)
    const values: number[] = []
    const spring = new Spring()
    spring.use((value) => values.push(value), false)
    spring.go(1)
    expect(values).toEqual([])

    let now = 0
    for (let i = 0; i < 240 && spring.at !== spring.target; i += 1) {
      now += 16
      const pending = [...frames.values()][0]
      expect(pending).toBeDefined()
      frames.delete([...frames.keys()][0]!)
      pending!(now)
    }
    expect(spring.at).toBe(1)
    expect(spring.target).toBe(1)
    expect(values.some((value) => value > 0 && value < 1)).toBe(true)
  })

  it('changes direction without jumping when a new target arrives', () => {
    let callback: FrameRequestCallback | undefined
    vi.stubGlobal('requestAnimationFrame', (next: FrameRequestCallback) => { callback = next; return 1 })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    const values: number[] = []
    const spring = new Spring()
    spring.use((value) => values.push(value), false)
    spring.go(1)
    callback!(16)
    const before = spring.at
    spring.go(0)
    callback!(32)
    expect(spring.at).toBeGreaterThan(before)
    expect(spring.at).toBeLessThan(0.2)
    for (let i = 0; i < 20 && spring.at >= before; i += 1) callback!(48 + i * 16)
    expect(spring.at).toBeLessThan(before)
  })

  it('jumps immediately when motion is still', () => {
    const draw = vi.fn()
    const spring = new Spring()
    spring.use(draw, true)
    spring.go(42)
    expect(spring.at).toBe(42)
    expect(draw).toHaveBeenLastCalledWith(42)
  })
})
