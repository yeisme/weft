import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SolutionDetailDTO, TemplateDemoDTO } from '../../api/types.gen'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { SolutionDrawer } from '../library/SolutionDrawer'
import { AddToDramaModal } from './AddToDramaModal'

const DEMO_FIXTURE: TemplateDemoDTO = {
  id: 'demo_01',
  source: 'vault',
  repo_id: 'official',
  package: 'video',
  solution_id: 'ai-drama-character',
  role: 'main',
  title: '林深 · 雨夜站台定妆 Demo',
  summary: '祖母绿风衣角色视觉锁示例',
  media_asset_id: 'ast_demo_1',
  media_kind: 'image',
  media_mime: 'image/png',
  media_url: '/api/v1/vault/assets/ast_demo_1/content',
  thumb_url: '/api/v1/vault/assets/ast_demo_1/content?variant=thumb256',
  target_model: 'midjourney',
  variables_json: { character_name: '林深', lighting: 'sodium rain' },
  compiled_preview: '## Demo Prompt\nLin Shen under rainy sodium station lights.',
  is_featured: true,
  position: 1,
  created_at: '2026-12-07T00:00:00Z',
  updated_at: '2026-12-07T00:00:00Z',
}

const SOLUTION_DETAIL: SolutionDetailDTO = {
  key: { repo: 'official', package: 'video', id: 'ai-drama-character' },
  version: '1.0.0',
  category: 'video',
  maturity: 'mature',
  rights: 'internal',
  locales: {
    en: { title: 'Character Assets', summary: 'Character costume sheet' },
    'zh-CN': { title: '角色资产定妆', summary: '角色定妆单' },
  },
  roles: [
    {
      name: 'main',
      templates: [{ locale: 'en', rel_path: 'prompts/main.en.md' }],
      contract: {
        role: 'main',
        locale: 'en',
        digest_fresh: true,
        inputs: [{ name: 'character_name', type: 'string', required: true }],
      },
      consistency: { declared: ['character_name'], used: ['character_name'] },
      fixtures: { total: 0 },
      mirror: { canonical: 'en', state: 'stale' },
    },
  ],
  revision: { value: 'rev1', etag: '"rev:1"' },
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

describe('Symmetrical 4-Tab SolutionDrawer, Multimodal Demos & AI Fidelity Translation', () => {
  it('displays demo snapshot, runs AI translation with placeholder fidelity badges, and remixes demo variables into Drama', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      if (url === '/api/v1/repos/official/solutions/video/ai-drama-character') {
        return new Response(JSON.stringify(SOLUTION_DETAIL), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url.startsWith('/api/v1/demos')) {
        return new Response(JSON.stringify({ items: [DEMO_FIXTURE], total: 1 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url === '/api/v1/agent/providers') {
        return new Response(JSON.stringify({ items: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url.endsWith(':translate') && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            repo: 'official',
            package: 'video',
            solution_id: 'ai-drama-character',
            role: 'main',
            source_locale: 'en',
            target_locale: 'zh-CN',
            mode: 'offline_fallback',
            source_body: 'Character {{character_name}} standing in rain.',
            translated_body: '角色 {{character_name}} 站在雨中。',
            placeholders_source: ['{{character_name}}'],
            placeholders_preserved: ['{{character_name}}'],
            placeholders_missing: [],
            placeholders_extra: [],
            fidelity_ok: true,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.endsWith(':apply-translation') && init?.method === 'POST') {
        return new Response(
          JSON.stringify({ applied: true, target_locale: 'zh-CN', revision: 'rev2' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url === '/api/v1/drama/projects') {
        return new Response(
          JSON.stringify({
            items: [{ id: 'prj_1', title: '《雨夜代号：深渊》Ep.01', genre: 'cinematic', revision: 1, etag: 'W/"1"', created_at: '', updated_at: '' }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    const onRemix = vi.fn()
    const qc = createStudioQueryClient()
    const { container } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <SolutionDrawer
            solutionKey={SOLUTION_DETAIL.key}
            initialTab="demos"
            onClose={vi.fn()}
            onOpenDesigner={vi.fn()}
            onRemixDemo={onRemix}
          />
          <AddToDramaModal
            open
            solution={{
              key: SOLUTION_DETAIL.key,
              version: '1.0.0',
              category: 'video',
              maturity: 'mature',
              rights: 'internal',
              locales: SOLUTION_DETAIL.locales,
              role_count: 1,
              revision: SOLUTION_DETAIL.revision,
            }}
            remixDemo={DEMO_FIXTURE}
            onClose={vi.fn()}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    // Demos tab shows variable snapshot & Remix button
    await waitFor(() => {
      expect(screen.getByTestId('drawer-demos-tab')).toHaveTextContent('林深 · 雨夜站台定妆 Demo')
      expect(screen.getByTestId('drawer-demos-tab')).toHaveTextContent('{{character_name}}')
    })

    // AddToDramaModal shows remix prefill banner
    expect(screen.getByTestId('remix-demo-banner')).toHaveTextContent('2 项参数')

    // Switch to Bilingual Translation tab -> translate -> apply
    fireEvent.click(screen.getByTestId('solution-drawer-rail-tab-translate'))
    fireEvent.click(screen.getByTestId('translate-run-btn'))

    await waitFor(() => {
      expect(screen.getByTestId('translate-result-box')).toHaveTextContent('1/1')
      expect(screen.getByTestId('translate-result-box')).toHaveTextContent('{{character_name}}')
    })

    fireEvent.click(screen.getByTestId('translate-apply-btn'))
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        '/api/v1/repos/official/solutions/video/ai-drama-character:apply-translation',
        expect.objectContaining({ method: 'POST' }),
      )
    })

    expect(container.querySelectorAll('select').length).toBe(0)
  })
})
