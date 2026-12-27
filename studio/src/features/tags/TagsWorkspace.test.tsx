import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { StudioRoutes } from '../../app/AppRoutes'
import type { TagWithPreviewDTO } from '../../api/endpoints/tags'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { useUndoStore } from '../../state/undoStore'
import { useUIStore } from '../../state/ui'
import { PAPER_SWATCHES } from '../../design/swatches'
import { TagPanel } from './TagPanel'

/** What the daemon says when a test has nothing to say about it. The Agent sheet asks for its research limits on every page. */
const usual = (url: string) =>
  url === '/api/v1/research/settings'
    ? { auto: false, agent_id: '', provider_id: '', model: '', limits: { max_pages: 10, max_searches: 2, max_minutes: 5 }, choices: [] }
    : { items: [] }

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
      color: '#2563eb',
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
  localStorage.removeItem('weft-tags-view')
  setStudioLocale('zh-CN')
  useUndoStore.getState().clear()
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

/** The menu of a tag, opened from its button, and one line of it pressed. */
function onTag(key: string, act: string) {
  fireEvent.click(screen.getByTestId(`tag-more-${key}`))
  fireEvent.click(within(screen.getByTestId('tag-menu')).getByTestId(`context-menu-item-${act}`))
}

describe('Tags: the wall, the details and merging', () => {
  it('names the things that have a tag where they cannot be shown, and finds the tags that are used once', async () => {
    installTagApiMock()
    renderTagsPage()
    await waitFor(() => expect(screen.getByTestId('tag-gallery-card-design')).toBeInTheDocument())

    const names = screen.getByTestId('tag-names-design')
    for (const title of ['排版规范说明', '悬浮卡片原型', '提示音效', '动效演示']) expect(names).toHaveTextContent(title)
    const wall = screen.getByTestId('tags-gallery-grid')
    expect(wall.textContent).not.toMatch(/DOCUMENT|INTERACTIVE|AUDIO/)
    expect(screen.getByTestId('tag-gallery-card-design')).toHaveTextContent('4 个素材 · 视觉风格')
    expect(screen.getByTestId('tag-gallery-card-draft-note')).toHaveTextContent('1 个素材')

    // Room at the end of the page for the bar that floats over it.
    expect(screen.getByTestId('tags-page-body').className).toContain('pb-24')

    fireEvent.click(screen.getByTestId('tags-tab-orphans'))
    expect(screen.queryByTestId('tag-gallery-card-design')).not.toBeInTheDocument()
    expect(screen.getByTestId('tag-gallery-card-draft-note')).toBeInTheDocument()
  })

  it('opens the details of a tag beside the wall, with the assets that have it', async () => {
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
      return new Response(JSON.stringify(usual(url)), {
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

    fireEvent.click(screen.getByTestId('tag-open-design'))

    await waitFor(() => {
      expect(screen.getByTestId('tag-preview-drawer')).toBeInTheDocument()
      expect(screen.getByTestId('tag-drawer-asset-ast_doc_1')).toBeInTheDocument()
      expect(screen.getByTestId('tag-drawer-asset-ast_html_2')).toBeInTheDocument()
    })

    expect(assetRequests.some((u) => u.includes('q=tag%3Adesign') && u.includes('limit=24'))).toBe(
      true,
    )
    expect(screen.getByTestId('tag-drawer-open-library')).toHaveTextContent('在素材库里看')

    // Close drawer cleanly
    fireEvent.click(screen.getByTestId('tag-drawer-close'))
    expect(screen.queryByTestId('tag-preview-drawer')).not.toBeInTheDocument()
  })

  it('shows a retry state when the tagged asset catalog fails', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(JSON.stringify({ error: 'tagged assets unavailable' }), { status: 503 }),
    )
    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <MemoryRouter>
          <TagPanel tag={MOCK_TAGS_RESPONSE.items[0] as TagWithPreviewDTO} onFind={vi.fn()} onAsset={vi.fn()} onMenu={vi.fn()} onClose={vi.fn()} />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    expect(await screen.findByTestId('tag-drawer-assets-error')).toHaveTextContent('没能读出它的素材。')
    expect(screen.getByTestId('tag-drawer-assets-retry')).toHaveTextContent('再试一次')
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
      return new Response(JSON.stringify(usual(url)), {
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

    expect(screen.getByTestId('tag-drop-overlay-design')).toHaveTextContent('松开合并到 design')

    fireEvent.drop(targetCard, { dataTransfer })

    // Merging is destructive: the drop only opens an explicit confirmation dialog.
    await waitFor(() => {
      expect(screen.getByTestId('tag-merge-confirm')).toBeInTheDocument()
    })
    expect(mergePayloads).toEqual([])
    expect(screen.getByTestId('tag-merge-confirm')).toHaveTextContent('1 个素材上的「draft-note」会换成「design」')

    fireEvent.click(screen.getByTestId('tag-merge-confirm-btn'))
    await waitFor(() => {
      expect(mergePayloads).toEqual([{ sources: ['draft-note'], target: 'design' }])
      expect(screen.queryByTestId('tag-merge-confirm')).not.toBeInTheDocument()
    })
    expect(useUIStore.getState().undoBanner?.changeId).toBe('chg_merge_1')
  })
})

// ---------------------------------------------------------------------------
// M19 Wave 1 Lane C — visual craft polish + AI Auto-Classify drawer
// ---------------------------------------------------------------------------

const MOCK_CLASSIFY_RESPONSE = {
  proposed_groups: [
    {
      id: 'grp_visual',
      name: '视觉与设计',
      name_zh: '视觉与设计',
      color: '#997bc4',
      tag_keys: ['design', 'typography'],
      tag_count: 2,
      asset_count: 5,
      source: 'heuristic',
    },
    {
      id: 'grp_llm_1',
      name: '排版灵感',
      name_zh: '排版灵感',
      color: '#bc7c40',
      tag_keys: ['draft-note'],
      existing_group_id: 'grp_1',
      existing_name: '视觉风格',
      tag_count: 1,
      asset_count: 1,
      source: 'llm',
    },
  ],
  proposed_merges: [
    {
      id: 'merge:design<-designs',
      target: 'design',
      sources: ['designs'],
      kind: 'plural',
      reason: '#designs looks like the plural of #design',
      affected: 3,
    },
  ],
  proposed_asset_tags: [
    {
      id: 'asset:ast_untagged_1',
      asset_id: 'ast_untagged_1',
      title: '未打标的排版笔记',
      tags: ['typography', 'grid'],
      reason: 'matched existing vault tags',
      source: 'heuristic',
    },
  ],
  summary: {
    total_tags: 9,
    total_groups: 1,
    grouped_tags: 1,
    ungrouped_tags: 8,
    tagged_assets: 7,
    untagged_assets: 2,
    analyzed_assets: 1,
    merge_candidates: 1,
    proposed_groups: 2,
    proposed_merges: 1,
    proposed_asset_tags: 1,
    proposed_tag_entries: 2,
    locale: 'zh-CN',
    mode: 'live_llm',
    provider: 'Local',
  },
}

interface RecordedRequest {
  url: string
  method: string
  body: unknown
}

function installTagApiMock(options: {
  classify?: (body: unknown) => { status: number; json: unknown }
  apply?: (body: unknown) => { status: number; json: unknown }
  readonly?: boolean
} = {}) {
  const requests: RecordedRequest[] = []
  let tagsFetches = 0
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    const body = typeof init?.body === 'string' ? JSON.parse(String(init.body)) : undefined
    const record = () => requests.push({ url, method, body })
    const json = (value: unknown, status = 200) =>
      new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } })
    if (url.startsWith('/api/v1/auth/status')) {
      return json({ auth_required: false, authenticated: true, readonly_mode: Boolean(options.readonly) })
    }
    if (url === '/api/v1/tags:auto-classify' && method === 'POST') {
      record()
      const res = options.classify ? options.classify(body) : { status: 200, json: MOCK_CLASSIFY_RESPONSE }
      return json(res.json, res.status)
    }
    if (url === '/api/v1/tags:apply-classify' && method === 'POST') {
      record()
      const res = options.apply ? options.apply(body) : { status: 500, json: {} }
      return json(res.json, res.status)
    }
    if (method !== 'GET' && url.startsWith('/api/v1/tag')) {
      record()
      return json({ affected: 1 })
    }
    if (url.startsWith('/api/v1/tags')) {
      tagsFetches += 1
      return json(MOCK_TAGS_RESPONSE)
    }
    return json(usual(url))
  })
  return { requests, tagsFetchCount: () => tagsFetches }
}

