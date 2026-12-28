import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { StudioRoutes } from '../../../app/AppRoutes'
import type { AssetDTO, BatchAssetsRequest } from '../../../api/types.gen'
import { setStudioLocale } from '../../../i18n'
import { createStudioQueryClient } from '../../../state/queryClient'
import { useUIStore } from '../../../state/ui'
import { useUndoStore } from '../../../state/undoStore'
import { asset, blob, daemon, folder, json, renderAt, type Call } from '../../../test/library'

const tags = (...labels: string[]) => labels.map((value) => ({ ns: 'tag', value }))
const things = (): AssetDTO[] => [
  asset('ast_1', {
    title: 'Harbour', rating: 3, stage: 'curated', collection_ids: ['col_brand', 'col_posters'], tags: tags('coast', 'blue'),
    blob: blob({ format: 'png', size: 1024 * 1024 }), created_at: '2026-12-01T10:00:00Z',
  }),
  asset('ast_2', { title: 'Lake', rating: 3, stage: 'spark', collection_ids: ['col_brand'], tags: tags('coast'), blob: blob({ format: 'png', size: 1024 * 1024 }), created_at: '2026-12-10T10:00:00Z' }),
  asset('ast_3', { title: 'Reel', rating: 3, stage: 'curated', blob: blob({ format: 'mp4', mime: 'video/mp4', media_kind: 'video', size: 2 * 1024 * 1024 }), created_at: '2026-12-05T10:00:00Z' }),
]

/** What the daemon does with a change for many, so that the lists it sends afterwards are true. */
function change(assets: AssetDTO[], body: BatchAssetsRequest) {
  for (const one of assets.filter((a) => body.asset_ids.includes(a.id))) {
    if (body.rating !== undefined) one.rating = body.rating
    if (body.stage) one.stage = body.stage
    if (body.add_tags) one.tags = [...(one.tags ?? []).filter((t) => !body.add_tags!.includes(t.value)), ...tags(...body.add_tags)]
    if (body.remove_tags) one.tags = (one.tags ?? []).filter((t) => !body.remove_tags!.includes(t.value))
    if (body.add_collection_id) one.collection_ids = [...new Set([...(one.collection_ids ?? []), body.add_collection_id])]
    if (body.remove_collection_id) one.collection_ids = (one.collection_ids ?? []).filter((id) => id !== body.remove_collection_id)
  }
}

async function pick(titles: string[], { readonly = false } = {}) {
  const assets = things()
  const server = daemon({
    assets,
    folders: [folder('col_brand', 'Brand'), folder('col_posters', 'Posters')],
    answer: ({ url, body }: Call) => {
      if (url === '/api/v1/auth/status' && readonly) return json({ auth_required: false, authenticated: true, readonly_mode: true })
      if (url !== '/api/v1/vault/assets:batch') return undefined
      change(assets, body)
      return json({ updated: body.asset_ids.length, deleted: 0, change_id: 'chg_panel' })
    },
  })
  renderAt('/library', <StudioRoutes />, createStudioQueryClient())
  await screen.findByTestId('asset-tile-ast_1')
  if (readonly) await waitFor(() => expect(screen.queryByTestId('left-rail-new-folder')).toBeNull())
  for (const title of titles) fireEvent.click(screen.getByRole('button', { name: `Select ${title}` }))
  const panel = await screen.findByTestId('selection-panel')
  return { server, panel: within(panel) }
}

const sent = (server: Awaited<ReturnType<typeof pick>>['server']) => server.writes().map((w) => w.body)
/** A tag with its cross, found by the word on it. */
const chip = (panel: Awaited<ReturnType<typeof pick>>['panel'], name: string) => panel.getByText(name).closest('button')!.parentElement!
const status = (panel: Awaited<ReturnType<typeof pick>>['panel']) => within(panel.getByRole('group', { name: 'Stage' })).queryAllByRole('button', { pressed: true }).map((b) => b.textContent)
const stars = (panel: Awaited<ReturnType<typeof pick>>['panel']) => within(panel.getByRole('group', { name: 'Rating' })).queryAllByRole('button', { pressed: true }).length

beforeEach(() => {
  localStorage.clear()
  setStudioLocale('en')
  useUndoStore.getState().clear()
  useUIStore.setState({ toasts: [], daemonReadonly: false, selectedAssetId: null, selectedAssetIds: [], comparisonChoices: null, viewMode: 'justified', inspectorOpen: true, rightDrawerMode: 'pinned', inspectorTab: 'details', agentDocked: false, agentLocked: false, agentContextPrompt: null })
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); useUIStore.setState({ selectedAssetId: null, selectedAssetIds: [], comparisonChoices: null }) })

