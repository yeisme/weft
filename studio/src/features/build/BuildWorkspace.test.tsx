import { readFileSync } from 'node:fs'
import { useRef, useState } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CreatorProjectDTO, PackAuditResponse, ProjectAssetLinkDTO } from '../../api/types.gen'
import { RightDrawerHost } from '../../app/RightDrawerHost'
import { setStudioLocale } from '../../i18n'
import { MarkdownBacklinksBar } from '../../components/markdown/MarkdownBacklinksBar'
import { headingLink, MarkdownOutlineRail } from '../../components/markdown/MarkdownOutlineRail'
import { WeftMarkdown } from '../../components/markdown/WeftMarkdown'
import { UndoHistoryPopover } from '../../components/ui/UndoHistoryPopover'
import { host } from '../../host'
import { getStageColor } from '../../design/stageColors'
import { createStudioQueryClient } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { useUndoStore } from '../../state/undoStore'
import { PackAuditRing } from '../monetize/PackAuditRing'
import { AssetInspector } from '../vault/AssetInspector'
import { BookmarkCard } from '../vault/BookmarkCard'
import { CodeStageCard } from '../vault/CodeStageCard'
import { PaperNoteCard } from '../vault/PaperNoteCard'
import { insertIntoBuildDocument } from './buildDocInsert'
import { BuildDocumentInspector } from './BuildDocumentInspector'
import { BuildPage } from './BuildPage'
import { BuildProjectSwitcher } from './BuildProjectSwitcher'
import { MarkdownFormatBar } from './MarkdownFormatBar'
import { ProjectCoverBanner } from './ProjectCoverBanner'

