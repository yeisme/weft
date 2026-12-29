import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { Kinds } from './PageBar'

afterEach(() => vi.unstubAllGlobals())

it('fades only while more categories remain to the right, including after a resize', () => {
  const disconnect = vi.fn()
  let resize!: () => void
  vi.stubGlobal('ResizeObserver', class {
    constructor(notify: () => void) { resize = notify }
    observe() {}
    disconnect = disconnect
  })
  const onChange = vi.fn()
  const { unmount } = render(
    <Kinds label="Sections" value="songs" onChange={onChange} options={[
      { value: 'songs', label: 'Songs' }, { value: 'lists', label: 'Playlists' },
    ]} />,
  )
  const row = screen.getByRole('group', { name: 'Sections' })
  Object.defineProperties(row, { scrollWidth: { value: 208 }, clientWidth: { configurable: true, value: 210 } })
  resize()
  expect(row).toHaveAttribute('data-at-end')
  Object.defineProperty(row, 'clientWidth', { value: 160 })
  resize()
  expect(row).not.toHaveAttribute('data-at-end')
  fireEvent.scroll(row, { target: { scrollLeft: 47.7 } })
  expect(row).toHaveAttribute('data-at-end')
  fireEvent.click(screen.getByRole('button', { name: 'Playlists' }))
  expect(onChange).toHaveBeenCalledExactlyOnceWith('lists')
  fireEvent.scroll(row, { target: { scrollLeft: 0 } })
  expect(row).not.toHaveAttribute('data-at-end')
  unmount()
  expect(disconnect).toHaveBeenCalled()
})
