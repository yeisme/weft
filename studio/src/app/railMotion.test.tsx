import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { daemon, folder, renderAt, testClient } from '../test/library'
import { LeftRail } from './LeftRail'
import { MobileBottomNav } from './MobileBottomNav'
import { RailRow } from './rail/RailRow'
import { useRailIndicator } from './useRailIndicator'

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function Rail({ current }: { current: 'tile' | 'row' | null }) {
  const ref = useRailIndicator('vertical', 'pinned')
  return (
    <nav>
      <span data-testid="marker" ref={ref} />
      <div><a aria-current={current === 'tile' ? 'page' : undefined}>All</a></div>
      <div>
        {current && (
          <RailRow active={current === 'row'} label="Tags" icon={null} onClick={() => {}} />
        )}
      </div>
    </nav>
  )
}

it('tracks content offsets across groups, resize and collapse, independently of scroll', async () => {
  let top = 200
  let resize = () => {}
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { resize = callback }
    observe() {}
    disconnect() {}
  })
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(90)
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(30)
  vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) {
    return this.tagName === 'BUTTON' ? top : 12
  })
  const { rerender } = render(<Rail current="tile" />)
  const marker = screen.getByTestId('marker')
  expect(marker.style.transform).toContain('27px')
  screen.getByRole('navigation').scrollTop = 100
  rerender(<Rail current="row" />)
  await waitFor(() => expect(marker.style.transform).toContain('215px'))
  top += 50
  resize()
  expect(marker.style.transform).toContain('265px')
  rerender(<Rail current={null} />)
  await waitFor(() => expect(marker).not.toBeVisible())
})

it('centers the mobile marker on the last selected link after rapid switches', async () => {
  daemon()
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(68)
  vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (this: HTMLElement) {
    return this.getAttribute('href') === '/settings' ? 280 : 0
  })
  render(<QueryClientProvider client={testClient()}><MemoryRouter initialEntries={['/library']}><MobileBottomNav /></MemoryRouter></QueryClientProvider>)
  const marker = screen.getByTestId('mobile-bottom-nav').querySelector<HTMLElement>('.weft-mobile-indicator')!
  expect(marker.style.transform).toContain('34px')
  const links = screen.getAllByRole('link')
  fireEvent.click(links[1])
  fireEvent.click(links[3])
  await waitFor(() => expect(marker.style.transform).toContain('314px'))
  expect(links[3]).toHaveAttribute('aria-current', 'page')
  expect(marker.style.width).toBe('')
})

/** The lines of the side bar that say "you are here". The pages at the top are not among them. */
const currentLines = () => within(screen.getByRole('navigation', { name: '素材库' })).queryAllByRole('button', { current: 'page' })
const tree = () => screen.getByRole('tree', { name: '文件夹' })

it('marks the pinned line, and only that one, while a pinned folder is open', async () => {
  daemon({ folders: [folder('col_pin', '海报', { pinned: true, pin_position: 1 }), folder('col_other', '声音')] })
  renderAt('/library?folder=col_pin', <LeftRail />)

  const pinned = await screen.findByTestId('left-rail-pinned-col_pin')
  expect(pinned).toHaveAttribute('aria-current', 'page')
  // It stands in the tree as well, and is not marked a second time there.
  expect(within(tree()).getByRole('treeitem', { name: /海报/ })).not.toHaveAttribute('aria-current')
  expect(currentLines()).toEqual([pinned])
})

it('marks one destination when two things in the address apply, and leaves file types to the library', async () => {
  daemon()
  renderAt('/library?q=stage:spark&sort=recent', <LeftRail />)

  const recent = await screen.findByTestId('left-rail-recent')
  await waitFor(() => expect(currentLines()).toEqual([recent]))
  expect(within(screen.getByRole('navigation', { name: '素材库' })).queryByRole('button', { name: /图片|视频|音频/ })).toBeNull()
})
