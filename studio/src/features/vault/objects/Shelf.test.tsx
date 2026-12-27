import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AssetDTO } from '../../../api/types.gen'
import { setStudioLocale } from '../../../i18n'
import { useUIStore } from '../../../state/ui'
import { MotionObject } from './motion'
import { ObjectCatalogue } from './ObjectCatalogue'
import { byDay, ObjectDays } from './ObjectDays'
import type { ShelfProps } from './Shelf'

const day = (back: number, hour = 12) => {
  const at = new Date()
  at.setDate(at.getDate() - back)
  at.setHours(hour, 0, 0, 0)
  return at.toISOString()
}
const picture = (id: string, more: Partial<AssetDTO> = {}): AssetDTO => ({
  id, title: `Poster ${id}`, stage: 'spark', rating: 0, tags: [], created_at: day(0), updated_at: day(0), thumb_url: `/thumb/${id}`,
  blob: { format: 'png', family: 'photo', mime: 'image/png', media_kind: 'image', preview: 'ready', width: 1600, height: 1000, size: 2048 }, ...more,
} as AssetDTO)

const noop = () => {}
const base = { selectedAssetId: null, selectedAssetIds: [], onSelectAsset: noop, onOpenAsset: noop, onToggleCheck: noop, onContextMenuAsset: noop }
function Where() { return <output data-testid="where">{useLocation().search}</output> }
function show(View: typeof ObjectDays | typeof ObjectCatalogue, props: Partial<ShelfProps> & { items: AssetDTO[] }) {
  return render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><View {...base} {...props} /><Where /></MemoryRouter></QueryClientProvider>)
}
const names = (part: HTMLElement) => [...part.querySelectorAll('[data-asset-tile]')].map((tile) => tile.getAttribute('data-testid'))

beforeEach(() => { setStudioLocale('zh-CN'); useUIStore.setState({ selectedAssetIds: [], reducedMotion: false }) })
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('Things by the day they came in', () => {
  it('starts with the latest day and keeps the order within a day', () => {
    const items = [picture('old', { created_at: day(9) }), picture('late', { created_at: day(0, 20) }), picture('early', { created_at: day(0, 1) }), picture('before', { created_at: day(1) })]
    expect(byDay(items).map(({ assets }) => assets.map((asset) => asset.id))).toEqual([['late', 'early'], ['before'], ['old']])
    show(ObjectDays, { items })
    const [today, yesterday] = ['今天', '昨天'].map((name) => screen.getByRole('heading', { name }).closest('section')!)
    expect(names(today)).toEqual(['asset-tile-late', 'asset-tile-early'])
    expect(names(yesterday)).toEqual(['asset-tile-before'])
  })

  it('goes from thing to thing with the arrow keys, over the end of a day', () => {
    const items = [picture('a'), picture('b', { created_at: day(1) })]
    const onMoveTo = vi.fn()
    show(ObjectDays, { items, selectedAssetId: 'a', onMoveTo })
    // Every tile lies at the same place in a test, so what is "below" is the next one that can be reached.
    const boxes = { a: 0, b: 200 }
    for (const [id, top] of Object.entries(boxes)) screen.getByTestId(`asset-tile-${id}`).getBoundingClientRect = () => ({ left: 0, right: 100, width: 100, top, bottom: top + 100, height: 100, x: 0, y: top }) as DOMRect
    fireEvent.keyDown(screen.getByTestId('asset-tile-a'), { key: 'ArrowDown' })
    expect(onMoveTo).toHaveBeenCalledWith(items[1])
  })
})