beforeEach(() => {
  setStudioLocale('zh-CN')
  useUndoStore.getState().clear()
  useUIStore.setState({
    theme: 'light',
    daemonReadonly: false,
    authLocked: false,
    toasts: [],
    inspectorOpen: false,
    inspectorTab: 'details',
    rightDrawerMode: 'collapsed',
    rightDrawerPeeking: false,
    activeBuildDocument: null,
    buildScrolledPastTitle: false,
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
  it('distinguishes an unavailable project list from an empty Build workspace and retries it', async () => {
    let listAttempts = 0
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url === '/api/v1/projects' && listAttempts++ === 0) {
        return json({ error: 'temporary failure' }, 400)
      }
      if (url === '/api/v1/projects') return json({ items: SAMPLE_PROJECTS })
      if (url === '/api/v1/projects/prj_01') return json(SAMPLE_PROJECTS[0])
      return json({ items: [] })
    })

    renderBuildPage('/build')
    expect(await screen.findByTestId('build-query-error')).toHaveTextContent('项目数据暂时不可用')
    fireEvent.click(screen.getByRole('button', { name: '重试加载' }))
    await waitFor(() => expect(screen.queryByTestId('build-query-error')).not.toBeInTheDocument())
    expect(listAttempts).toBeGreaterThanOrEqual(2)
  })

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

  it('shows a retry state when the vault asset picker fails', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(JSON.stringify({ error: 'vault unavailable' }), { status: 503 }),
    )
    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <FormatBarHarness projectAssets={[]} />
      </QueryClientProvider>,
    )

    fireEvent.click(screen.getByTestId('md-btn-insert-asset'))
    fireEvent.click(screen.getByTestId('md-asset-tab-vault'))
    expect(await screen.findByTestId('md-asset-picker-error')).toHaveTextContent('素材库资产暂时不可用。')
    expect(screen.getByTestId('md-asset-picker-retry')).toHaveTextContent('重试素材库资产')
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

    // Summary + Blueprint + Non-private assets pass = 3/4 ready (Cover missing)
    const ringBtn = screen.getByTestId('pack-audit-ring-prj_01')
    expect(ringBtn).toHaveTextContent('3/4 就绪')

    fireEvent.click(ringBtn)
    expect(screen.getByTestId('pack-audit-checklist-prj_01')).toBeInTheDocument()

    // Click Fix for Cover -> onOpenBuild
    fireEvent.click(screen.getByTestId('pack-audit-fix-cover-prj_01'))
    expect(onOpenBuild).toHaveBeenCalledTimes(1)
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

    // Click block 0 → the rich WYSIWYG surface; ⌘E drops to the Markdown source, where we test @ mention insertion
    fireEvent.click(screen.getByTestId('live-md-block-0'))
    expect(screen.getByTestId('live-md-active-0')).toHaveAttribute('data-surface', 'rich')
    fireEvent.keyDown(screen.getByTestId('live-md-rich-editor'), { key: 'e', metaKey: true })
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
    fireEvent.keyDown(screen.getByTestId('live-md-rich-editor'), { key: 'e', metaKey: true })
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
        return new Response(JSON.stringify({ items: [{ id: 'top_note_1', name: '创作者手册' }] }), {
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

function renderBuildPage(initialPath = '/build/prj_01') {
  const qc = createStudioQueryClient()
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[initialPath]}>
        <Routes>
          <Route path="/build/:id" element={<BuildPage />} />
          <Route path="/build" element={<BuildPage />} />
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

const BACKLINKS_FIXTURE = {
  project_id: 'prj_01',
  total: 4,
  items: [
    {
      source_kind: 'project',
      source_id: 'prj_02',
      title: '提示词手账',
      excerpt: '引用了 [[暖纸设计套件]]',
      route: '/build/prj_02',
      relation: 'wikilink',
    },
    {
      source_kind: 'task',
      source_id: 'tsk_9',
      title: '校验双语译文',
      excerpt: '@暖纸设计套件',
      route: '/tasks?task=tsk_9',
      relation: 'mention',
    },
    {
      source_kind: 'canvas_node',
      source_id: 'cn_1',
      title: '灵感画布 · 主视觉',
      excerpt: '',
      route: '/canvas?node=cn_1',
      relation: 'shared_asset',
    },
    {
      source_kind: 'topic',
      source_id: 'top_1',
      title: '外链话题',
      excerpt: '',
      route: 'https://example.com/x',
      relation: 'mention',
    },
  ],
}

/** `/build/prj_01` with the real shell drawer mounted beside it (the editor publishes, the drawer reads). */
function renderBuildWithDrawer(initialPath = '/build/prj_01') {
  const qc = createStudioQueryClient()
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[initialPath]}>
        <Routes>
          <Route
            path="/build/:id"
            element={
              <>
                <BuildPage />
                <RightDrawerHost isLibraryRoute={false} urlParams={{}} />
              </>
            }
          />
          <Route path="*" element={<LocationText />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('Build document inspector · backlinks live in the right drawer, not under the editor', () => {
  it('lists backlinks grouped by source in the Document tab and navigates in-app only', async () => {
    mockProjectApi([], (url) =>
      url === '/api/v1/projects/prj_01/backlinks' ? json(BACKLINKS_FIXTURE) : undefined,
    )
    useUIStore.setState({ rightDrawerMode: 'pinned', inspectorOpen: true, inspectorTab: 'details' })
    renderBuildWithDrawer()

    await waitFor(() =>
      expect(screen.getByTestId('build-doc-backlinks-count')).toHaveTextContent('4'),
    )
    // The old bottom strip is gone: the editor no longer spends reading height on backlinks.
    expect(screen.queryByTestId('md-backlinks-bar')).toBeNull()
    expect(screen.queryByTestId('md-backlinks-toggle')).toBeNull()

    // On /build the `details` tab is labelled 文档 and hosts the document panel.
    expect(screen.getByTestId('inspector-tab-details')).toHaveTextContent('文档')
    expect(
      within(screen.getByTestId('right-inspector')).getByTestId('build-doc-inspector'),
    ).toHaveAttribute('data-project-id', 'prj_01')
    expect(screen.getByTestId('build-doc-inspector-title')).toHaveTextContent('暖纸设计套件')

    for (const group of ['project', 'task', 'topic', 'canvas']) {
      expect(screen.getByTestId(`build-doc-backlinks-group-${group}`)).toBeInTheDocument()
    }
    expect(screen.getByTestId('build-doc-backlink-project-prj_02')).toHaveTextContent('提示词手账')
    expect(screen.getByTestId('build-doc-backlink-project-prj_02')).toHaveTextContent('双链')
    expect(screen.getByTestId('build-doc-backlink-task-tsk_9')).toHaveTextContent('提及')
    expect(screen.getByTestId('build-doc-backlink-canvas_node-cn_1')).toHaveTextContent('共享素材')

    // an external route must never be navigable
    expect(screen.getByTestId('build-doc-backlink-topic-top_1')).toBeDisabled()

    fireEvent.click(screen.getByTestId('build-doc-backlink-task-tsk_9'))
    await waitFor(() =>
      expect(screen.getByTestId('location-text')).toHaveTextContent('/tasks?task=tsk_9'),
    )
  })

  it('shows empty and error states for the drawer backlinks, and an empty panel before any document opens', async () => {
    useUIStore.setState({ activeBuildDocument: null })
    const idle = render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <MemoryRouter>
          <BuildDocumentInspector />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    expect(screen.getByTestId('build-doc-inspector-empty')).toHaveTextContent('打开一篇文档')
    idle.unmount()

    const publish = (projectId: string) =>
      act(() => {
        useUIStore
          .getState()
          .setActiveBuildDocument({
            projectId,
            title: '空文档',
            frontmatterEntries: [],
            linkedAssetsCount: 0,
          })
      })
    const view = (path: string, status: number, body: unknown) => {
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) =>
        String(input) === path ? json(body, status) : json({ items: [] }),
      )
      return render(
        <QueryClientProvider client={createStudioQueryClient()}>
          <MemoryRouter>
            <BuildDocumentInspector />
          </MemoryRouter>
        </QueryClientProvider>,
      )
    }

    publish('prj_x')
    const empty = view('/api/v1/projects/prj_x/backlinks', 200, {
      project_id: 'prj_x',
      items: [],
      total: 0,
    })
    expect(await screen.findByTestId('build-doc-backlinks-empty')).toHaveTextContent(
      '暂无内容链接到这里',
    )
    expect(screen.getByTestId('build-doc-backlinks-count')).toHaveTextContent('0')
    expect(screen.getByTestId('build-doc-properties-empty')).toHaveTextContent('YAML')
    empty.unmount()
    vi.restoreAllMocks()

    publish('prj_y')
    view('/api/v1/projects/prj_y/backlinks', 500, { error: 'boom' })
    expect(await screen.findByText('暂时无法载入反向链接')).toBeInTheDocument()
    expect(screen.getByTestId('build-doc-backlinks-retry')).toBeInTheDocument()
  })
})

describe('MarkdownBacklinksBar (standalone component)', () => {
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

    const empty = view('/api/v1/projects/prj_x/backlinks', 200, {
      project_id: 'prj_x',
      items: [],
      total: 0,
    })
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
    renderBuildPage('/build/prj_01')
    await waitFor(() => expect(screen.getByTestId('live-markdown-editor')).toBeInTheDocument())

    // 1) browse: newest first, diff summaries, identical revision cannot be restored
    fireEvent.click(screen.getByTestId('build-history-btn'))
    const drawer = await screen.findByTestId('revisions-drawer')
    await waitFor(() =>
      expect(within(drawer).getByTestId('revision-item-rev_1')).toBeInTheDocument(),
    )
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

    // 2) make an unsaved WYSIWYG edit (the heading keeps its typography; it serialises back to `# …`)
    //    so the restore has something to bring back on undo
    fireEvent.click(screen.getByTestId('live-md-block-0'))
    const rich = screen.getByTestId('live-md-rich-editor')
    rich.querySelector('h1')!.textContent = '暖纸设计套件 草稿'
    fireEvent.input(rich)
    fireEvent.keyDown(rich, { key: 'Escape' })
    expect(screen.getByTestId('build-save-status')).toHaveAttribute('data-state', 'dirty')

    // 3) restore rev_1 — #32 requires an explicit confirmation step before anything is sent
    fireEvent.click(screen.getByTestId('build-history-btn'))
    await screen.findByTestId('revision-item-rev_1')
    expect(screen.getByTestId('revision-diff-rev_1')).toHaveTextContent('+3 −2 行 · 共 3 行')
    expect(screen.queryByTestId('revision-restore-confirm-rev_1')).toBeNull()
    fireEvent.click(screen.getByTestId('revision-restore-rev_1'))
    const confirm = screen.getByTestId('revision-restore-confirm-rev_1')
    expect(confirm).toHaveTextContent('将新增 3 行、删除 2 行')
    expect(
      calls.some((c) => c.method === 'POST' && c.url.endsWith('/revisions/rev_1:restore')),
    ).toBe(false)
    fireEvent.click(screen.getByTestId('revision-restore-accept-rev_1'))
    await waitFor(() => expect(screen.queryByTestId('revisions-drawer')).toBeNull())
    expect(
      calls.some((c) => c.method === 'POST' && c.url.endsWith('/revisions/rev_1:restore')),
    ).toBe(true)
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

    const calls: RecordedCall[] = []
    mockProjectApi(calls, (url) =>
      url === '/api/v1/projects/prj_01/revisions' ? json({ error: 'nope' }, 500) : undefined,
    )
    renderBuildPage()
    await waitFor(() => expect(screen.getByTestId('build-history-btn')).toBeInTheDocument())
    fireEvent.click(screen.getByTestId('build-history-btn'))
    expect(await screen.findByText('无法载入历史版本')).toBeInTheDocument()
    expect(screen.getByTestId('revisions-retry')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('revisions-retry'))
    await waitFor(() => {
      expect(calls.filter((call) => call.url === '/api/v1/projects/prj_01/revisions')).toHaveLength(
        2,
      )
    })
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
    expect((screen.getByTestId('build-blueprint-textarea') as HTMLTextAreaElement).value).toContain(
      '- [x] 任务甲',
    )
    await act(async () => {
      await useUndoStore.getState().undo()
    })
    expect((screen.getByTestId('build-blueprint-textarea') as HTMLTextAreaElement).value).toContain(
      '- [ ] 任务甲',
    )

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
    {
      id: 'chg_synced',
      actor: 'agent',
      summary: '批量打标（已同步）',
      affected_count: 3,
      undone: false,
      created_at: '2026-12-10T08:00:00Z',
    },
    {
      id: 'chg_1',
      actor: 'agent',
      summary: '批量打标 12 张',
      affected_count: 12,
      undone: false,
      created_at: '2026-12-10T07:00:00Z',
    },
    {
      id: 'chg_2',
      actor: 'user',
      summary: '批量评分',
      affected_count: 5,
      undone: true,
      created_at: '2026-12-10T06:00:00Z',
    },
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

  function renderPopover(
    calls: RecordedCall[],
    trashItems = [
      trashItem('ast_a', '旧封面', 'image', 12),
      trashItem('ast_b', '雨声', 'audio', 2),
    ],
  ) {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      calls.push({ method, url, body: String(init?.body ?? '') })
      if (url.startsWith('/api/v1/changes?')) return json({ items: CHANGES })
      if (url === '/api/v1/changes:undo')
        return json({ undone_change_id: 'chg_1', restored_count: 12 })
      if (url === '/api/v1/changes:redo') return json({ change_id: 'chg_2', restored_count: 5 })
      if (url === '/api/v1/vault/trash' && method === 'GET')
        return json({ items: trashItems, total: trashItems.length })
      if (url === '/api/v1/vault/trash:restore')
        return json({ restored_ids: ['ast_a'], restored_count: 1 })
      if (url.startsWith('/api/v1/vault/trash/') && method === 'DELETE')
        return json({ deleted: 'ast_b' })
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
    useUndoStore
      .getState()
      .push({ label: '调整卡片坐标', scope: 'canvas', undo: undoCanvas, redo: vi.fn() })
    useUndoStore
      .getState()
      .push({
        label: '编辑文本 · 第 1 块',
        scope: 'markdown',
        serverChangeId: 'chg_synced',
        undo: vi.fn(),
        redo: vi.fn(),
      })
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
    expect(JSON.parse(calls.find((c) => c.url === '/api/v1/changes:undo')!.body)).toEqual({
      change_id: 'chg_1',
    })
    await waitFor(() =>
      expect(useUIStore.getState().toasts.some((t) => t.title.includes('已撤销服务端变更'))).toBe(
        true,
      ),
    )

    fireEvent.click(screen.getByTestId('undo-server-redo-chg_2'))
    await waitFor(() => expect(calls.some((c) => c.url === '/api/v1/changes:redo')).toBe(true))
    expect(JSON.parse(calls.find((c) => c.url === '/api/v1/changes:redo')!.body)).toEqual({
      change_id: 'chg_2',
    })

    // session rows still jump through the store
    fireEvent.click(screen.getByTestId('undo-past-item-1'))
    await waitFor(() => expect(undoCanvas).toHaveBeenCalledTimes(1))
  })

  it('shows the trash with retention, restores items and purges only after confirmation', async () => {
    const calls: RecordedCall[] = []
    renderPopover(calls)
    fireEvent.click(screen.getByTestId('undo-history-trigger'))
    await waitFor(() =>
      expect(screen.getByTestId('undo-tab-trash')).toHaveTextContent('回收站 (2)'),
    )

    fireEvent.click(screen.getByTestId('undo-tab-trash'))
    expect(screen.queryByTestId('undo-server-section')).toBeNull()
    expect(await screen.findByTestId('trash-item-ast_a')).toHaveTextContent('旧封面')
    expect(screen.getByTestId('trash-retention-ast_a')).toHaveTextContent('剩余 12 天')
    expect(screen.getByTestId('trash-retention-ast_b')).toHaveTextContent('剩余 2 天')
    expect(screen.getByTestId('trash-retention-ast_b').className).toContain('danger')

    fireEvent.click(screen.getByTestId('trash-restore-ast_a'))
    await waitFor(() =>
      expect(calls.some((c) => c.url === '/api/v1/vault/trash:restore')).toBe(true),
    )
    expect(JSON.parse(calls.find((c) => c.url === '/api/v1/vault/trash:restore')!.body)).toEqual({
      asset_ids: ['ast_a'],
    })

    fireEvent.click(screen.getByTestId('trash-purge-ast_b'))
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false)
    expect(screen.getByTestId('trash-purge-ast_b')).toHaveTextContent('确认删除')
    fireEvent.click(screen.getByTestId('trash-purge-ast_b'))
    await waitFor(() =>
      expect(
        calls.some((c) => c.method === 'DELETE' && c.url === '/api/v1/vault/trash/ast_b'),
      ).toBe(true),
    )

    // restoring/purging refreshed the vault, audio and trash queries
    await waitFor(() =>
      expect(
        calls.filter((c) => c.method === 'GET' && c.url === '/api/v1/vault/trash').length,
      ).toBeGreaterThan(1),
    )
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
  it('composes the mode pill as `hidden md:@min-[560px]:inline-flex` with no bare `inline-flex` that would defeat `hidden` on phones', async () => {
    mockProjectApi([])
    renderBuildPage()
    await waitFor(() => expect(screen.getByTestId('build-mode-track')).toBeInTheDocument())

    const track = classesOf('build-mode-track')
    // The bug: `TRACK` carried a bare `inline-flex`, so the class list read `hidden md:inline-flex inline-flex`
    // and the pill leaked onto 390px phones, colliding with the project switcher.
    expect(track).toContain('hidden')
    // `md:` keeps phones on the `⋯` menu; the container variant drops the pill into `⋯` when the header is narrow.
    expect(track).toContain('md:@min-[560px]:inline-flex')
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

  it('project switcher always fills — never outgrows — its slot: the phone flex cell and the `md:max-w-[168px]` header lead', async () => {
    mockProjectApi([])
    renderBuildPage()
    // Wait for the project list to resolve — the trigger shows the placeholder until then.
    await waitFor(() => {
      expect(
        within(screen.getByTestId('build-project-switcher-trigger')).getByText('暖纸设计套件'),
      ).toBeInTheDocument()
    })

    // The 1440px bug: the trigger was `md:w-auto md:max-w-[300px]`, so it grew to its content (~205px)
    // inside the 168px lead and slid under the stage pill.
    const trigger = classesOf('build-project-switcher-trigger')
    expect(trigger).toEqual(
      expect.arrayContaining(['w-full', 'min-w-0', 'max-w-full', 'overflow-hidden', 'text-left']),
    )
    expect(trigger.filter((c) => c.startsWith('md:w-') || c.startsWith('md:max-w-'))).toEqual([])
    expect(trigger).not.toContain('md:w-auto')
    expect(trigger).not.toContain('md:max-w-[300px]')

    // The lead slot keeps the 168px cap (it stops flexing once the header is >= 560px wide, so a narrow
    // header lets it shrink instead of pushing `⋯` out), and every wrapper between it and the trigger may shrink.
    const lead = classesOf('build-header-lead')
    expect(lead).toEqual(expect.arrayContaining(['min-w-0', '@min-[560px]:flex-none', 'md:max-w-[168px]']))
    const root = screen.getByTestId('build-project-switcher-trigger').parentElement!
    expect(root.className.split(/\s+/)).toEqual(
      expect.arrayContaining(['relative', 'w-full', 'min-w-0']),
    )
    expect(
      screen.getByTestId('build-project-switcher-trigger').closest('.weft-header-swap')?.className,
    ).toContain('min-w-0')

    // Long titles truncate inside the slot; the stage badge + count only exist where the slot is the full row.
    const triggerEl = screen.getByTestId('build-project-switcher-trigger')
    const title = within(triggerEl).getByText('暖纸设计套件')
    expect(title.className.split(/\s+/)).toEqual(
      expect.arrayContaining(['min-w-0', 'flex-1', 'truncate']),
    )
    const stageBadge = within(triggerEl).getByText('实现中')
    expect(stageBadge.className.split(/\s+/)).toEqual(
      expect.arrayContaining(['shrink-0', 'md:hidden']),
    )
    expect(within(triggerEl).getByText('2').className.split(/\s+/)).toEqual(
      expect.arrayContaining(['shrink-0', 'md:hidden']),
    )
  })

  it('`已保存` is pinned on one line: the badge is `whitespace-nowrap shrink-0`', async () => {
    mockProjectApi([])
    renderBuildPage()
    await waitFor(() =>
      expect(screen.getByTestId('build-save-status')).toHaveAttribute('data-state', 'saved'),
    )

    const badge = classesOf('build-save-status')
    expect(badge).toContain('whitespace-nowrap')
    expect(badge).toContain('shrink-0')
    expect(badge).toContain('inline-flex')
    expect(screen.getByTestId('build-save-status')).toHaveTextContent('已保存')
    // The wrapper that hides it on phones must not let it be squeezed either.
    expect(screen.getByTestId('build-save-status').parentElement!.className.split(/\s+/)).toContain(
      'shrink-0',
    )
  })

  it('cover banner, page icon and title block collapse to a compact density on phones', async () => {
    mockProjectApi([])
    renderBuildPage()
    await waitFor(() => expect(screen.getByTestId('build-cover-media')).toBeInTheDocument())

    const media = classesOf('build-cover-media')
    expect(media).toContain('weft-cover-frame')
    expect(media).toContain('h-28')
    expect(media).toContain('md:h-[200px]')
    expect(media).not.toContain('h-[200px]')

    const icon = classesOf('build-page-icon')
    for (const cls of [
      'top-[-22px]',
      'h-11',
      'w-11',
      'text-[20px]',
      'md:top-[-28px]',
      'md:h-14',
      'md:w-14',
      'md:text-[26px]',
    ]) {
      expect(icon, cls).toContain(cls)
    }
    expect(icon).not.toContain('h-14')
    expect(icon).not.toContain('top-[-28px]')

    const titleWrap = screen
      .getByTestId('build-project-title-input')
      .closest('div.flex')!.parentElement!
    const titleWrapCls = titleWrap.className.split(/\s+/)
    expect(titleWrapCls).toContain('pt-7')
    expect(titleWrapCls).toContain('pb-1.5')
    expect(titleWrapCls).toContain('md:pt-10')
    expect(titleWrapCls).toContain('md:pb-2')
    expect(titleWrapCls).not.toContain('pt-10')
    expect(titleWrapCls).not.toContain('pb-2')
  })

  it('does not render a broken image for a non-image cover asset', async () => {
    const project = {
      ...SAMPLE_PROJECTS[0],
      cover_asset_id: 'ast_doc',
      assets: [{ ...SAMPLE_PROJECTS[0].assets![0], asset_id: 'ast_doc', asset: { ...SAMPLE_PROJECTS[0].assets![0].asset!, id: 'ast_doc', preview_url: '/api/v1/vault/assets/ast_doc/preview', blob: { ...SAMPLE_PROJECTS[0].assets![0].asset!.blob!, media_kind: 'document' as const } } }],
    }
    const { container } = render(
      <ProjectCoverBanner
        project={project}
        title={project.title}
        summary={project.summary}
        readOnly
        summaryOpen={false}
        onSummaryOpenChange={() => {}}
        onTitleChange={() => {}}
        onSummaryChange={() => {}}
        onDocFrontmatter={() => {}}
        onCoverAssetChange={() => {}}
      />,
    )
    expect(screen.getByTestId('build-cover-media')).not.toHaveAttribute('data-has-cover')
    expect(container.querySelector('img[data-testid="build-cover-image"]')).toBeNull()
  })

  it('anchors the status bar as an integrated metadata row beneath the header with generous bottom clearance above FloatingAgentBar', async () => {
    mockProjectApi([])
    renderBuildPage()
    await waitFor(() => expect(screen.getByTestId('md-status-bar')).toBeInTheDocument())

    const bar = classesOf('md-status-bar')
    // Integrated in document flow beneath the header — never floats at the bottom edge over FloatingAgentBar.
    for (const cls of ['flex', 'w-full', 'flex-wrap', 'items-center', 'border-b', 'py-1.5']) {
      expect(bar, cls).toContain(cls)
    }
    expect(bar).not.toContain('absolute')
    expect(bar).not.toContain('md:absolute')
    expect(bar).not.toContain('md:bottom-[4.5rem]')

    const pane = screen.getByTestId('build-live-pane')
    const scroll = screen.getByTestId('build-doc-scroll')
    const docHeader = screen.getByTestId('build-doc-header')
    const editor = screen.getByTestId('live-markdown-editor')
    const barEl = screen.getByTestId('md-status-bar')
    expect(pane.contains(scroll)).toBe(true)
    expect(scroll.contains(editor)).toBe(true)
    expect(scroll.contains(barEl)).toBe(true)
    expect(
      docHeader.compareDocumentPosition(barEl) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    expect(
      barEl.compareDocumentPosition(editor) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()

    const scrollCls = scroll.className.split(/\s+/)
    for (const cls of ['min-h-0', 'flex-1', 'overflow-y-auto', 'scroll-pb-40']) {
      expect(scrollCls, cls).toContain(cls)
    }
    expect(editor.className.split(/\s+/)).toContain('weft-doc-flow')
    expect(editor.querySelector('.weft-doc-measure')?.className.split(/\s+/)).toContain('pb-40')
    expect(pane.className.split(/\s+/)).toEqual(
      expect.arrayContaining(['flex-col', 'md:flex-row', 'min-h-0', 'flex-1']),
    )

    // Save label inside the bar is also pinned on one line.
    expect(classesOf('md-status-save')).toContain('whitespace-nowrap')
  })
})

// ---------------------------------------------------------------------------
// M19 Wave 1 Lane A — reading-first layout (cover in the scroll flow, sticky header title,
// left outline rail, Document tab in the right drawer, CSS craft)
// ---------------------------------------------------------------------------

const STRUCTURED_DOC = [
  '---',
  'title: 暖纸',
  'tags: [ui, paper]',
  'icon: 🎛',
  'cover_y: 40',
  '---',
  '',
  '# 暖纸设计套件',
  '',
  '## 目标',
  '',
  '内容',
  '',
  '## 交付清单',
  '',
  '- [ ] 条目',
].join('\n')
const STRUCTURED_PROJECT: CreatorProjectDTO = {
  ...SAMPLE_PROJECTS[0],
  markdown_doc: STRUCTURED_DOC,
}

const backlinksRoute = (url: string) =>
  url === '/api/v1/projects/prj_01/backlinks' ? json(BACKLINKS_FIXTURE) : undefined

/** jsdom has no layout: hand back a rect so the scroll region can "see" where the title row is. */
function domRect(top: number, bottom: number): DOMRect {
  return {
    x: 0,
    y: top,
    top,
    bottom,
    left: 0,
    right: 800,
    width: 800,
    height: bottom - top,
    toJSON: () => ({}),
  } as DOMRect
}

/** Controllable `window.matchMedia`; jsdom ships none. Removed again in `afterEach`. */
function stubMatchMedia(matches: (query: string) => boolean) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: matches(query),
      media: query,
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    }),
  })
}