function renderTagsPage() {
  const qc = createStudioQueryClient()
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/tags']}>
        <StudioRoutes />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('Tags: the index and changing a tag', () => {
  const toIndex = async () => {
    await waitFor(() => expect(screen.getByTestId('tags-gallery-grid')).toBeInTheDocument())
    fireEvent.click(screen.getByTestId('tags-view'))
    fireEvent.click(screen.getByTestId('context-menu-item-table'))
  }

  it('sets the same tags under the names of their groups, and keeps that view', async () => {
    installTagApiMock()
    renderTagsPage()
    await toIndex()
    expect(within(screen.getByTestId('tags-part-grp_1')).getByTestId('tag-row-design')).toHaveTextContent('4')
    expect(within(screen.getByTestId('tags-part-none')).getByTestId('tag-row-draft-note')).toHaveTextContent('1')
    cleanup()
    renderTagsPage()
    expect(await screen.findByTestId('tags-index')).toBeInTheDocument()
  })

  it('puts a tag into the group it is dropped on, as one step to undo', async () => {
    const { requests } = installTagApiMock()
    renderTagsPage()
    await toIndex()
    const dataTransfer = createMockDataTransfer()
    const group = screen.getByTestId('tags-part-grp_1')
    fireEvent.dragStart(screen.getByTestId('tag-row-draft-note'), { dataTransfer })
    fireEvent.dragOver(group, { dataTransfer })
    expect(group).toHaveAttribute('data-drag-over', 'true')
    fireEvent.drop(group, { dataTransfer })
    await waitFor(() => expect(requests).toContainEqual({ url: '/api/v1/tags/draft-note', method: 'PATCH', body: { group_id: 'grp_1' } }))
    await waitFor(() => expect(useUndoStore.getState().past).toHaveLength(1))
    // Where it is already it does not have to go.
    fireEvent.drop(screen.getByTestId('tags-part-none'), { dataTransfer })
    expect(requests.filter((r) => r.method === 'PATCH')).toHaveLength(1)
  })

  it('changes the name, the colour and the group of a tag in one dialog', async () => {
    const { requests } = installTagApiMock()
    renderTagsPage()
    await waitFor(() => expect(screen.getByTestId('tag-gallery-card-design')).toBeInTheDocument())
    onTag('draft-note', 'edit')
    const form = screen.getByTestId('tag-form')
    // The twelve colours of things and none; one that somebody chose elsewhere is offered as well.
    for (const swatch of PAPER_SWATCHES) expect(within(form).getByTestId(`tag-form-color-${swatch.id}`)).toBeInTheDocument()
    expect(within(form).getAllByRole('radio')).toHaveLength(PAPER_SWATCHES.length + 1)
    fireEvent.click(within(form).getByRole('radio', { name: '陶土' }))
    fireEvent.change(screen.getByTestId('tag-form-name'), { target: { value: '#notes' } })
    fireEvent.submit(form)
    await waitFor(() => expect(screen.queryByTestId('tag-form')).not.toBeInTheDocument())
    expect(requests.map(({ url, body }) => [url, body])).toEqual([
      ['/api/v1/tags/draft-note', { color: '#ab5a4a' }],
      ['/api/v1/tags:rename', { from: 'draft-note', to: 'notes' }],
    ])
  })

  it('keeps a colour from before the twelve, and asks to merge when the new name is taken', async () => {
    const { requests } = installTagApiMock()
    renderTagsPage()
    await waitFor(() => expect(screen.getByTestId('tag-gallery-card-design')).toBeInTheDocument())
    onTag('design', 'edit')
    expect(screen.getByTestId('tag-form-color-custom')).toHaveAttribute('aria-checked', 'true')
    fireEvent.change(screen.getByTestId('tag-form-name'), { target: { value: 'Draft-Note' } })
    expect(screen.getByTestId('tag-form-taken')).toHaveTextContent('已经有「draft-note」了')
    fireEvent.submit(screen.getByTestId('tag-form'))
    expect(screen.getByTestId('tag-merge-confirm')).toHaveTextContent('4 个素材上的「design」会换成「draft-note」')
    expect(requests).toEqual([])
  })

  it('makes a group with a name and a colour, and asks before one is deleted', async () => {
    const { requests } = installTagApiMock()
    renderTagsPage()
    await waitFor(() => expect(screen.getByTestId('tag-gallery-card-design')).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: '新建分组' }))
    expect(within(screen.getByRole('radiogroup', { name: '颜色' })).getAllByRole('radio')).toHaveLength(PAPER_SWATCHES.length)
    fireEvent.change(screen.getByTestId('tag-group-name'), { target: { value: '媒介' } })
    fireEvent.submit(screen.getByTestId('tag-group-form'))
    await waitFor(() => expect(requests).toContainEqual({ url: '/api/v1/tag-groups', method: 'POST', body: { name: '媒介', color: '#5e6fb5' } }))

    fireEvent.click(screen.getByTestId('tags-tab-grp_1'))
    fireEvent.click(screen.getByTestId('tags-group-menu'))
    fireEvent.click(screen.getByTestId('context-menu-item-delete-group'))
    expect(screen.getByTestId('tag-group-delete')).toHaveTextContent('里面的标签都会留下')
    expect(requests.filter((r) => r.method === 'DELETE')).toHaveLength(0)
    fireEvent.click(screen.getByTestId('tag-group-delete-yes'))
    await waitFor(() => expect(requests).toContainEqual({ url: '/api/v1/tag-groups/grp_1', method: 'DELETE', body: undefined }))
  })

  it('merges into a tag that is chosen from the list, and does nothing when it is cancelled', async () => {
    const { requests } = installTagApiMock()
    renderTagsPage()
    await waitFor(() => expect(screen.getByTestId('tag-gallery-card-design')).toBeInTheDocument())
    onTag('draft-note', 'merge')
    const choices = screen.getByTestId('tag-merge-choose')
    expect(within(choices).queryByTestId('pick-draft-note')).not.toBeInTheDocument()
    fireEvent.click(within(choices).getByTestId('pick-design'))
    expect(screen.getByTestId('tag-merge-confirm')).toHaveTextContent('「draft-note」就没有了')
    fireEvent.click(screen.getByTestId('tag-merge-cancel'))
    expect(screen.queryByTestId('tag-merge-confirm')).not.toBeInTheDocument()
    expect(requests).toEqual([])
  })

  it('offers nothing to change where nothing may be changed', async () => {
    useUIStore.setState({ daemonReadonly: true })
    installTagApiMock({ readonly: true })
    renderTagsPage()
    await waitFor(() => expect(screen.getByTestId('tag-gallery-card-design')).toBeInTheDocument())
    expect(screen.queryByTestId('tags-new-group')).not.toBeInTheDocument()
    fireEvent.click(screen.getByTestId('tag-more-design'))
    expect(within(screen.getByTestId('tag-menu')).getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['在素材库里看'])
  })
})

