import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as playbookApi from '../../api/endpoints/playbook'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { PlaybookPage } from './PlaybookPage'

vi.mock('../../api/endpoints/playbook', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/endpoints/playbook')>()
  return {
    ...actual,
    listPatternCards: vi.fn(),
    listPromptRecipes: vi.fn(),
    listDistillInbox: vi.fn(),
    approveDistillInbox: vi.fn(),
    dismissDistillInbox: vi.fn(),
    listTasteRules: vi.fn(),
    getTasteMD: vi.fn(),
    createTasteRule: vi.fn(),
    updateTasteRule: vi.fn(),
    deleteTasteRule: vi.fn(),
    getTaxonomyOverview: vi.fn(async () => ({ namespaces: [], aliases: [] })),
  }
})

const SAMPLE_PATTERNS: playbookApi.PatternCardDTO[] = [
  {
    id: 'pat_1',
    slug: 'pricing-matrix',
    title: 'Dual-Cycle Pricing Matrix',
    summary: 'Switch monthly and annual tiers without layout shift.',
    user_flow: ['Toggle billing cycle', 'Inspect seat tiers', 'Confirm checkout'],
    states_matrix: { default: 'Ready', empty: 'Guide', error: 'Retry' },
    layout_notes_md: '',
    acceptance: ['Preserves selected tier across toggle', 'WCAG AA contrast'],
    source_asset_ids: [],
    tags: ['feature:pricing', 'pattern:progressive-disclosure'],
    rating: 5,
    use_count: 2,
    visibility: 'private',
    created_at: '2026-12-10T00:00:00Z',
    updated_at: '2026-12-10T00:00:00Z',
  },
  {
    id: 'pat_2',
    slug: 'editorial-grid',
    title: 'Editorial Specimen Grid',
    summary: 'Paper-calm asset rhythm.',
    user_flow: ['Browse wall', 'Inspect details'],
    states_matrix: { default: 'Ready' },
    layout_notes_md: '',
    acceptance: ['Single border per card'],
    source_asset_ids: [],
    tags: ['style:editorial'],
    rating: 4,
    use_count: 1,
    visibility: 'private',
    created_at: '2026-12-10T00:00:00Z',
    updated_at: '2026-12-10T00:00:00Z',
  },
]