describe('M19 reading-first layout · cover in the scroll flow, sticky header title, left outline rail', () => {
  afterEach(() => {
    Reflect.deleteProperty(window, 'matchMedia')
  })

  it('hosts cover, title and live editor in ONE scroll region, with the outline rail on its left', async () => {
    mockProjectApi([], undefined, STRUCTURED_PROJECT)
    renderBuildPage()
    await waitFor(() => expect(screen.getByTestId('md-outline-rail')).toBeInTheDocument())

    const scroll = screen.getByTestId('build-doc-scroll')
    for (const id of ['build-cover-banner', 'build-project-title-input', 'live-markdown-editor']) {
      expect(scroll.contains(screen.getByTestId(id)), id).toBe(true)
    }
    expect(
      screen
        .getByTestId('build-cover-banner')
        .compareDocumentPosition(screen.getByTestId('live-markdown-editor')) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()

    const rail = screen.getByTestId('md-outline-rail')
    expect(rail).toHaveAttribute('data-side', 'left')
    expect(scroll.contains(rail)).toBe(false)
    const railCls = rail.className.split(/\s+/)
    expect(railCls).toContain('order-first')
    // `hidden md:flex` must not be defeated by a bare `flex` (same bug class as the mode pill), and the
    // rail retires below 768px where it would eat the reading measure.
    expect(railCls).toEqual(expect.arrayContaining(['hidden', 'md:flex']))
    expect(railCls).not.toContain('flex')
    // Tab order is unchanged: the rail still follows the scroll region in the DOM.
    expect(scroll.compareDocumentPosition(rail) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    // The bottom backlinks strip is gone: reading height goes to the document.
    expect(screen.queryByTestId('md-backlinks-bar')).toBeNull()
  })

  it('keeps the cover in the scroll flow for Preview, and above the source panes for Source / Split', async () => {
    mockProjectApi([], undefined, STRUCTURED_PROJECT)
    renderBuildPage()
    await screen.findByTestId('build-doc-scroll')

    fireEvent.click(screen.getByTestId('build-mode-preview'))
    const previewScroll = screen.getByTestId('build-doc-scroll')
    expect(previewScroll.contains(screen.getByTestId('build-cover-banner'))).toBe(true)
    expect(screen.queryByTestId('build-live-pane')).toBeNull()
    expect(screen.queryByTestId('md-outline-rail')).toBeNull()

    for (const mode of ['edit', 'split']) {
      fireEvent.click(screen.getByTestId(`build-mode-${mode}`))
      // The textarea owns its scroll there, so the cover cannot scroll with it: it stays above.
      expect(screen.queryByTestId('build-doc-scroll')).toBeNull()
      expect(screen.getByTestId('build-cover-banner')).toBeInTheDocument()
      expect(
        screen
          .getByTestId('build-cover-banner')
          .compareDocumentPosition(screen.getByTestId('build-blueprint-textarea')) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
      expect(useUIStore.getState().buildScrolledPastTitle).toBe(false)
    }
  })

  it('drives --cover-progress from scroll and swaps the header to the sticky document title, with hysteresis', async () => {
    mockProjectApi([], undefined, STRUCTURED_PROJECT)
    renderBuildPage()
    const scroll = await screen.findByTestId('build-doc-scroll')
    // The variable lives on the cover's own wrapper, so scrolling restyles the cover, never the body.
    const cover = screen.getByTestId('build-doc-header')
    const progressOf = () => cover.style.getPropertyValue('--cover-progress')
    expect(cover.contains(screen.getByTestId('build-cover-banner'))).toBe(true)
    expect(scroll.style.getPropertyValue('--cover-progress')).toBe('')
    const anchor = screen.getByTestId('build-title-row')
    const sticky = screen.getByTestId('build-header-doc-title')
    const switcherLayer = screen
      .getByTestId('build-project-switcher-trigger')
      .closest('.weft-header-swap')!

    // At rest the project switcher leads and the sticky title is hidden from AT and focus.
    expect(sticky).toHaveAttribute('data-visible', 'false')
    expect(sticky).toHaveAttribute('aria-hidden', 'true')
    expect(sticky).toHaveAttribute('tabindex', '-1')
    expect(switcherLayer).not.toHaveAttribute('data-dimmed')

    vi.spyOn(scroll, 'getBoundingClientRect').mockReturnValue(domRect(0, 600))
    const anchorRect = vi.spyOn(anchor, 'getBoundingClientRect').mockReturnValue(domRect(240, 280))
    const scrollTo = vi.fn()
    Object.defineProperty(scroll, 'scrollTo', { configurable: true, value: scrollTo })
    const scrollTop = (px: number) => {
      scroll.scrollTop = px
      fireEvent.scroll(scroll)
    }

    scrollTop(70)
    await waitFor(() => expect(progressOf()).toBe('0.500'))
    expect(sticky).toHaveAttribute('data-visible', 'false')

    // The title row's bottom edge crosses the region's top edge: it has left the viewport.
    anchorRect.mockReturnValue(domRect(-60, -20))
    scrollTop(400)
    await waitFor(() => expect(sticky).toHaveAttribute('data-visible', 'true'))
    expect(progressOf()).toBe('1.000')
    expect(useUIStore.getState().buildScrolledPastTitle).toBe(true)
    expect(sticky).not.toHaveAttribute('aria-hidden')
    expect(sticky).toHaveAttribute('tabindex', '0')
    expect(sticky).toHaveAttribute('aria-label', '回到顶部：暖纸设计套件')
    expect(sticky).toHaveTextContent('暖纸设计套件')
    expect(sticky).toHaveTextContent('🎛')
    expect(switcherLayer).toHaveAttribute('data-dimmed', 'true')

    // Just under the release distance (24px) the title stays in the header: no flicker on the boundary.
    anchorRect.mockReturnValue(domRect(-30, 10))
    scrollTop(98)
    await waitFor(() => expect(progressOf()).toBe('0.700'))
    expect(sticky).toHaveAttribute('data-visible', 'true')

    // Clicking it scrolls the document smoothly back to the top.
    fireEvent.click(sticky)
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 0, behavior: 'smooth' })

    anchorRect.mockReturnValue(domRect(0, 40))
    scrollTop(14)
    await waitFor(() => expect(sticky).toHaveAttribute('data-visible', 'false'))
    expect(progressOf()).toBe('0.100')
    expect(useUIStore.getState().buildScrolledPastTitle).toBe(false)
    expect(switcherLayer).not.toHaveAttribute('data-dimmed')
  })

  it('keeps the cover above the translation panes in the bilingual views too', async () => {
    mockProjectApi([], undefined, STRUCTURED_PROJECT)
    renderBuildPage()
    await screen.findByTestId('build-doc-scroll')

    // Language lives in the `⋯` menu below 1536px; the bar's tabs switch the document view.
    fireEvent.click(screen.getByTestId('build-more-btn'))
    fireEvent.click(screen.getByTestId('build-overflow-language'))
    fireEvent.click(await screen.findByTestId('bilingual-tab-bilingual'))

    await waitFor(() => expect(screen.queryByTestId('build-doc-scroll')).toBeNull())
    expect(screen.getByTestId('build-cover-banner')).toBeInTheDocument()
    expect(screen.queryByTestId('build-live-pane')).toBeNull()
    expect(useUIStore.getState().buildScrolledPastTitle).toBe(false)
    expect(screen.getByTestId('build-header-doc-title')).toHaveAttribute('data-visible', 'false')
  })

  it('never lets the sticky title hide the project switcher while its popover is open', async () => {
    mockProjectApi([])
    renderBuildPage()
    await screen.findByTestId('build-doc-scroll')
    act(() => useUIStore.getState().setBuildScrolledPastTitle(true))
    const sticky = screen.getByTestId('build-header-doc-title')
    expect(sticky).toHaveAttribute('data-visible', 'true')

    fireEvent.click(screen.getByTestId('build-header-new-project'))
    await waitFor(() => expect(sticky).toHaveAttribute('data-visible', 'false'))
    expect(screen.getByTestId('build-project-switcher-popover')).toBeInTheDocument()
  })

  it('scrolls back to the top without animation when the OS asks for reduced motion', async () => {
    stubMatchMedia((q) => q.includes('prefers-reduced-motion'))
    mockProjectApi([])
    renderBuildPage()
    const scroll = await screen.findByTestId('build-doc-scroll')
    const scrollTo = vi.fn()
    Object.defineProperty(scroll, 'scrollTo', { configurable: true, value: scrollTo })
    act(() => useUIStore.getState().setBuildScrolledPastTitle(true))
    fireEvent.click(screen.getByTestId('build-header-doc-title'))
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'auto' })
  })

  it('neutralises every scroll-linked cover / header effect under prefers-reduced-motion (CSS contract)', () => {
    const css = readFileSync('src/index.css', 'utf8') as string
    // The cover reads --cover-progress for opacity + transform…
    expect(css).toMatch(/\.weft-cover-frame\s*\{[^}]*opacity:\s*calc\(1 - var\(--cover-progress/)
    expect(css).toMatch(/\.weft-cover-layer\s*\{[^}]*scale\(calc\(1 \+ var\(--cover-progress/)
    // …and the reduced-motion block turns all of it off, plus the header title swap.
    const reduced = css.slice(css.lastIndexOf('@media (prefers-reduced-motion: reduce)'))
    expect(reduced).toMatch(/\.weft-cover-frame\s*\{[^}]*opacity:\s*1/)
    expect(reduced).toMatch(/\.weft-cover-layer\s*\{[^}]*transform:\s*none/)
    expect(reduced).toMatch(
      /\.weft-sticky-title,\s*\.weft-header-swap\s*\{[^}]*transform:\s*none !important/,
    )
    expect(reduced).toMatch(
      /\.weft-sticky-title,\s*\.weft-header-swap\s*\{[^}]*transition:\s*none !important/,
    )
  })

  it('publishes the open document to the UI store while mounted and clears it on unmount', async () => {
    mockProjectApi([], undefined, STRUCTURED_PROJECT)
    const view = renderBuildPage()
    await waitFor(() => expect(useUIStore.getState().activeBuildDocument).not.toBeNull())
    expect(useUIStore.getState().activeBuildDocument).toEqual({
      projectId: 'prj_01',
      title: '暖纸设计套件',
      // `icon` / `cover_y` are page-presentation keys edited in the cover, never listed as properties
      frontmatterEntries: [
        { key: 'title', value: '暖纸' },
        { key: 'tags', value: '[ui, paper]' },
      ],
      linkedAssetsCount: 1,
    })

    fireEvent.change(screen.getByTestId('build-project-title-input'), {
      target: { value: '新标题' },
    })
    await waitFor(() => expect(useUIStore.getState().activeBuildDocument?.title).toBe('新标题'))

    view.unmount()
    expect(useUIStore.getState().activeBuildDocument).toBeNull()
    expect(useUIStore.getState().buildScrolledPastTitle).toBe(false)
  })
})

describe('M19 Document tab · properties, linked assets and the status-bar entry point', () => {
  afterEach(() => {
    Reflect.deleteProperty(window, 'matchMedia')
  })

  it('summarises YAML properties + linked assets, and the shortcut opens the Library filtered by this project', async () => {
    mockProjectApi([], backlinksRoute, STRUCTURED_PROJECT)
    useUIStore.setState({ rightDrawerMode: 'pinned', inspectorOpen: true, inspectorTab: 'details' })
    renderBuildWithDrawer()

    await waitFor(() =>
      expect(screen.getByTestId('build-doc-property-title')).toHaveTextContent('暖纸'),
    )
    // list values render as chips; hidden presentation keys never show
    expect(
      within(screen.getByTestId('build-doc-property-tags')).getByText('paper'),
    ).toBeInTheDocument()
    expect(
      within(screen.getByTestId('build-doc-property-tags')).getByText('ui'),
    ).toBeInTheDocument()
    expect(screen.queryByTestId('build-doc-property-icon')).toBeNull()
    expect(screen.queryByTestId('build-doc-property-cover_y')).toBeNull()
    expect(screen.getByTestId('build-doc-assets-count')).toHaveTextContent('1')
    await waitFor(() =>
      expect(screen.getByTestId('build-doc-backlinks-count')).toHaveTextContent('4'),
    )

    fireEvent.click(screen.getByTestId('build-doc-assets-open'))
    await waitFor(() =>
      expect(screen.getByTestId('location-text')).toHaveTextContent('/library?q=project%3Aprj_01'),
    )
  })

  it('disables the library shortcut while the document has no linked assets', async () => {
    mockProjectApi([], backlinksRoute, { ...SAMPLE_PROJECTS[1], id: 'prj_01', assets: [] })
    useUIStore.setState({ rightDrawerMode: 'pinned', inspectorOpen: true, inspectorTab: 'details' })
    renderBuildWithDrawer()
    await waitFor(() => expect(screen.getByTestId('build-doc-assets-count')).toHaveTextContent('0'))
    expect(screen.getByTestId('build-doc-assets-open')).toBeDisabled()
  })

  it('opens the Document tab from the status-bar backlinks count and toggles it off again (collapsed → docked)', async () => {
    mockProjectApi([], backlinksRoute)
    // as if the Agent tab was used last: the entry point must switch to the Document tab
    useUIStore.setState({ inspectorTab: 'ai' })
    renderBuildWithDrawer()
    const toggle = await screen.findByTestId('md-status-backlinks')
    await waitFor(() => expect(toggle).toHaveTextContent('4'))
    expect(toggle).toHaveAttribute('aria-pressed', 'false')

    fireEvent.click(toggle)
    expect(useUIStore.getState()).toMatchObject({
      inspectorTab: 'details',
      rightDrawerMode: 'pinned',
      inspectorOpen: true,
    })
    const drawer = await screen.findByTestId('right-inspector')
    expect(within(drawer).getByTestId('build-doc-inspector')).toBeInTheDocument()
    expect(toggle).toHaveAttribute('aria-pressed', 'true')

    fireEvent.click(toggle)
    expect(useUIStore.getState()).toMatchObject({
      rightDrawerMode: 'collapsed',
      inspectorOpen: false,
    })
    expect(screen.queryByTestId('right-inspector')).toBeNull()
    expect(toggle).toHaveAttribute('aria-pressed', 'false')
  })

  it('switches a pinned drawer from the Agent tab to Document, and collapses it on the second click', async () => {
    mockProjectApi([], backlinksRoute)
    useUIStore.setState({ rightDrawerMode: 'pinned', inspectorOpen: true, inspectorTab: 'ai' })
    renderBuildPage() // no drawer mounted: this pins the store contract without loading the Agent panel
    const toggle = await screen.findByTestId('md-status-backlinks')
    expect(toggle).toHaveAttribute('aria-pressed', 'false')

    fireEvent.click(toggle)
    expect(useUIStore.getState()).toMatchObject({
      inspectorTab: 'details',
      rightDrawerMode: 'pinned',
      inspectorOpen: true,
    })
    expect(toggle).toHaveAttribute('aria-pressed', 'true')

    fireEvent.click(toggle)
    expect(useUIStore.getState()).toMatchObject({
      rightDrawerMode: 'collapsed',
      inspectorOpen: false,
    })
  })

  describe('drawer opening gestures (edge handle and ⌘.)', () => {
    const renderDrawerAt = (path: string) =>
      render(
        <QueryClientProvider client={createStudioQueryClient()}>
          <MemoryRouter initialEntries={[path]}>
            <RightDrawerHost isLibraryRoute={false} urlParams={{}} />
          </MemoryRouter>
        </QueryClientProvider>,
      )

    it('on /build they keep the Document tab instead of swapping to the Agent tab', async () => {
      mockProjectApi([])
      useUIStore.setState({ inspectorTab: 'details' })
      renderDrawerAt('/build/prj_01')

      expect(screen.queryByTestId('right-edge-handle')).toBeNull()
      fireEvent.keyDown(window, { key: '.', metaKey: true })
      await waitFor(() =>
        expect(useUIStore.getState()).toMatchObject({
          rightDrawerMode: 'pinned',
          inspectorOpen: true,
        }),
      )
      expect(useUIStore.getState().inspectorTab).toBe('details')
      expect(
        within(screen.getByTestId('right-inspector')).getByTestId('build-doc-inspector-empty'),
      ).toBeInTheDocument()
      expect(screen.getByTestId('inspector-tab-details')).toHaveTextContent('文档')

      act(() => useUIStore.setState({ rightDrawerMode: 'collapsed', inspectorOpen: false }))
      fireEvent.keyDown(window, { key: '.', metaKey: true })
      expect(useUIStore.getState()).toMatchObject({
        inspectorTab: 'details',
        rightDrawerMode: 'pinned',
        inspectorOpen: true,
      })
      expect(await screen.findByTestId('build-doc-inspector-empty')).toBeInTheDocument()
    })

    it('on other routes the Details tab is still swapped for the Agent tab (unchanged)', async () => {
      mockProjectApi([])
      useUIStore.setState({ inspectorTab: 'details' })
      renderDrawerAt('/tasks')

      expect(screen.queryByTestId('right-edge-handle')).toBeNull()
      fireEvent.keyDown(window, { key: '.', metaKey: true })
      await waitFor(() =>
        expect(useUIStore.getState()).toMatchObject({
          rightDrawerMode: 'pinned',
          inspectorOpen: true,
        }),
      )
      expect(useUIStore.getState().inspectorTab).toBe('ai')
      expect(screen.getByTestId('inspector-tab-details')).toHaveTextContent('详情')

      act(() =>
        useUIStore.setState({
          inspectorTab: 'details',
          rightDrawerPeeking: false,
          rightDrawerMode: 'collapsed',
          inspectorOpen: false,
        }),
      )
      fireEvent.keyDown(window, { key: '.', metaKey: true })
      expect(useUIStore.getState()).toMatchObject({ inspectorTab: 'ai', rightDrawerMode: 'pinned' })
    })
  })

  it('opens the same panel as a bottom sheet on phones, where no right drawer exists', async () => {
    stubMatchMedia((q) => q === '(max-width: 767px)')
    mockProjectApi([], backlinksRoute)
    renderBuildPage()
    const toggle = await screen.findByTestId('md-status-backlinks')
    expect(screen.queryByTestId('build-backlinks-sheet')).toBeNull()

    fireEvent.click(toggle)
    const sheet = await screen.findByTestId('build-backlinks-sheet')
    expect(within(sheet).getByTestId('build-doc-inspector')).toBeInTheDocument()
    await waitFor(() =>
      expect(within(sheet).getByTestId('build-doc-backlinks-count')).toHaveTextContent('4'),
    )
    expect(toggle).toHaveAttribute('aria-pressed', 'true')
    expect(useUIStore.getState().rightDrawerPeeking).toBe(false)

    fireEvent.click(toggle)
    expect(screen.queryByTestId('build-backlinks-sheet')).toBeNull()
  })
})

describe('M19 CSS craft · overflow menu close row and Markdown table shell', () => {
  it('keeps the overflow menu × out of the 2x2 mode grid by giving it its own header row', async () => {
    mockProjectApi([])
    renderBuildPage()
    fireEvent.click(await screen.findByTestId('build-more-btn'))

    const header = screen.getByTestId('build-more-popover-header')
    const close = screen.getByTestId('build-more-popover-close')
    const modes = screen.getByTestId('build-overflow-modes')
    expect(header).toContainElement(close)
    expect(modes.contains(close)).toBe(false)
    expect(header.compareDocumentPosition(modes) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // In-flow, not floating over the grid's top-right pill (分屏).
    expect(close.className.split(/\s+/)).not.toContain('absolute')
    expect(close).toHaveAttribute('aria-label', '关闭')

    fireEvent.click(close)
    expect(screen.queryByTestId('build-more-popover')).toBeNull()

    // Panels whose first row leaves the corner free keep the floating ×.
    fireEvent.click(screen.getByTestId('build-stage-trigger'))
    expect(screen.getByTestId('build-stage-popover-close').className.split(/\s+/)).toContain(
      'absolute',
    )
    expect(screen.queryByTestId('build-stage-popover-header')).toBeNull()
  })

  it('wraps Markdown tables in a rounded overflow-x-auto shell so wide tables scroll inside the measure', () => {
    render(
      <MemoryRouter>
        <WeftMarkdown
          content={'| 名称 | 说明 |\n| --- | --- |\n| 暖纸 | 排版系统 |'}
          showToolbar={false}
        />
      </MemoryRouter>,
    )
    const shell = screen.getByTestId('weft-md-table')
    expect(shell.className.split(/\s+/)).toEqual(
      expect.arrayContaining([
        'my-3',
        'overflow-x-auto',
        'rounded-[10px]',
        'border',
        'border-[var(--line)]',
      ]),
    )
    const table = within(shell).getByRole('table')
    expect(table.parentElement).toBe(shell)
    expect(within(table).getAllByRole('columnheader')).toHaveLength(2)
    expect(within(table).getByRole('cell', { name: '排版系统' })).toBeInTheDocument()
  })
})

describe('MarkdownOutlineRail · side, reading progress and copy-heading', () => {
  afterEach(() => {
    Reflect.deleteProperty(window, 'matchMedia')
  })

  function RailHarness({ side }: { side?: 'left' | 'right' }) {
    const ref = useRef<HTMLDivElement>(null)
    const [open, setOpen] = useState(true)
    return (
      <div>
        <div ref={ref} data-testid="rail-scroll">
          <h1 id="h-a">总览</h1>
          <h2 id="h-b">细节 · 一</h2>
          <h3 id="h-c">补充</h3>
          {/* Same shape WeftMarkdownBlocks renders for H2: a title span plus a "copy section" control. */}
          <h2 id="h-d">
            <span>带按钮的标题</span>
            <button type="button">复制本节</button>
          </h2>
        </div>
        <MarkdownOutlineRail scrollRef={ref} open={open} onOpenChange={setOpen} side={side} />
      </div>
    )
  }

  it('hugs the left edge by default, opens its card inward, and supports the right edge', async () => {
    const left = render(<RailHarness />)
    await waitFor(() => expect(screen.getByTestId('md-outline-rail')).toBeInTheDocument())
    expect(screen.getByTestId('md-outline-rail')).toHaveAttribute('data-side', 'left')
    expect(screen.getByTestId('md-outline-rail').className.split(/\s+/)).toContain('order-first')
    expect(screen.getByTestId('md-outline-nav').className.split(/\s+/)).toContain('left-1')
    expect(screen.getAllByTestId(/^md-outline-item-/)).toHaveLength(4)
    left.unmount()

    render(<RailHarness side="right" />)
    await waitFor(() => expect(screen.getByTestId('md-outline-rail')).toBeInTheDocument())
    expect(screen.getByTestId('md-outline-rail')).toHaveAttribute('data-side', 'right')
    expect(screen.getByTestId('md-outline-rail').className.split(/\s+/)).not.toContain(
      'order-first',
    )
    expect(screen.getByTestId('md-outline-nav').className.split(/\s+/)).toContain('right-1')
  })

  it('shows a reading-progress bar that follows the scroll position', async () => {
    render(<RailHarness />)
    const scroll = await screen.findByTestId('rail-scroll')
    Object.defineProperty(scroll, 'scrollHeight', { configurable: true, value: 1200 })
    Object.defineProperty(scroll, 'clientHeight', { configurable: true, value: 400 })

    expect(screen.getByTestId('md-outline-progress')).toHaveAttribute('aria-valuenow', '0')
    scroll.scrollTop = 200 // 200 / (1200 - 400) = 25%
    fireEvent.scroll(scroll)
    await waitFor(() =>
      expect(screen.getByTestId('md-outline-progress')).toHaveAttribute('aria-valuenow', '25'),
    )
    expect(screen.getByTestId('md-outline-progress-label')).toHaveTextContent('25%')
    expect(screen.getByTestId('md-outline-progress-fill')).toHaveStyle({ width: '25%' })
    expect(screen.getByTestId('md-outline-progress')).toHaveAccessibleName('阅读进度')

    scroll.scrollTop = 5000 // clamps at 100%
    fireEvent.scroll(scroll)
    await waitFor(() =>
      expect(screen.getByTestId('md-outline-progress-label')).toHaveTextContent('100%'),
    )
  })

  it('copies a section heading link in one click and confirms with a toast + check icon', async () => {
    const copy = vi.spyOn(host, 'copyText').mockResolvedValue(undefined)
    useUIStore.setState({ toasts: [] })
    render(<RailHarness />)
    const copyBtn = await screen.findByTestId('md-outline-copy-1')
    expect(copyBtn).toHaveAccessibleName('复制章节标题: 细节 · 一')
    expect(copyBtn.querySelector('.lucide-copy')).not.toBeNull()

    fireEvent.click(copyBtn)
    await waitFor(() =>
      expect(copy).toHaveBeenCalledWith(headingLink({ id: 'h-b', level: 2, text: '细节 · 一' })),
    )
    await waitFor(() => expect(copyBtn.querySelector('.lucide-check')).not.toBeNull())
    expect(useUIStore.getState().toasts.map((toast) => toast.title)).toContain('已复制章节标题')
  })

  it('lists the heading title only, never the label of a control rendered inside the heading', async () => {
    const copy = vi.spyOn(host, 'copyText').mockResolvedValue(undefined)
    render(<RailHarness />)
    const item = await screen.findByTestId('md-outline-item-3')
    expect(item).toHaveTextContent(/^带按钮的标题$/)
    expect(screen.getByTestId('md-outline-tick-3')).toHaveAccessibleName('跳转到带按钮的标题')

    fireEvent.click(screen.getByTestId('md-outline-copy-3'))
    await waitFor(() =>
      expect(copy).toHaveBeenCalledWith(headingLink({ id: 'h-d', level: 2, text: '带按钮的标题' })),
    )
  })

  it('does not claim success when the clipboard write fails', async () => {
    vi.spyOn(host, 'copyText').mockRejectedValue(new Error('denied'))
    useUIStore.setState({ toasts: [] })
    render(<RailHarness />)
    fireEvent.click(await screen.findByTestId('md-outline-copy-0'))
    await act(async () => {
      await Promise.resolve()
    })
    expect(useUIStore.getState().toasts).toHaveLength(0)
  })

  it('jumps to a heading smoothly, or instantly under prefers-reduced-motion', async () => {
    render(<RailHarness />)
    const target = document.getElementById('h-b')!
    const scrollIntoView = vi.fn()
    Object.defineProperty(target, 'scrollIntoView', { configurable: true, value: scrollIntoView })

    fireEvent.click(await screen.findByTestId('md-outline-item-1'))
    expect(scrollIntoView).toHaveBeenLastCalledWith({ behavior: 'smooth', block: 'start' })

    cleanup()
    stubMatchMedia((q) => q.includes('prefers-reduced-motion'))
    render(<RailHarness />)
    const again = document.getElementById('h-b')!
    Object.defineProperty(again, 'scrollIntoView', { configurable: true, value: scrollIntoView })
    fireEvent.click(await screen.findByTestId('md-outline-item-1'))
    expect(scrollIntoView).toHaveBeenLastCalledWith({ behavior: 'auto', block: 'start' })
  })
})

// ---------------------------------------------------------------------------
// M19 Wave 1 · Lane B — the Properties panel owns the leading YAML head on /build
// ---------------------------------------------------------------------------
const YAML_DOC = [
  '---',
  'icon: 📘',
  'cover_y: 40',
  '# kept comment',
  'status: draft',
  'tags:',
  '  - ui',
  '  - design',
  '---',
  '',
  '# 暖纸设计套件',
  '',
  '正文段落',
].join('\n')
const YAML_PROJECT: CreatorProjectDTO = { ...SAMPLE_PROJECTS[0], markdown_doc: YAML_DOC }

describe('M19 Lane B · Notion-style Properties panel is the document’s YAML head on /build', () => {
  const patchedDoc = (calls: RecordedCall[]) => {
    const patches = calls.filter((c) => c.method === 'PATCH' && c.url === '/api/v1/projects/prj_01')
    return JSON.parse(patches[patches.length - 1].body).markdown_doc as string
  }

  it('sits below the title and above the blocks, and the editor draws no second raw frontmatter card', async () => {
    mockProjectApi([], undefined, YAML_PROJECT)
    renderBuildPage()
    const panel = await screen.findByTestId('doc-properties')

    const scroll = screen.getByTestId('build-doc-scroll')
    expect(scroll.contains(panel)).toBe(true)
    const follows = (a: HTMLElement, b: HTMLElement) =>
      Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
    expect(follows(screen.getByTestId('build-project-title-input'), panel)).toBe(true)
    expect(follows(panel, screen.getByTestId('live-markdown-editor'))).toBe(true)

    // The YAML (block-list tags included) is a table here — not also a card in the editor.
    expect(within(scroll).queryByTestId('weft-md-frontmatter')).toBeNull()
    expect(screen.queryByTestId('live-md-block-0')).toBeNull()
    expect(screen.getByTestId('live-md-block-1')).toHaveTextContent('暖纸设计套件')
    expect(screen.getByTestId('doc-property-status')).toHaveAttribute('data-type', 'text')
    expect(screen.getByTestId('doc-property-tags')).toHaveAttribute('data-type', 'tags')
    expect(screen.queryByTestId('doc-property-icon')).toBeNull()
    expect(screen.queryByTestId('doc-property-cover_y')).toBeNull()
  })

  it('writes every edit straight into the Markdown — icon, cover_y and comments untouched — through unified undo and save', async () => {
    const calls: RecordedCall[] = []
    mockProjectApi(calls, undefined, YAML_PROJECT)
    renderBuildPage()
    await screen.findByTestId('doc-properties')
    expect(screen.getByTestId('build-save-status')).toHaveAttribute('data-state', 'saved')

    fireEvent.change(screen.getByTestId('doc-property-input-status'), {
      target: { value: 'shipped' },
    })
    fireEvent.change(screen.getByTestId('doc-property-input-status'), {
      target: { value: 'shipped!' },
    })
    fireEvent.change(screen.getByTestId('doc-property-tag-input-tags'), {
      target: { value: 'new' },
    })
    fireEvent.keyDown(screen.getByTestId('doc-property-tag-input-tags'), { key: 'Enter' })
    fireEvent.click(screen.getByTestId('doc-properties-add'))
    expect(screen.getByTestId('build-save-status')).toHaveAttribute('data-state', 'dirty')

    // One typing burst = one undo step; adding a tag and a property are steps of their own.
    expect(useUndoStore.getState().past.map((entry) => [entry.scope, entry.label])).toEqual([
      ['markdown', '编辑属性'],
      ['markdown', '编辑属性'],
      ['markdown', '添加属性'],
    ])

    fireEvent.keyDown(window, { key: 's', metaKey: true })
    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true))
    const saved = patchedDoc(calls)
    expect(saved).toBe(
      [
        '---',
        'icon: 📘',
        'cover_y: 40',
        '# kept comment',
        'status: shipped!',
        'tags:',
        '  - ui',
        '  - design',
        '  - new',
        'property:',
        '---',
        '',
        '# 暖纸设计套件',
        '',
        '正文段落',
      ].join('\n'),
    )

    // Undo walks the properties back; the table follows the document.
    await act(async () => {
      await useUndoStore.getState().undo()
    })
    expect(screen.queryByTestId('doc-property-property')).toBeNull()
    await act(async () => {
      await useUndoStore.getState().undo()
    })
    expect(screen.queryByTestId('doc-property-tag-tags-new')).toBeNull()
    await act(async () => {
      await useUndoStore.getState().undo()
    })
    expect(screen.getByTestId('doc-property-input-status')).toHaveValue('draft')
    // Back at the original text, which now differs from the version that was just saved.
    expect(screen.getByTestId('build-save-status')).toHaveAttribute('data-state', 'dirty')
  })

  it('is bidirectional: Source mode edits reach the table and table edits reach the Source textarea', async () => {
    mockProjectApi([], undefined, YAML_PROJECT)
    renderBuildPage()
    await screen.findByTestId('doc-properties')

    fireEvent.change(screen.getByTestId('doc-property-input-status'), {
      target: { value: 'review' },
    })
    fireEvent.click(screen.getByTestId('build-mode-edit'))
    const textarea = screen.getByTestId('build-blueprint-textarea') as HTMLTextAreaElement
    expect(textarea.value).toContain('status: review')
    expect(textarea.value.startsWith('---\nicon: 📘\ncover_y: 40\n# kept comment\n')).toBe(true)

    fireEvent.change(textarea, {
      target: { value: textarea.value.replace('status: review', 'status: done\nowner: Ada') },
    })
    fireEvent.click(screen.getByTestId('build-mode-live'))
    expect(await screen.findByTestId('doc-property-input-owner')).toHaveValue('Ada')
    expect(screen.getByTestId('doc-property-input-status')).toHaveValue('done')

    // The right drawer's Document tab reads the same single source of truth.
    const entries = useUIStore.getState().activeBuildDocument?.frontmatterEntries ?? []
    expect(entries.map((e) => [e.key, e.value])).toEqual([
      ['status', 'done'],
      ['owner', 'Ada'],
      ['tags', '[ui, design]'],
    ])
  })

  it('offers no editing while the daemon is read-only, and nothing at all for a document without YAML', async () => {
    useUIStore.setState({ daemonReadonly: true })
    mockProjectApi([], undefined, YAML_PROJECT)
    renderBuildPage()
    await screen.findByTestId('doc-properties')
    expect(screen.getByTestId('doc-property-input-status')).toBeDisabled()
    expect(screen.queryByTestId('doc-properties-add')).toBeNull()
    expect(screen.queryByTestId('doc-property-remove-status')).toBeNull()
    cleanup()

    mockProjectApi([], undefined, SAMPLE_PROJECTS[0])
    renderBuildPage()
    await waitFor(() => expect(screen.getByTestId('live-markdown-editor')).toBeInTheDocument())
    expect(screen.queryByTestId('doc-properties')).toBeNull() // read-only + no YAML → no empty chrome
  })

  it('without properties it is a single quiet "+ 添加属性" affordance that creates the YAML head', async () => {
    const calls: RecordedCall[] = []
    mockProjectApi(calls, undefined, SAMPLE_PROJECTS[0])
    renderBuildPage()
    const add = await screen.findByTestId('doc-properties-add')
    expect(add).toHaveTextContent('添加属性')
    expect(screen.getByTestId('doc-properties')).toHaveAttribute('data-state', 'empty')
    fireEvent.click(add)
    fireEvent.keyDown(window, { key: 's', metaKey: true })
    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true))
    expect(patchedDoc(calls)).toBe('---\nproperty:\n---\n\n# 暖纸设计套件\n\nweft://asset/ast_hero')
  })
})

describe("M19 Wave 2A · the Agent thread appends to the open document through the editor's own undo stack", () => {
  const SVG_REPLY = '```svg\n<svg viewBox="0 0 4 4"><rect width="4" height="4"/></svg>\n```'

  it('appends a reply as a new block (rendered, undoable, redoable) and stops once the editor is gone', async () => {
    mockProjectApi([], undefined, STRUCTURED_PROJECT)
    const view = renderBuildPage()
    await waitFor(() => expect(useUIStore.getState().activeBuildDocument).not.toBeNull())
    await screen.findByTestId('live-markdown-editor')
    expect(screen.queryByTestId('weft-svg-block')).toBeNull()

    let result = ''
    act(() => {
      result = insertIntoBuildDocument(SVG_REPLY)
    })
    expect(result).toBe('inserted')
    expect(await screen.findByTestId('weft-svg-block')).toBeInTheDocument()
    const entry = useUndoStore.getState().past.at(-1)
    expect(entry).toMatchObject({ scope: 'markdown', label: '插入 Agent 回复' })

    await act(async () => {
      await useUndoStore.getState().undo()
    })
    expect(screen.queryByTestId('weft-svg-block')).toBeNull()
    await act(async () => {
      await useUndoStore.getState().redo()
    })
    expect(await screen.findByTestId('weft-svg-block')).toBeInTheDocument()

    // Two inserts in a row are two undo steps (never coalesced into one), so each can be taken back alone.
    act(() => {
      insertIntoBuildDocument('A second reply')
      insertIntoBuildDocument('A third reply')
    })
    expect(useUndoStore.getState().past.filter((e) => e.label === '插入 Agent 回复')).toHaveLength(
      3,
    )

    view.unmount()
    expect(insertIntoBuildDocument('late')).toBe('unavailable')
  })

  it('refuses to touch a read-only document', async () => {
    useUIStore.setState({ daemonReadonly: true })
    mockProjectApi([], undefined, STRUCTURED_PROJECT)
    renderBuildPage()
    await waitFor(() => expect(useUIStore.getState().activeBuildDocument).not.toBeNull())
    let result = ''
    act(() => {
      result = insertIntoBuildDocument(SVG_REPLY)
    })
    expect(result).toBe('readonly')
    expect(screen.queryByTestId('weft-svg-block')).toBeNull()
    expect(useUndoStore.getState().past).toHaveLength(0)
  })
})

// ---------------------------------------------------------------------------
// Phase 2C — stage colour, the publish next step, live document state and a draft-safe restore
// ---------------------------------------------------------------------------

describe('Phase 2C · stage colour, publish next step and live document state', () => {
  it('paints the stage dot from the shared stageColors map instead of a local literal', async () => {
    mockProjectApi([])
    renderBuildPage()
    const trigger = await screen.findByTestId('build-stage-trigger')
    const dot = trigger.querySelector('[data-stage]') as HTMLElement | null
    expect(dot).not.toBeNull()
    expect(dot!.getAttribute('data-stage')).toBe(SAMPLE_PROJECTS[0].stage)
    // `stageColors` is the single source: the resolved colour must equal what the map returns.
    const probe = document.createElement('span')
    probe.style.backgroundColor = getStageColor(SAMPLE_PROJECTS[0].stage)
    expect(dot!.style.backgroundColor).toBe(probe.style.backgroundColor)
    expect(dot!.style.backgroundColor).not.toBe('')
  })

  it('offers /monetize as the only next step once the project is realized or monetized', async () => {
    mockProjectApi([], undefined, { ...SAMPLE_PROJECTS[0], stage: 'realized' })
    renderBuildPage()
    const cta = await screen.findByTestId('build-publish-cta')
    expect(cta).toHaveAccessibleName('作品交付')
    expect(cta.getAttribute('href')).toBe('/monetize')
    // Exactly one next step: the ⋯ menu must not repeat the promotion for a realized project.
    fireEvent.click(screen.getByTestId('build-more-btn'))
    await screen.findByTestId('build-more-popover')
    expect(screen.queryByTestId('build-overflow-monetize')).toBeNull()
    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByTestId('build-more-popover')).toBeNull())
    fireEvent.click(cta)
    expect(await screen.findByTestId('location-text')).toHaveTextContent('/monetize')
  })

  it('keeps the publish next step out of the header while the project is still building', async () => {
    mockProjectApi([], undefined, { ...SAMPLE_PROJECTS[0], stage: 'building' })
    renderBuildPage()
    await screen.findByTestId('build-stage-trigger')
    expect(screen.queryByTestId('build-publish-cta')).toBeNull()
  })

  it('shows count, reading time and checklist progress in the live meta strip, with the outline toggle', async () => {
    mockProjectApi([], undefined, STRUCTURED_PROJECT)
    renderBuildPage()

    const strip = await screen.findByTestId('weft-md-meta-strip')
    const bar = screen.getByTestId('md-status-bar')
    expect(strip.contains(bar)).toBe(true)
    // Live parity: no need to enter Preview to read document state.
    expect(bar.contains(screen.getByTestId('md-status-chars'))).toBe(true)
    expect(bar.contains(screen.getByTestId('md-status-read-time'))).toBe(true)
    expect(screen.getByTestId('md-status-tasks')).toHaveTextContent('0/1 任务')
    expect(screen.getByTestId('md-status-tasks')).toHaveAccessibleName('任务完成度')

    // The count segment is the outline toggle: pressing it opens the rail card.
    const toggle = screen.getByTestId('md-status-chars')
    expect(toggle).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-pressed', 'true')
    await waitFor(() => expect(screen.getByTestId('md-outline-nav')).toBeInTheDocument())
  })

  it('returns focus to the trigger after a header popover closes', async () => {
    mockProjectApi([])
    renderBuildPage()
    const trigger = await screen.findByTestId('build-more-btn')
    fireEvent.click(trigger)
    expect(await screen.findByTestId('build-more-popover')).toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByTestId('build-more-popover')).toBeNull())
    expect(trigger).toHaveFocus()
  })

  it('saves the current draft before a revision restore replaces it', async () => {
    const calls: RecordedCall[] = []
    mockProjectApi(calls, (url, method) => {
      if (url === '/api/v1/projects/prj_01/revisions') return json({ items: REVISIONS })
      if (url === '/api/v1/projects/prj_01/revisions/rev_1:restore' && method === 'POST') {
        return json({ restored: true, revision_id: 'rev_1' })
      }
      return undefined
    })
    renderBuildPage()
    await screen.findByTestId('live-markdown-editor')

    // An unsaved edit that the restore would otherwise overwrite.
    fireEvent.change(screen.getByTestId('build-project-title-input'), {
      target: { value: '草稿标题' },
    })
    expect(screen.getByTestId('build-save-status')).toHaveAttribute('data-state', 'dirty')

    fireEvent.click(screen.getByTestId('build-history-btn'))
    await screen.findByTestId('revision-item-rev_1')
    fireEvent.click(screen.getByTestId('revision-restore-rev_1'))
    fireEvent.click(screen.getByTestId('revision-restore-accept-rev_1'))
    await waitFor(() => expect(screen.queryByTestId('revisions-drawer')).toBeNull())

    const patchIndex = calls.findIndex(
      (c) => c.method === 'PATCH' && c.url === '/api/v1/projects/prj_01',
    )
    const restoreIndex = calls.findIndex(
      (c) => c.method === 'POST' && c.url.endsWith('/revisions/rev_1:restore'),
    )
    expect(restoreIndex).toBeGreaterThan(-1)
    expect(patchIndex).toBeGreaterThan(-1)
    expect(patchIndex).toBeLessThan(restoreIndex)
    expect(JSON.parse(calls[patchIndex]!.body)).toMatchObject({ title: '草稿标题' })
  })
})

