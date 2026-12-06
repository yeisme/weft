import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { host } from '../../host'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { MultiModelExportModal } from './MultiModelExportModal'

beforeEach(() => {
  setStudioLocale('zh-CN')
})

afterEach(() => {
  cleanup()
  setStudioLocale('zh-CN')
  vi.restoreAllMocks()
})

describe('MultiModelExportModal 7-engine export compilation', () => {
  it('compiles targets via POST :compile-export, switches between engines, and copies output', async () => {
    const copySpy = vi.spyOn(host, 'copyText').mockResolvedValue(undefined)
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      if (url === '/api/v1/drama/projects/prj_1:compile-export' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body || '{}')) as { target?: string }
        if (body.target === 'kling_seedance') {
          return new Response(
            JSON.stringify({
              project_id: 'prj_1',
              target: 'kling_seedance',
              format: 'text',
              filename: 'abyss-kling.txt',
              content: '[Shot 01] Slow push-in across rain-slicked harbor pier, 5s.',
              item_count: 4,
              warnings: ['Audio stage omitted for I2V text export.'],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        return new Response(
          JSON.stringify({
            project_id: 'prj_1',
            target: 'eikona_scaena',
            format: 'json',
            filename: 'abyss-eikona.json',
            content: '{"schema":"weft.drama.export.v1","items":4}',
            item_count: 4,
            warnings: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } })
    })

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <MultiModelExportModal
          open
          projectId="prj_1"
          projectTitle="《雨夜代号：深渊》Ep.01"
          onClose={vi.fn()}
        />
      </QueryClientProvider>,
    )

    // Default Eikona/Scaena tab loads JSON preview
    await waitFor(() => {
      expect(screen.getByTestId('export-preview-content')).toHaveTextContent('weft.drama.export.v1')
    })

    // Switch to Kling / Seedance tab
    fireEvent.click(screen.getByTestId('export-tab-kling_seedance'))
    await waitFor(() => {
      expect(screen.getByTestId('export-preview-content')).toHaveTextContent('rain-slicked harbor pier')
      expect(screen.getByTestId('multi-model-export-modal')).toHaveTextContent(
        'Audio stage omitted for I2V text export.',
      )
    })

    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/v1/drama/projects/prj_1:compile-export',
      expect.objectContaining({ method: 'POST' }),
    )

    // Copy all copies compiled content
    fireEvent.click(screen.getByTestId('export-copy-btn'))
    await waitFor(() => {
      expect(copySpy).toHaveBeenCalledWith(
        '[Shot 01] Slow push-in across rain-slicked harbor pier, 5s.',
      )
    })
  })
})
