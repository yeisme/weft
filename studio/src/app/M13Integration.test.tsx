import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { canvasQueryKeys } from '../api/endpoints/canvas'
import { remoteAcpQueryKeys } from '../api/endpoints/remoteAcp'
import { researchQueryKeys } from '../api/endpoints/research'
import { handleSSEPayload } from '../api/sse'
import { setStudioLocale } from '../i18n'
import { createStudioQueryClient, queryKeys } from '../state/queryClient'
import { useUIStore } from '../state/ui'
import { useUndoStore } from '../state/undoStore'
import { StudioRoutes } from './AppRoutes'
import { LeftRail } from './LeftRail'
import { useGlobalUndoRedo } from './useGlobalUndoRedo'

beforeEach(() => {
  localStorage.clear()
  setStudioLocale('zh-CN')
  useUndoStore.getState().clear()
  useUIStore.setState({
    theme: 'light',
    sidebarCollapsed: false,
    leftDrawerPeeking: false,
    inspectorOpen: false,
    rightDrawerMode: 'collapsed',
    rightDrawerPeeking: false,
    inspectorTab: 'details',
    selectedAssetId: null,
    smartFolderModal: { open: false, kind: 'smart' },
    daemonReadonly: false,
    authLocked: false,
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('M13 Cross-Lane Integration Seams', () => {
  it('opens Account & Sync from the identity capsule and keeps drawer commands in their headers', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const path = String(input)
      const user = { id: 'u1', display_name: '林桥', auth_kind: 'local' }
      const workspace = { id: 'w1', name: '默认工作区' }
      const data = path.endsWith('/auth/me')
        ? { user, workspace, users: [user], workspaces: [workspace] }
        : path.endsWith('/runtime/info')
          ? { mode: 'headless', open_conflicts: 2 }
          : path.endsWith('/facets')
            ? { total: 9 }
            : path.endsWith('/auth/status')
              ? { authenticated: true }
              : { items: [], providers: [] }
      return Response.json(data)
    })
    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <MemoryRouter initialEntries={['/search']}>
          <StudioRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    const capsule = await screen.findByRole('link', { name: /林桥/ })
    expect(capsule).toHaveTextContent('无头服务 · 9 项')
    expect(capsule).toHaveTextContent('2 冲突')
    fireEvent.click(capsule)
    expect(await screen.findByRole('heading', { name: '账号与同步' })).toBeVisible()
    const bar = within(screen.getByTestId('top-query-bar'))
    expect(bar.getByText('账号与同步')).toBeVisible()
    expect(bar.queryByRole('button', { name: /⌘B|固定或收起右侧栏/ })).toBeNull()
    fireEvent.keyDown(window, { key: 'b', metaKey: true })
    expect(bar.getByTestId('top-expand-left-btn')).toBeVisible()
    expect(screen.queryByTestId('left-edge-handle')).toBeNull()
    fireEvent.keyDown(window, { key: '.', metaKey: true })
    expect(screen.getByTestId('right-inspector')).toBeVisible()
    fireEvent.click(bar.getByRole('button', { name: 'Agent' }))
    expect(screen.getByTestId('right-inspector')).toBeVisible()
    fireEvent.keyDown(window, { key: '.', metaKey: true })
    expect(bar.getByTestId('top-expand-right-btn')).toBeVisible()
    expect(screen.queryByTestId('right-edge-handle')).toBeNull()
  })

  it('wires ContextMenu on LeftRail folders & smart folders (open, rename, delete + undo)', async () => {
    const calls: Array<{ url: string; method: string; body?: string }> = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      calls.push({ url, method, body: init?.body ? String(init.body) : undefined })
      if (url.startsWith('/api/v1/vault/collections') && method === 'GET') {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 'col_sf_1',
                name: '高分精选',
                kind: 'smart',
                query_expr: 'rating:>=4',
                color: '#2563eb',
                item_count: 3,
              },
              {
                id: 'col_fld_1',
                name: '瑞士海报灵感',
                kind: 'folder',
                item_count: 5,
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url === '/api/v1/vault/collections/col_fld_1' && method === 'DELETE') {
        return Response.json({ deleted: 'col_fld_1', change_id: 'chg_rail' })
      }
      if (url.startsWith('/api/v1/changes:')) {
        return Response.json({ change_id: 'chg_rail', restored_count: 1 })
      }
      return new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/library']}>
          <LeftRail />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    const smartRow = await screen.findByTestId('left-rail-smart-col_sf_1')
    fireEvent.contextMenu(smartRow, { clientX: 80, clientY: 160 })
    expect(screen.getByTestId('left-rail-context-menu')).toBeInTheDocument()

    // Rename smart folder opens SmartFolderModal in edit mode
    fireEvent.click(screen.getByTestId('context-menu-item-rename'))
    const modalState = useUIStore.getState().smartFolderModal
    expect(modalState.open).toBe(true)
    expect(modalState.editingId).toBe('col_sf_1')
    expect(modalState.kind).toBe('smart')

    // Right-click regular folder -> Delete calls DELETE API and registers undo
    const folderRow = await screen.findByTestId('left-rail-folder-col_fld_1')
    fireEvent.contextMenu(folderRow, { clientX: 80, clientY: 220 })
    fireEvent.click(screen.getByTestId('context-menu-item-delete'))

    await waitFor(() => {
      expect(
        calls.some((c) => c.url === '/api/v1/vault/collections/col_fld_1' && c.method === 'DELETE'),
      ).toBe(true)
      expect(useUndoStore.getState().past).toHaveLength(1)
    })

    // Undo and redo replay the daemon's change; no folder is recreated by name.
    expect(useUndoStore.getState().past[0]!.serverChangeId).toBe('chg_rail')
    const lastWrite = () => calls.filter((c) => c.method !== 'GET').at(-1)
    await useUndoStore.getState().undo()
    expect(lastWrite()).toMatchObject({ url: '/api/v1/changes:undo', body: JSON.stringify({ change_id: 'chg_rail' }) })
    await useUndoStore.getState().redo()
    expect(lastWrite()).toMatchObject({ url: '/api/v1/changes:redo', body: JSON.stringify({ change_id: 'chg_rail' }) })
    expect(calls.some((c) => c.url === '/api/v1/vault/collections' && c.method === 'POST')).toBe(false)
  })

  it('files assets dropped on a rail folder as one step and undoes only what the drop added', async () => {
    const writes: Array<{ method: string; url: string }> = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      if (method !== 'GET') writes.push({ method, url })
      const folder = { id: 'col_fld_1', name: '瑞士海报灵感', kind: 'folder', item_count: 1, items: [{ asset_id: 'ast_old', position: 0 }] }
      if (url === '/api/v1/vault/collections/col_fld_1') return Response.json(folder)
      if (url === '/api/v1/vault/collections') return Response.json({ items: [folder] })
      return Response.json({ items: [] })
    })
    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <MemoryRouter initialEntries={['/library']}>
          <LeftRail />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    fireEvent.drop(await screen.findByTestId('left-rail-folder-col_fld_1'), {
      dataTransfer: {
        types: ['application/x-weft-asset-ids'],
        getData: (type: string) => (type === 'application/x-weft-asset-ids' ? '["ast_old","ast_new"]' : ''),
      },
    })
    await waitFor(() => expect(useUndoStore.getState().past).toHaveLength(1))
    expect(writes).toEqual([{ method: 'POST', url: '/api/v1/vault/collections/col_fld_1/items' }])

    writes.length = 0
    await useUndoStore.getState().undo()
    expect(writes).toEqual([{ method: 'DELETE', url: '/api/v1/vault/collections/col_fld_1/items/ast_new' }])
  })

  it('refreshes folders when ⌘Z falls back to the daemon change log', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ change_id: 'chg_1', restored_count: 2 }))
    const qc = createStudioQueryClient()
    qc.setQueryData(queryKeys.vaultCollectionsAll, { items: [] })
    const { result } = renderHook(
      () => useGlobalUndoRedo({ daemonReadonly: false, searchInputRef: { current: null }, openQuickCreate: () => {} }),
      { wrapper: ({ children }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider> },
    )

    await act(() => result.current.handleUndo())
    expect(qc.getQueryState(queryKeys.vaultCollectionsAll)?.isInvalidated).toBe(true)
  })

  it('keeps the left rail usable and exposes retry when a supporting query fails', async () => {
    let projectAttempts = 0
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url === '/api/v1/projects' && projectAttempts++ === 0) {
        return new Response(JSON.stringify({ error: 'temporary failure' }), {
          status: 400,
        })
      }
      if (url === '/api/v1/vault/collections') {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 'col_1',
                name: '可用文件夹',
                kind: 'folder',
                item_count: 2,
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <MemoryRouter initialEntries={['/library']}>
          <LeftRail />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    expect(await screen.findByTestId('left-rail-query-error')).toHaveTextContent(
      '部分导航数据暂时不可用',
    )
    expect(await screen.findByTestId('left-rail-folder-col_1')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '重试加载' }))
    await waitFor(() =>
      expect(screen.queryByTestId('left-rail-query-error')).not.toBeInTheDocument(),
    )
    expect(projectAttempts).toBeGreaterThanOrEqual(2)
  })

  it('invalidates exact canvas, research, and remote ACP query keys on SSE events', () => {
    const qc = createStudioQueryClient()
    const spy = vi.spyOn(qc, 'invalidateQueries')

    handleSSEPayload(
      'canvas.updated',
      JSON.stringify({ board_id: 'default', op: 'batch_layout' }),
      qc,
    )
    expect(spy).toHaveBeenCalledWith({ queryKey: canvasQueryKeys.boards })
    expect(spy).toHaveBeenCalledWith({
      queryKey: canvasQueryKeys.board('default'),
    })

    spy.mockClear()
    handleSSEPayload(
      'research.digest',
      JSON.stringify({ watch_id: 'rw_1', digest_id: 'dig_1' }),
      qc,
    )
    expect(spy).toHaveBeenCalledWith({
      queryKey: researchQueryKeys.watchesAll,
    })
    expect(spy).toHaveBeenCalledWith({
      queryKey: researchQueryKeys.digestsAll,
    })

    spy.mockClear()
    handleSSEPayload('acp.remote.node', JSON.stringify({ id: 'rn_1', state: 'online' }), qc)
    expect(spy).toHaveBeenCalledWith({ queryKey: remoteAcpQueryKeys.nodes })
    expect(spy).toHaveBeenCalledWith({ queryKey: remoteAcpQueryKeys.engines })
  })

  it('resolves search deep-links for /build?project=... and /tags?tag=...', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.startsWith('/api/v1/auth/status')) {
        return new Response(
          JSON.stringify({
            auth_required: false,
            authenticated: true,
            readonly_mode: false,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url === '/api/v1/projects') {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 'prj_one',
                slug: 'one',
                title: '项目一',
                stage: 'building',
                markdown_doc: '# One',
                tags: [],
                assets: [],
              },
              {
                id: 'prj_two',
                slug: 'two',
                title: '目标深链项目',
                stage: 'building',
                markdown_doc: '# Two',
                tags: [],
                assets: [],
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url === '/api/v1/projects/prj_two') {
        return new Response(
          JSON.stringify({
            id: 'prj_two',
            slug: 'two',
            title: '目标深链项目',
            summary: 'Deep linked',
            stage: 'building',
            markdown_doc: '# Two',
            tags: [],
            assets: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url === '/api/v1/tags') {
        return new Response(
          JSON.stringify({
            items: [
              {
                key: 'tag:swiss',
                ns: 'tag',
                value: 'swiss',
                count: 4,
                pinned: false,
                preview_assets: [],
              },
            ],
            groups: [],
            untagged_count: 0,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.includes('/entities')) {
        return new Response(
          JSON.stringify({
            tag: 'tag:swiss',
            assets: [],
            tasks: [],
            topics: [],
            modules: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url === '/api/v1/canvas/boards/default') {
        return new Response(
          JSON.stringify({
            board_id: 'default',
            nodes: [
              {
                id: 'cn_other',
                board_id: 'default',
                kind: 'note',
                title: '其他卡片',
                x: 80,
                y: 80,
                w: 240,
                h: 140,
                z_index: 1,
              },
              {
                id: 'cn_target',
                board_id: 'default',
                kind: 'note',
                title: '目标画布节点',
                x: 640,
                y: 320,
                w: 240,
                h: 140,
                z_index: 2,
              },
            ],
            edges: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url === '/api/v1/vault/assets/ast_deep') {
        return new Response(
          JSON.stringify({
            id: 'ast_deep',
            blob_sha256: 'd'.repeat(64),
            title: '深链素材卡片',
            stage: 'curated',
            rating: 5,
            source_type: 'web',
            rights: 'internal',
            sensitivity: 'normal',
            qa_status: 'approved',
            tags: [],
            collections: [],
            created_at: '2026-12-08T00:00:00Z',
            updated_at: '2026-12-08T00:00:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    // 1. /build?project=prj_two opens prj_two instead of prj_one
    const qc1 = createStudioQueryClient()
    const { unmount: unmount1 } = render(
      <QueryClientProvider client={qc1}>
        <MemoryRouter initialEntries={['/build?project=prj_two']}>
          <StudioRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    await waitFor(() => {
      expect(screen.getByDisplayValue('目标深链项目')).toBeInTheDocument()
    })
    unmount1()

    // 2. /tags?tag=tag:swiss automatically opens TagPreviewDrawer
    const qc2 = createStudioQueryClient()
    const { unmount: unmount2 } = render(
      <QueryClientProvider client={qc2}>
        <MemoryRouter initialEntries={['/tags?tag=tag%3Aswiss']}>
          <StudioRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    await waitFor(() => {
      expect(screen.getByTestId('tag-preview-drawer')).toBeInTheDocument()
    })
    unmount2()

    // 3. /tasks?node=cn_target selects and focuses target canvas node
    const qc3 = createStudioQueryClient()
    const { unmount: unmount3 } = render(
      <QueryClientProvider client={qc3}>
        <MemoryRouter initialEntries={['/tasks?node=cn_target']}>
          <StudioRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    await waitFor(() => {
      const node = screen.getByTestId('canvas-node-cn_target')
      expect(node).toHaveAttribute('data-selected', 'true')
    })
    unmount3()

    // 4. /library?asset=ast_deep selects and opens Lightbox via single-asset fallback
    const qc4 = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc4}>
        <MemoryRouter initialEntries={['/library?asset=ast_deep']}>
          <StudioRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    await waitFor(() => {
      expect(screen.getByTestId('asset-lightbox')).toBeInTheDocument()
      expect(useUIStore.getState().selectedAssetId).toBe('ast_deep')
    })
  })
})
