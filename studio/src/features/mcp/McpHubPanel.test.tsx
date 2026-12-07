import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { host } from '../../host'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { McpHubPanel } from './McpHubPanel'

const MCP_STATUS_V2 = {
  ready: true,
  transport: 'stdio',
  command: 'weft',
  args: ['mcp'],
  http_endpoint: '/api/v1/mcp',
  tool_count: 14,
  resources_count: 3,
  prompts_count: 4,
  vault_asset_count: 18,
  kit_count: 2,
  repo_count: 1,
  client_snippets: {
    claude: 'claude mcp add weft -- weft mcp',
    cursor: '{"mcpServers":{"weft":{"command":"weft","args":["mcp"]}}}',
    codex: '[mcp_servers.weft]\ncommand = "weft"',
    agy: '{"mcpServers":{"weft":{"transport":"stdio"}}}',
    http: 'POST http://127.0.0.1:4173/api/v1/mcp',
  },
  tools: [
    {
      name: 'weft_drama_list',
      description: 'List all drama projects',
      read_only: true,
      input_schema: { type: 'object', properties: {} },
    },
    {
      name: 'weft_template_translate',
      description: 'Translate a template with placeholder checks',
      read_only: false,
      input_schema: { type: 'object', properties: { dry_run: { type: 'boolean', default: true } } },
    },
  ],
  recent_calls: [
    {
      id: 'tel_1',
      kind: 'mcp_call',
      name: 'weft_drama_list',
      status: 'ok',
      duration_ms: 8,
      created_at: '2026-12-07T10:00:00Z',
    },
  ],
}

beforeEach(() => {
  setStudioLocale('zh-CN')
})

afterEach(() => {
  cleanup()
  setStudioLocale('zh-CN')
  vi.restoreAllMocks()
})

describe('McpHubPanel Visual MCP 2.0 Inspector & Client Config Hub', () => {
  it('runs live JSON-RPC calls against POST /api/v1/mcp, copies client config snippets, and renders telemetry stream', async () => {
    const copySpy = vi.spyOn(host, 'copyText').mockResolvedValue(undefined)
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      if (url === '/api/v1/mcp/status') {
        return new Response(JSON.stringify(MCP_STATUS_V2), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url === '/api/v1/mcp' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body || '{}')) as { method?: string }
        if (body.method === 'resources/list') {
          return new Response(
            JSON.stringify({
              jsonrpc: '2.0',
              id: 1,
              result: {
                resources: [
                  { uri: 'weft://overview/analytics', name: 'Overview Analytics' },
                ],
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        return new Response(
          JSON.stringify({
            jsonrpc: '2.0',
            id: 2,
            result: { content: [{ type: 'text', text: '{"projects":2}' }] },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } })
    })

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <McpHubPanel open onClose={vi.fn()} />
      </QueryClientProvider>,
    )

    // Inspector tab lists tools & runs JSON-RPC call
    await waitFor(() => {
      expect(screen.getByTestId('mcp-tool-item-weft_drama_list')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByTestId('mcp-tool-item-weft_drama_list'))
    fireEvent.click(screen.getByTestId('mcp-run-call-btn'))

    await waitFor(() => {
      expect(screen.getByTestId('mcp-response-output')).toHaveTextContent('projects')
    })
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/v1/mcp',
      expect.objectContaining({ method: 'POST' }),
    )

    // Switch to Resources tab in Inspector
    fireEvent.click(screen.getByTestId('mcp-kind-resources'))
    await waitFor(() => {
      expect(screen.getByTestId('mcp-resource-item-weft://overview/analytics')).toBeInTheDocument()
    })

    // Switch to Client Setup tab & copy Codex snippet
    fireEvent.click(screen.getByTestId('mcp-hub-tab-clients'))
    fireEvent.click(screen.getByTestId('mcp-client-tab-codex'))
    expect(screen.getByTestId('mcp-client-snippet')).toHaveTextContent('[mcp_servers.weft]')
    fireEvent.click(screen.getByTestId('mcp-copy-snippet-btn'))
    expect(copySpy).toHaveBeenCalledWith('[mcp_servers.weft]\ncommand = "weft"')

    // Switch to Telemetry audit stream tab
    fireEvent.click(screen.getByTestId('mcp-hub-tab-telemetry'))
    expect(screen.getByTestId('mcp-telemetry-stream')).toHaveTextContent('weft_drama_list')
  })
})
