import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { setStudioLocale } from '../../../i18n'
import type { ResearchRun } from '../../../api/endpoints/researchRuns'
import { ResearchReport } from './ResearchReport'

const apply = vi.fn()
const dismiss = vi.fn()
vi.mock('./useResearchActions', () => ({ useResearchActions: () => ({ apply: { isPending: false, mutate: apply }, dismiss: { isPending: false, mutate: dismiss } }) }))

const makeRun = (): ResearchRun => ({
  id: 'research-1', origin: 'composer', title: 'Question', status: 'done', phase: 'finished', note: '',
  links: [], steps: [], sources: [
    { n: 1, url: 'https://one.example', title: 'One page', site: 'one.example', from: 'given', status: 'ok' },
    { n: 2, url: 'https://two.example', title: 'Two page', site: 'two.example', from: 'linked', status: 'timeout' },
    { n: 3, url: 'https://three.example', title: 'Three page', site: 'three.example', from: 'given', status: 'certificate' },
  ],
  report: { headline: 'A report', points: [{ text: 'First point', sources: [1], inferred: false }], related: [], gaps: ['Could not read: three.example'], next: [], markdown: '', by: 'agent' },
  suggestions: [
    { id: 'tag', kind: 'tags', title: 'Add tags', detail: 'Useful tags', asset_ids: [], payload: {}, state: 'open' },
    { id: 'note', kind: 'note', title: 'Save a note', asset_ids: [], payload: {}, state: 'open' },
  ],
  counts: { read: 1, failed: 1, searches: 0 }, limits: { max_pages: 5, max_searches: 2, max_minutes: 5 }, read: false,
  created_at: '', updated_at: '',
})

function renderReport() {
  setStudioLocale('en')
  return render(<QueryClientProvider client={new QueryClient()}><ResearchReport run={makeRun()} /></QueryClientProvider>)
}

afterEach(() => { vi.clearAllMocks() })

describe('ResearchReport', () => {
  it('opens sources from a point and focuses the numbered source', async () => {
    renderReport()
    fireEvent.click(screen.getByRole('button', { name: /Source 1/ }))
    await waitFor(() => expect(document.activeElement).toHaveAttribute('id', 'source-research-1-1'))
    expect(screen.getByRole('link', { name: /One page/ })).toBeInTheDocument()
  })

  it('names pages that could not be read and explains why', () => {
    renderReport()
    expect(screen.getByText('Two page')).toBeInTheDocument()
    expect(screen.getByText('Took too long')).toBeInTheDocument()
  })

  it('does not say twice that a pasted link could not be read', () => {
    renderReport()
    expect(screen.getByText('Could not read: three.example')).toBeInTheDocument()
    expect(screen.queryByText('Three page')).toBeNull()
  })

  it('applies one suggestion while leaving the other open', async () => {
    renderReport()
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    await waitFor(() => expect(apply).toHaveBeenCalledWith(['tag']))
    expect(screen.getByText('Save a note')).toBeInTheDocument()
  })

  it('does not apply a suggestion without a press', () => {
    renderReport()
    expect(apply).not.toHaveBeenCalled()
    expect(dismiss).not.toHaveBeenCalled()
  })
})