describe('several things at once', () => {
  it('says what they are together', async () => {
    const { panel } = await pick(['Harbour', 'Lake', 'Reel'])
    expect(panel.getByRole('heading', { name: '3 selected' })).toBeInTheDocument()
    expect(panel.getByText('2 pictures · 1 videos · 4.0 MB')).toBeInTheDocument()
    expect(panel.getByText('Formats').nextElementSibling).toHaveTextContent('PNG 2, MP4')
    expect(panel.getByText('Added').nextElementSibling).toHaveTextContent(/^Dec 1.* to Dec 10/)
  })

  it('shows stars and status only when all of them have the same', async () => {
    const { panel } = await pick(['Harbour', 'Lake'])
    expect(stars(panel)).toBe(3)
    expect(status(panel)).toEqual([])
    cleanup()
    vi.restoreAllMocks()
    useUIStore.setState({ selectedAssetIds: [] })

    const same = await pick(['Harbour', 'Reel'])
    expect(status(same.panel)).toEqual(['Curated'])
  })

  it('gives all of them the stars and the status that are pressed, each as one step', async () => {
    const { server, panel } = await pick(['Harbour', 'Lake'])
    fireEvent.click(panel.getByRole('button', { name: 'Rate 5 stars' }))
    await waitFor(() => expect(stars(panel)).toBe(5))
    fireEvent.click(panel.getByRole('button', { name: 'Building' }))
    await waitFor(() => expect(status(panel)).toEqual(['Building']))
    expect(sent(server)).toEqual([{ asset_ids: ['ast_1', 'ast_2'], rating: 5 }, { asset_ids: ['ast_1', 'ast_2'], stage: 'building' }])
    expect(useUndoStore.getState().past).toHaveLength(2)
  })

  it('tells tags they all have from tags only some have, and gives one of those to all with a press', async () => {
    const { server, panel } = await pick(['Harbour', 'Lake'])
    expect(chip(panel, 'coast')).not.toHaveAttribute('data-some')
    expect(chip(panel, 'coast')).toHaveTextContent(/^coast$/)
    expect(chip(panel, 'blue')).toHaveAttribute('data-some')
    expect(chip(panel, 'blue')).toHaveTextContent('blue1')

    fireEvent.click(within(chip(panel, 'blue')).getByTitle('1 have it. Click to give it to all.'))
    await waitFor(() => expect(chip(panel, 'blue')).not.toHaveAttribute('data-some'))
    expect(sent(server)).toEqual([{ asset_ids: ['ast_1', 'ast_2'], add_tags: ['blue'] }])
  })

  it('takes a tag off all of them, and shows what carries it when a shared one is pressed', async () => {
    const { server, panel } = await pick(['Harbour', 'Lake'])
    fireEvent.click(panel.getByRole('button', { name: 'Remove blue' }))
    await waitFor(() => expect(panel.queryByRole('button', { name: 'Remove blue' })).toBeNull())
    expect(sent(server)).toEqual([{ asset_ids: ['ast_1', 'ast_2'], remove_tags: ['blue'] }])

    fireEvent.click(within(chip(panel, 'coast')).getByRole('button', { name: 'coast' }))
    await waitFor(() => expect(screen.getByTestId('address')).toHaveTextContent('q=tag%3Acoast'))
  })

  it('does the same with folders: a press files the rest there, the cross takes all out', async () => {
    const { server, panel } = await pick(['Harbour', 'Lake'])
    const posters = await panel.findByTestId('inspector-folder-chip-col_posters')
    expect(posters).toHaveAttribute('data-some')
    expect(posters).toHaveTextContent('Posters1')
    expect(panel.getByTestId('inspector-folder-chip-col_brand')).not.toHaveAttribute('data-some')

    fireEvent.click(within(posters).getByRole('button', { name: /^Posters/ }))
    await waitFor(() => expect(panel.getByTestId('inspector-folder-chip-col_posters')).not.toHaveAttribute('data-some'))
    expect(screen.getByTestId('address')).toHaveTextContent(/^\/library$/)

    fireEvent.click(panel.getByTestId('inspector-folder-remove-col_brand'))
    await waitFor(() => expect(panel.queryByTestId('inspector-folder-chip-col_brand')).toBeNull())
    expect(sent(server)).toEqual([
      { asset_ids: ['ast_1', 'ast_2'], add_collection_id: 'col_posters' },
      { asset_ids: ['ast_1', 'ast_2'], remove_collection_id: 'col_brand' },
    ])
  })

  it('holds them side by side, or hands all of them to the Agent', async () => {
    const { panel } = await pick(['Harbour', 'Lake'])
    fireEvent.click(panel.getByRole('button', { name: 'Compare' }))
    expect(useUIStore.getState().comparisonChoices).toEqual([{ id: 'ast_1', title: 'Harbour' }, { id: 'ast_2', title: 'Lake' }])
    useUIStore.setState({ comparisonChoices: null })

    fireEvent.click(panel.getByRole('button', { name: 'Give them to the Agent' }))
    // Both stand in the Agent's box, by name.
    const box = within(await screen.findByTestId('floating-agent-bar')).getByRole('textbox')
    await waitFor(() => expect(box).toHaveValue('@Harbour @Lake'))
  })

  it('offers no change when the library can only be read', async () => {
    const { server, panel } = await pick(['Harbour', 'Lake'], { readonly: true })
    for (const star of within(panel.getByRole('group', { name: 'Rating' })).getAllByRole('button')) expect(star).toBeDisabled()
    for (const value of within(panel.getByRole('group', { name: 'Stage' })).getAllByRole('button')) expect(value).toBeDisabled()
    expect(panel.queryByRole('button', { name: /^Remove / })).toBeNull()
    expect(panel.queryByTestId('panel-add-tag')).toBeNull()
    expect(panel.queryByTestId('panel-add-folder')).toBeNull()
    // A tag only some have can be looked up, not handed on.
    fireEvent.click(within(chip(panel, 'blue')).getByRole('button'))
    await waitFor(() => expect(screen.getByTestId('address')).toHaveTextContent('tag%3Ablue'))
    expect(server.writes()).toEqual([])
  })
})
