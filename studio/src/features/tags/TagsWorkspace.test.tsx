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
import { TagPreviewDrawer } from './TagPreviewDrawer'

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

    // Click tag title inside card to open TagPreviewDrawer in-place (stays on /tags).
    // The cloud also renders #design, so scope the query to the gallery card.
    fireEvent.click(within(screen.getByTestId('tag-gallery-card-design')).getByText('#design'))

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

  it('shows a retry state when the tagged asset catalog fails', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(JSON.stringify({ error: 'tagged assets unavailable' }), { status: 503 }),
    )
    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <MemoryRouter>
          <TagPreviewDrawer
            tag={MOCK_TAGS_RESPONSE.items[0] as TagWithPreviewDTO}
            readOnly
            onClose={vi.fn()}
            onOpenLibrary={vi.fn()}
            onOpenAssetLightbox={vi.fn()}
            onTogglePin={vi.fn(async () => undefined)}
            onRename={vi.fn(async () => undefined)}
            onMerge={vi.fn(async () => undefined)}
            onDelete={vi.fn(async () => undefined)}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    expect(await screen.findByTestId('tag-drawer-assets-error')).toHaveTextContent('标签关联资产暂时不可用。')
    expect(screen.getByTestId('tag-drawer-assets-retry')).toHaveTextContent('重试标签关联资产')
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

    expect(screen.getByTestId('tag-drop-overlay-design')).toHaveTextContent('松开合并至 #design')

    fireEvent.drop(targetCard, { dataTransfer })

    // Merging is destructive: the drop only opens an explicit confirmation dialog.
    await waitFor(() => {
      expect(screen.getByTestId('tag-merge-confirm')).toBeInTheDocument()
    })
    expect(mergePayloads).toEqual([])
    expect(screen.getByTestId('tag-merge-confirm')).toHaveTextContent('#draft-note')
    expect(screen.getByTestId('tag-merge-confirm')).toHaveTextContent('#design')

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

describe('Tags visual craft polish (M19 §2.3.3)', () => {
  it('renders the tag cloud with weight tiers, muted counts, pinned star indicator and no stray separator glyph', async () => {
    installTagApiMock()
    renderTagsPage()
    await waitFor(() => expect(screen.getByTestId('tag-cloud-item-design')).toBeInTheDocument())

    const design = screen.getByTestId('tag-cloud-item-design')
    const draftNote = screen.getByTestId('tag-cloud-item-draft-note')
    // Highest-usage tier is larger + semibold + tight; the long tail is visibly lighter.
    expect(design.className).toContain('font-semibold')
    expect(design.className).toContain('tracking-tight')
    expect(draftNote.className).not.toContain('font-semibold')
    expect(parseFloat((design as HTMLElement).style.fontSize)).toBeGreaterThan(
      parseFloat((draftNote as HTMLElement).style.fontSize),
    )
    // Pinned tags carry a filled star indicator, not just a colour change.
    expect(design.getAttribute('data-pinned')).toBe('true')
    expect(design.querySelector('svg.lucide-star')).toBeInTheDocument()
    expect(draftNote.getAttribute('data-pinned')).toBeNull()
    // Counts remain visible for screen readers but are aria-hidden decoration inside the pill.
    expect(design).toHaveTextContent('#design4')
    expect(design).not.toHaveTextContent('·')
    expect(screen.getByTestId('tag-cloud-item-design')).toHaveAccessibleName('#design，4 项')
    // The toggle and pills expose focus rings for keyboard users across every theme.
    expect(screen.getByTestId('tags-cloud-toggle').className).toContain('focus-visible:outline-[var(--focus-ring)]')
    expect(design.className).toContain('focus-visible:outline-[var(--focus-ring)]')
  })

  it('shows a crisp group badge with its colour dot on gallery cards and a quiet asset count when ungrouped', async () => {
    installTagApiMock()
    renderTagsPage()
    await waitFor(() => expect(screen.getByTestId('tag-gallery-card-design')).toBeInTheDocument())

    const designCard = screen.getByTestId('tag-gallery-card-design')
    expect(designCard.className).toContain('weft-card-interactive')
    expect(designCard.getAttribute('data-group')).toBe('视觉风格')
    const groupBadge = screen.getByTestId('tag-card-group-design')
    expect(groupBadge).toHaveTextContent('视觉风格')
    expect(groupBadge.className).toContain('rounded-full')
    const dot = groupBadge.querySelector('[style*="background-color"]') as HTMLElement
    expect(dot.style.backgroundColor).toBe('rgb(37, 99, 235)')
    // Tag colour indicator is a crisp ringed dot, not a flat smudge.
    expect(screen.getByTestId('tag-card-color-design').className).toContain('ring-1')
    // Title is a 13px semibold tracking-tight label with the pinned star.
    const titleButton = within(designCard).getByText('#design').closest('button') as HTMLElement
    expect(titleButton.className).toContain('tracking-tight')
    expect(titleButton.className).toContain('text-[13px]')
    expect(designCard.querySelector('svg.lucide-star')).toBeInTheDocument()

    // Ungrouped card: no badge, quiet asset count instead.
    const draftCard = screen.getByTestId('tag-gallery-card-draft-note')
    expect(screen.queryByTestId('tag-card-group-draft-note')).not.toBeInTheDocument()
    expect(draftCard).toHaveTextContent('1 项素材')
  })

  it('uses a borderless 2x2 collage with one palette strip underneath', async () => {
    installTagApiMock()
    renderTagsPage()
    await waitFor(() => expect(screen.getByTestId('tag-collage-design')).toBeInTheDocument())

    const collage = screen.getByTestId('tag-collage-design')
    expect(collage.className).toContain('grid-cols-2')
    expect(collage.className).toContain('grid-rows-2')
    // Borderless rhythm: no hairline grid gap + no divider background between tiles.
    expect(collage.className).not.toContain('gap-px')
    expect(collage.className).not.toContain('bg-[var(--line)]')
    expect(collage.children).toHaveLength(4)
    // Media badges are still localized.
    expect(screen.getByTestId('tag-preview-kind-ast_doc_1')).toHaveTextContent('文档')
    expect(screen.getByTestId('tag-preview-kind-ast_vid_4')).toHaveTextContent('视频')
    // Palette strip sits directly under the collage without a border-top hairline.
    const strip = collage.parentElement?.nextElementSibling as HTMLElement
    expect(strip.className).toContain('h-[3px]')
    expect(strip.className).not.toContain('border-t')
    expect(strip.querySelectorAll('span')).toHaveLength(2)
  })
})

