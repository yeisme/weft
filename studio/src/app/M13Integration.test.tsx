import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { canvasQueryKeys } from '../api/endpoints/canvas'
import { remoteAcpQueryKeys } from '../api/endpoints/remoteAcp'
import { researchQueryKeys } from '../api/endpoints/research'
import { beginDrag } from '../features/vault/dragSession'
import { TrashQuestions } from '../features/vault/trash/TrashQuestions'
import { handleSSEPayload } from '../api/sse'
import { setStudioLocale } from '../i18n'
import { createStudioQueryClient, queryKeys } from '../state/queryClient'
import { useUIStore } from '../state/ui'
import { useUndoStore } from '../state/undoStore'
import { daemon, folder, json, renderAt } from '../test/library'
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
  it('opens the account from the identity capsule and keeps drawer commands in their headers', async () => {
    const user = { id: 'u1', display_name: '林桥', auth_kind: 'local' }
    const workspace = { id: 'w1', name: '默认工作区' }
    daemon({
      facets: { total: 9 },
      answer: ({ url }) =>
        url.endsWith('/auth/me') ? json({ user, workspace, users: [user], workspaces: [workspace] })
          : url.endsWith('/runtime/info') ? json({ mode: 'headless', open_conflicts: 2 })
            : url.endsWith('/providers') ? json({ items: [], providers: [] })
              : undefined,
    })
    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <MemoryRouter initialEntries={['/search']}>
          <StudioRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    const capsule = await screen.findByRole('link', { name: /林桥/ })
    expect(capsule).toHaveTextContent('存在服务器上 · 9 项')
    expect(within(capsule).getByRole('img', { name: '有冲突待处理' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '2 冲突' })).toHaveAttribute('href', '/settings/conflicts')
    fireEvent.click(capsule)
    expect(await screen.findByRole('heading', { name: '账号' })).toBeVisible()
    const bar = within(screen.getByTestId('top-query-bar'))
    expect(bar.getByText('账号')).toBeVisible()
    expect(bar.queryByRole('button', { name: /⌘B|固定或收起右侧栏/ })).toBeNull()
    fireEvent.keyDown(window, { key: 'b', metaKey: true })
    expect(bar.getByTestId('top-expand-left-btn')).toBeVisible()
    expect(screen.queryByTestId('left-edge-handle')).toBeNull()
    fireEvent.keyDown(window, { key: '.', metaKey: true })
    expect(screen.getByTestId('right-inspector')).toBeVisible()
    fireEvent.keyDown(window, { key: '.', metaKey: true })
    expect(bar.getByTestId('top-expand-right-btn')).toBeVisible()
    expect(screen.queryByTestId('right-edge-handle')).toBeNull()
  })

  it('renames a saved search and throws a folder away from their menus in the side bar, and ⌘Z brings the folder back', async () => {
    const api = daemon({
      folders: [
        folder('col_sf_1', '高分精选', { kind: 'smart', query_expr: 'rating:>=4', color: '#2563eb', item_count: 3 }),
        folder('col_fld_1', '瑞士海报灵感', { item_count: 5, deep_count: 5 }),
      ],
      answer: ({ url, method }) => {
        if (url === '/api/v1/vault/trash' && method === 'POST') return json({ change_id: 'chg_rail', asset_ids: [], folder_ids: ['col_fld_1'], kept_assets: 0 })
        if (url.startsWith('/api/v1/changes:')) return json({ change_id: 'chg_rail', restored_count: 1 })
        return undefined
      },
    })
    renderAt('/library', <><LeftRail /><TrashQuestions /></>, createStudioQueryClient())

    fireEvent.contextMenu(await screen.findByTestId('left-rail-smart-col_sf_1'), { clientX: 80, clientY: 160 })
    fireEvent.click(within(screen.getByTestId('left-rail-smart-menu')).getByRole('menuitem', { name: /重命名/ }))
    expect(useUIStore.getState().smartFolderModal).toMatchObject({ open: true, editingId: 'col_sf_1', kind: 'smart' })

    fireEvent.contextMenu(screen.getByTestId('left-rail-folder-col_fld_1'), { clientX: 80, clientY: 220 })
    fireEvent.click(within(screen.getByTestId('left-rail-context-menu')).getByRole('menuitem', { name: /移到回收站/ }))
    fireEvent.click(within(await screen.findByTestId('trash-folder-question')).getByRole('button', { name: '只移走文件夹，素材留在库里' }))

    await waitFor(() => expect(useUndoStore.getState().past).toHaveLength(1))
    expect(api.writes()).toEqual([{ method: 'POST', url: '/api/v1/vault/trash', body: { folder_ids: ['col_fld_1'] } }])
    await act(() => useUndoStore.getState().undo())
    expect(api.writes().at(-1)).toMatchObject({ url: '/api/v1/changes:undo', body: { change_id: 'chg_rail' } })
    await act(() => useUndoStore.getState().redo())
    expect(api.writes().at(-1)).toMatchObject({ url: '/api/v1/changes:redo', body: { change_id: 'chg_rail' } })
  })

  it('files assets dropped on a folder of the side bar in one request and takes it back as one step', async () => {
    const api = daemon({
      folders: [folder('col_fld_1', '瑞士海报灵感', { item_count: 1 })],
      answer: ({ url }) => {
        if (url === '/api/v1/vault/assets:batch') return json({ updated: 2, deleted: 0, change_id: 'chg_drop' })
        if (url.startsWith('/api/v1/changes:')) return json({ change_id: 'chg_drop', restored_count: 2 })
        return undefined
      },
    })
    renderAt('/library', <LeftRail />, createStudioQueryClient())
    const row = await screen.findByTestId('left-rail-folder-col_fld_1')

    // What a tile does when it is picked up: the session says what is in the air, one moment later.
    beginDrag({ kind: 'assets', assetIds: ['ast_a', 'ast_b'], folderIds: [] })
    await waitFor(() => expect(row.closest('[role="tree"]')).toHaveAttribute('data-dragging', 'assets'))
    fireEvent.drop(row)

    await waitFor(() => expect(useUndoStore.getState().past).toHaveLength(1))
    expect(api.writes()).toEqual([{ method: 'POST', url: '/api/v1/vault/assets:batch', body: { asset_ids: ['ast_a', 'ast_b'], add_collection_id: 'col_fld_1' } }])
    await act(() => useUndoStore.getState().undo())
    expect(api.writes().at(-1)).toMatchObject({ url: '/api/v1/changes:undo', body: { change_id: 'chg_drop' } })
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

  it('keeps the side bar usable and offers to try again when one of its queries fails', async () => {
    let asked = 0
    daemon({
      folders: [folder('col_1', '可用文件夹', { item_count: 2 })],
      answer: ({ url }) => (url === '/api/v1/vault/facets' && asked++ === 0 ? json({ error: 'temporary failure' }, 400) : undefined),
    })
    renderAt('/library', <LeftRail />, createStudioQueryClient())

    expect(await screen.findByTestId('left-rail-query-error')).toHaveTextContent('部分导航数据暂时不可用')
    expect(await screen.findByTestId('left-rail-folder-col_1')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '重试加载' }))
    await waitFor(() => expect(screen.queryByTestId('left-rail-query-error')).not.toBeInTheDocument())
    expect(asked).toBe(2)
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
    daemon({ answer: ({ url }) => {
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
      return undefined
    } })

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
