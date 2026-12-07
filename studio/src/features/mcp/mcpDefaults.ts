import type { MCPStatusResponse, MCPToolDetailDTO } from '../../api/types.gen'

export type McpClientKind = 'claude' | 'cursor' | 'codex' | 'agy' | 'http'

export const MCP_CLIENT_TABS: ReadonlyArray<{ id: McpClientKind; label: string }> = [
  { id: 'claude', label: 'Claude Code' },
  { id: 'cursor', label: 'Cursor' },
  { id: 'codex', label: 'Codex' },
  { id: 'agy', label: 'AGY' },
  { id: 'http', label: 'Streamable HTTP' },
]

export function resolveClientSnippet(
  client: McpClientKind,
  status?: MCPStatusResponse,
): string {
  const fromServer = status?.client_snippets?.[client]
  if (fromServer && fromServer.trim()) return fromServer

  const command = status?.command || 'weft'
  const args = status?.args?.length ? status.args : ['mcp']
  const endpoint = status?.http_endpoint || '/api/v1/mcp'

  switch (client) {
    case 'claude':
      return `claude mcp add weft -- ${command} ${args.join(' ')}`
    case 'cursor':
      return JSON.stringify(
        {
          mcpServers: {
            weft: { command, args },
          },
        },
        null,
        2,
      )
    case 'codex':
      return `[mcp_servers.weft]\ncommand = "${command}"\nargs = ${JSON.stringify(args)}`
    case 'agy':
      return JSON.stringify(
        {
          mcpServers: {
            weft: {
              command,
              args,
              transport: 'stdio',
            },
          },
        },
        null,
        2,
      )
    case 'http':
      return JSON.stringify(
        {
          url: `http://127.0.0.1:4173${endpoint}`,
          transport: 'streamable-http',
          example_request: {
            jsonrpc: '2.0',
            id: 1,
            method: 'tools/list',
          },
        },
        null,
        2,
      )
  }
}

export function buildDefaultToolArgs(tool?: MCPToolDetailDTO): string {
  if (!tool) return '{}'
  const props = (tool.input_schema as { properties?: Record<string, { type?: string; default?: unknown }> } | undefined)?.properties
  if (props && typeof props === 'object') {
    const sample: Record<string, unknown> = {}
    for (const [k, def] of Object.entries(props)) {
      if (def?.default !== undefined) sample[k] = def.default
      else if (def?.type === 'boolean') sample[k] = true
      else if (def?.type === 'integer' || def?.type === 'number') sample[k] = 10
      else if (def?.type === 'object') sample[k] = {}
      else if (def?.type === 'array') sample[k] = []
      else sample[k] = ''
    }
    if (Object.keys(sample).length > 0) {
      return JSON.stringify(sample, null, 2)
    }
  }
  return '{}'
}
