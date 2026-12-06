import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { host } from '../host'
import { setStudioLocale } from '../i18n'
import { createStudioQueryClient } from '../state/queryClient'
import { UtilityDrawer } from './UtilityDrawer'

beforeEach(() => {
  setStudioLocale('en')
})

afterEach(() => {
  cleanup()
  setStudioLocale('zh-CN')
  vi.restoreAllMocks()
})

describe('UtilityDrawer MCP status card, config copy & session lock/logout', () => {
  it('renders live MCP tool count/stats, copies MCP config JSON, and locks session via POST /api/v1/auth/logout', async () => {
    const copySpy = vi.spyOn(host, 'copyText').mockResolvedValue(undefined)
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      if (url === '/api/v1/mcp/status') {
        return new Response(
          JSON.stringify({
            ready: true,
            transport: 'stdio',
            command: 'weft',
            args: ['mcp'],
            tool_count: 6,
            tools: [
              { name: 'weft_search_assets', description: 'Search vault assets' },
              { name: 'weft_get_kit', description: 'Get subject kit bindings' },
            ],
            vault_asset_count: 42,
            kit_count: 4,
            repo_count: 2,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url === '/api/v1/auth/logout' && init?.method === 'POST') {
        return new Response(
          JSON.stringify({ auth_required: true, authenticated: false, readonly_mode: false }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } })
    })

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <UtilityDrawer
            open
            onClose={vi.fn()}
            onOpenGitDiff={vi.fn()}
            activeRepoId="official"
            authStatus={{ auth_required: true, authenticated: true, readonly_mode: false }}
            repoStatus={{
              repo_id: 'official',
              display_label: 'Official',
              catalog_exists: true,
              solution_count: 8,
              git_branch: 'main',
              git_dirty: false,
              validation_ok: true,
            }}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    // MCP Card hydrates from GET /api/v1/mcp/status
    await waitFor(() => {
      const mcpCard = screen.getByTestId('utility-mcp-card')
      expect(mcpCard).toHaveTextContent('MCP Ready · 6 tools · stdio')
      expect(mcpCard).toHaveTextContent('42 assets · 4 kits · 2 repos')
      expect(mcpCard).toHaveTextContent('weft_search_assets')
    })

    // Copy MCP Config JSON
    fireEvent.click(screen.getByTestId('utility-copy-mcp-btn'))
    await waitFor(() => {
      expect(copySpy).toHaveBeenCalledWith(JSON.stringify({ command: 'weft', args: ['mcp'] }, null, 2))
    })

    // Lock unlocked session via POST /api/v1/auth/logout
    fireEvent.click(screen.getByTestId('utility-lock-btn'))
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        '/api/v1/auth/logout',
        expect.objectContaining({ method: 'POST' }),
      )
    })
  })
})
