import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { DramaStudioPage } from './DramaStudioPage'

const DEMO_PROJECT = {
  id: 'prj_demo_01',
  title: '《雨夜代号：深渊》Ep.01',
  genre: 'cinematic',
  icon: 'clapperboard',
  accent_color: 'amber',
  repo_id: 'official',
  summary: '雨夜霓虹港湾的潜伏行动开篇',
  items: [
    {
      id: 'itm_story_1',
      project_id: 'prj_demo_01',
      stage: 'story',
      position: 1,
      title: '第一幕 · 码头暗号',
      icon: 'scroll-text',
      compiled_output: '暴雨中的集装箱码头，林深点燃打火机确认接头暗号。',
      status: 'ready',
      updated_at: '2026-12-06T00:00:00Z',
    },
    {
      id: 'itm_char_1',
      project_id: 'prj_demo_01',
      stage: 'character',
      position: 1,
      title: '主角 · 林深 定妆卡',
      icon: 'user-round',
      compiled_output: 'Lin Shen, weary noir detective in dark soaked trench coat.',
      status: 'draft',
      updated_at: '2026-12-06T00:00:00Z',
    },
  ],
  stage_counts: {
    story: { total: 1, ready: 1, approved: 0 },
    character: { total: 1, ready: 0, approved: 0 },
  },
  revision: 1,
  etag: 'W/"1"',
  created_at: '2026-12-06T00:00:00Z',
  updated_at: '2026-12-06T00:00:00Z',
}

beforeEach(() => {
  setStudioLocale('zh-CN')
  useUIStore.setState({ authLocked: false, daemonReadonly: false })
})

afterEach(() => {
  cleanup()
  setStudioLocale('zh-CN')
  vi.restoreAllMocks()
})

describe('DramaStudioPage empty state seeding, 5-stage workflow & Stage 2 visual lock', () => {
  it('seeds demo drama episode from empty state, switches to Stage 2 Visual Lock, and saves item with zero native select', async () => {
    let seeded = false
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      if (url === '/api/v1/drama/projects' && (!init?.method || init.method === 'GET')) {
        return new Response(JSON.stringify({ items: seeded ? [DEMO_PROJECT] : [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url === '/api/v1/drama/projects:seed-demo' && init?.method === 'POST') {
        seeded = true
        return new Response(JSON.stringify({ project: DEMO_PROJECT, reused: false }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url === '/api/v1/drama/projects/prj_demo_01') {
        return new Response(JSON.stringify(DEMO_PROJECT), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url === '/api/v1/drama/projects/prj_demo_01/items/itm_char_1' && init?.method === 'PATCH') {
        return new Response(JSON.stringify({ ...DEMO_PROJECT.items[1], status: 'ready' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ items: [], total: 0 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    const qc = createStudioQueryClient()
    const { container } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/drama']}>
          <Routes>
            <Route element={<Outlet context={{ activeRepoId: 'official', repos: [] }} />}>
              <Route path="/drama" element={<DramaStudioPage />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )

    // Empty state renders 1-click demo drama CTA
    await waitFor(() => {
      expect(screen.getByTestId('drama-empty-state')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByTestId('drama-seed-demo-btn'))

    // Hydrates seeded project and displays 5-stage stepper
    await waitFor(() => {
      expect(screen.getByTestId('drama-project-bar')).toHaveTextContent('《雨夜代号：深渊》Ep.01')
    })
    expect(container.querySelectorAll('select').length).toBe(0)

    // Switch to Stage 2 (character) -> shows upstream Story snippet & Visual Lock tab
    fireEvent.click(screen.getByTestId('drama-stage-tab-character'))
    await waitFor(() => {
      expect(screen.getByTestId('drama-item-card-itm_char_1')).toBeInTheDocument()
    })

    // Save item via PATCH
    fireEvent.click(screen.getByTestId('drama-save-item-btn'))
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        '/api/v1/drama/projects/prj_demo_01/items/itm_char_1',
        expect.objectContaining({ method: 'PATCH' }),
      )
    })

    // Switch Stage 2 sub-tab to embedded 9-Slot Visual Lock board
    fireEvent.click(screen.getByTestId('drama-char-tab-lock'))
    await waitFor(() => {
      expect(screen.getByTestId('drama-character-visual-lock')).toBeInTheDocument()
      expect(screen.getByTestId('kit-bento-board')).toBeInTheDocument()
    })
    expect(container.querySelectorAll('select').length).toBe(0)
  })
})
