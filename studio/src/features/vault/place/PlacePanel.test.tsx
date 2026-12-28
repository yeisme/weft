import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RightDrawerHost } from '../../../app/RightDrawerHost'
import { setStudioLocale } from '../../../i18n'
import { useUIStore } from '../../../state/ui'
import { daemon, json, renderAt } from '../../../test/library'

const summary = {
  total: 4, size_bytes: 5 * 1024 ** 2, formats: [], sites: [], untagged: 1, preview_asset_ids: [],
  kinds: [{ value: 'video', count: 1, size_bytes: 1024 }, { value: 'audio', count: 3, size_bytes: 2048 }],
  colors: ['#112233', '#112234'],
  tags: [{ value: 'tag:poster', count: 2 }],
}

/** The details of the right drawer with nothing picked, on the library. */
const show = () => renderAt('/library', <RightDrawerHost isLibraryRoute urlParams={{}} />)
const address = () => decodeURIComponent(screen.getByTestId('address').textContent!.replaceAll('+', ' '))

beforeEach(() => {
  setStudioLocale('en')
  useUIStore.setState({ inspectorTab: 'details', inspectorOpen: true, rightDrawerMode: 'pinned', selectedAssetId: null, selectedAssetIds: [] })
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('what lies in the place on screen', () => {
  it('says that it could not be read, shows no numbers, and reads it again when asked', async () => {
    let asked = 0
    daemon({ answer: ({ url }) => (url.startsWith('/api/v1/vault/summary') ? (asked++ === 0 ? json({ error: 'summary unavailable' }, 503) : json(summary)) : undefined) })
    show()

    expect(await screen.findByText('Could not read this place.', { exact: false })).toBeInTheDocument()
    expect(screen.queryByTestId('place-numbers')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    expect(await screen.findByTestId('place-numbers')).toHaveTextContent('4 items · 5.0 MB')
    expect(screen.queryByText('Could not read this place.', { exact: false })).toBeNull()
  })

  it.each([
    ['a kind of file', /^Audio/, 'type:audio'],
    ['one of two colours that are nearly the same', 'Find colours like #112234', 'color:#112234'],
    ['a tag', /^poster/, 'tag:poster'],
  ] as const)('narrows the library down to %s with one press', async (_what, name, predicate) => {
    daemon({ answer: ({ url }) => (url.startsWith('/api/v1/vault/summary') ? json(summary) : undefined) })
    show()
    const panel = await screen.findByTestId('place-panel')
    fireEvent.click(await within(panel).findByRole('button', { name }))
    expect(address()).toBe(`/library?q=${predicate}`)
  })
})
