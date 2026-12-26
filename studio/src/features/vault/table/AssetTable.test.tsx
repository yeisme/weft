import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { StudioRoutes } from '../../../app/AppRoutes'
import { setStudioLocale } from '../../../i18n'
import { createStudioQueryClient } from '../../../state/queryClient'
import { useUIStore } from '../../../state/ui'
import { asset, blob, daemon, folder, json, renderAt, type Call } from '../../../test/library'
import { expectFocusRing } from '../../../test/stylesheet'

const ASSETS = [
  asset('ast_1', {
    title: 'Harbour', rating: 2, stage: 'curated', blob: blob({ format: 'png', size: 2048 }), source_url: 'https://weft.test/page',
    collection_ids: ['col_brand', 'col_posters'], tags: [{ ns: 'tag', value: 'coast' }, { ns: 'lang', value: 'en' }],
  }),
  asset('ast_2', { title: 'Lake', blob: blob({ format: 'png', size: 3 * 1024 * 1024 }) }),
  asset('ast_3', { title: 'Dune' }),
]

async function list({ mode = 'list' as 'list' | 'ledger', assets = ASSETS, readonly = false } = {}) {
  useUIStore.setState({ viewMode: mode })
  const server = daemon({
    assets,
    folders: [folder('col_brand', 'Brand'), folder('col_posters', 'Posters')],
    answer: ({ url, method, body }: Call) => {
      if (url === '/api/v1/auth/status' && readonly) return json({ auth_required: false, authenticated: true, readonly_mode: true })
      if (url.startsWith('/api/v1/vault/assets/') && method === 'PATCH') return json({ ...assets[0], ...body })
      return undefined
    },
  })
  renderAt('/library', <StudioRoutes />, createStudioQueryClient())
  await screen.findByTestId(`asset-row-${assets[0].id}`)
  if (readonly) await waitFor(() => expect(screen.queryByTestId('left-rail-new-folder')).toBeNull())
  return server
}

const row = (id: string) => screen.getByTestId(`asset-row-${id}`)
const heading = (name: string) => screen.getByRole('columnheader', { name })
const sortBy = (name: string) => fireEvent.click(within(heading(name)).getByRole('button'))
const address = () => screen.getByTestId('address').textContent
/** What the server was last asked for: the order of the list is its business. */
const asked = (server: Awaited<ReturnType<typeof list>>) => {
  const last = server.calls.filter((call) => call.url.startsWith('/api/v1/vault/assets?')).at(-1)!
  const params = new URL(last.url, 'http://weft').searchParams
  return [params.get('sort'), params.get('reverse')]
}
const ticked = () => screen.queryAllByRole('button', { pressed: true, name: /^Select / }).map((button) => button.getAttribute('aria-label')!.replace('Select ', ''))
const picked = () => screen.getAllByRole('row').filter((one) => one.hasAttribute('data-selected')).map((one) => one.dataset.testid!.replace('asset-row-', ''))
const press = (key: string, more: KeyboardEventInit = {}) => fireEvent.keyDown(document.activeElement ?? document.body, { key, ...more })

beforeEach(() => {
  localStorage.clear()
  setStudioLocale('en')
  useUIStore.setState({ toasts: [], daemonReadonly: false, selectedAssetId: null, selectedAssetIds: [], inspectorOpen: false, rightDrawerMode: 'collapsed', agentDocked: false })
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); useUIStore.setState({ viewMode: 'justified', selectedAssetId: null, selectedAssetIds: [] }) })