describe('TagAutoClassifyDrawer (M19 §3.4)', () => {
  it('exposes the primary Auto-Organize entry point in the page header without duplicate toolbar clutter', async () => {
    installTagApiMock()
    renderTagsPage()
    await waitFor(() => expect(screen.getByTestId('tag-gallery-card-design')).toBeInTheDocument())

    const primary = screen.getByTestId('tags-auto-organize')
    expect(primary).toHaveTextContent('AI 智能整理')
    expect(primary.querySelector('svg.lucide-sparkles')).toBeInTheDocument()
    expect(screen.queryByTestId('tags-toolbar-auto-organize')).not.toBeInTheDocument()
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
    expect(within(dialog).getByText('AI 智能整理')).toBeInTheDocument()
    expect(within(dialog).getByText('Local 已参与语义聚类')).toBeInTheDocument()
    expect(screen.getByTestId('tag-auto-classify-mode')).toHaveTextContent('AI 增强')

    // Section 1: groups with swatch, member tag pills, reuse hint.
    expect(screen.getByTestId('tag-auto-classify-groups-count')).toHaveTextContent('2 个分组 · 3 个标签')
    const grp = screen.getByTestId('tag-auto-classify-group-grp_visual')
    expect(grp.getAttribute('data-checked')).toBe('true')
    expect(grp).toHaveTextContent('视觉与设计')
    expect(grp).toHaveTextContent('#design')
    expect(grp).toHaveTextContent('5 项素材')
    expect(screen.getByTestId('tag-auto-classify-group-grp_llm_1')).toHaveTextContent('归入已有分组「视觉风格」')
    const checkbox = within(grp).getByRole('checkbox')
    expect(checkbox).toBeChecked()
    expect(checkbox).toHaveAccessibleName('选择分组 视觉与设计')

    // Section 2: merges with strike-through sources, target, kind badge.
    expect(screen.getByTestId('tag-auto-classify-merges-count')).toHaveTextContent('1 组合并 · 影响 3 项素材')
    const merge = screen.getByTestId('tag-auto-classify-merge-merge:design<-designs')
    expect(merge).toHaveTextContent('#designs')
    expect(merge).toHaveTextContent('#design')
    expect(merge).toHaveTextContent('单复数')

    // Section 3: untagged assets with +tag chips and an open-in-library action.
    expect(screen.getByTestId('tag-auto-classify-assets-count')).toHaveTextContent('1 项素材 · 2 个标签')
    const asset = screen.getByTestId('tag-auto-classify-asset-ast_untagged_1')
    expect(asset).toHaveTextContent('未打标的排版笔记')
    expect(asset).toHaveTextContent('+#typography')
    expect(asset).toHaveTextContent('+#grid')
    expect(within(asset.parentElement!).getByRole('button', { name: '在素材库查看' })).toBeInTheDocument()

    // Everything is selected by default → apply enabled with a 4-item summary.
    expect(screen.getByTestId('tag-auto-classify-selected')).toHaveTextContent('已选 4 项')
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
    expect(screen.getByTestId('tag-auto-classify-selected')).toHaveTextContent('已选 3 项')
    expect(screen.getByTestId('tag-auto-classify-group-grp_visual').getAttribute('data-checked')).toBe('false')
    expect(screen.getByTestId('tag-auto-classify-groups-toggle-all')).toHaveTextContent('全选')

    // Section toggle on a fully-selected section clears it → 2.
    fireEvent.click(screen.getByTestId('tag-auto-classify-merges-toggle-all'))
    expect(screen.getByTestId('tag-auto-classify-selected')).toHaveTextContent('已选 2 项')
    expect(screen.getByTestId('tag-auto-classify-merges-toggle-all')).toHaveTextContent('全选')

    // Section toggle on a partially-selected section completes it → 3, then clears → 1.
    fireEvent.click(screen.getByTestId('tag-auto-classify-groups-toggle-all'))
    expect(screen.getByTestId('tag-auto-classify-selected')).toHaveTextContent('已选 3 项')
    expect(screen.getByTestId('tag-auto-classify-groups-toggle-all')).toHaveTextContent('清空')
    fireEvent.click(screen.getByTestId('tag-auto-classify-groups-toggle-all'))
    expect(screen.getByTestId('tag-auto-classify-selected')).toHaveTextContent('已选 1 项')

    // Clear assets → 0 → Apply disabled with a hint.
    fireEvent.click(screen.getByTestId('tag-auto-classify-assets-toggle-all'))
    expect(screen.getByTestId('tag-auto-classify-selected')).toHaveTextContent('已选 0 项')
    const apply = screen.getByTestId('tag-auto-classify-apply')
    expect(apply).toBeDisabled()
    expect(apply.getAttribute('title')).toBe('请先勾选至少一项')

    // Re-select the merge via its section toggle → enabled again; undo hint shown.
    fireEvent.click(screen.getByTestId('tag-auto-classify-merges-toggle-all'))
    expect(apply).toBeEnabled()
    expect(apply.getAttribute('title')).toBe('已写入撤销记录，可按 ⌘Z 撤销')

    // Re-analyze posts again and resets selection to "all selected".
    fireEvent.click(screen.getByTestId('tag-auto-classify-reanalyze'))
    await waitFor(() => {
      expect(requests.filter((r) => r.url === '/api/v1/tags:auto-classify')).toHaveLength(2)
      expect(screen.getByTestId('tag-auto-classify-selected')).toHaveTextContent('已选 4 项')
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
    expect(screen.getByTestId('tag-auto-classify-selected')).toHaveTextContent('已选 2 项')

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
    expect(state.undoBanner).toEqual({ changeId: 'chg_merge_9', summary: 'AI 整理：1 组 · 1 合并 · 0 补标' })
    // Every applied change is registered in the global undo store for one ⌘Z revert.
    const past = useUndoStore.getState().past
    expect(past).toHaveLength(1)
    expect(past[0]).toMatchObject({
      serverChangeId: 'chg_merge_9',
      label: 'AI 整理：1 组 · 1 合并 · 0 补标',
    })
    const toast = state.toasts.find((x) => x.title === '智能整理已应用')
    expect(toast?.tone).toBe('success')
    expect(toast?.description).toContain('1 个分组 · 1 组合并 · 0 项素材补标')
    expect(toast?.description).toContain('1 项被跳过')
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

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('分析失败，请重试'))
    expect(screen.queryByTestId('tag-auto-classify-skeleton')).not.toBeInTheDocument()

    failing = false
    fireEvent.click(within(screen.getByRole('alert')).getByRole('button', { name: '重试' }))
    await waitFor(() => {
      expect(requests.filter((r) => r.url === '/api/v1/tags:auto-classify')).toHaveLength(2)
      expect(screen.getByTestId('tag-auto-classify-empty')).toHaveTextContent('当前标签结构已经很整洁')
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

describe('Tags shared palette, governance parity & merge confirmation (M21 §3B)', () => {
  it('offers exactly the 12 PAPER_SWATCHES with bilingual labels in both group and tag colour pickers', async () => {
    installTagApiMock()
    renderTagsPage()
    await waitFor(() => expect(screen.getByTestId('tag-gallery-card-design')).toBeInTheDocument())

    // Group colour picker (toolbar "New Group") exposes exactly the shared paper swatches.
    fireEvent.click(screen.getByRole('button', { name: '新建分组' }))
    const groupPalette = screen.getByRole('radiogroup', { name: '纸感色板' })
    const groupSwatches = within(groupPalette).getAllByRole('radio')
    expect(groupSwatches).toHaveLength(PAPER_SWATCHES.length)
    expect(
      groupSwatches.some((btn) => btn.getAttribute('aria-label') === '颜色：陶土'),
    ).toBe(true)
  })

  it('renders stored legacy tag colours as-is alongside the shared swatches', async () => {
    installTagApiMock()
    renderTagsPage()
    await waitFor(() => expect(screen.getByTestId('tag-gallery-card-design')).toBeInTheDocument())

    fireEvent.click(screen.getByTestId('tag-card-palette-trigger-design'))
    const palette = screen.getByRole('radiogroup', { name: '纸感色板' })

    // Twelve shared swatches, each with a bilingual swatch label.
    for (const swatch of PAPER_SWATCHES) {
      expect(screen.getByTestId(`tag-palette-card-design-${swatch.id}`)).toBeInTheDocument()
    }
    expect(
      within(palette).getAllByRole('radio').some((b) => b.getAttribute('aria-label') === '颜色：陶土'),
    ).toBe(true)
    // The legacy #2563eb is not in PAPER_SWATCHES, so it is surfaced verbatim as "as-is".
    expect(screen.getByTestId('tag-palette-card-design-custom')).toHaveAttribute(
      'aria-label',
      '颜色：#2563eb',
    )
  })

  it('shows the same tags and counts in the gallery and the governance table', async () => {
    installTagApiMock()
    renderTagsPage()
    await waitFor(() => expect(screen.getByTestId('tags-gallery-grid')).toBeInTheDocument())

    const readCounts = (selector: string) => {
      const map = new Map<string, string | null>()
      document.querySelectorAll(selector).forEach((el) => {
        // Only the card/row containers carry data-count; inner controls share the prefix.
        if (!el.hasAttribute('data-count')) return
        const key = (el.getAttribute('data-testid') ?? '').replace(/^tag-(gallery-card|row)-/, '')
        map.set(key, el.getAttribute('data-count'))
      })
      return map
    }

    const gallery = readCounts('[data-testid^="tag-gallery-card-"]')
    expect([...gallery.keys()].sort()).toEqual(['design', 'draft-note'])
    expect(gallery.get('design')).toBe('4')
    expect(gallery.get('draft-note')).toBe('1')

    fireEvent.click(screen.getByTestId('tags-view-table'))
    const table = readCounts('[data-testid^="tag-row-"]')
    expect([...table.keys()].sort()).toEqual([...gallery.keys()].sort())
    for (const [key, count] of gallery) expect(table.get(key)).toBe(count)
  })

  it('cancels a merge from the governance row without calling /tags:merge', async () => {
    const mergePayloads: unknown[] = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      if (url === '/api/v1/tags:merge' && init?.method === 'POST') {
        mergePayloads.push(JSON.parse(String(init.body ?? '{}')))
        return new Response(JSON.stringify({ affected: 1, change_id: 'chg_merge_x' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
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
      return new Response(JSON.stringify(usual(url)), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    renderTagsPage()
    await waitFor(() => expect(screen.getByTestId('tag-gallery-card-design')).toBeInTheDocument())
    fireEvent.click(screen.getByTestId('tags-view-table'))
    await waitFor(() => expect(screen.getByTestId('tag-row-draft-note')).toBeInTheDocument())

    // Open the inline merge editor on the draft-note row.
    fireEvent.click(screen.getByTestId('tag-row-merge-draft-note'))
    fireEvent.change(screen.getByTestId('tag-row-merge-input-draft-note'), {
      target: { value: 'design' },
    })
    fireEvent.click(screen.getByTestId('tag-row-merge-submit-draft-note'))

    await waitFor(() => expect(screen.getByTestId('tag-merge-confirm')).toBeInTheDocument())
    expect(mergePayloads).toEqual([])
    fireEvent.click(screen.getByTestId('tag-merge-cancel'))
    expect(screen.queryByTestId('tag-merge-confirm')).not.toBeInTheDocument()
    expect(mergePayloads).toEqual([])
  })
})
