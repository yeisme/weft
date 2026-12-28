import { QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ResearchRun } from '../../../api/endpoints/researchRuns'
import { setStudioLocale } from '../../../i18n'
import { createStudioQueryClient } from '../../../state/queryClient'
import { ResearchCard } from './ResearchCard'

const base: ResearchRun = {
  id: 'r', origin: 'composer', title: '', status: 'running', phase: 'reading', note: '在读 one.example', read: true, sources: [], suggestions: [],
  links: [{ url: 'https://one.example/', title: '', host: 'one.example', status: 'reading' }], steps: [{ id: 's', kind: 'read', label: '读 one.example', status: 'running', started_at: '' }],
  counts: { read: 0, failed: 0, searches: 0 }, limits: { max_pages: 12, max_searches: 6, max_minutes: 10 }, created_at: '', updated_at: '',
}
const report = { headline: '没读到', points: [], related: [], gaps: [], next: ['用扩展保存后再来'], markdown: '', by: 'weft' as const }
const onAsk = vi.fn()
const show = (run: Partial<ResearchRun>) => render(<QueryClientProvider client={createStudioQueryClient()}><ResearchCard run={{ ...base, ...run }} onAsk={onAsk} /></QueryClientProvider>)

beforeEach(() => { setStudioLocale('zh-CN'); vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ run: base })) })
afterEach(() => { vi.restoreAllMocks(); onAsk.mockReset() })

describe('a research in the conversation', () => {
  it('answers at once, before anything was read', () => {
    show({})
    expect(screen.getByText(/^收到。先读这一页/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '接着查' })).toBeNull()
  })

  it('carries on where a restart cut it off', async () => {
    show({ status: 'interrupted' })
    expect(screen.queryByText(/^收到/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '接着查' }))
    await waitFor(() => expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/research/runs/r:retry'), expect.objectContaining({ method: 'POST' })))
  })

  it('does not offer advice of its own as a question for the Agent', () => {
    show({ status: 'failed', report })
    expect(screen.getByText('用扩展保存后再来').closest('button')).toBeNull()
  })

  it('offers what the Agent suggests as the next question', () => {
    show({ status: 'done', report: { ...report, by: 'agent' } })
    fireEvent.click(screen.getByRole('button', { name: '用扩展保存后再来' }))
    expect(onAsk).toHaveBeenCalledWith('用扩展保存后再来')
  })
})