describe('the order of the list', () => {
  it('puts the list in the order of a column with a press on its heading, and turns it round with the next', async () => {
    const server = await list()
    expect(heading('Name')).toHaveAttribute('aria-sort', 'none')

    sortBy('Name')
    expect(address()).toBe('/library?sort=title')
    await waitFor(() => expect(asked(server)).toEqual(['title', null]))
    await waitFor(() => expect(heading('Name')).toHaveAttribute('aria-sort', 'ascending'))

    sortBy('Name')
    expect(address()).toBe('/library?sort=title&reverse=1')
    await waitFor(() => expect(asked(server)).toEqual(['title', '1']))
    await waitFor(() => expect(heading('Name')).toHaveAttribute('aria-sort', 'descending'))

    sortBy('Name')
    expect(address()).toBe('/library?sort=title')
    await waitFor(() => expect(heading('Name')).toHaveAttribute('aria-sort', 'ascending'))
  })

  it('starts sizes and dates from the large and the late end, and every column in its own way', async () => {
    const server = await list()
    // As it comes: the newest first.
    expect(heading('Added')).toHaveAttribute('aria-sort', 'descending')

    sortBy('Size')
    expect(address()).toBe('/library?sort=size')
    await waitFor(() => expect(asked(server)).toEqual(['size', null]))
    await waitFor(() => expect(heading('Size')).toHaveAttribute('aria-sort', 'descending'))
    expect(heading('Added')).toHaveAttribute('aria-sort', 'none')
    sortBy('Size')
    await waitFor(() => expect(asked(server)).toEqual(['size', '1']))
    await waitFor(() => expect(heading('Size')).toHaveAttribute('aria-sort', 'ascending'))

    // Turned round or not, the next column starts afresh.
    sortBy('Kind')
    expect(address()).toBe('/library?sort=format')
    await waitFor(() => expect(heading('Kind')).toHaveAttribute('aria-sort', 'ascending'))

    sortBy('Added')
    expect(address()).toBe('/library')
    await waitFor(() => expect(heading('Added')).toHaveAttribute('aria-sort', 'descending'))
    sortBy('Added')
    expect(address()).toBe('/library?reverse=1')
    await waitFor(() => expect(asked(server)).toEqual(['newest', '1']))
    await waitFor(() => expect(heading('Added')).toHaveAttribute('aria-sort', 'ascending'))
  })
})

describe('what a line says', () => {
  const columns = () => screen.getAllByRole('columnheader').map((one) => one.textContent)

  it('has name, kind, size, folder and date in the list', async () => {
    await list()
    expect(columns()).toEqual(['Name', 'Kind', 'Size', 'Folder', 'Added'])
    expect(row('ast_1')).toHaveTextContent('Harbour')
    // A saved page is called what it is, a file by its format.
    expect(row('ast_1')).toHaveTextContent('Web page')
    expect(row('ast_2')).toHaveTextContent('PNG')
    expect(row('ast_1')).toHaveTextContent('2.0 KB')
    expect(row('ast_2')).toHaveTextContent('3.0 MB')
    // The first folder it lies in, and how many more.
    await waitFor(() => expect(row('ast_1')).toHaveTextContent('Brand+1'))
    expect(row('ast_1')).not.toHaveTextContent('coast')
  })

  it('adds dimensions, tags, status, rating, source and the last change in the ledger', async () => {
    await list({ mode: 'ledger' })
    expect(columns()).toEqual(['Name', 'Kind', 'Dimensions', 'Size', 'Folder', 'Tags', 'Status', 'Rating', 'Source', 'Changed', 'Added'])
    expect(row('ast_1')).toHaveTextContent('1600 × 1000')
    expect(row('ast_1')).toHaveTextContent('Curated')
    expect(row('ast_1')).toHaveTextContent('weft.test')
    // Only the tags somebody gave: what Weft read from the file is no tag to file by.
    expect(within(row('ast_1')).getByTitle('coast')).toHaveTextContent('coast')
    expect(row('ast_1')).not.toHaveTextContent('lang')
  })

  it('takes stars right in the ledger without opening anything', async () => {
    const server = await list({ mode: 'ledger' })
    fireEvent.click(within(row('ast_1')).getByRole('button', { name: 'Rate 4 stars' }))
    await waitFor(() => expect(server.writes()).toEqual([{ method: 'PATCH', url: '/api/v1/vault/assets/ast_1', body: { rating: 4 } }]))
    expect(screen.queryByTestId('asset-lightbox')).toBeNull()
  })

  it('shows the stars without taking any when the library can only be read', async () => {
    await list({ mode: 'ledger', readonly: true })
    expect(within(row('ast_1')).getByRole('button', { name: 'Rate 4 stars' })).toBeDisabled()
  })
})

