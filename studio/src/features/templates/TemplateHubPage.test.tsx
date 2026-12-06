import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { TemplateHubPage } from './TemplateHubPage'

const REMOTE_SOURCE = {
  id: 'builtin-weft-market',
  name: 'Weft 官方做剧市场源',
  kind: 'builtin_market',
  url: 'builtin://weft-official-market',
  branch_or_tag: 'main',
  tier: 'pro',
  auth_mode: 'none',
  has_token: false,
  updates_available: 2,
  item_count: 1,
  builtin: true,
  created_at: '2026-12-06T00:00:00Z',
  updated_at: '2026-12-06T00:00:00Z',
}

const REMOTE_CATALOG_ITEM = {
  id: 'cyberpunk-drama-pro-v1',
  package: 'video',
  name: '赛博悬疑竖屏短剧整套包',
  title: '赛博悬疑竖屏短剧整套包',
  summary: '含 5 阶段做剧提示词与可灵/MJ 双引擎适配',
  category: 'video',
  icon: 'clapperboard',
  tier: 'pro',
  version: '1.2.0',
  roles_count: 7,
  target_models: ['kling_seedance', 'midjourney', 'eikona_scaena'],
  installed: false,
  preview_prompt: 'Neon wet rooftop chase, 35mm anamorphic lens flare.',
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

describe('TemplateHubPage local + remote marketplace catalog & install', () => {
  it('switches to Remote Sources tab, syncs catalog, expands prompt preview, and installs pack locally', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      if (url === '/api/v1/remotes') {
        return new Response(JSON.stringify({ items: [REMOTE_SOURCE] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url === '/api/v1/remotes/builtin-weft-market/catalog') {
        return new Response(
          JSON.stringify({ source: REMOTE_SOURCE, items: [REMOTE_CATALOG_ITEM] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url === '/api/v1/remotes/builtin-weft-market:sync' && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            source: { ...REMOTE_SOURCE, updates_available: 0 },
            synced: true,
            updates_available: 0,
            message: 'Up to date',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url === '/api/v1/remotes/builtin-weft-market:install' && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            installed: true,
            kind: 'solution',
            repo_id: 'official',
            solution_ref: 'promptrepo://official/video/cyberpunk-drama-pro-v1@1.2.0',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response(JSON.stringify({ items: [], total: 0 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    const qc = createStudioQueryClient()
    const { container } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/templates?tab=remotes']}>
          <Routes>
            <Route
              element={
                <Outlet
                  context={{
                    activeRepoId: 'official',
                    repos: [{ id: 'official', display_label: '官方创意库' }],
                  }}
                />
              }
            >
              <Route path="/templates" element={<TemplateHubPage />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('remote-source-card-builtin-weft-market')).toHaveTextContent(
        'Weft 官方做剧市场源',
      )
      expect(screen.getByTestId('remote-pack-card-cyberpunk-drama-pro-v1')).toHaveTextContent(
        '赛博悬疑竖屏短剧整套包',
      )
    })

    // Model chips rendered cleanly in zh-CN
    const packCard = screen.getByTestId('remote-pack-card-cyberpunk-drama-pro-v1')
    expect(packCard).toHaveTextContent('可灵')
    expect(packCard).toHaveTextContent('MJ')
    expect(packCard).toHaveTextContent('Pro')

    // Expand prompt preview
    fireEvent.click(screen.getByRole('button', { name: '展开预览提示词片段' }))
    expect(packCard).toHaveTextContent('Neon wet rooftop chase')

    // Sync remote source
    fireEvent.click(screen.getByTestId('sync-remote-btn-builtin-weft-market'))
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        '/api/v1/remotes/builtin-weft-market:sync',
        expect.objectContaining({ method: 'POST' }),
      )
    })

    // Fork pack into local repository
    fireEvent.click(screen.getByTestId('install-fork-btn-cyberpunk-drama-pro-v1'))
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        '/api/v1/remotes/builtin-weft-market:install',
        expect.objectContaining({ method: 'POST' }),
      )
    })

    // Open Add Remote Source modal and verify zero native select elements
    fireEvent.click(screen.getByTestId('add-remote-source-btn'))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(container.querySelectorAll('select').length).toBe(0)
  })
})
