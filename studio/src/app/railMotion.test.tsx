import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { LeftRailGroups } from './LeftRailGroups'
import { LeftRailNavRow } from './LeftRailNavRow'
import { MobileBottomNav } from './MobileBottomNav'
import { useRailIndicator } from './useRailIndicator'

afterEach(() => {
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
          <LeftRailNavRow active={current === 'row'} label="Tags" icon={null} onClick={() => {}} />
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
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(68)
  vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (this: HTMLElement) {
    return this.getAttribute('href') === '/sync' ? 280 : 0
  })
  render(<MemoryRouter initialEntries={['/library']}><MobileBottomNav /></MemoryRouter>)
  const marker = screen.getByTestId('mobile-bottom-nav').querySelector<HTMLElement>('.weft-mobile-indicator')!
  expect(marker.style.transform).toContain('34px')
  const links = screen.getAllByRole('link')
  fireEvent.click(links[1])
  fireEvent.click(links[3])
  await waitFor(() => expect(marker.style.transform).toContain('314px'))
  expect(links[3]).toHaveAttribute('aria-current', 'page')
  expect(marker.style.width).toBe('')
})

it('suppresses the vertical indicator on 2x2 PinnedSpacesGrid tiles while tracking nav rows', async () => {
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(90)
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(30)
  vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockReturnValue(120)

  function PinnedTileRail({ activeTile }: { activeTile: boolean }) {
    const ref = useRailIndicator('vertical', 'pinned')
    return (
      <nav>
        <span data-testid="tile-marker" ref={ref} />
        <div>
          <a className="weft-rail-tile" aria-current={activeTile ? 'page' : undefined}>All</a>
          <LeftRailNavRow active={!activeTile} label="Playbook" icon={null} onClick={() => {}} />
        </div>
      </nav>
    )
  }

  const { rerender } = render(<PinnedTileRail activeTile />)
  const marker = screen.getByTestId('tile-marker')
  expect(marker.hidden).toBe(true)

  rerender(<PinnedTileRail activeTile={false} />)
  await waitFor(() => expect(marker.hidden).toBe(false))
})

it('omits the duplicate media-type section and marks one current destination when sparks and recent sort both apply', () => {
  const { container } = render(
    <MemoryRouter initialEntries={['/library?q=stage:spark&sort=recent']}>
      <LeftRailGroups
        smartFolders={[]}
        folders={[]}
        activeTopicsCount={0}
        urlParams={{ q: 'stage:spark', sort: 'recent' }}
        daemonReadonly
        openSections={{ workspace: true, types: true, smart: false, creator: false, folders: false }}
        onToggleSection={vi.fn()}
        onOpenSmartFolderModal={vi.fn()}
        onOpenContextMenu={vi.fn()}
        onFolderDrop={vi.fn()}
      />
    </MemoryRouter>,
  )
  const current = container.querySelectorAll('[aria-current="page"]')
  expect(current).toHaveLength(1)
  expect(current[0].querySelector('.lucide-inbox')).toBeTruthy()
  expect(container.querySelector('.lucide-image')).toBeNull()
})
