import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CreatorProjectDTO, PackAuditResponse } from '../../api/types.gen'
import { setStudioLocale } from '../../i18n'
import { ImportPreview, NewPackModal } from './MonetizeModals'
import { PackProductCard } from './PackProductCard'

beforeEach(() => setStudioLocale('zh-CN'))
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const WORK: CreatorProjectDTO = {
  id: 'prj_54', slug: 'cue-kit', title: '片头模板', summary: '三段片头和配乐', stage: 'realized', markdown_doc: '# 片头模板\n\n三段片头，配乐和字体都在里面。',
  license_tier: 'free', price_cents: 0, currency: 'USD', sales_count: 0, revenue_cents: 0, export_count: 0, revision: 1, created_at: '', updated_at: '',
}
const AUDIT: PackAuditResponse = {
  project_id: 'prj_54', eligible_count: 2, skipped_private_count: 1, total_bytes: 2048, has_cover: false, has_summary: true, has_checkout_url: false, ready_to_ship: false, warnings: [], items: [],
}

describe('A work in the index', () => {
  const show = (audit: () => Promise<Response>, project = WORK, exports = 0) => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(audit)
    const acts = { onExport: vi.fn(), onPreviewStorefront: vi.fn(), onCopyListing: vi.fn(), onDownloadPack: vi.fn(), onFooter: vi.fn(), onQuickDeploy: vi.fn(), onOpenBuild: vi.fn() }
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <PackProductCard project={project} exports={exports} downloading={false} {...acts} />
      </QueryClientProvider>,
    )
    return acts
  }

  it('says what it still needs, and leads to the document that lacks it', async () => {
    const acts = show(async () => new Response(JSON.stringify(AUDIT), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    expect((await screen.findByTestId('work-missing-prj_54')).textContent).toBe('还差：封面')
    expect(screen.getByTestId('pack-audit-badge-prj_54')).toHaveTextContent('2 件素材 · 2.0 KB')
    expect(screen.getByText('1 件私密的不带')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('pack-audit-fix-cover-prj_54'))
    expect(acts.onOpenBuild).toHaveBeenCalledTimes(1)
  })

  it('calls nothing missing before the daemon has looked', () => {
    show(() => new Promise<Response>(() => {}))
    expect(screen.getByRole('heading', { name: /片头模板/ })).toBeInTheDocument()
    expect(screen.queryByTestId('work-missing-prj_54')).toBeNull()
  })

  it.each([['monetized', 0, '待补内容'], ['realized', 0, '待补内容'], ['monetized', 1, '已交付']] as const)(
    'checks an empty %s work against its actual history (%i exports)', async (stage, exported, expected) => {
      show(async () => Response.json({ ...AUDIT, eligible_count: 0, has_summary: false, total_bytes: 0 }),
        { ...WORK, stage, summary: '', markdown_doc: '' }, exported)
      await screen.findByTestId('work-missing-prj_54')
      expect(screen.getByTestId('work-status-prj_54')).toHaveTextContent(expected)
      expect(screen.getByTestId('pack-audit-badge-prj_54')).toHaveTextContent('0 件素材')
    },
  )

  it('does not report an empty legacy work as delivered when the audit cannot load', async () => {
    show(async () => Response.json({}, { status: 503 }), { ...WORK, stage: 'monetized', summary: '', markdown_doc: '' })
    await screen.findByText('待核实')
    expect(screen.queryByText('已交付')).toBeNull()
    expect(screen.queryByTestId('work-missing-prj_54')).toBeNull()
  })
})

describe('Monetize mutation dialogs', () => {
  it('keeps new-pack creation available when the request fails and omits USD price inputs', async () => {
    const onCreate = vi.fn().mockRejectedValue(new Error('create failed'))
    render(<NewPackModal open onClose={vi.fn()} onCreate={onCreate} />)

    expect(screen.queryByPlaceholderText('USD')).toBeNull()
    expect(document.querySelector('input[type="number"]')).toBeNull()

    fireEvent.change(screen.getByPlaceholderText('文档叫什么'), { target: { value: '新作品' } })
    fireEvent.click(screen.getByRole('button', { name: '创建' }))

    await waitFor(() => expect(onCreate).toHaveBeenCalledWith('新作品', 'free', 0))
    expect(screen.getByDisplayValue('新作品')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '创建' })).toBeEnabled()
  })

  it('keeps import confirmation available when the request fails', async () => {
    const onConfirm = vi.fn().mockRejectedValue(new Error('import failed'))
    const onError = vi.fn()
    render(
      <ImportPreview
        preview={{ imported: 1, deduplicated: 0, projects_imported: 1, issues: [] }}
        onCancel={vi.fn()}
        onConfirm={onConfirm}
        onError={onError}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: '确认导入' }))

    await waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(1))
    expect(screen.getByRole('button', { name: '确认导入' })).toBeEnabled()
    expect(screen.getByText('会导入这些')).toBeInTheDocument()
    expect(onError).toHaveBeenCalledTimes(1)
  })
})
