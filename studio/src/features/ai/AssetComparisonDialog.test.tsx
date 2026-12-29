import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { acpQueryKeys } from '../../api/endpoints/acp'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient, queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { AssetComparisonDialog } from './AssetComparisonDialog'

const original = useUIStore.getState()
const items = Array.from({ length: 8 }, (_, index) => ({
  id: 'a' + index, title: 'Clip ' + index, stage: 'spark', note: 'Local notes',
  sensitivity: index === 7 ? 'restricted' : 'normal',
}))
const session = { id: 'comparison', messages: [{ role: 'assistant', content: 'Comparison table' }] }
const option = (index: number) => screen.getByTestId('compare-option-a' + index)
const submit = () => screen.getByTestId('create-asset-comparison')

function renderDialog(indices: number[]) {
  const client = createStudioQueryClient()
  client.setQueryData(queryKeys.vaultAssets({ sort: 'newest', limit: 40 }), { items })
  useUIStore.getState().openAssetComparison(indices.map(i => items[i]))
  const initial = useUIStore.getState().comparisonChoices!
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter><AssetComparisonDialog initial={initial} /></MemoryRouter>
    </QueryClientProvider>,
  )
  return client
}
const picked = () => within(screen.getByRole('list', { name: 'Picked' })).getAllByRole('listitem').map((item) => item.textContent)