describe('Build & Library Markdown polish regressions', () => {
  it('docks Split source status strip at the top edge and gives source + preview panes pb-40 clearance', async () => {
    mockProjectApi([])
    renderBuildPage()
    await screen.findByTestId('live-markdown-editor')

    fireEvent.click(screen.getByTestId('build-mode-split'))
    const status = await screen.findByTestId('build-source-status')
    const textarea = screen.getByTestId('build-blueprint-textarea')
    const highlight = screen.getByTestId('build-source-highlight-layer')
    const previewPane = screen.getByTestId('build-split-preview-pane')

    // Top-docked source status bar precedes the textarea in DOM order so it never collides with FloatingAgentBar.
    expect(status.compareDocumentPosition(textarea) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(status.className.split(/\s+/)).toContain('border-b')
    expect(textarea.className.split(/\s+/)).toContain('pb-40')
    expect(highlight.className.split(/\s+/)).toContain('pb-40')
    expect(previewPane.className.split(/\s+/)).toContain('pb-40')
  })

  it('aligns Live block gutters inline with each block row, edits headings seamlessly, and shows card quick actions', async () => {
    const richProject: CreatorProjectDTO = {
      ...SAMPLE_PROJECTS[0],
      markdown_doc: ['# Hero Workspace', '', '> Editorial quote card', '', '```ts\nconst x = 1\n```'].join('\n'),
    }
    mockProjectApi([], undefined, richProject)
    renderBuildPage()
    await screen.findByTestId('live-markdown-editor')

    const headingRow = screen.getByTestId('live-md-block-0')
    const gutter = screen.getByTestId('md-block-gutter-0')
    expect(headingRow.className.split(/\s+/)).toEqual(expect.arrayContaining(['flex', 'items-start']))
    expect(headingRow.contains(gutter)).toBe(true)
    expect(gutter.className).not.toContain('-left-')
    expect(gutter.className.split(/\s+/)).toContain('w-11')

    // Heading is the true :first-child of .weft-prose (no <style> node pushing it down away from the gutter).
    const prose = within(screen.getByTestId('live-md-rendered-0')).getByTestId('weft-md-rendered')
    expect(prose.firstElementChild?.tagName).toBe('H1')

    // Card-style blocks render tactile chrome and hover quick actions (copy / duplicate / delete).
    expect(screen.getByTestId('weft-md-quote-card')).toBeInTheDocument()
    expect(screen.getByTestId('live-block-card-actions-1')).toBeInTheDocument()
    expect(screen.getByTestId('live-block-card-actions-2')).toBeInTheDocument()

    // Focusing a heading edits in-place without a stiff grey ring box or always-visible right icon, while keeping gutter active.
    fireEvent.click(headingRow)
    const active = screen.getByTestId('live-md-active-0')
    expect(active).toHaveAttribute('data-surface', 'rich')
    expect(active.className).not.toContain('ring-1')
    expect(screen.getByTestId('live-md-source-toggle').className).not.toContain('group-focus-within/rich:opacity-100')
    expect(screen.getByTestId('md-block-gutter-0')).toHaveAttribute('data-active', 'true')
  })

  it('toggles task checkboxes directly in BOTH Live view and Split Preview and persists immediately', async () => {
    const calls: RecordedCall[] = []
    const checklistProject: CreatorProjectDTO = {
      ...SAMPLE_PROJECTS[0],
      markdown_doc: ['# LaunchPad Studio PRD', '', '- [ ] Onboard creators', '- [ ] Ship gallery cards'].join('\n'),
    }
    mockProjectApi(calls, undefined, checklistProject)
    renderBuildPage()
    await screen.findByTestId('live-markdown-editor')

    // 1. Live view toggle persists immediately without waiting for 2.5s autosave.
    const liveBox = screen.getByTestId('weft-task-checkbox-2') as HTMLInputElement
    expect(liveBox.checked).toBe(false)
    fireEvent.click(liveBox)
    await waitFor(() => {
      const patches = calls.filter((c) => c.method === 'PATCH' && c.url === '/api/v1/projects/prj_01')
      expect(patches.length).toBeGreaterThanOrEqual(1)
      expect(JSON.parse(patches.at(-1)!.body).markdown_doc).toContain('- [x] Onboard creators')
    })
    expect((screen.getByTestId('weft-task-checkbox-2') as HTMLInputElement).checked).toBe(true)

    // 2. Split preview toggle updates source textarea and persists immediately too.
    fireEvent.click(screen.getByTestId('build-mode-split'))
    const splitBox = await screen.findByTestId('weft-task-checkbox-3')
    fireEvent.click(splitBox)
    await waitFor(() => {
      const patches = calls.filter((c) => c.method === 'PATCH' && c.url === '/api/v1/projects/prj_01')
      expect(JSON.parse(patches.at(-1)!.body).markdown_doc).toContain('- [x] Ship gallery cards')
    })
    expect((screen.getByTestId('build-blueprint-textarea') as HTMLTextAreaElement).value).toContain(
      '- [x] Ship gallery cards',
    )
  })

  it('opens @ mention popover across projects and prototypes in Split mode and inserts readable weft:// refs once cleanly', async () => {
    mockProjectApi([], (url) => {
      if (url === '/api/v1/prototypes') {
        return json({
          items: [
            { id: 'proto_1', title: 'Mobile Checkout Flow', summary: '3-step checkout', device_type: 'mobile' },
          ],
        })
      }
      return undefined
    })
    renderBuildPage()
    await screen.findByTestId('live-markdown-editor')

    fireEvent.click(screen.getByTestId('build-mode-split'))
    const ta = (await screen.findByTestId('build-blueprint-textarea')) as HTMLTextAreaElement
    const nextVal = `${ta.value}\n\nCheck @`
    fireEvent.change(ta, { target: { value: nextVal, selectionStart: nextVal.length, selectionEnd: nextVal.length } })
    ta.setSelectionRange(nextVal.length, nextVal.length)
    fireEvent.keyUp(ta, { key: '@' })

    const popover = await screen.findByTestId('markdown-mention-popover')
    expect(popover).toHaveAttribute('data-mode', 'mention')
    expect(screen.getByTestId('mention-tab-project')).toBeInTheDocument()
    expect(screen.getByTestId('mention-tab-prototype')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('mention-tab-prototype'))
    const option = await screen.findByTestId('mention-option-prototype-proto_1')
    fireEvent.click(option)

    await waitFor(() => expect(screen.queryByTestId('markdown-mention-popover')).toBeNull())
    expect(ta.value).toContain('@[Mobile Checkout Flow](weft://prototype/proto_1) ')
    expect(ta.value.match(/weft:\/\/prototype\/proto_1/g)).toHaveLength(1)
    expect(screen.getByTestId('weft-prototype-chip-proto_1')).toBeInTheDocument()
  })

  it('renders formatted Markdown previews on PaperNoteCard (no raw #, **, - [ ]) and supports tactile flip on all three cards', () => {
    const mdAsset = {
      ...SAMPLE_PROJECTS[0].assets![0]!.asset!,
      id: 'ast_md_note',
      title: 'Launch Checklist',
      note: '## Sprint Goals\n\nShip **warm cards** with `inlineCode`.\n\n- [x] Parsed heading\n- [ ] Check preview\n- Bullet item',
      tags: [{ ns: 'tag', value: 'notes' }],
    }
    const { container } = render(
      <PaperNoteCard asset={mdAsset} isHero={false} topTags={['notes']} extraTagCount={0} charCount={96} />,
    )
    const page = screen.getByTestId('paper-note-page-ast_md_note')
    expect(page.textContent).toContain('Sprint Goals')
    expect(page.textContent).toContain('warm cards')
    expect(page.textContent).toContain('inlineCode')
    expect(page.textContent).toContain('Parsed heading')
    expect(page.textContent).not.toContain('## ')
    expect(page.textContent).not.toContain('**')
    expect(page.textContent).not.toContain('- [ ]')
    expect(page.textContent).not.toContain('- [x]')
    expect(page.querySelector('strong')).toHaveTextContent('warm cards')
    expect(page.querySelector('code')).toHaveTextContent('inlineCode')
    expect(page.querySelector('[data-md-card-check="checked"]')).toBeInTheDocument()
    expect(page.querySelector('[data-md-card-check="unchecked"]')).toBeInTheDocument()

    // Flip PaperNoteCard to back and back to front.
    fireEvent.click(screen.getByTestId('paper-note-flip-btn-ast_md_note'))
    expect(screen.getByTestId('paper-note-flip-ast_md_note')).toHaveAttribute('data-flipped', 'true')
    fireEvent.click(screen.getByTestId('paper-note-unflip-btn-ast_md_note'))
    expect(screen.getByTestId('paper-note-flip-ast_md_note')).toHaveAttribute('data-flipped', 'false')
    expect(container.querySelectorAll('.border')).toHaveLength(0)

    // CodeStageCard & BookmarkCard flip cleanly with stripped Markdown excerpt on BookmarkCard.
    const codeAsset = { ...mdAsset, id: 'ast_code_flip', language: 'ts', note: 'export const ok = true\nconsole.log(ok)' }
    render(<CodeStageCard asset={codeAsset} isHero={false} />)
    fireEvent.click(screen.getByTestId('code-stage-flip-btn-ast_code_flip'))
    expect(screen.getByTestId('code-stage-flip-ast_code_flip')).toHaveAttribute('data-flipped', 'true')

    const bookmarkAsset = {
      ...mdAsset,
      id: 'ast_bm_flip',
      source_type: 'web' as const,
      source_url: 'https://weft.design/craft',
      summary: '## Craft **notes** with `tokens`',
    }
    render(<BookmarkCard asset={bookmarkAsset} isHero={false} charCount={32} />)
    expect(screen.getByText('Craft notes with tokens')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('bookmark-flip-btn-ast_bm_flip'))
    expect(screen.getByTestId('bookmark-flip-ast_bm_flip')).toHaveAttribute('data-flipped', 'true')
  })
})
