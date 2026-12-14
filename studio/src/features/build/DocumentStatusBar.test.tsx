import { QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { DocumentStatusBar } from './DocumentStatusBar'

describe('DocumentStatusBar backlinks recovery', () => {
  beforeEach(() => {
    setStudioLocale('en')
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ error: 'backlinks unavailable' }), { status: 503 }),
    )
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('does not present a failed backlinks request as zero', async () => {
    const onToggleBacklinks = vi.fn()
    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <DocumentStatusBar
          doc="# Draft"
          projectId="project-1"
          linkedAssets={0}
          saveState="saved"
          outlineOpen={false}
          onToggleOutline={vi.fn()}
          backlinksOpen={false}
          onToggleBacklinks={onToggleBacklinks}
        />
      </QueryClientProvider>,
    )

    const button = await screen.findByTestId('md-status-backlinks')
    await waitFor(() => expect(button).toHaveTextContent('Backlinks unavailable'))
    expect(button).not.toHaveTextContent('0 backlinks')

    fireEvent.click(button)
    expect(onToggleBacklinks).toHaveBeenCalledTimes(1)
  })
})
