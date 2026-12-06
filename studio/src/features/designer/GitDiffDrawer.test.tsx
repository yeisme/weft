import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { GitDiffDrawer } from './GitDiffDrawer'

afterEach(() => {
  cleanup()
  setStudioLocale('zh-CN')
  vi.restoreAllMocks()
})

describe('GitDiffDrawer diff viewer, history timeline & safe local commit', () => {
  it('renders repo diff files, colorized diff lines, commits locally, and switches to history', async () => {
    setStudioLocale('en')
    const calls: Array<{ url: string; method?: string; body?: string }> = []

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      calls.push({ url, method: init?.method, body: init?.body ? String(init.body) : undefined })

      if (url.includes('/diff')) {
        return new Response(
          JSON.stringify({
            repo_id: 'official',
            branch: 'main',
            files: [{ rel_path: 'packages/image/demo/prompts/main.en.md', status: 'M', additions: 3, deletions: 1 }],
            diff: 'diff --git a/main.en.md b/main.en.md\n@@ -1,2 +1,4 @@\n-old line\n+new line',
            truncated: false,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.includes('/commit') && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            ok: true,
            commit_hash: 'abcdef1234567890',
            short_hash: 'abcdef1',
            branch: 'main',
            committed_files: ['packages/image/demo/prompts/main.en.md'],
            validated: true,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.includes('/history')) {
        return new Response(
          JSON.stringify({
            repo_id: 'official',
            commits: [
              {
                hash: 'abcdef1234567890',
                short_hash: 'abcdef1',
                author: 'Weft Studio',
                authored_at: '2026-12-06T12:00:00Z',
                subject: 'refine portrait lighting',
                files: ['packages/image/demo/prompts/main.en.md'],
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } })
    })

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <GitDiffDrawer
          open
          repoId="official"
          path="packages/image/demo"
          onClose={vi.fn()}
        />
      </QueryClientProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('git-diff-viewer')).toHaveTextContent('+new line')
    })

    const msgInput = screen.getByPlaceholderText(/commit message/i)
    fireEvent.change(msgInput, { target: { value: 'refine portrait lighting' } })
    fireEvent.click(screen.getByRole('button', { name: /commit locally/i }))

    await waitFor(() => {
      expect(screen.getByTestId('git-history-list')).toHaveTextContent('refine portrait lighting')
      expect(screen.getByTestId('git-history-list')).toHaveTextContent('abcdef1')
    })

    const commitCall = calls.find((c) => c.url.includes('/commit'))
    expect(commitCall).toBeDefined()
    expect(JSON.parse(commitCall!.body!)).toEqual({
      message: 'refine portrait lighting',
      paths: ['packages/image/demo'],
      validate: true,
    })
  })
})
