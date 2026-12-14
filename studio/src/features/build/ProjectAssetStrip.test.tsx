import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { ProjectAssetAttachModal } from './ProjectAssetStrip'

beforeEach(() => setStudioLocale('zh-CN'))
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('ProjectAssetAttachModal recovery', () => {
  it('shows retry when the asset picker query fails', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ error: 'asset catalog unavailable' }), { status: 503 }),
    )

    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <ProjectAssetAttachModal
          open
          onClose={() => undefined}
          project={{ id: 'project-1', assets: [] } as never}
          onUpdated={() => undefined}
        />
      </QueryClientProvider>,
    )

    expect(await screen.findByTestId('project-asset-picker-query-error')).toHaveTextContent(
      '项目数据暂时不可用。',
    )
    expect(screen.getByRole('button', { name: '重试加载' })).toBeInTheDocument()
  })
})
