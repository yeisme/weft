import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { StudioRoutes } from '../../app/AppRoutes'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'

const MOCK_TAGS_RESPONSE = {
  untagged_count: 2,
  groups: [{ id: 'grp_1', name: '视觉风格', color: '#2563eb' }],
  items: [
    {
      key: 'design',
      ns: 'tag',
      value: 'design',
      count: 4,
      pinned: true,
      group_id: 'grp_1',
      palette: ['#2563eb', '#f5b942'],
      preview_assets: [
        {
          id: 'ast_doc_1',
          title: '排版规范说明',
          media_kind: 'document',
          mime_type: 'text/markdown',
        },
        {
          id: 'ast_html_2',
          title: '悬浮卡片原型',
          media_kind: 'interactive',
          mime_type: 'text/html',
        },
        {
          id: 'ast_aud_3',
          title: '提示音效',
          media_kind: 'audio',
          mime_type: 'audio/wav',
        },
        {
          id: 'ast_vid_4',
          title: '动效演示',
          media_kind: 'video',
          mime_type: 'video/mp4',
        },
      ],
    },
    {
      key: 'draft-note',
      ns: 'tag',
      value: 'draft-note',
      count: 1,
      pinned: false,
      palette: ['#059669'],
      preview_assets: [
        {
          id: 'ast_code_5',
          title: 'tokens.ts',
          media_kind: 'document',
          mime_type: 'text/typescript',
        },
      ],
    },
  ],
}

const MOCK_TAGGED_ASSETS = [
  {
    id: 'ast_doc_1',
    blob_sha256: 'a'.repeat(64),
    title: '排版规范说明',
    summary: '统一 14px 圆角悬浮卡片与 1px 细边设计规范。',
    stage: 'curated',
    rating: 5,
    source_type: 'local',
    rights: 'internal',
    sensitivity: 'normal',
    qa_status: 'approved',
    tags: [{ ns: 'tag', value: 'design' }],
    blob: {
      sha256: 'a'.repeat(64),
      size: 1200,
      mime: 'text/markdown',
      media_kind: 'document',
      created_at: '2026-12-08T00:00:00Z',
    },
    revision: 1,
    created_at: '2026-12-08T00:00:00Z',
    updated_at: '2026-12-08T00:00:00Z',
  },
  {
    id: 'ast_html_2',
    blob_sha256: 'b'.repeat(64),
    title: '悬浮卡片原型',
    summary: 'macOS 毛玻璃抽屉交互实验。',
    stage: 'building',
    rating: 4,
    source_type: 'local',
    rights: 'internal',
    sensitivity: 'normal',
    qa_status: 'approved',
    tags: [{ ns: 'tag', value: 'design' }],
    blob: {
      sha256: 'b'.repeat(64),
      size: 2400,
      mime: 'text/html',
      media_kind: 'interactive',
      created_at: '2026-12-08T00:00:00Z',
    },
    revision: 1,
    created_at: '2026-12-08T00:00:00Z',
    updated_at: '2026-12-08T00:00:00Z',
  },
]

function createMockDataTransfer() {
  const store = new Map<string, string>()
  return {
    effectAllowed: 'move',
    dropEffect: 'move',
    get types() {
      return Array.from(store.keys())
    },
    setData(type: string, value: string) {
      store.set(type, value)
    },
    getData(type: string) {
      return store.get(type) ?? ''
    },
  }
}