describe('AssetComparisonDialog', () => {
  beforeEach(() => {
    setStudioLocale('en')
    useUIStore.setState({
      daemonReadonly: false, activeSessionId: 'previous', floatingComposerOpen: true,
      inspectorTab: 'details', rightDrawerMode: 'collapsed', inspectorOpen: false,
    })
  })
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    useUIStore.setState(original)
  })

  it('skips restricted assets preselected from the gallery', () => {
    renderDialog([7, 1])
    expect(screen.getByText('Restricted assets were skipped.')).toBeVisible()
    expect(option(7)).toBeDisabled()
    expect(screen.getByText('Selected 1 / 6')).toBeVisible()
    expect(submit()).toBeDisabled()
  })

  it('limits preselection to six, permits replacing one and disables restricted choices', () => {
    renderDialog([5, 4, 3, 2, 1, 0, 6])
    expect(screen.getByText('Selected 6 / 6')).toBeVisible()
    expect(option(6)).toBeDisabled()
    fireEvent.click(option(4))
    expect(option(7)).toBeDisabled()
    expect(option(6)).toBeEnabled()
    fireEvent.click(option(6))
    expect(option(4)).toBeDisabled()
    expect(picked()).toEqual(['Clip 5', 'Clip 3', 'Clip 2', 'Clip 1', 'Clip 0', 'Clip 6'])
    fireEvent.click(screen.getByRole('button', { name: 'Remove Clip 6' }))
    expect(picked()).toEqual(['Clip 5', 'Clip 3', 'Clip 2', 'Clip 1', 'Clip 0'])
  })

  it('submits only ordered IDs and locale once, caches the result and opens its thread', async () => {
    setStudioLocale('zh-CN')
    let resolve!: (response: Response) => void
    const fetch = vi.spyOn(globalThis, 'fetch').mockReturnValue(new Promise<Response>(done => { resolve = done }))
    const client = renderDialog([3])
    expect(submit()).toBeDisabled()
    fireEvent.click(option(1))
    fireEvent.click(option(3))
    fireEvent.click(option(3))
    fireEvent.click(submit())
    expect(submit()).toBeDisabled()
    expect(option(1)).toBeDisabled()
    expect(screen.getByRole('searchbox')).toBeDisabled()
    fireEvent.click(submit())
    expect(fetch).toHaveBeenCalledTimes(1)
    const [url, init] = fetch.mock.calls[0]
    expect(url).toBe('/api/v1/agent/asset-comparison')
    expect(init?.method).toBe('POST')
    expect(JSON.parse(String(init?.body))).toEqual({ asset_ids: ['a1', 'a3'], locale: 'zh-CN' })
    expect(new Headers(init?.headers).get('Accept-Language')).toBe('zh-CN')
    expect(useUIStore.getState().activeSessionId).toBe('previous')
    resolve(Response.json(session))
    await waitFor(() => expect(useUIStore.getState()).toMatchObject({
      activeSessionId: session.id, comparisonChoices: null, floatingComposerOpen: false,
      agentPanel: 'thread', aiDockTab: 'thread', rightDrawerMode: 'collapsed',
    }))
    expect(client.getQueryData(acpQueryKeys.session(session.id))).toEqual(session)
  })

  it('blocks submission if the daemon becomes read-only while the picker is open', () => {
    const fetch = vi.spyOn(globalThis, 'fetch')
    renderDialog([0, 1])
    expect(submit()).toBeEnabled()
    act(() => useUIStore.setState({ daemonReadonly: true }))
    expect(submit()).toBeDisabled()
    fireEvent.click(submit())
    expect(fetch).not.toHaveBeenCalled()
  })

  it('does not replace a newer selection when a previous request finishes', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(session))
    const client = renderDialog([1, 2])
    fireEvent.click(submit())
    act(() => useUIStore.getState().openAssetComparison([items[3]]))
    await waitFor(() => expect(client.getQueryData(acpQueryKeys.session(session.id))).toEqual(session))
    expect(useUIStore.getState().comparisonChoices).toEqual([{ id: 'a3', title: 'Clip 3' }])
    expect(useUIStore.getState().activeSessionId).toBe('previous')
  })

  it.each([
    ['server error', 503, { error: 'Unavailable' }],
    ['missing assistant response', 200, { id: 'invalid', messages: [{ role: 'user' }] }],
  ] as const)('retains choices and previous thread on %s, and allows retry', async (_, status, body) => {
    const fetch = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json(body, { status }))
      .mockResolvedValueOnce(Response.json(session))
    renderDialog([2])
    fireEvent.click(option(0))
    fireEvent.click(submit())
    expect(await screen.findByRole('alert')).toBeVisible()
    expect(option(0)).toHaveAttribute('aria-pressed', 'true')
    expect(option(2)).toHaveAttribute('aria-pressed', 'true')
    expect(useUIStore.getState().activeSessionId).toBe('previous')
    expect(submit()).toBeEnabled()
    fireEvent.click(submit())
    await waitFor(() => expect(useUIStore.getState().activeSessionId).toBe(session.id))
    expect(fetch.mock.calls[1][1]?.body).toEqual(fetch.mock.calls[0][1]?.body)
  })

  it('goes on to two at a time in the same window, and back to the picking', () => {
    renderDialog([0])
    expect(screen.getByTestId('open-decision-matrix')).toBeDisabled()
    fireEvent.click(option(1))
    fireEvent.click(screen.getByTestId('open-decision-matrix'))
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    expect(screen.getByRole('dialog', { name: 'Compare' })).toContainElement(screen.getByTestId('decision-matrix-modal'))
    expect(screen.getByTestId('pk-card-a')).toHaveTextContent('Clip 0')
    expect(screen.getByTestId('pk-card-b')).toHaveTextContent('Clip 1')
    fireEvent.click(screen.getByRole('button', { name: 'Pick again' }))
    expect(picked()).toEqual(['Clip 0', 'Clip 1'])
  })

  it('reads what is not among the newest, and holds back one that turns out to be restricted', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ id: 'old', title: 'Old one', stage: 'spark', sensitivity: 'restricted' }))
    const client = createStudioQueryClient()
    client.setQueryData(queryKeys.vaultAssets({ sort: 'newest', limit: 40 }), { items })
    useUIStore.getState().openAssetComparison([items[1], { id: 'old', title: 'Old one' }])
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter><AssetComparisonDialog initial={useUIStore.getState().comparisonChoices!} /></MemoryRouter>
      </QueryClientProvider>,
    )
    expect(await screen.findByText('Remove restricted assets to continue.')).toBeVisible()
    expect(String(fetch.mock.calls[0][0])).toBe('/api/v1/vault/assets/old')
    expect(submit()).toBeDisabled()
    expect(screen.getByTestId('open-decision-matrix')).toBeDisabled()
  })
})