describe('the rows', () => {
  it('picks one with a press, ticks with the box, and takes a stretch with ⇧ and single ones with ⌘', async () => {
    await list()
    fireEvent.click(row('ast_1'))
    expect(picked()).toEqual(['ast_1'])
    expect(ticked()).toEqual([])

    // One thing that is ticked is also the one the details are about.
    fireEvent.click(within(row('ast_3')).getByRole('button', { name: 'Select Dune' }))
    expect(ticked()).toEqual(['Dune'])
    expect(picked()).toEqual(['ast_3'])
    fireEvent.click(within(row('ast_3')).getByRole('button', { name: 'Select Dune' }))
    expect(ticked()).toEqual([])

    fireEvent.click(row('ast_1'))
    fireEvent.click(row('ast_3'), { shiftKey: true })
    expect(ticked()).toEqual(['Harbour', 'Lake', 'Dune'])
    fireEvent.click(row('ast_2'), { metaKey: true })
    expect(ticked()).toEqual(['Harbour', 'Dune'])
  })

  it('opens Quick Look with a double press, and with Enter or Space on the row the keys are on', async () => {
    await list()
    fireEvent.doubleClick(row('ast_2'))
    expect(await screen.findByTestId('asset-lightbox')).toHaveAccessibleName('Lake')
    fireEvent.click(screen.getByTestId('lightbox-close'))
    await waitFor(() => expect(screen.queryByTestId('asset-lightbox')).toBeNull())

    for (const key of ['Enter', ' ']) {
      const name = within(row('ast_1')).getByRole('button', { name: 'Harbour' })
      name.focus()
      press(key)
      expect(await screen.findByTestId('asset-lightbox')).toHaveAccessibleName('Harbour')
      fireEvent.click(screen.getByTestId('lightbox-close'))
      await waitFor(() => expect(screen.queryByTestId('asset-lightbox')).toBeNull())
    }
  })

  it('goes up and down the rows one by one, and keeps the row the keys are on in sight', async () => {
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(400)
    const many = Array.from({ length: 30 }, (_, i) => asset(`ast_${i}`, { title: `Item ${i}` }))
    await list({ assets: many })
    const view = screen.getByTestId('library-list-view')
    fireEvent.click(row('ast_0'))
    await waitFor(() => expect(document.activeElement).toHaveAccessibleName('Item 0'))

    for (let i = 1; i <= 12; i++) press('ArrowDown')
    expect(picked()).toEqual(['ast_12'])
    await waitFor(() => expect(document.activeElement).toHaveAccessibleName('Item 12'))
    // A row is 36px: the 13th ends at 468, and 120px at the foot lie under the floating bars.
    expect(view.scrollTop).toBeGreaterThanOrEqual(468 - 400 + 120)
    expect(view.scrollTop).toBeLessThanOrEqual(12 * 36)

    for (let i = 1; i <= 12; i++) press('ArrowUp')
    expect(picked()).toEqual(['ast_0'])
    expect(view.scrollTop).toBe(0)
  })

  it('gives the row the keyboard reaches a ring, and nothing takes it away', async () => {
    await list()
    expectFocusRing(within(row('ast_1')).getByRole('button', { name: 'Harbour' }), 'src/features/vault/table/table.css')
  })

  it('drags every ticked row when one of them is dragged', async () => {
    await list()
    for (const title of ['Harbour', 'Dune']) fireEvent.click(screen.getByRole('button', { name: `Select ${title}` }))
    const data = new Map<string, string>()
    fireEvent.dragStart(row('ast_3'), { dataTransfer: { setData: (type: string, value: string) => data.set(type, value), setDragImage: () => {}, effectAllowed: '' } })
    expect(JSON.parse(data.get('application/x-weft-asset-ids')!)).toEqual(['ast_1', 'ast_3'])
    expect(data.get('application/x-weft-asset-id')).toBe('ast_3')
    fireEvent.dragEnd(row('ast_3'))
  })
})
