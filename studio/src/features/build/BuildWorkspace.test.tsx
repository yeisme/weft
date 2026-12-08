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

    // Visual asset picker popover (project tab -> insert weft://asset/ast_hero)
    fireEvent.click(screen.getByTestId('md-btn-insert-asset'))
    expect(screen.getByTestId('md-asset-picker-popover')).toBeInTheDocument()
    expect(screen.getByTestId('md-asset-option-ast_hero')).toHaveTextContent('暖纸主视觉封面')
    fireEvent.click(screen.getByTestId('md-asset-option-ast_hero'))
    expect(textarea.value).toContain('weft://asset/ast_hero')

    // Switch to vault tab and insert vault asset
    fireEvent.click(screen.getByTestId('md-btn-insert-asset'))
    fireEvent.click(screen.getByTestId('md-asset-tab-vault'))
    await waitFor(() => {
      expect(screen.getByTestId('md-asset-option-ast_vault_9')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByTestId('md-asset-option-ast_vault_9'))
    expect(textarea.value).toContain('weft://asset/ast_vault_9')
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

  it('renders BuildPage in PageFrame without fixed sidebar, tracks dirty/Cmd+S save & resolves asset titles', async () => {
    const patchCalls: Array<{ url: string; body: string }> = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      if (url === '/api/v1/projects' && (!init?.method || init.method === 'GET')) {
        return new Response(JSON.stringify({ items: SAMPLE_PROJECTS }), {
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
      expect(screen.getByTestId('build-project-switcher-trigger')).toBeInTheDocument()
      expect(screen.getByTestId('markdown-format-bar')).toBeInTheDocument()
      expect(screen.getByTestId('build-blueprint-textarea')).toBeInTheDocument()
    })

    // Zero 2nd fixed sidebar <aside>
    expect(container.querySelector('aside')).toBeNull()

    // Preview resolves weft://asset/ast_hero to human title instead of raw ID
    expect(screen.getByTestId('weft-md-rendered')).toHaveTextContent('暖纸主视觉封面')

    // Starts saved, becomes dirty on edit, Cmd+S triggers PATCH and returns to saved
    expect(screen.getByTestId('build-save-status')).toHaveAttribute('data-state', 'saved')
    fireEvent.change(screen.getByTestId('build-blueprint-textarea'), {
      target: { value: '# 更新后的蓝图\n\nweft://asset/ast_hero' },
    })
    expect(screen.getByTestId('build-save-status')).toHaveAttribute('data-state', 'dirty')

    fireEvent.keyDown(window, { key: 's', metaKey: true })
    await waitFor(() => {
      expect(patchCalls.length).toBe(1)
      expect(screen.getByTestId('build-save-status')).toHaveAttribute('data-state', 'saved')
    })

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
})
