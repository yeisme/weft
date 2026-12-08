import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TranslationDTO } from '../../api/endpoints/translate'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { BilingualBar } from './BilingualBar'

beforeEach(() => {
  setStudioLocale('zh-CN')
  useUIStore.setState({ toasts: [] })
})

afterEach(() => {
  cleanup()
  useUIStore.getState().clearToasts()
  vi.restoreAllMocks()
})

const SAMPLE_TRANSLATIONS: TranslationDTO[] = [
  {
    entity_type: 'project',
    entity_id: 'prj_01',
    locale: 'zh-CN',
    title: '暖纸界面套件',
    summary: '细线设计系统',
    note: '',
    markdown_doc: '# 规格说明',
    source_hash: 'abc',
    provider_mode: 'live_llm',
    stale: false,
    updated_at: '2026-12-08T00:00:00Z',
  },
  {
    entity_type: 'project',
    entity_id: 'prj_01',
    locale: 'en',
    title: 'Warm Paper UI Kit',
    summary: 'Hairline design system',
    note: '',
    markdown_doc: '# Spec',
    source_hash: 'old',
    provider_mode: 'live_llm',
    stale: true,
    updated_at: '2026-12-07T00:00:00Z',
  },
]

describe('BilingualBar & GlossaryModal', () => {
  it('renders segmented switcher with synced/stale dots and runs AI translation with preserved-token toast', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url === '/api/v1/translate:run') {
        return new Response(
          JSON.stringify({
            provider_mode: 'live_llm',
            preserved_tokens: 3,
            translation: { ...SAMPLE_TRANSLATIONS[1], stale: false },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    const onChangeView = vi.fn()
    const onTranslated = vi.fn()
    const qc = createStudioQueryClient()

    render(
      <QueryClientProvider client={qc}>
        <BilingualBar
          entityType="project"
          entityId="prj_01"
          activeView="en"
          onChangeView={onChangeView}
          translations={SAMPLE_TRANSLATIONS}
          onTranslated={onTranslated}
        />
      </QueryClientProvider>,
    )

    expect(screen.getByTestId('bilingual-synced-dot-zh-CN')).toBeInTheDocument()
    expect(screen.getByTestId('bilingual-stale-dot-en')).toBeInTheDocument()
    expect(screen.getByTestId('bilingual-stale-badge')).toHaveTextContent('原文已改')

    fireEvent.click(screen.getByTestId('bilingual-tab-bilingual'))
    expect(onChangeView).toHaveBeenCalledWith('bilingual')

    fireEvent.click(screen.getByTestId('bilingual-ai-translate'))

    await waitFor(() => {
      expect(onTranslated).toHaveBeenCalled()
    })

    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/v1/translate:run',
      expect.objectContaining({ method: 'POST' }),
    )
    const toasts = useUIStore.getState().toasts
    expect(toasts.some((t) => t.title.includes('无损保留 3 处代码与引用'))).toBe(true)
  })

  it('shows clear warning notice when translation falls back to offline_glossary mode', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          provider_mode: 'offline_glossary',
          preserved_tokens: 2,
          notice: 'No model configured',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <BilingualBar
          entityType="asset"
          entityId="ast_1"
          activeView="original"
          onChangeView={vi.fn()}
          translations={[]}
        />
      </QueryClientProvider>,
    )

    fireEvent.click(screen.getByTestId('bilingual-ai-translate'))

    await waitFor(() => {
      const toasts = useUIStore.getState().toasts
      expect(toasts.some((t) => t.tone === 'warning' && t.title.includes('离线术语模式'))).toBe(
        true,
      )
    })
  })

  it('opens GlossaryModal, lists terms, and adds a locked glossary term', async () => {
    const terms = [
      {
        id: 'gls_1',
        source_term: 'SOOTY',
        target_locale: 'zh-CN',
        target_term: 'SOOTY',
        locked: true,
      },
    ]

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      if (url === '/api/v1/glossary' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as {
          source_term: string
          target_locale: string
          target_term: string
        }
        const created = { id: 'gls_2', ...body, locked: true }
        terms.push(created)
        return new Response(JSON.stringify(created), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url === '/api/v1/glossary') {
        return new Response(JSON.stringify({ items: [...terms] }), {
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
    render(
      <QueryClientProvider client={qc}>
        <BilingualBar
          entityType="project"
          entityId="prj_01"
          activeView="original"
          onChangeView={vi.fn()}
          translations={[]}
        />
      </QueryClientProvider>,
    )

    fireEvent.click(screen.getByTestId('bilingual-glossary-btn'))

    await waitFor(() => {
      expect(screen.getByTestId('glossary-modal')).toBeInTheDocument()
      expect(screen.getByTestId('glossary-term-gls_1')).toHaveTextContent('SOOTY')
    })

    fireEvent.change(screen.getByLabelText('原文术语'), { target: { value: 'Weft' } })
    fireEvent.change(screen.getByLabelText('固定译法'), { target: { value: 'Weft' } })
    fireEvent.click(screen.getByRole('button', { name: /添加锁定/ }))

    await waitFor(() => {
      expect(screen.getByTestId('glossary-term-gls_2')).toHaveTextContent('Weft')
    })
  })
})
