import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useUIStore } from '../../../state/ui'
import { fakeDaemon, mount, resetAgent } from '../../ai/layer/agentTestKit'
import { TrashPage } from './TrashPage'
import { TrashQuestions } from './TrashQuestions'

beforeEach(() => resetAgent('zh-CN'))
afterEach(() => { cleanup(); vi.restoreAllMocks() })

const thrown = (id: string, title: string, days: number) => ({
  id, title, media_kind: 'image', stage: 'spark', tags: [], from: [], deleted_at: '2026-12-09T08:00:00Z', retention_days_left: days,
  asset: { id, title, tags: [], revision: 1, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' },
})

function trash() {
  const items = [thrown('ast_a', '旧封面', 12), thrown('ast_b', '雨声', 2)]
  return fakeDaemon(({ method, path }) => {
    if (method === 'GET' && path.startsWith('/api/v1/vault/trash')) {
      return { items, folders: [], total: 2, entry_count: 2, asset_count: 2, folder_count: 0, frees_bytes: 0, auto_clear_days: 30 }
    }
    if (path.endsWith('/trash:restore')) return { restored_ids: ['ast_a'], restored_count: 1, restored_folder_ids: [] }
    if (path.endsWith('/trash:empty')) return { asset_count: 1, folder_count: 0, freed_bytes: 0, kept: [] }
  })
}

const open = () => mount(<><TrashPage /><TrashQuestions /></>, { route: '/trash' })
const pick = async (id: string) => fireEvent.click(await screen.findByTestId(`asset-tile-${id}`))
const panel = () => screen.getByTestId('trash-panel')

describe('what lies in the trash', () => {
  it('says how long each thing is still kept, puts it back, and deletes it for good only after the question', async () => {
    const daemon = trash()
    open()
    await pick('ast_a')
    expect(panel()).toHaveTextContent('还有 12 天')
    fireEvent.click(within(panel()).getByRole('button', { name: '放回原处' }))
    await waitFor(() => expect(daemon.sent('/trash:restore').map((call) => call.body)).toEqual([{ asset_ids: ['ast_a'], folder_ids: [] }]))

    // The same from the thing itself.
    fireEvent.click(within(screen.getByTestId('asset-tile-ast_b')).getByRole('button', { name: '放回原处' }))
    await waitFor(() => expect(daemon.sent('/trash:restore')).toHaveLength(2))
    expect(daemon.sent('/trash:restore')[1].body).toEqual({ asset_ids: ['ast_b'] })

    await pick('ast_b')
    expect(panel()).toHaveTextContent('还有 2 天')
    fireEvent.click(within(panel()).getByRole('button', { name: '永久删除' }))
    const question = () => screen.getByRole('dialog', { name: '永久删除「雨声」？' })
    expect(question()).toHaveTextContent('这一步不能撤销。')
    fireEvent.click(within(question()).getByRole('button', { name: '取消' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(daemon.sent('/trash:empty')).toEqual([])

    fireEvent.click(within(panel()).getByRole('button', { name: '永久删除' }))
    fireEvent.click(within(question()).getByRole('button', { name: '永久删除' }))
    await waitFor(() => expect(daemon.sent('/trash:empty').map((call) => call.body)).toEqual([{ asset_ids: ['ast_b'], folder_ids: [] }]))
  })

  it('can only be looked at while read-only', async () => {
    useUIStore.setState({ daemonReadonly: true })
    const daemon = trash()
    open()
    await pick('ast_b')
    expect(panel()).toHaveTextContent('还有 2 天')
    for (const name of ['放回原处', '永久删除', '全部放回', '清空回收站']) expect(screen.queryByRole('button', { name })).toBeNull()
    fireEvent.keyDown(window, { key: 'Backspace', metaKey: true })
    fireEvent.keyDown(window, { key: 'Backspace', metaKey: true, altKey: true })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(daemon.calls.filter((call) => call.method !== 'GET')).toEqual([])
  })

  it('says that it is empty', async () => {
    fakeDaemon(({ path }) => (path.startsWith('/api/v1/vault/trash') ? { items: [], folders: [], total: 0, entry_count: 0, asset_count: 0, folder_count: 0, frees_bytes: 0, auto_clear_days: 30 } : undefined))
    open()
    expect(await screen.findByRole('heading', { name: '回收站是空的' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '清空回收站' })).toBeNull()
  })
})