beforeEach(() => {
  setStudioLocale('zh-CN')
  vi.mocked(playbookApi.listPatternCards).mockImplementation(async (params) => ({
    items: params?.tag
      ? SAMPLE_PATTERNS.filter((p) => (p.tags ?? []).includes(params.tag!))
      : SAMPLE_PATTERNS,
    total: SAMPLE_PATTERNS.length,
  }))
  vi.mocked(playbookApi.listPromptRecipes).mockResolvedValue({ items: [], total: 0 })
  vi.mocked(playbookApi.listDistillInbox).mockResolvedValue({ items: [], total: 0 })
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

function mount(url = '/playbook') {
  return render(
    <QueryClientProvider client={createStudioQueryClient()}>
      <MemoryRouter initialEntries={[url]}><PlaybookPage /></MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('the playbook as an index', () => {
  it('narrows the list by what the tags are about, and offers only what there is', async () => {
    mount()
    expect(await screen.findByTestId('pb-pattern-card-pricing-matrix')).toBeInTheDocument()
    expect(screen.getByTestId('pb-pattern-card-editorial-grid')).toBeInTheDocument()
    expect(within(screen.getByTestId('pb-namespace-strip')).getAllByRole('button').map((kind) => kind.textContent)).toEqual(['全部', '功能', '做法', '风格'])

    fireEvent.click(screen.getByTestId('pb-ns-style:'))
    expect(screen.queryByTestId('pb-pattern-card-pricing-matrix')).toBeNull()
    expect(screen.getByTestId('pb-pattern-card-editorial-grid')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('pb-ns-all'))
    expect(screen.getByTestId('pb-pattern-card-pricing-matrix')).toBeInTheDocument()
  })

  it('sets an entry as words on the page: its steps numbered, its tags as words that lead to more', async () => {
    mount()
    const entry = await screen.findByTestId('pb-pattern-card-pricing-matrix')
    expect(entry).toHaveClass('weft-record')
    expect(entry.querySelector('.at-card, .at-well, .rounded-full, .border')).toBeNull()
    expect(within(screen.getByTestId('pb-pattern-flow-pricing-matrix')).getAllByRole('listitem').map((step) => step.textContent)).toEqual(['1Toggle billing cycle', '2Inspect seat tiers', '3Confirm checkout'])

    const tags = within(screen.getByTestId('pb-pattern-tags-pricing-matrix')).getAllByRole('button')
    expect(tags.map((tag) => tag.textContent)).toEqual(['pricing', 'progressive disclosure'])
    fireEvent.click(tags[0])
    expect(await screen.findByTestId('pb-active-tag-filter')).toHaveTextContent('pricing')
    await waitFor(() => expect(screen.queryByTestId('pb-pattern-card-editorial-grid')).toBeNull())
    fireEvent.click(screen.getByTestId('pb-active-tag-filter'))
    expect(await screen.findByTestId('pb-pattern-card-editorial-grid')).toBeInTheDocument()
  })

  it('puts nothing into the playbook before somebody takes it', async () => {
    vi.mocked(playbookApi.listDistillInbox).mockResolvedValue({
      items: [{
        id: 'inb', proposal_kind: 'prompt_recipe', trigger_source: 'manual', title: '一条提示词', summary: '', source_refs: ['weft://asset/a1'], status: 'pending', created_at: '', updated_at: '',
        payload: { template_body: '为 {{product:便签}} 做一页介绍' },
      }],
      total: 1,
    })
    vi.mocked(playbookApi.dismissDistillInbox).mockResolvedValue({} as playbookApi.DistillInboxItemDTO)
    mount('/playbook?drawer=inbox')
    const item = await screen.findByTestId('pb-inbox-item-inb')
    // What would be kept can be read here, with its gap marked.
    expect(item).toHaveTextContent('提示词 · 来自素材')
    expect(within(item).getByText('product').tagName).toBe('MARK')
    fireEvent.click(screen.getByTestId('pb-inbox-dismiss-inb'))
    await waitFor(() => expect(playbookApi.dismissDistillInbox).toHaveBeenCalledWith('inb'))
    expect(playbookApi.approveDistillInbox).not.toHaveBeenCalled()
  })

  it('writes a rule, asks before one is deleted, and turns one off where it stands', async () => {
    const rule: playbookApi.TasteRuleDTO = { id: 'r1', kind: 'avoid', scope: 'global', title: '不要紫色光晕', rule_text: '哪儿都不用。', evidence_refs: [], confidence: 1, enabled: true, private_only: true, created_at: '', updated_at: '' }
    vi.mocked(playbookApi.listTasteRules).mockResolvedValue({ items: [rule], total: 1 })
    vi.mocked(playbookApi.getTasteMD).mockResolvedValue({ markdown: '# TASTE.md' })
    vi.mocked(playbookApi.updateTasteRule).mockResolvedValue(rule)
    vi.mocked(playbookApi.createTasteRule).mockResolvedValue(rule)
    vi.mocked(playbookApi.deleteTasteRule).mockResolvedValue({ deleted: true })
    mount('/playbook?drawer=taste')
    fireEvent.click(await screen.findByRole('switch', { name: '不要紫色光晕' }))
    await waitFor(() => expect(playbookApi.updateTasteRule).toHaveBeenCalledWith('r1', { enabled: false }))

    fireEvent.click(screen.getByTestId('pb-taste-add-btn'))
    fireEvent.click(screen.getByTestId('pb-rule-craft'))
    fireEvent.change(screen.getByTestId('pb-taste-title-input'), { target: { value: '数字等宽' } })
    fireEvent.change(screen.getByTestId('pb-taste-text-input'), { target: { value: '价格都用等宽数字。' } })
    fireEvent.click(screen.getByTestId('pb-taste-save-btn'))
    await waitFor(() => expect(playbookApi.createTasteRule).toHaveBeenCalledWith({ kind: 'craft', title: '数字等宽', rule_text: '价格都用等宽数字。', rationale: '', scope: 'global', private_only: true }))

    fireEvent.click(await screen.findByTestId('pb-rule-more-r1'))
    fireEvent.click(await screen.findByRole('menuitem', { name: '删除' }))
    expect(playbookApi.deleteTasteRule).not.toHaveBeenCalled()
    fireEvent.click(await screen.findByTestId('pb-rule-delete-yes'))
    await waitFor(() => expect(playbookApi.deleteTasteRule).toHaveBeenCalledWith('r1'))
  })
})
