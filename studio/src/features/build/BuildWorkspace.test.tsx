import { useRef, useState } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CreatorProjectDTO, PackAuditResponse, ProjectAssetLinkDTO } from '../../api/types.gen'
import { setStudioLocale } from '../../i18n'
import { MarkdownBacklinksBar } from '../../components/markdown/MarkdownBacklinksBar'
import { UndoHistoryPopover } from '../../components/ui/UndoHistoryPopover'
import { createStudioQueryClient } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { useUndoStore } from '../../state/undoStore'
import { PackAuditRing } from '../monetize/PackAuditRing'
import { AssetInspector } from '../vault/AssetInspector'
import { BuildPage } from './BuildPage'
import { BuildProjectSwitcher } from './BuildProjectSwitcher'
import { MarkdownFormatBar } from './MarkdownFormatBar'

beforeEach(() => {
  setStudioLocale('zh-CN')
  useUndoStore.getState().clear()
  useUIStore.setState({
    theme: 'light',
    daemonReadonly: false,
    authLocked: false,
    toasts: [],
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const SAMPLE_PROJECTS: CreatorProjectDTO[] = [
  {
    id: 'prj_01',
    slug: 'warm-paper-kit',
    title: '暖纸设计套件',
    summary: '面向桌面应用的排版系统',
    stage: 'building',
    markdown_doc: '# 暖纸设计套件\n\nweft://asset/ast_hero',
    cover_asset_id: 'ast_hero',
    license_tier: 'paid',
    price_cents: 2900,
    currency: 'USD',
    sales_count: 1,
    revenue_cents: 2900,
    export_count: 1,
    revision: 1,
    created_at: '2026-12-07T00:00:00Z',
    updated_at: '2026-12-07T00:00:00Z',
    assets: [
      {
        asset_id: 'ast_hero',
        role: 'deliverable',
        position: 0,
        asset: {
          id: 'ast_hero',
          blob_sha256: 'abc',
          title: '暖纸主视觉封面',
          summary: '16:9 封面大图',
          stage: 'curated',
          rating: 5,
          source_type: 'local',
          rights: 'internal',
          sensitivity: 'normal',
          qa_status: 'approved',
          blob: {
            sha256: 'abc',
            size: 1024,
            mime: 'image/png',
            media_kind: 'image',
            created_at: '2026-12-07T00:00:00Z',
          },
          revision: 1,
          created_at: '2026-12-07T00:00:00Z',
          updated_at: '2026-12-07T00:00:00Z',
        },
      },
    ],
  },
  {
    id: 'prj_02',
    slug: 'prompt-handbook',
    title: '提示词手账',
    summary: '精选双语提示词合集',
    stage: 'realized',
    markdown_doc: '# 提示词手账\n\n精选系统提示词与范例。',
    license_tier: 'free',
    price_cents: 0,
    currency: 'USD',
    sales_count: 0,
    revenue_cents: 0,
    export_count: 0,
    revision: 1,
    created_at: '2026-12-07T00:00:00Z',
    updated_at: '2026-12-07T00:00:00Z',
  },
]

function FormatBarHarness({
  initialDoc = '',
  projectAssets = [],
}: {
  initialDoc?: string
  projectAssets?: ProjectAssetLinkDTO[]
}) {
  const [doc, setDoc] = useState(initialDoc)
  const ref = useRef<HTMLTextAreaElement>(null)
  return (
    <div>
      <MarkdownFormatBar
        textareaRef={ref}
        value={doc}
        onChange={setDoc}
        projectAssets={projectAssets}
      />
      <textarea
        ref={ref}
        data-testid="harness-textarea"
        value={doc}
        onChange={(e) => setDoc(e.target.value)}
      />
    </div>
  )
}

describe('BuildProjectSwitcher, MarkdownFormatBar, PackAuditRing & BuildPage', () => {
  it('switches, filters, searches, and creates projects via BuildProjectSwitcher popover', async () => {
    const onSelect = vi.fn()
    const onCreate = vi.fn().mockResolvedValue(undefined)

    render(
      <BuildProjectSwitcher
        projects={SAMPLE_PROJECTS}
        activeId="prj_01"
        onSelectProject={onSelect}
        onCreateProject={onCreate}
      />,
    )

    const trigger = screen.getByTestId('build-project-switcher-trigger')
    expect(trigger).toHaveTextContent('暖纸设计套件')
    expect(trigger).toHaveTextContent('2')

    fireEvent.click(trigger)
    expect(screen.getByTestId('build-project-switcher-popover')).toBeInTheDocument()

    // Filter by stage SegmentedPill
    fireEvent.click(screen.getByTestId('build-stage-filter-realized'))
    expect(screen.queryByTestId('build-switcher-item-prj_01')).not.toBeInTheDocument()
    expect(screen.getByTestId('build-switcher-item-prj_02')).toBeInTheDocument()

    // Select project
    fireEvent.click(screen.getByTestId('build-switcher-item-prj_02'))
    expect(onSelect).toHaveBeenCalledWith('prj_02')

    // Reopen and create inline
    fireEvent.click(trigger)
    fireEvent.click(screen.getByTestId('build-switcher-new-btn'))
    fireEvent.change(screen.getByTestId('build-switcher-new-title'), {
      target: { value: '音频采样包' },
    })
    fireEvent.change(screen.getByTestId('build-switcher-new-summary'), {
      target: { value: '极简环境音' },
    })
    fireEvent.submit(screen.getByTestId('build-switcher-create-form'))

    await waitFor(() => {
      expect(onCreate).toHaveBeenCalledWith('音频采样包', '极简环境音')
    })
  })

  it('inserts markdown syntax and visual weft://asset/<id> references via MarkdownFormatBar', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input).startsWith('/api/v1/vault/assets')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 'ast_vault_9',
                blob_sha256: 'def',
                title: 'Vault Audio Loop',
                stage: 'curated',
                rating: 4,
                source_type: 'local',
                rights: 'internal',
                sensitivity: 'normal',
                qa_status: 'approved',
                blob: {
                  sha256: 'def',
                  size: 2048,
                  mime: 'audio/mpeg',
                  media_kind: 'audio',
                  created_at: '2026-12-07T00:00:00Z',
                },
                revision: 1,
                created_at: '',
                updated_at: '',
              },
            ],
            total: 1,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response(JSON.stringify({ items: [] }), { status: 200 })
    })

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <FormatBarHarness projectAssets={SAMPLE_PROJECTS[0].assets} />
      </QueryClientProvider>,
    )

    const textarea = screen.getByTestId('harness-textarea') as HTMLTextAreaElement

    const h1Btn = screen.getByTestId('md-btn-h1')
    expect(h1Btn).toHaveAttribute('aria-label', 'H1')
    expect(h1Btn.textContent).toBe('')
    fireEvent.click(h1Btn)
    expect(textarea.value).toContain('# 章节标题')

    fireEvent.click(screen.getByTestId('md-btn-checklist'))
    expect(textarea.value).toContain('- [ ] 待办事项')

    fireEvent.click(screen.getByTestId('md-btn-callout'))
    expect(textarea.value).toContain(':::tip')

    fireEvent.click(screen.getByTestId('md-btn-collapse'))
    expect(textarea.value).toContain('<details>')

    // Visual asset picker popover (project tab -> insert readable @[暖纸主视觉封面](weft://asset/ast_hero))
    fireEvent.click(screen.getByTestId('md-btn-insert-asset'))
    expect(screen.getByTestId('md-asset-picker-popover')).toBeInTheDocument()
    expect(screen.getByTestId('md-asset-option-ast_hero')).toHaveTextContent('暖纸主视觉封面')
    fireEvent.click(screen.getByTestId('md-asset-option-ast_hero'))
    expect(textarea.value).toContain('@[暖纸主视觉封面](weft://asset/ast_hero)')

    // Switch to vault tab and insert vault asset in readable format
    fireEvent.click(screen.getByTestId('md-btn-insert-asset'))
    fireEvent.click(screen.getByTestId('md-asset-tab-vault'))
    await waitFor(() => {
      expect(screen.getByTestId('md-asset-option-ast_vault_9')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByTestId('md-asset-option-ast_vault_9'))
    expect(textarea.value).toContain('@[Vault Audio Loop](weft://asset/ast_vault_9)')
  })

  it('renders PackAuditRing readiness score and routes 1-click Fix actions properly', () => {
    const onOpenBuild = vi.fn()
    const onFocusCheckout = vi.fn()
    const onFixLicense = vi.fn()

    const incompleteProject: CreatorProjectDTO = {
      ...SAMPLE_PROJECTS[0],
      cover_asset_id: undefined,
      summary: '完整产品说明',
      markdown_doc: '# 完整蓝图说明文档\n\n详细步骤与素材清单。',
      license_tier: 'private',
      showcase_url: '',
    }
    const audit: PackAuditResponse = {
      project_id: incompleteProject.id,
      eligible_count: 3,
      skipped_private_count: 0,
      total_bytes: 4096,
      has_cover: false,
      has_summary: true,
      has_checkout_url: false,
      ready_to_ship: false,
      warnings: [],
      items: [],
    }

    render(
      <PackAuditRing
        project={incompleteProject}
        audit={audit}
        onOpenBuild={onOpenBuild}
        onFocusCheckout={onFocusCheckout}
        onFixLicense={onFixLicense}
      />,
    )

    // Summary + Blueprint pass = 2/5 ready
    const ringBtn = screen.getByTestId('pack-audit-ring-prj_01')
    expect(ringBtn).toHaveTextContent('2/5 就绪')

    fireEvent.click(ringBtn)
    expect(screen.getByTestId('pack-audit-checklist-prj_01')).toBeInTheDocument()

    // Click Fix for Cover -> onOpenBuild
    fireEvent.click(screen.getByTestId('pack-audit-fix-cover-prj_01'))
    expect(onOpenBuild).toHaveBeenCalledTimes(1)

    // Click Fix for License -> onFixLicense
    fireEvent.click(screen.getByTestId('pack-audit-fix-license-prj_01'))
    expect(onFixLicense).toHaveBeenCalledTimes(1)

    // Click Fix for Checkout URL -> onFocusCheckout
    fireEvent.click(screen.getByTestId('pack-audit-fix-checkout-prj_01'))
    expect(onFocusCheckout).toHaveBeenCalledTimes(1)
  })

  it('renders BuildPage with a single-row header, LiveMarkdownEditor default mode, @ and / popovers, task sync & Cmd+S save', async () => {
    const patchCalls: Array<{ url: string; body: string }> = []
    const syncCalls: string[] = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      if (url === '/api/v1/projects' && (!init?.method || init.method === 'GET')) {
        return new Response(JSON.stringify({ items: SAMPLE_PROJECTS }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url === '/api/v1/projects/prj_01:sync-tasks' && init?.method === 'POST') {
        syncCalls.push(url)
        return new Response(JSON.stringify({ synced: 2, created: 2, updated: 0 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url === '/api/v1/projects/prj_01' && init?.method === 'PATCH') {
        patchCalls.push({ url, body: String(init.body ?? '') })
        return new Response(JSON.stringify({ ...SAMPLE_PROJECTS[0], revision: 2 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url === '/api/v1/projects/prj_01') {
        return new Response(JSON.stringify(SAMPLE_PROJECTS[0]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url === '/api/v1/tasks') {
        return new Response(
          JSON.stringify({ items: [{ id: 'tsk_demo_1', title: '校验双语翻译', status: 'todo' }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url === '/api/v1/topics') {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 'top_demo_1',
                name: '暖纸视觉体系',
                color: '#c27803',
                modules: [{ id: 'mod_demo_1', topic_id: 'top_demo_1', name: '网格规范模块' }],
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url === '/api/v1/tags') {
        return new Response(
          JSON.stringify({ items: [{ key: 'tag:ui', ns: 'tag', value: 'ui', count: 5 }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    const qc = createStudioQueryClient()
    const { container } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/build/prj_01']}>
          <Routes>
            <Route path="/build/:id" element={<BuildPage />} />
            <Route path="/build" element={<BuildPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('build-page')).toBeInTheDocument()
      expect(screen.getByTestId('build-header-row-1')).toBeInTheDocument()
      // #25: the second header row is intentionally retired (M18 blueprint §4.5, update 1/3).
      expect(screen.queryByTestId('build-header-row-2')).toBeNull()
      expect(screen.getByTestId('build-project-switcher-trigger')).toBeInTheDocument()
      expect(screen.getByTestId('live-markdown-editor')).toBeInTheDocument()
    })

    // Zero 2nd fixed sidebar <aside> and format bar collapsed by default for +130px height
    expect(container.querySelector('aside')).toBeNull()
    expect(screen.queryByTestId('markdown-format-bar')).toBeNull()

    // Live mode renders weft://asset/ast_hero as human-readable card immediately
    expect(screen.getByTestId('live-md-rendered-1')).toHaveTextContent('暖纸主视觉封面')

    // Linked Assets popover pill opens ProjectAssetStrip inside floating glass popover
    fireEvent.click(screen.getByTestId('build-linked-assets-trigger'))
    expect(screen.getByTestId('build-linked-assets-popover')).toBeInTheDocument()
    expect(screen.getByTestId('project-asset-insert-ast_hero')).toBeInTheDocument()

    // Click block 0 to activate Obsidian-style inline block textarea, test @ mention insertion
    fireEvent.click(screen.getByTestId('live-md-block-0'))
    const liveTextarea = screen.getByTestId('live-md-block-textarea') as HTMLTextAreaElement
    expect(liveTextarea.value).toBe('# 暖纸设计套件')

    // Trigger @ mention popover and insert a task mention
    fireEvent.change(liveTextarea, { target: { value: '# 暖纸设计套件 @校验' } })
    await waitFor(() => {
      expect(screen.getByTestId('markdown-mention-popover')).toHaveAttribute('data-mode', 'mention')
      expect(screen.getByTestId('mention-option-task-tsk_demo_1')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByTestId('mention-option-task-tsk_demo_1'))
    expect(liveTextarea.value).toContain('@[校验双语翻译](weft://task/tsk_demo_1)')

    // Finish block editing via Cmd+Enter -> returns to live rendered chips
    fireEvent.keyDown(liveTextarea, { key: 'Enter', metaKey: true })
    expect(screen.queryByTestId('live-md-block-textarea')).toBeNull()
    expect(screen.getByTestId('weft-task-chip-tsk_demo_1')).toHaveTextContent('校验双语翻译')

    // Add new block and trigger `/` slash menu -> insert checklist
    fireEvent.click(screen.getByTestId('live-md-add-block'))
    const newBlockTa = screen.getByTestId('live-md-block-textarea') as HTMLTextAreaElement
    fireEvent.change(newBlockTa, { target: { value: '/check' } })
    await waitFor(() => {
      expect(screen.getByTestId('markdown-slash-menu')).toBeInTheDocument()
      expect(screen.getByTestId('slash-option-checklist')).toBeInTheDocument()
    })
    fireEvent.keyDown(newBlockTa, { key: 'Enter' })
    expect(newBlockTa.value).toBe('- [ ] ')

    // Dirty -> Cmd+S triggers PATCH and returns to saved
    expect(screen.getByTestId('build-save-status')).toHaveAttribute('data-state', 'dirty')
    fireEvent.keyDown(window, { key: 's', metaKey: true })
    await waitFor(() => {
      expect(patchCalls.length).toBe(1)
      expect(screen.getByTestId('build-save-status')).toHaveAttribute('data-state', 'saved')
    })

    // Sync Tasks button calls :sync-tasks endpoint
    fireEvent.click(screen.getByTestId('build-sync-tasks'))
    await waitFor(() => {
      expect(syncCalls).toEqual(['/api/v1/projects/prj_01:sync-tasks'])
    })

    // Switch to Split mode and toggle Format Bar cleanly
    fireEvent.click(screen.getByTestId('build-mode-split'))
    expect(screen.getByTestId('build-blueprint-textarea')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('build-format-bar-toggle'))
    expect(screen.getByTestId('markdown-format-bar')).toBeInTheDocument()

    // 1-click Export .md button works cleanly
    const origCreateObjectURL = URL.createObjectURL
    const origRevokeObjectURL = URL.revokeObjectURL
    URL.createObjectURL = vi.fn(() => 'blob:mock-md')
    URL.revokeObjectURL = vi.fn()
    fireEvent.click(screen.getByTestId('build-export-md'))
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1)
    URL.createObjectURL = origCreateObjectURL
    URL.revokeObjectURL = origRevokeObjectURL
  })

  it('supports @ mentions inside AssetInspector note textarea without triggering slash menu', async () => {
    const heroAsset = SAMPLE_PROJECTS[0].assets![0].asset!
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.startsWith('/api/v1/vault/assets/ast_hero')) {
        return new Response(JSON.stringify(heroAsset), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url.startsWith('/api/v1/vault/assets')) {
        return new Response(JSON.stringify({ items: [heroAsset] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url === '/api/v1/topics') {
        return new Response(
          JSON.stringify({ items: [{ id: 'top_note_1', name: '创作者手册' }] }),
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
        <MemoryRouter>
          <AssetInspector assetId={heroAsset.id} initialAsset={heroAsset} />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    const noteTextarea = screen.getByTestId('asset-inspector-note-textarea') as HTMLTextAreaElement

    // Slash menu stays disabled inside note box
    fireEvent.change(noteTextarea, { target: { value: '/h1' } })
    expect(screen.queryByTestId('markdown-mention-popover')).toBeNull()

    // @ mention opens and inserts readable topic reference
    fireEvent.change(noteTextarea, { target: { value: '关联 @创作者' } })
    await waitFor(() => {
      expect(screen.getByTestId('mention-option-topic-top_note_1')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByTestId('mention-option-topic-top_note_1'))
    expect(noteTextarea.value).toContain('@[创作者手册](weft://topic/top_note_1)')
  })
})

// ---------------------------------------------------------------------------
// M17 — backlinks, project revisions, unified undo, history popover & trash
// ---------------------------------------------------------------------------

const JSON_HEADERS = { 'Content-Type': 'application/json' }
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: JSON_HEADERS })

function LocationText() {
  const loc = useLocation()
  return <div data-testid="location-text">{`${loc.pathname}${loc.search}`}</div>
}

function renderBuildPage() {
  const qc = createStudioQueryClient()
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/build/prj_01']}>
        <Routes>
          <Route path="/build/:id" element={<BuildPage />} />
          <Route path="*" element={<LocationText />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

interface RecordedCall {
  method: string
  url: string
  body: string
}

const REVISIONS = [
  {
    id: 'rev_1',
    project_id: 'prj_01',
    title: '暖纸设计套件',
    summary: '旧摘要',
    markdown_doc: '# 暖纸设计套件\n\n旧版本的段落\n- 条目',
    actor: 'user',
    reason: 'manual',
    char_count: 24,
    created_at: '2026-12-08T08:00:00Z',
  },
  {
    id: 'rev_2',
    project_id: 'prj_01',
    title: '暖纸设计套件',
    summary: '面向桌面应用的排版系统',
    markdown_doc: SAMPLE_PROJECTS[0].markdown_doc,
    actor: 'agent',
    reason: 'autosave',
    char_count: 32,
    created_at: '2026-12-09T09:30:00Z',
  },
]

function mockProjectApi(
  calls: RecordedCall[],
  extra: (url: string, method: string) => Response | undefined = () => undefined,
  detail: CreatorProjectDTO = SAMPLE_PROJECTS[0],
) {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    calls.push({ method, url, body: String(init?.body ?? '') })
    const custom = extra(url, method)
    if (custom) return custom
    if (url === '/api/v1/projects' && method === 'GET') return json({ items: SAMPLE_PROJECTS })
    if (url === '/api/v1/projects/prj_01' && method === 'PATCH') {
      return json({ ...detail, revision: detail.revision + 1 })
    }
    if (url === '/api/v1/projects/prj_01') return json(detail)
    return json({ items: [] })
  })
}

describe('MarkdownBacklinksBar & Build backlinks panel', () => {
  it('shows a collapsible backlinks panel grouped by source and navigates in-app only', async () => {
    mockProjectApi([], (url) => {
      if (url !== '/api/v1/projects/prj_01/backlinks') return undefined
      return json({
        project_id: 'prj_01',
        total: 4,
        items: [
          { source_kind: 'project', source_id: 'prj_02', title: '提示词手账', excerpt: '引用了 [[暖纸设计套件]]', route: '/build/prj_02', relation: 'wikilink' },
          { source_kind: 'task', source_id: 'tsk_9', title: '校验双语译文', excerpt: '@暖纸设计套件', route: '/tasks?task=tsk_9', relation: 'mention' },
          { source_kind: 'canvas_node', source_id: 'cn_1', title: '灵感画布 · 主视觉', excerpt: '', route: '/canvas?node=cn_1', relation: 'shared_asset' },
          { source_kind: 'topic', source_id: 'top_1', title: '外链话题', excerpt: '', route: 'https://example.com/x', relation: 'mention' },
        ],
      })
    })
    renderBuildPage()

    await waitFor(() => expect(screen.getByTestId('md-backlinks-count')).toHaveTextContent('4'))
    expect(screen.getByTestId('md-backlinks-bar')).toHaveAttribute('data-open', 'false')
    expect(screen.queryByTestId('md-backlink-task-tsk_9')).toBeNull()

    fireEvent.click(screen.getByTestId('md-backlinks-toggle'))
    expect(screen.getByTestId('md-backlinks-bar')).toHaveAttribute('data-open', 'true')
    for (const group of ['project', 'task', 'topic', 'canvas']) {
      expect(screen.getByTestId(`md-backlinks-group-${group}`)).toBeInTheDocument()
    }
    expect(screen.getByTestId('md-backlink-project-prj_02')).toHaveTextContent('提示词手账')
    expect(screen.getByTestId('md-backlink-project-prj_02')).toHaveTextContent('双链')
    expect(screen.getByTestId('md-backlink-task-tsk_9')).toHaveTextContent('提及')
    expect(screen.getByTestId('md-backlink-canvas_node-cn_1')).toHaveTextContent('共享素材')

    // an external route must never be navigable
    expect(screen.getByTestId('md-backlink-topic-top_1')).toBeDisabled()

    fireEvent.click(screen.getByTestId('md-backlink-task-tsk_9'))
    await waitFor(() => expect(screen.getByTestId('location-text')).toHaveTextContent('/tasks?task=tsk_9'))
  })

  it('renders empty and error states', async () => {
    const qc = createStudioQueryClient()
    const view = (path: string, status: number, body: unknown) => {
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) =>
        String(input) === path ? json(body, status) : json({ items: [] }),
      )
      return render(
        <QueryClientProvider client={qc}>
          <MemoryRouter>
            <MarkdownBacklinksBar projectId="prj_x" />
          </MemoryRouter>
        </QueryClientProvider>,
      )
    }

    const empty = view('/api/v1/projects/prj_x/backlinks', 200, { project_id: 'prj_x', items: [], total: 0 })
    fireEvent.click(screen.getByTestId('md-backlinks-toggle'))
    expect(await screen.findByTestId('md-backlinks-empty')).toHaveTextContent('暂无内容链接到这里')
    expect(screen.getByTestId('md-backlinks-count')).toHaveTextContent('0')
    empty.unmount()
    qc.clear()
    vi.restoreAllMocks()

    view('/api/v1/projects/prj_x/backlinks', 500, { error: 'boom' })
    fireEvent.click(screen.getByTestId('md-backlinks-toggle'))
    expect(await screen.findByText('暂时无法载入反向链接')).toBeInTheDocument()
  })
})

describe('ProjectRevisionsDrawer: history, preview and reversible restore', () => {
  it('lists revisions with line diffs and previews, then restores and undoes/redoes through the unified stack', async () => {
    const calls: RecordedCall[] = []
    mockProjectApi(calls, (url, method) => {
      if (url === '/api/v1/projects/prj_01/revisions') return json({ items: REVISIONS })
      if (url === '/api/v1/projects/prj_01/revisions/rev_1:restore' && method === 'POST') {
        return json({ restored: true, revision_id: 'rev_1' })
      }
      return undefined
    })
    renderBuildPage()
    await waitFor(() => expect(screen.getByTestId('live-markdown-editor')).toBeInTheDocument())

    // 1) browse: newest first, diff summaries, identical revision cannot be restored
    fireEvent.click(screen.getByTestId('build-history-btn'))
    const drawer = await screen.findByTestId('revisions-drawer')
    await waitFor(() => expect(within(drawer).getByTestId('revision-item-rev_1')).toBeInTheDocument())
    expect(
      within(drawer)
        .getAllByTestId(/^revision-item-/)
        .map((el) => el.getAttribute('data-testid')),
    ).toEqual(['revision-item-rev_2', 'revision-item-rev_1'])
    expect(screen.getByTestId('revision-diff-rev_1')).toHaveTextContent('+2 −1 行 · 共 3 行')
    expect(screen.getByTestId('revision-diff-rev_2')).toHaveTextContent('与当前草稿相同')
    expect(screen.getByTestId('revision-restore-rev_2')).toBeDisabled()

    fireEvent.click(screen.getByTestId('revision-preview-btn-rev_1'))
    expect(screen.getByTestId('revision-preview-rev_1')).toHaveTextContent('旧版本的段落')
    fireEvent.click(screen.getByTestId('revision-preview-btn-rev_1'))
    expect(screen.queryByTestId('revision-preview-rev_1')).toBeNull()
    fireEvent.click(screen.getByTestId('revisions-close'))
    expect(screen.queryByTestId('revisions-drawer')).toBeNull()

    // 2) make an unsaved edit so the restore has something to bring back on undo
    fireEvent.click(screen.getByTestId('live-md-block-0'))
    const textarea = screen.getByTestId('live-md-block-textarea')
    fireEvent.change(textarea, { target: { value: '# 暖纸设计套件 草稿' } })
    fireEvent.keyDown(textarea, { key: 'Escape' })
    expect(screen.getByTestId('build-save-status')).toHaveAttribute('data-state', 'dirty')

    // 3) restore rev_1 — #32 requires an explicit confirmation step before anything is sent
    fireEvent.click(screen.getByTestId('build-history-btn'))
    await screen.findByTestId('revision-item-rev_1')
    expect(screen.getByTestId('revision-diff-rev_1')).toHaveTextContent('+3 −2 行 · 共 3 行')
    expect(screen.queryByTestId('revision-restore-confirm-rev_1')).toBeNull()
    fireEvent.click(screen.getByTestId('revision-restore-rev_1'))
    const confirm = screen.getByTestId('revision-restore-confirm-rev_1')
    expect(confirm).toHaveTextContent('将新增 3 行、删除 2 行')
    expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/revisions/rev_1:restore'))).toBe(false)
    fireEvent.click(screen.getByTestId('revision-restore-accept-rev_1'))
    await waitFor(() => expect(screen.queryByTestId('revisions-drawer')).toBeNull())
    expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/revisions/rev_1:restore'))).toBe(true)
    expect(screen.getByText('旧版本的段落')).toBeInTheDocument()
    expect(screen.getByTestId('build-save-status')).toHaveAttribute('data-state', 'saved')

    const steps = useUndoStore.getState().past
    expect(steps.map((entry) => entry.scope)).toEqual(['markdown', 'markdown'])
    expect(steps[1].label).toMatch(/^还原历史版本 · /)
    expect(steps[1].coalesceKey).toMatch(/^md:prj_01:revision:rev_1:/)

    // 4) undo puts the pre-restore draft back on the server and in the editor
    await act(async () => {
      await useUndoStore.getState().undo()
    })
    const patches = calls.filter((c) => c.method === 'PATCH' && c.url === '/api/v1/projects/prj_01')
    expect(JSON.parse(patches[patches.length - 1].body)).toMatchObject({
      title: '暖纸设计套件',
      markdown_doc: '# 暖纸设计套件 草稿\n\nweft://asset/ast_hero',
    })
    expect(screen.getByTestId('live-md-rendered-0')).toHaveTextContent('暖纸设计套件 草稿')
    expect(screen.queryByText('旧版本的段落')).toBeNull()
    expect(screen.getByTestId('build-save-status')).toHaveAttribute('data-state', 'saved')

    // 5) redo restores the revision again
    await act(async () => {
      await useUndoStore.getState().redo()
    })
    expect(calls.filter((c) => c.url.endsWith('/revisions/rev_1:restore'))).toHaveLength(2)
    expect(screen.getByText('旧版本的段落')).toBeInTheDocument()
  })

  it('shows read-only guidance and disables restore while the daemon is read-only', async () => {
    useUIStore.setState({ daemonReadonly: true })
    mockProjectApi([], (url) =>
      url === '/api/v1/projects/prj_01/revisions' ? json({ items: REVISIONS }) : undefined,
    )
    renderBuildPage()
    await waitFor(() => expect(screen.getByTestId('build-history-btn')).toBeInTheDocument())
    fireEvent.click(screen.getByTestId('build-history-btn'))
    expect(await screen.findByTestId('revision-item-rev_1')).toBeInTheDocument()
    expect(screen.getByTestId('revisions-drawer')).toHaveTextContent('只读模式下无法还原')
    expect(screen.getByTestId('revision-restore-rev_1')).toBeDisabled()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByTestId('revisions-drawer')).toBeNull()
  })

  it('shows empty and error states for the revision list', async () => {
    mockProjectApi([], (url) =>
      url === '/api/v1/projects/prj_01/revisions' ? json({ items: [] }) : undefined,
    )
    const view = renderBuildPage()
    await waitFor(() => expect(screen.getByTestId('build-history-btn')).toBeInTheDocument())
    fireEvent.click(screen.getByTestId('build-history-btn'))
    expect(await screen.findByTestId('revisions-empty')).toHaveTextContent('还没有历史版本')
    view.unmount()
    vi.restoreAllMocks()

    mockProjectApi([], (url) =>
      url === '/api/v1/projects/prj_01/revisions' ? json({ error: 'nope' }, 500) : undefined,
    )
    renderBuildPage()
    await waitFor(() => expect(screen.getByTestId('build-history-btn')).toBeInTheDocument())
    fireEvent.click(screen.getByTestId('build-history-btn'))
    expect(await screen.findByText('无法载入历史版本')).toBeInTheDocument()
  })
})

describe('ProjectEditor unified undo for source edits, task toggles and unmount', () => {
  const TASK_PROJECT: CreatorProjectDTO = {
    ...SAMPLE_PROJECTS[0],
    markdown_doc: '# 暖纸设计套件\n\n- [ ] 任务甲',
  }

  it('records coalesced source edits and preview checkbox toggles, and purges them when the editor closes', async () => {
    mockProjectApi([], undefined, TASK_PROJECT)
    const view = renderBuildPage()
    await waitFor(() => expect(screen.getByTestId('live-markdown-editor')).toBeInTheDocument())

    // source mode: a burst of typing is one markdown step
    fireEvent.click(screen.getByTestId('build-mode-edit'))
    const textarea = screen.getByTestId('build-blueprint-textarea') as HTMLTextAreaElement
    fireEvent.change(textarea, { target: { value: '# 源码模式 A\n\n- [ ] 任务甲' } })
    fireEvent.change(textarea, { target: { value: '# 源码模式 AB\n\n- [ ] 任务甲' } })
    expect(useUndoStore.getState().past).toHaveLength(1)
    expect(useUndoStore.getState().past[0]).toMatchObject({
      scope: 'markdown',
      label: '编辑文档源码',
      coalesceKey: 'md:prj_01:source',
    })
    await act(async () => {
      await useUndoStore.getState().undo()
    })
    expect(textarea.value).toBe('# 暖纸设计套件\n\n- [ ] 任务甲')

    // preview mode: checkbox toggle is undoable
    fireEvent.click(screen.getByTestId('build-mode-preview'))
    fireEvent.click(screen.getByTestId('weft-task-checkbox-2'))
    expect(useUndoStore.getState().past.at(-1)?.label).toBe('切换待办状态')
    fireEvent.click(screen.getByTestId('build-mode-edit'))
    expect((screen.getByTestId('build-blueprint-textarea') as HTMLTextAreaElement).value).toContain('- [x] 任务甲')
    await act(async () => {
      await useUndoStore.getState().undo()
    })
    expect((screen.getByTestId('build-blueprint-textarea') as HTMLTextAreaElement).value).toContain('- [ ] 任务甲')

    // leaving the project drops every step it owns
    fireEvent.change(screen.getByTestId('build-blueprint-textarea'), { target: { value: '改动' } })
    expect(useUndoStore.getState().past.length).toBeGreaterThan(0)
    view.unmount()
    expect(useUndoStore.getState().past).toHaveLength(0)
    expect(useUndoStore.getState().future).toHaveLength(0)
  })
})

describe('UndoHistoryPopover: 2-tab history, server undo/redo and trash restore', () => {
  const CHANGES = [
    { id: 'chg_synced', actor: 'agent', summary: '批量打标（已同步）', affected_count: 3, undone: false, created_at: '2026-12-10T08:00:00Z' },
    { id: 'chg_1', actor: 'agent', summary: '批量打标 12 张', affected_count: 12, undone: false, created_at: '2026-12-10T07:00:00Z' },
    { id: 'chg_2', actor: 'user', summary: '批量评分', affected_count: 5, undone: true, created_at: '2026-12-10T06:00:00Z' },
  ]
  const trashItem = (id: string, title: string, kind: string, days: number) => ({
    id,
    title,
    media_kind: kind,
    stage: 'raw',
    tags: [],
    deleted_at: '2026-12-09T08:00:00Z',
    retention_days_left: days,
  })

  function renderPopover(calls: RecordedCall[], trashItems = [trashItem('ast_a', '旧封面', 'image', 12), trashItem('ast_b', '雨声', 'audio', 2)]) {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      calls.push({ method, url, body: String(init?.body ?? '') })
      if (url.startsWith('/api/v1/changes?')) return json({ items: CHANGES })
      if (url === '/api/v1/changes:undo') return json({ undone_change_id: 'chg_1', restored_count: 12 })
      if (url === '/api/v1/changes:redo') return json({ change_id: 'chg_2', restored_count: 5 })
      if (url === '/api/v1/vault/trash' && method === 'GET') return json({ items: trashItems, total: trashItems.length })
      if (url === '/api/v1/vault/trash:restore') return json({ restored_ids: ['ast_a'], restored_count: 1 })
      if (url.startsWith('/api/v1/vault/trash/') && method === 'DELETE') return json({ deleted: 'ast_b' })
      return json({ items: [] })
    })
    return render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <UndoHistoryPopover />
      </QueryClientProvider>,
    )
  }

  it('merges session steps (scope badges) with server changes and undoes/redoes them', async () => {
    const calls: RecordedCall[] = []
    const undoCanvas = vi.fn()
    useUndoStore.getState().push({ label: '调整卡片坐标', scope: 'canvas', undo: undoCanvas, redo: vi.fn() })
    useUndoStore.getState().push({ label: '编辑文本 · 第 1 块', scope: 'markdown', serverChangeId: 'chg_synced', undo: vi.fn(), redo: vi.fn() })
    renderPopover(calls)

    fireEvent.click(screen.getByTestId('undo-history-trigger'))
    const popover = screen.getByTestId('undo-history-popover')
    expect(screen.getByTestId('undo-tab-ops')).toHaveAttribute('aria-pressed', 'true')
    expect(within(popover).getByTestId('undo-scope-canvas')).toHaveTextContent('画布')
    expect(within(popover).getByTestId('undo-scope-markdown')).toHaveTextContent('文档')
    expect(popover).toHaveTextContent('已同步')

    // server section: the synced change is already a session step, so it is not listed twice
    await screen.findByTestId('undo-server-item-chg_1')
    expect(screen.queryByTestId('undo-server-item-chg_synced')).toBeNull()
    expect(screen.getByTestId('undo-server-item-chg_2')).toHaveTextContent('已撤销')

    fireEvent.click(screen.getByTestId('undo-server-undo-chg_1'))
    await waitFor(() => expect(calls.some((c) => c.url === '/api/v1/changes:undo')).toBe(true))
    expect(JSON.parse(calls.find((c) => c.url === '/api/v1/changes:undo')!.body)).toEqual({ change_id: 'chg_1' })
    await waitFor(() => expect(useUIStore.getState().toasts.some((t) => t.title.includes('已撤销服务端变更'))).toBe(true))

    fireEvent.click(screen.getByTestId('undo-server-redo-chg_2'))
    await waitFor(() => expect(calls.some((c) => c.url === '/api/v1/changes:redo')).toBe(true))
    expect(JSON.parse(calls.find((c) => c.url === '/api/v1/changes:redo')!.body)).toEqual({ change_id: 'chg_2' })

    // session rows still jump through the store
    fireEvent.click(screen.getByTestId('undo-past-item-1'))
    await waitFor(() => expect(undoCanvas).toHaveBeenCalledTimes(1))
  })

  it('shows the trash with retention, restores items and purges only after confirmation', async () => {
    const calls: RecordedCall[] = []
    renderPopover(calls)
    fireEvent.click(screen.getByTestId('undo-history-trigger'))
    await waitFor(() => expect(screen.getByTestId('undo-tab-trash')).toHaveTextContent('回收站 (2)'))

    fireEvent.click(screen.getByTestId('undo-tab-trash'))
    expect(screen.queryByTestId('undo-server-section')).toBeNull()
    expect(await screen.findByTestId('trash-item-ast_a')).toHaveTextContent('旧封面')
    expect(screen.getByTestId('trash-retention-ast_a')).toHaveTextContent('剩余 12 天')
    expect(screen.getByTestId('trash-retention-ast_b')).toHaveTextContent('剩余 2 天')
    expect(screen.getByTestId('trash-retention-ast_b').className).toContain('danger')

    fireEvent.click(screen.getByTestId('trash-restore-ast_a'))
    await waitFor(() => expect(calls.some((c) => c.url === '/api/v1/vault/trash:restore')).toBe(true))
    expect(JSON.parse(calls.find((c) => c.url === '/api/v1/vault/trash:restore')!.body)).toEqual({ asset_ids: ['ast_a'] })

    fireEvent.click(screen.getByTestId('trash-purge-ast_b'))
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false)
    expect(screen.getByTestId('trash-purge-ast_b')).toHaveTextContent('确认删除')
    fireEvent.click(screen.getByTestId('trash-purge-ast_b'))
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.url === '/api/v1/vault/trash/ast_b')).toBe(true))

    // restoring/purging refreshed the vault, audio and trash queries
    await waitFor(() => expect(calls.filter((c) => c.method === 'GET' && c.url === '/api/v1/vault/trash').length).toBeGreaterThan(1))
  })

  it('renders an empty trash and disables mutations while read-only', async () => {
    const calls: RecordedCall[] = []
    renderPopover(calls, [])
    fireEvent.click(screen.getByTestId('undo-history-trigger'))
    fireEvent.click(screen.getByTestId('undo-tab-trash'))
    expect(await screen.findByTestId('trash-empty')).toHaveTextContent('回收站是空的')
    expect(screen.getByTestId('undo-tab-trash')).toHaveTextContent('回收站 (0)')
    cleanup()
    vi.restoreAllMocks()

    useUIStore.setState({ daemonReadonly: true })
    renderPopover([])
    fireEvent.click(screen.getByTestId('undo-history-trigger'))
    fireEvent.click(screen.getByTestId('undo-tab-trash'))
    expect(await screen.findByTestId('trash-restore-ast_a')).toBeDisabled()
    expect(screen.getByTestId('trash-purge-ast_b')).toBeDisabled()
  })
})

/** Token-level Tailwind assertions: jsdom has no layout, so we pin the class contract instead. */
function classesOf(id: string): string[] {
  return screen.getByTestId(id).className.split(/\s+/)
}

describe('Build header · mobile (<768px) collision fix & responsive density', () => {
  it('composes the mode pill as `hidden md:inline-flex` with no bare `inline-flex` that would defeat `hidden` on phones', async () => {
    mockProjectApi([])
    renderBuildPage()
    await waitFor(() => expect(screen.getByTestId('build-mode-track')).toBeInTheDocument())

    const track = classesOf('build-mode-track')
    // The bug: `TRACK` carried a bare `inline-flex`, so the class list read `hidden md:inline-flex inline-flex`
    // and the pill leaked onto 390px phones, colliding with the project switcher.
    expect(track).toContain('hidden')
    expect(track).toContain('md:inline-flex')
    expect(track).not.toContain('inline-flex')

    // Track shell (height / well / radius) is still applied — only the display utility moved out.
    for (const cls of ['h-7', 'items-center', 'gap-0.5', 'bg-[var(--bg-well)]', 'shrink-0']) {
      expect(track, cls).toContain(cls)
    }

    // The four modes stay mounted (so desktop gets them) and remain individually reachable by test id.
    for (const mode of ['live', 'split', 'edit', 'preview']) {
      expect(screen.getByTestId(`build-mode-${mode}`)).toBeInTheDocument()
    }
    expect(screen.getByTestId('build-mode-live')).toHaveAttribute('aria-pressed', 'true')
  })

  it('exposes all four editor modes inside the `⋯` overflow so phones can still switch', async () => {
    mockProjectApi([])
    renderBuildPage()
    await waitFor(() => expect(screen.getByTestId('build-header-row-1')).toBeInTheDocument())
    expect(screen.queryByTestId('build-overflow-modes')).toBeNull()

    fireEvent.click(screen.getByTestId('build-more-btn'))
    const group = screen.getByTestId('build-overflow-modes')
    expect(group).toHaveAttribute('role', 'group')

    for (const mode of ['live', 'split', 'edit', 'preview']) {
      expect(screen.getByTestId(`build-overflow-mode-${mode}`)).toBeInTheDocument()
    }
    expect(screen.getByTestId('build-overflow-mode-live')).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByTestId('build-overflow-mode-split')).toHaveAttribute('aria-checked', 'false')
    // Localised labels mirror the inline pill (zh-CN fixture).
    expect(screen.getByTestId('build-overflow-mode-live')).toHaveTextContent('实时')
    expect(screen.getByTestId('build-overflow-mode-split')).toHaveTextContent('分屏')
    expect(screen.getByTestId('build-overflow-mode-edit')).toHaveTextContent('源码')
    expect(screen.getByTestId('build-overflow-mode-preview')).toHaveTextContent('预览')

    // Switch to Split via the overflow → the source textarea mounts, the inline pill follows, and the menu closes.
    fireEvent.click(screen.getByTestId('build-overflow-mode-split'))
    expect(screen.getByTestId('build-blueprint-textarea')).toBeInTheDocument()
    expect(screen.getByTestId('build-mode-split')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByTestId('build-more-popover')).toBeNull()

    // Source and Preview are likewise reachable from the menu.
    fireEvent.click(screen.getByTestId('build-more-btn'))
    fireEvent.click(screen.getByTestId('build-overflow-mode-edit'))
    expect(screen.getByTestId('build-blueprint-textarea')).toBeInTheDocument()
    expect(screen.getByTestId('build-mode-edit')).toHaveAttribute('aria-pressed', 'true')

    fireEvent.click(screen.getByTestId('build-more-btn'))
    fireEvent.click(screen.getByTestId('build-overflow-mode-preview'))
    expect(screen.queryByTestId('build-blueprint-textarea')).toBeNull()
    expect(screen.getByTestId('build-mode-preview')).toHaveAttribute('aria-pressed', 'true')
  })

  it('project switcher fills the `min-w-0 flex-1` slot on phones and caps at 300px from `md` up', async () => {
    mockProjectApi([])
    renderBuildPage()
    // Wait for the project list to resolve — the trigger shows the placeholder until then.
    await waitFor(() => {
      expect(within(screen.getByTestId('build-project-switcher-trigger')).getByText('暖纸设计套件')).toBeInTheDocument()
    })

    const trigger = classesOf('build-project-switcher-trigger')
    expect(trigger).toContain('w-full')
    expect(trigger).toContain('max-w-full')
    expect(trigger).not.toContain('max-w-[300px]')
    expect(trigger).toContain('md:w-auto')
    expect(trigger).toContain('md:max-w-[300px]')
    // Long titles truncate inside the flexible slot instead of pushing siblings off-screen.
    expect(trigger).toContain('text-left')
    const title = within(screen.getByTestId('build-project-switcher-trigger')).getByText('暖纸设计套件')
    expect(title.className.split(/\s+/)).toEqual(expect.arrayContaining(['min-w-0', 'truncate']))
  })

  it('`已保存` is pinned on one line: the badge is `whitespace-nowrap shrink-0`', async () => {
    mockProjectApi([])
    renderBuildPage()
    await waitFor(() => expect(screen.getByTestId('build-save-status')).toHaveAttribute('data-state', 'saved'))

    const badge = classesOf('build-save-status')
    expect(badge).toContain('whitespace-nowrap')
    expect(badge).toContain('shrink-0')
    expect(badge).toContain('inline-flex')
    expect(screen.getByTestId('build-save-status')).toHaveTextContent('已保存')
    // The wrapper that hides it on phones must not let it be squeezed either.
    expect(screen.getByTestId('build-save-status').parentElement!.className.split(/\s+/)).toContain('shrink-0')
  })

  it('cover banner, page icon and title block collapse to a compact density on phones', async () => {
    mockProjectApi([])
    renderBuildPage()
    await waitFor(() => expect(screen.getByTestId('build-cover-media')).toBeInTheDocument())

    const media = classesOf('build-cover-media')
    expect(media).toContain('h-28')
    expect(media).toContain('md:h-[200px]')
    expect(media).not.toContain('h-[200px]')

    const icon = classesOf('build-page-icon')
    for (const cls of ['top-[-22px]', 'h-11', 'w-11', 'text-[20px]', 'md:top-[-28px]', 'md:h-14', 'md:w-14', 'md:text-[26px]']) {
      expect(icon, cls).toContain(cls)
    }
    expect(icon).not.toContain('h-14')
    expect(icon).not.toContain('top-[-28px]')

    const titleWrap = screen.getByTestId('build-project-title-input').closest('div.flex')!.parentElement!
    const titleWrapCls = titleWrap.className.split(/\s+/)
    expect(titleWrapCls).toContain('pt-7')
    expect(titleWrapCls).toContain('pb-1.5')
    expect(titleWrapCls).toContain('md:pt-10')
    expect(titleWrapCls).toContain('md:pb-2')
    expect(titleWrapCls).not.toContain('pt-10')
    expect(titleWrapCls).not.toContain('pb-2')
  })

  it('status bar is a full-width hairline footer on phones and the floating bottom-right pill on desktop', async () => {
    mockProjectApi([])
    renderBuildPage()
    await waitFor(() => expect(screen.getByTestId('md-status-bar')).toBeInTheDocument())

    const bar = classesOf('md-status-bar')
    // Phones: in flex flow, full width, hairline top border, quiet surface, never covering the document.
    for (const cls of ['w-full', 'justify-between', 'shrink-0', 'border-t', 'border-[var(--line)]', 'bg-[var(--bg-surface)]/95', 'px-3', 'py-1.5']) {
      expect(bar, cls).toContain(cls)
    }
    expect(bar).not.toContain('border')
    expect(bar).not.toContain('rounded-full')
    expect(bar).not.toContain('self-end')
    expect(bar).not.toContain('mx-3')
    expect(bar).not.toContain('absolute')
    // Desktop: the pill returns, anchored bottom-right and lifted above the agent bar when open.
    for (const cls of ['md:w-fit', 'md:rounded-full', 'md:border', 'md:px-1.5', 'md:py-0.5', 'md:shadow-xs', 'md:backdrop-blur-sm', 'md:absolute', 'md:right-4', 'md:bottom-3']) {
      expect(bar, cls).toContain(cls)
    }

    // Live editor sits directly above the status bar in the flex column and owns scrolling.
    const pane = screen.getByTestId('build-live-pane')
    const editor = screen.getByTestId('live-markdown-editor')
    expect(pane.contains(editor)).toBe(true)
    expect(pane.contains(screen.getByTestId('md-status-bar'))).toBe(true)
    expect(editor.compareDocumentPosition(screen.getByTestId('md-status-bar')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const editorCls = editor.className.split(/\s+/)
    for (const cls of ['min-h-0', 'flex-1', 'overflow-y-auto']) expect(editorCls, cls).toContain(cls)
    expect(pane.className.split(/\s+/)).toEqual(expect.arrayContaining(['flex-col', 'md:flex-row', 'min-h-0', 'flex-1']))

    // Save label inside the bar is also pinned on one line.
    expect(classesOf('md-status-save')).toContain('whitespace-nowrap')
  })
})