beforeEach(() => {
  setStudioLocale('zh-CN')
  useUIStore.setState({
    theme: 'light',
    sidebarCollapsed: false,
    inspectorOpen: false,
    rightDrawerMode: 'collapsed',
    rightDrawerPeeking: false,
    selectedAssetId: null,
    selectedAssetIds: [],
    undoBanner: null,
    daemonReadonly: false,
    authLocked: false,
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('TagsPage M11 2x usability (localized collage badges, orphan filter, preview drawer & drag-to-merge)', () => {
  it('renders localized zh-CN media badges with zero uppercase English leaks and filters single-use orphan tags', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.startsWith('/api/v1/auth/status')) {
        return new Response(
          JSON.stringify({ auth_required: false, authenticated: true, readonly_mode: false }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.startsWith('/api/v1/tags')) {
        return new Response(JSON.stringify(MOCK_TAGS_RESPONSE), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/tags']}>
          <StudioRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('tag-gallery-card-design')).toBeInTheDocument()
      expect(screen.getByTestId('tag-gallery-card-draft-note')).toBeInTheDocument()
    })

    // Localized Chinese media kind badges — zero raw English DOCUMENT/INTERACTIVE/AUDIO
    expect(screen.getByTestId('tag-preview-kind-ast_doc_1')).toHaveTextContent('文档')
    expect(screen.getByTestId('tag-preview-kind-ast_html_2')).toHaveTextContent('交互')
    expect(screen.getByTestId('tag-preview-kind-ast_aud_3')).toHaveTextContent('音频')
    expect(screen.getByTestId('tag-preview-kind-ast_vid_4')).toHaveTextContent('视频')
    expect(screen.getByTestId('tag-preview-kind-ast_code_5')).toHaveTextContent('代码')

    const galleryText = screen.getByTestId('tags-gallery-grid').textContent ?? ''
    expect(galleryText).not.toContain('DOCUMENT')
    expect(galleryText).not.toContain('INTERACTIVE')
    expect(galleryText).not.toContain('AUDIO')

    // PageFrame body enforces pb-24 bottom clearance for Floating Agent Island
    expect(screen.getByTestId('tags-page-body').className).toContain('pb-24')

    // Single-use (=1) orphan filter tab
    fireEvent.click(screen.getByTestId('tags-tab-orphans'))
    expect(screen.queryByTestId('tag-gallery-card-design')).not.toBeInTheDocument()
    expect(screen.getByTestId('tag-gallery-card-draft-note')).toBeInTheDocument()
  })

  it('opens TagPreviewDrawer in-place on card click and loads tagged assets', async () => {
    const assetRequests: string[] = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.startsWith('/api/v1/auth/status')) {
        return new Response(
          JSON.stringify({ auth_required: false, authenticated: true, readonly_mode: false }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.startsWith('/api/v1/tags')) {
        return new Response(JSON.stringify(MOCK_TAGS_RESPONSE), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url.startsWith('/api/v1/vault/assets')) {
        assetRequests.push(url)
        return new Response(
          JSON.stringify({ items: MOCK_TAGGED_ASSETS, total: 2, query_ms: 0.2 }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/tags']}>
          <StudioRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('tag-gallery-card-design')).toBeInTheDocument()
    })

    // Click tag title inside card to open TagPreviewDrawer in-place (stays on /tags)
    fireEvent.click(screen.getByText('#design'))

    await waitFor(() => {
      expect(screen.getByTestId('tag-preview-drawer')).toBeInTheDocument()
      expect(screen.getByTestId('tag-drawer-asset-ast_doc_1')).toBeInTheDocument()
      expect(screen.getByTestId('tag-drawer-asset-ast_html_2')).toBeInTheDocument()
    })

    expect(assetRequests.some((u) => u.includes('q=tag%3Adesign') && u.includes('limit=24'))).toBe(
      true,
    )
    expect(screen.getByTestId('tag-drawer-open-library')).toHaveTextContent('在素材库打开完整筛选')

    // Close drawer cleanly
    fireEvent.click(screen.getByTestId('tag-drawer-close'))
    expect(screen.queryByTestId('tag-preview-drawer')).not.toBeInTheDocument()
  })

  it('supports drag-to-merge across tag cards with highlighted drop overlay and Cmd+Z undo banner', async () => {
    const mergePayloads: unknown[] = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      if (url.startsWith('/api/v1/auth/status')) {
        return new Response(
          JSON.stringify({ auth_required: false, authenticated: true, readonly_mode: false }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url === '/api/v1/tags:merge' && init?.method === 'POST') {
        mergePayloads.push(JSON.parse(String(init.body ?? '{}')))
        return new Response(JSON.stringify({ affected: 1, change_id: 'chg_merge_1' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url.startsWith('/api/v1/tags')) {
        return new Response(JSON.stringify(MOCK_TAGS_RESPONSE), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/tags']}>
          <StudioRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('tag-gallery-card-draft-note')).toBeInTheDocument()
      expect(screen.getByTestId('tag-gallery-card-design')).toBeInTheDocument()
    })

    const sourceCard = screen.getByTestId('tag-gallery-card-draft-note')
    const targetCard = screen.getByTestId('tag-gallery-card-design')
    const dataTransfer = createMockDataTransfer()

    fireEvent.dragStart(sourceCard, { dataTransfer })
    fireEvent.dragOver(targetCard, { dataTransfer })

    expect(screen.getByTestId('tag-drop-overlay-design')).toHaveTextContent('松开合并至 #design')

    fireEvent.drop(targetCard, { dataTransfer })

    await waitFor(() => {
      expect(mergePayloads).toEqual([{ sources: ['draft-note'], target: 'design' }])
    })
    expect(useUIStore.getState().undoBanner?.changeId).toBe('chg_merge_1')
  })
})