describe('TagAutoClassifyDrawer (M19 §3.4)', () => {
  it('exposes the primary Auto-Organize entry point in the page header without duplicate toolbar clutter', async () => {
    installTagApiMock()
    renderTagsPage()
    await waitFor(() => expect(screen.getByTestId('tag-gallery-card-design')).toBeInTheDocument())

    const primary = screen.getByTestId('tags-auto-organize')
    expect(primary).toHaveTextContent('整理标签')
    expect(primary.querySelector('svg.lucide-sparkles')).toBeInTheDocument()
    // Drawer is not mounted until opened.
    expect(screen.queryByTestId('tag-auto-classify-drawer')).not.toBeInTheDocument()
  })

  it('opens from the header button, analyzes on open with a skeleton, and renders three fully-selected proposal sections', async () => {
    const { requests } = installTagApiMock()
    renderTagsPage()
    await waitFor(() => expect(screen.getByTestId('tag-gallery-card-design')).toBeInTheDocument())

    expect(requests.filter((r) => r.url === '/api/v1/tags:auto-classify')).toHaveLength(0)
    fireEvent.click(screen.getByTestId('tags-auto-organize'))

    // The drawer posts the studio locale so group names come back localized.
    await waitFor(() => {
      expect(screen.getByTestId('tag-auto-classify-drawer')).toBeInTheDocument()
      expect(screen.getByTestId('tag-auto-classify-groups-list')).toBeInTheDocument()
    })
    const classifyCalls = requests.filter((r) => r.url === '/api/v1/tags:auto-classify')
    expect(classifyCalls).toHaveLength(1)
    expect(classifyCalls[0].body).toEqual({ locale: 'zh-CN' })

    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText('整理标签')).toBeInTheDocument()
    expect(within(dialog).getByText('看过 9 个标签和 2 个没有标签的素材。 Local 也帮了忙。')).toBeInTheDocument()

    // Groups: what goes into them, and whether they are new.
    expect(screen.getByTestId('tag-auto-classify-groups-count')).toHaveTextContent('2 个分组，3 个标签')
    const grp = screen.getByTestId('tag-auto-classify-group-grp_visual')
    expect(grp.getAttribute('data-checked')).toBe('true')
    expect(grp).toHaveTextContent('视觉与设计')
    expect(grp).toHaveTextContent('design')
    expect(grp).toHaveTextContent('5 个素材')
    expect(screen.getByTestId('tag-auto-classify-group-grp_llm_1')).toHaveTextContent('放进已有的「视觉风格」')
    const checkbox = within(grp).getByRole('checkbox')
    expect(checkbox).toBeChecked()
    expect(checkbox).toHaveAccessibleName('选择分组 视觉与设计')

    // Merges: what goes, what stays, and why.
    expect(screen.getByTestId('tag-auto-classify-merges-count')).toHaveTextContent('1 组，关系到 3 个素材')
    const merge = screen.getByTestId('tag-auto-classify-merge-merge:design<-designs')
    expect(merge).toHaveTextContent('designs→design')
    expect(merge).toHaveTextContent('只是单复数不同')

    // Assets without a tag, with the way to look at them.
    expect(screen.getByTestId('tag-auto-classify-assets-count')).toHaveTextContent('1 个素材，2 个标签')
    const asset = screen.getByTestId('tag-auto-classify-asset-ast_untagged_1')
    expect(asset).toHaveTextContent('未打标的排版笔记')
    expect(asset).toHaveTextContent('+ typography')
    expect(asset).toHaveTextContent('+ grid')
    expect(within(asset.parentElement!).getByRole('button', { name: '在素材库里看' })).toBeInTheDocument()

    // Everything is selected by default → apply enabled with a 4-item summary.
    expect(screen.getByTestId('tag-auto-classify-selected')).toHaveTextContent('选了 4 项')
    expect(screen.getByTestId('tag-auto-classify-apply')).toBeEnabled()
  })

  it('toggles individual rows and whole sections, disables Apply at zero, and re-analyze re-posts', async () => {
    const { requests } = installTagApiMock()
    renderTagsPage()
    await waitFor(() => expect(screen.getByTestId('tag-gallery-card-design')).toBeInTheDocument())
    fireEvent.click(screen.getByTestId('tags-auto-organize'))
    await waitFor(() => expect(screen.getByTestId('tag-auto-classify-groups-list')).toBeInTheDocument())

    // Uncheck one group → 3 selected; a partially-selected section offers "select all".
    fireEvent.click(within(screen.getByTestId('tag-auto-classify-group-grp_visual')).getByRole('checkbox'))
    expect(screen.getByTestId('tag-auto-classify-selected')).toHaveTextContent('选了 3 项')
    expect(screen.getByTestId('tag-auto-classify-group-grp_visual').getAttribute('data-checked')).toBe('false')
    expect(screen.getByTestId('tag-auto-classify-groups-toggle-all')).toHaveTextContent('全选')

    // Section toggle on a fully-selected section clears it → 2.
    fireEvent.click(screen.getByTestId('tag-auto-classify-merges-toggle-all'))
    expect(screen.getByTestId('tag-auto-classify-selected')).toHaveTextContent('选了 2 项')
    expect(screen.getByTestId('tag-auto-classify-merges-toggle-all')).toHaveTextContent('全选')

    // Section toggle on a partially-selected section completes it → 3, then clears → 1.
    fireEvent.click(screen.getByTestId('tag-auto-classify-groups-toggle-all'))
    expect(screen.getByTestId('tag-auto-classify-selected')).toHaveTextContent('选了 3 项')
    expect(screen.getByTestId('tag-auto-classify-groups-toggle-all')).toHaveTextContent('全不选')
    fireEvent.click(screen.getByTestId('tag-auto-classify-groups-toggle-all'))
    expect(screen.getByTestId('tag-auto-classify-selected')).toHaveTextContent('选了 1 项')

    // Clear assets → 0 → Apply disabled with a hint.
    fireEvent.click(screen.getByTestId('tag-auto-classify-assets-toggle-all'))
    expect(screen.getByTestId('tag-auto-classify-selected')).toHaveTextContent('选了 0 项')
    const apply = screen.getByTestId('tag-auto-classify-apply')
    expect(apply).toBeDisabled()
    expect(apply.getAttribute('title')).toBe('先勾选至少一项')

    // Re-select the merge via its section toggle → enabled again; undo hint shown.
    fireEvent.click(screen.getByTestId('tag-auto-classify-merges-toggle-all'))
    expect(apply).toBeEnabled()
    expect(apply.getAttribute('title')).toBe('应用以后可以撤销')

    // Re-analyze posts again and resets selection to "all selected".
    fireEvent.click(screen.getByTestId('tag-auto-classify-reanalyze'))
    await waitFor(() => {
      expect(requests.filter((r) => r.url === '/api/v1/tags:auto-classify')).toHaveLength(2)
      expect(screen.getByTestId('tag-auto-classify-selected')).toHaveTextContent('选了 4 项')
    })
  })

  it('applies exactly the selected subset, invalidates tag queries, toasts success, arms the undo banner and closes', async () => {
    const { requests, tagsFetchCount } = installTagApiMock({
      apply: () => ({
        status: 200,
        json: {
          applied: { groups: 1, group_tags: 1, merges: 1, asset_tags: 0, tagged_assets: 0 },
          groups: [{ group_id: 'grp_new', name: '视觉与设计', color: '#997bc4', created: true, tags: 1 }],
          merges: [{ target: 'design', sources: ['designs'], affected: 3, change_id: 'chg_merge_9' }],
          change_id: 'chg_merge_9',
          change_ids: ['chg_merge_9'],
          warnings: ['skipped a merge with missing sources or target'],
        },
      }),
    })
    renderTagsPage()
    await waitFor(() => expect(screen.getByTestId('tag-gallery-card-design')).toBeInTheDocument())
    const fetchesBefore = tagsFetchCount()
    fireEvent.click(screen.getByTestId('tags-auto-organize'))
    await waitFor(() => expect(screen.getByTestId('tag-auto-classify-groups-list')).toBeInTheDocument())

    // Keep only the visual group and the merge; drop the LLM group and the asset proposal.
    fireEvent.click(within(screen.getByTestId('tag-auto-classify-group-grp_llm_1')).getByRole('checkbox'))
    fireEvent.click(within(screen.getByTestId('tag-auto-classify-asset-ast_untagged_1')).getByRole('checkbox'))
    expect(screen.getByTestId('tag-auto-classify-selected')).toHaveTextContent('选了 2 项')

    fireEvent.click(screen.getByTestId('tag-auto-classify-apply'))
    // Apply is a two-step commit: an explicit confirmation summary appears first.
    await waitFor(() => {
      expect(screen.getByTestId('tag-auto-classify-confirm-summary')).toBeInTheDocument()
    })
    expect(requests.filter((r) => r.url === '/api/v1/tags:apply-classify')).toHaveLength(0)
    fireEvent.click(screen.getByTestId('tag-auto-classify-confirm'))
    await waitFor(() => {
      expect(screen.queryByTestId('tag-auto-classify-drawer')).not.toBeInTheDocument()
    })

    const applyCalls = requests.filter((r) => r.url === '/api/v1/tags:apply-classify')
    expect(applyCalls).toHaveLength(1)
    expect(applyCalls[0].body).toEqual({
      groups: [{ name: '视觉与设计', color: '#997bc4', tag_keys: ['design', 'typography'] }],
      merges: [{ sources: ['designs'], target: 'design' }],
    })
    // Tag queries were invalidated and refetched after the mutation.
    await waitFor(() => expect(tagsFetchCount()).toBeGreaterThan(fetchesBefore))
    const state = useUIStore.getState()
    expect(state.undoBanner).toEqual({ changeId: 'chg_merge_9', summary: '整理标签：1 个分组，1 组合并，0 个素材' })
    // Every applied change is registered in the global undo store for one ⌘Z revert.
    const past = useUndoStore.getState().past
    expect(past).toHaveLength(1)
    expect(past[0]).toMatchObject({
      serverChangeId: 'chg_merge_9',
      label: '整理标签：1 个分组，1 组合并，0 个素材',
    })
    const toast = state.toasts.find((x) => x.title === '标签整理好了')
    expect(toast?.tone).toBe('success')
    expect(toast?.description).toContain('1 个分组，1 组合并，0 个素材补了标签')
    expect(toast?.description).toContain('1 项没有做')
  })

  it('surfaces an analysis error with a working Retry, and an empty plan with a tidy empty state', async () => {
    let failing = true
    const EMPTY_PLAN = {
      proposed_groups: [],
      proposed_merges: [],
      proposed_asset_tags: [],
      summary: { ...MOCK_CLASSIFY_RESPONSE.summary, proposed_groups: 0, proposed_merges: 0, proposed_asset_tags: 0, mode: 'offline_fallback', provider: '' },
    }
    const { requests } = installTagApiMock({
      classify: () => (failing ? { status: 500, json: { message: 'boom' } } : { status: 200, json: EMPTY_PLAN }),
    })
    renderTagsPage()
    await waitFor(() => expect(screen.getByTestId('tag-gallery-card-design')).toBeInTheDocument())
    fireEvent.click(screen.getByTestId('tags-auto-organize'))

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('没能看完，请再试一次'))
    expect(screen.queryByTestId('tag-auto-classify-skeleton')).not.toBeInTheDocument()

    failing = false
    fireEvent.click(within(screen.getByRole('alert')).getByRole('button', { name: '再试一次' }))
    await waitFor(() => {
      expect(requests.filter((r) => r.url === '/api/v1/tags:auto-classify')).toHaveLength(2)
      expect(screen.getByTestId('tag-auto-classify-empty')).toHaveTextContent('标签已经很整齐')
    })
    expect(screen.getByTestId('tag-auto-classify-apply')).toBeDisabled()
  })

  it('hides every Auto-Organize entry point when the daemon is read-only', async () => {
    useUIStore.setState({ daemonReadonly: true })
    installTagApiMock({ readonly: true })
    renderTagsPage()
    await waitFor(() => expect(screen.getByTestId('tag-gallery-card-design')).toBeInTheDocument())
    expect(useUIStore.getState().daemonReadonly).toBe(true)
    expect(screen.queryByTestId('tags-auto-organize')).not.toBeInTheDocument()
  })

  it('closes cleanly via Cancel and Escape without touching the API', async () => {
    const { requests } = installTagApiMock()
    renderTagsPage()
    await waitFor(() => expect(screen.getByTestId('tag-gallery-card-design')).toBeInTheDocument())
    fireEvent.click(screen.getByTestId('tags-auto-organize'))
    await waitFor(() => expect(screen.getByTestId('tag-auto-classify-groups-list')).toBeInTheDocument())

    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '取消' }))
    expect(screen.queryByTestId('tag-auto-classify-drawer')).not.toBeInTheDocument()

    fireEvent.click(screen.getByTestId('tags-auto-organize'))
    await waitFor(() => expect(screen.getByTestId('tag-auto-classify-drawer')).toBeInTheDocument())
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByTestId('tag-auto-classify-drawer')).not.toBeInTheDocument()
    expect(requests.filter((r) => r.url === '/api/v1/tags:apply-classify')).toHaveLength(0)
  })
})
