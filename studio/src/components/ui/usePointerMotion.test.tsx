import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Button } from './Button'
import { Spotlight } from './Spotlight'
import { usePointerMotion } from './usePointerMotion'

const media = Object.assign(new EventTarget(), { matches: true })
const frames = new Map<number, FrameRequestCallback>()
let renderCount = 0

function Surface({ reduced = false }: { reduced?: boolean }) {
  usePointerMotion(reduced)
  renderCount++
  return (
    <>
      <article className="weft-card-interactive"><Spotlight /><span>Card</span></article>
      <article className="weft-card-interactive"><Spotlight /><span>Next card</span></article>
      <Button variant="primary">Create</Button>
      <Button variant="primary" loading>Save</Button>
      <Button variant="secondary">Cancel</Button>
    </>
  )
}

function paint() {
  const batch = Array.from(frames.values())
  frames.clear()
  for (const run of batch) run(1)
}

function move(target: Element, x = 30, y = 65, pointerType = 'mouse') {
  fireEvent.pointerMove(target, { pointerType, clientX: x, clientY: y })
}

beforeEach(() => {
  media.matches = true
  renderCount = 0
  let next = 0
  vi.stubGlobal('matchMedia', () => media)
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => {
    frames.set(++next, fn)
    return next
  })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id))
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 15, 100, 100))
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  frames.clear()
})

describe('Studio pointer motion', () => {
  it('coalesces moves into one measurement, clamps parallax and never rerenders a tile', () => {
    render(<Surface />)
    const [card] = screen.getAllByRole('article')
    const target = screen.getByText('Card')
    move(target)
    move(target, 85, 40)
    expect(frames.size).toBe(1)
    expect(card.getBoundingClientRect).not.toHaveBeenCalled()
    paint()
    expect(card.getBoundingClientRect).toHaveBeenCalledOnce()
    expect(card.style.getPropertyValue('--mouse-x')).toBe('75.0px')
    expect(card.style.getPropertyValue('--mouse-y')).toBe('25.0px')
    expect(card.style.getPropertyValue('--pointer-x')).toBe('0.500')
    move(target, 280, -40)
    paint()
    expect(card.style.getPropertyValue('--pointer-x')).toBe('1.000')
    expect(card.style.getPropertyValue('--pointer-y')).toBe('-1.000')
    expect(renderCount).toBe(1)
  })

  it('hands the glow to the card the pointer is over now, and gives buttons none', () => {
    render(<Surface />)
    const [first, second] = screen.getAllByRole('article')
    move(screen.getByText('Card'))
    paint()
    expect(first).toHaveAttribute('data-tracking', 'true')
    move(screen.getByText('Next card'))
    expect(first).not.toHaveAttribute('data-tracking')
    paint()
    expect(second).toHaveAttribute('data-tracking', 'true')
    // Also before the frame for the card left behind has been painted.
    move(screen.getByText('Card'))
    move(screen.getByText('Next card'))
    expect(frames.size).toBe(1)
    paint()
    expect(first).not.toHaveAttribute('data-tracking')
    expect(second).toHaveAttribute('data-tracking', 'true')
    for (const name of ['Create', 'Save', 'Cancel']) {
      move(screen.getByRole('button', { name }))
      expect(frames.size).toBe(0)
      expect(document.querySelector('[data-tracking]')).toBeNull()
    }
  })

  it('ignores touch, cancels drags and scroll, and clears frames when preferences change', () => {
    const { rerender, unmount } = render(<Surface />)
    const [card] = screen.getAllByRole('article')
    move(card, 10, 10, 'touch')
    expect(frames.size).toBe(0)
    move(card)
    fireEvent.dragStart(card)
    expect(frames.size).toBe(0)
    move(card)
    paint()
    fireEvent.scroll(card)
    expect(card.style.getPropertyValue('--mouse-x')).toBe('')
    move(card)
    media.matches = false
    media.dispatchEvent(new Event('change'))
    move(card)
    expect(frames.size).toBe(0)
    media.matches = true
    move(card)
    paint()
    rerender(<Surface reduced />)
    expect(card).not.toHaveAttribute('data-tracking')
    move(card)
    expect(frames.size).toBe(0)
    rerender(<Surface />)
    move(card)
    unmount()
    expect(frames.size).toBe(0)
  })
})
