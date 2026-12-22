import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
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

describe('Playbook surface craft (Anti-AI-Slop)', () => {
  it('condenses namespace filters into a hairline underline strip and preserves all pb-ns-* testids', async () => {
    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <MemoryRouter>
          <PlaybookPage />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('pb-pattern-card-pricing-matrix')).toBeInTheDocument()
      expect(screen.getByTestId('pb-pattern-card-editorial-grid')).toBeInTheDocument()
    })

    const strip = screen.getByTestId('pb-namespace-strip')
    expect(strip.className).toContain('border-b')

    const expectedIds = [
      'pb-ns-all',
      'pb-ns-feature:',
      'pb-ns-pattern:',
      'pb-ns-component:',
      'pb-ns-style:',
      'pb-ns-domain:',
      'pb-ns-platform:',
    ]
    for (const id of expectedIds) {
      const btn = screen.getByTestId(id)
      expect(btn.className).not.toContain('rounded-full')
    }

    // Selecting style: filters cleanly to style-tagged cards
    fireEvent.click(screen.getByTestId('pb-ns-style:'))
    expect(screen.queryByTestId('pb-pattern-card-pricing-matrix')).toBeNull()
    expect(screen.getByTestId('pb-pattern-card-editorial-grid')).toBeInTheDocument()

    // Resetting back to all restores both cards
    fireEvent.click(screen.getByTestId('pb-ns-all'))
    expect(screen.getByTestId('pb-pattern-card-pricing-matrix')).toBeInTheDocument()
  })

  it('renders PatternCardList without nested boxes or rounded-full tag pills (L1)', async () => {
    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <MemoryRouter>
          <PlaybookPage />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    const card = await screen.findByTestId('pb-pattern-card-pricing-matrix')
    const flow = screen.getByTestId('pb-pattern-flow-pricing-matrix')
    expect(flow.className).not.toContain('bg-[var(--bg-well)]')
    expect(flow.className).not.toContain('border')
    expect(flow.textContent).toContain('1.')
    expect(flow.textContent).toContain('Toggle billing cycle')

    // Tags render as quiet inline metadata with # prefix and · separator, zero rounded-full pills
    const tags = screen.getByTestId('pb-pattern-tags-pricing-matrix')
    expect(tags.textContent).toContain('#feature:pricing')
    expect(tags.textContent).toContain('·')
    expect(tags.textContent).toContain('#pattern:progressive-disclosure')
    for (const btn of Array.from(tags.querySelectorAll('button'))) {
      expect(btn.className).not.toContain('rounded-full')
      expect(btn.className).not.toContain('border')
    }

    // No visible nested box border inside card root (strict L1 compliance)
    const nestedBoxBorders = Array.from(card.querySelectorAll('*')).filter((el) => {
      const tokens = String(el.getAttribute('class') ?? '').split(/\s+/)
      return tokens.includes('border') && !tokens.includes('border-transparent')
    })
    expect(nestedBoxBorders).toHaveLength(0)

    // Clicking an inline tag triggers tag filtering
    fireEvent.click(screen.getByRole('button', { name: '#feature:pricing' }))
    await waitFor(() => {
      expect(screen.getByTestId('pb-active-tag-filter')).toHaveTextContent('#feature:pricing')
    })
  })
})