describe('The catalogue', () => {
  it('sets the thing, what is said about it and its data side by side', () => {
    show(ObjectCatalogue, { items: [picture('a', { note: '封面候选，留白刚好。', tags: [{ ns: 'tag', value: '海报' }], source_url: 'https://www.are.na/block/1', rating: 4 })] })
    const entry = screen.getByTestId('catalogue-a')
    expect(entry).toHaveTextContent('Poster a')
    expect(entry).toHaveTextContent('封面候选，留白刚好。')
    expect(entry).toHaveTextContent('1600 × 1000')
    expect(entry).toHaveTextContent('2.0 KB')
    expect(entry).toHaveTextContent('are.na')
    fireEvent.click(within(entry).getByRole('button', { name: '海报' }))
    expect(decodeURIComponent(screen.getByTestId('where').textContent!)).toContain('tag:海报')
  })

  it('does not say a second time what the tile of a text already shows', () => {
    const text = '第一段很长很长，写的是网格系统怎样帮助人读下去。\n\n第二段接着说留白，为什么它不是空着，而是把注意力让给别处的东西。'
    show(ObjectCatalogue, { items: [picture('note', { excerpt: text, blob: { format: 'md', family: 'doc', mime: 'text/markdown', media_kind: 'document', preview: 'none', size: 90 } as AssetDTO['blob'] })] })
    expect(screen.getByTestId('catalogue-note').querySelector('.obj-entry-words p')).toBeNull()
    expect(screen.getByTestId('asset-tile-note')).toHaveTextContent('网格系统')
  })

  it('selects with a click beside the thing and rates in the line', () => {
    const items = [picture('a', { rating: 2 })]
    const [onSelectAsset, onQuickRate] = [vi.fn(), vi.fn()]
    render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><ObjectCatalogue {...base} items={items} onSelectAsset={onSelectAsset} onQuickRate={onQuickRate} /></MemoryRouter></QueryClientProvider>)
    fireEvent.click(screen.getByText('Poster a', { selector: 'h3' }))
    expect(onSelectAsset).toHaveBeenCalledWith(items[0])
    fireEvent.click(within(screen.getByTestId('catalogue-a')).getAllByRole('button', { name: /星/ })[4])
    expect(onQuickRate).toHaveBeenCalledWith(items[0], 5)
    expect(onSelectAsset).toHaveBeenCalledTimes(1)
  })
})

const player = vi.hoisted(() => ({ loadAnimation: vi.fn() }))
vi.mock('lottie-web/build/player/lottie_light', () => ({ default: player }))

describe('An animation', () => {
  const film = { goToAndStop: vi.fn(), goToAndPlay: vi.fn(), destroy: vi.fn(), totalFrames: 100 }
  const lottie = { v: '5.7', fr: 30, ip: 0, op: 60, w: 400, h: 300, layers: [] }
  const file = picture('film', { title: 'film.json', excerpt: JSON.stringify(lottie), blob: { format: 'json', family: 'code', mime: 'application/json', media_kind: 'document', preview: 'none', size: 90 } as AssetDTO['blob'] })
  const open = (body: string) => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(body)))
    return render(<QueryClientProvider client={new QueryClient()}><MotionObject asset={file} /></QueryClientProvider>)
  }
  beforeEach(() => { player.loadAnimation.mockReset().mockReturnValue(film); for (const f of [film.goToAndPlay, film.goToAndStop, film.destroy]) f.mockReset() })

  it('stands still on a picture from further in, plays under the pointer and lets go of the player', async () => {
    const { unmount } = open(JSON.stringify(lottie))
    await waitFor(() => expect(film.goToAndStop).toHaveBeenCalledWith(40, true))
    expect(player.loadAnimation).toHaveBeenCalledWith(expect.objectContaining({ autoplay: false, renderer: 'svg' }))
    const face = screen.getByTestId('motion-film')
    fireEvent.pointerEnter(face)
    expect(film.goToAndPlay).toHaveBeenCalledWith(0, true)
    fireEvent.pointerLeave(face)
    expect(film.goToAndStop).toHaveBeenCalledTimes(2)
    unmount()
    expect(film.destroy).toHaveBeenCalled()
  })

  it('stays still for somebody who wants less motion', async () => {
    useUIStore.setState({ reducedMotion: true })
    open(JSON.stringify(lottie))
    await waitFor(() => expect(film.goToAndStop).toHaveBeenCalled())
    fireEvent.pointerEnter(screen.getByTestId('motion-film'))
    expect(film.goToAndPlay).not.toHaveBeenCalled()
  })

  it('shows the file as code when it turns out to be something else', async () => {
    open('{"theme":"paper"}')
    await waitFor(() => expect(document.querySelector('.obj-code')).toBeInTheDocument())
    expect(player.loadAnimation).not.toHaveBeenCalled()
  })
})

it('keeps the picked thing picked while more come in', () => {
  function Grows() {
    const [items, setItems] = useState([picture('a')])
    return <><button onClick={() => setItems([...items, picture('b')])}>more</button><ObjectDays {...base} items={items} selectedAssetId="a" /></>
  }
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><Grows /></MemoryRouter></QueryClientProvider>)
  fireEvent.click(screen.getByText('more'))
  expect(names(screen.getByTestId('library-timeline-view'))).toEqual(['asset-tile-a', 'asset-tile-b'])
  expect(screen.getByTestId('asset-tile-a').querySelector('[tabindex="0"]')).toBeInTheDocument()
})
