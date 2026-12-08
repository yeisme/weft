import { useRef, useState } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CreatorProjectDTO, PackAuditResponse, ProjectAssetLinkDTO } from '../../api/types.gen'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { PackAuditRing } from '../monetize/PackAuditRing'
import { AssetInspector } from '../vault/AssetInspector'
import { BuildPage } from './BuildPage'
import { BuildProjectSwitcher } from './BuildProjectSwitcher'
import { MarkdownFormatBar } from './MarkdownFormatBar'

beforeEach(() => {
  setStudioLocale('zh-CN')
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

  it('renders BuildPage with 2-row header, LiveMarkdownEditor default mode, @ and / popovers, task sync & Cmd+S save', async () => {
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
      expect(screen.getByTestId('build-header-row-2')).toBeInTheDocument()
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
      expect(screen.getByTestId('markdown-mention-popover')).toHaveAttribute('data-mode', 'slash')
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
