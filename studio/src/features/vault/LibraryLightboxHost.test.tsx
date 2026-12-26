import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { StudioRoutes } from '../../app/AppRoutes'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { asset, blob, daemon, renderAt } from '../../test/library'

const LIST = [
  asset('ast_harbour', { title: 'Harbour', preview_url: '/preview/harbour' }),
  asset('ast_film', { title: 'Tide', blob: blob({ mime: 'video/mp4', media_kind: 'video', duration_ms: 4000 }) }),
  asset('ast_lake', { title: 'Lake', preview_url: '/preview/lake' }),
  asset('ast_dune', { title: 'Dune', preview_url: '/preview/dune' }),
]

async function library() {
  daemon({ assets: LIST })
  renderAt('/library', <StudioRoutes />, createStudioQueryClient())
  await screen.findByTestId('asset-tile-ast_harbour')
}

const tick = (...titles: string[]) => titles.forEach((title) => fireEvent.click(screen.getByRole('button', { name: `Select ${title}` })))

async function lookAt(id: string) {
  fireEvent.doubleClick(screen.getByTestId(`asset-tile-${id}`))
  return screen.findByTestId('asset-lightbox')
}

/** What the line of neighbours offers, in its order. */
const neighbours = () => within(screen.getByTestId('lightbox-filmstrip')).getAllByRole('button').map((button) => button.getAttribute('title'))
const step = (key: 'ArrowLeft' | 'ArrowRight') => fireEvent.keyDown(window, { key })
const lookingAt = () => screen.getByTestId('lightbox-name').textContent

beforeEach(() => {
  localStorage.clear()
  setStudioLocale('en')
  useUIStore.setState({ selectedAssetId: null, selectedAssetIds: [], daemonReadonly: false, toasts: [] })
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); useUIStore.setState({ selectedAssetId: null, selectedAssetIds: [] }) })

describe('what Quick Look goes through', () => {
  it('goes through the ticked ones only, in the order of the list, when it is opened on one of them', async () => {
    await library()
    tick('Dune', 'Harbour', 'Lake')
    await lookAt('ast_lake')

    expect(neighbours()).toEqual(['Harbour', 'Lake', 'Dune'])
    expect(screen.getByLabelText('2 of 3')).toBeInTheDocument()
    step('ArrowRight')
    await waitFor(() => expect(lookingAt()).toBe('Dune'))
    // The last one of the ticked ones is the end.
    step('ArrowRight')
    expect(lookingAt()).toBe('Dune')
    step('ArrowLeft')
    await waitFor(() => expect(lookingAt()).toBe('Lake'))
    step('ArrowLeft')
    await waitFor(() => expect(lookingAt()).toBe('Harbour'))
  })

  it('lays two ticked pictures over each other, each under its name', async () => {
    await library()
    tick('Harbour', 'Lake')
    await lookAt('ast_harbour')

    const slider = await screen.findByTestId('image-compare-slider')
    expect(within(slider).getByAltText('Lake')).toHaveAttribute('src', '/preview/lake')
    expect(within(slider).getByText('Lake')).toBeVisible()

    step('ArrowRight')
    await waitFor(() => expect(lookingAt()).toBe('Lake'))
    expect(within(screen.getByTestId('image-compare-slider')).getByAltText('Harbour')).toHaveAttribute('src', '/preview/harbour')
  })

  it('does not lay a film and a picture over each other', async () => {
    await library()
    tick('Harbour', 'Tide')
    await lookAt('ast_harbour')

    expect(screen.getByLabelText('1 of 2')).toBeInTheDocument()
    expect(screen.queryByTestId('image-compare-slider')).toBeNull()
    expect(screen.queryByTestId('image-compare-toggle')).toBeNull()
  })

  it.each([
    ['nothing is ticked', []],
    ['only one is ticked', ['Lake']],
    ['it is opened on one that is not ticked', ['Harbour', 'Dune']],
  ])('goes through the whole list when %s', async (_when, titles) => {
    await library()
    tick(...titles)
    await lookAt('ast_lake')

    expect(neighbours()).toEqual(['Harbour', 'Tide', 'Lake', 'Dune'])
    expect(screen.getByLabelText('3 of 4')).toBeInTheDocument()
    expect(screen.queryByTestId('image-compare-slider')).toBeNull()
  })
})
