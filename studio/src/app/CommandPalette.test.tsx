import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setStudioLocale } from '../i18n'
import { createStudioQueryClient } from '../state/queryClient'
import { useUIStore } from '../state/ui'
import { CommandPalette } from './CommandPalette'

beforeEach(() => {
  setStudioLocale('zh-CN')
  useUIStore.setState({ commandPaletteOpen: true })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('CommandPalette partial-data recovery', () => {
  it('keeps actions visible while reporting unavailable search sources', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ error: 'palette source unavailable' }), { status: 503 }),
    )

    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <MemoryRouter>
          <CommandPalette />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    expect(await screen.findByTestId('command-palette-query-error')).toHaveTextContent(
      '部分搜索来源暂时不可用',
    )
    expect(screen.getByRole('button', { name: '重试搜索来源' })).toBeInTheDocument()
    expect(screen.getByTestId('palette-item-all')).toBeInTheDocument()
  })
})
