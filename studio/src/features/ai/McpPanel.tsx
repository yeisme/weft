import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Copy, Play } from 'lucide-react'
import { callMcpJsonRpc, getMCPStatus } from '../../api/endpoints/mcp'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'

const FALLBACK_SNIPPETS: Record<string, string> = {
  claude: 'claude mcp add weft -- weft mcp --allow-write',
  cursor: JSON.stringify({ mcpServers: { weft: { command: 'weft', args: ['mcp', '--allow-write'] } } }, null, 2),
  codex: 'codex mcp add weft -- weft mcp --allow-write',
  agy: 'weft mcp setup --client agy --allow-write',
  http: 'POST http://127.0.0.1:18990/api/v1/mcp',
}

export function McpPanel() {
  const { t } = useI18n()
  const pushToast = useUIStore((s) => s.pushToast)

  const [clientTab, setClientTab] = useState<'claude' | 'cursor' | 'codex' | 'agy' | 'http'>('claude')
  const [rpcMethod, setRpcMethod] = useState('tools/list')
  const [rpcParams, setRpcParams] = useState('{}')
  const [rpcOutput, setRpcOutput] = useState<string>('')
  const [rpcMs, setRpcMs] = useState<number | null>(null)
  const [running, setRunning] = useState(false)

  const mcpQuery = useQuery({
    queryKey: queryKeys.mcpStatus,
    queryFn: ({ signal }) => getMCPStatus(signal),
    staleTime: 20_000,
  })

  const status = mcpQuery.data
  const snippets = status?.client_snippets ?? FALLBACK_SNIPPETS
  const activeSnippet = snippets[clientTab] ?? FALLBACK_SNIPPETS[clientTab]
  const tools = status?.tools ?? []

  const handleRunRpc = async () => {
    setRunning(true)
    try {
      const parsed = rpcParams.trim() ? (JSON.parse(rpcParams) as Record<string, unknown>) : undefined
      const { response, latencyMs } = await callMcpJsonRpc(rpcMethod, parsed)
      setRpcMs(latencyMs)
      setRpcOutput(JSON.stringify(response, null, 2))
    } catch (err) {
      setRpcOutput(err instanceof Error ? err.message : String(err))
    } finally {
      setRunning(false)
    }
  }

  return (
    <div className="space-y-5 text-xs">
      {/* 1-Click Client Setup */}
      <div className="rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)] p-4">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="font-semibold text-[var(--ink)]">{t('ai.mcpClients')}</div>
            <div className="font-mono text-[10px] text-[var(--ink-3)]">
              MCP {status?.protocol_version ?? '2024-11-05'} · {status?.http_endpoint ?? '/api/v1/mcp'}
            </div>
          </div>
          <div className="flex items-center gap-1 rounded-[5px] border border-[var(--line)] bg-[var(--bg-rail)] p-0.5 text-[11px]">
            {(['claude', 'cursor', 'codex', 'agy', 'http'] as const).map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setClientTab(c)}
                className={`rounded-[4px] px-2 py-0.5 uppercase cursor-pointer ${
                  clientTab === c
                    ? 'bg-[var(--bg-surface)] font-medium text-[var(--ink)]'
                    : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
                }`}
              >
                {c}
              </button>
            ))}
          </div>
        </div>
        <div className="relative rounded-[6px] border border-[var(--line)] bg-[var(--bg-canvas)] p-3">
          <pre className="overflow-x-auto font-mono text-[11px] leading-relaxed text-[var(--ink)]">
            {activeSnippet}
          </pre>
          <Button
            size="xs"
            variant="secondary"
            className="absolute right-2 top-2"
            onClick={async () => {
              await host.copyText(activeSnippet)
              pushToast({ tone: 'success', title: t('common.copied') })
            }}
          >
            <Copy className="h-3 w-3" />
            <span>{t('common.copy')}</span>
          </Button>
        </div>
      </div>

      {/* 10 Tools Catalog */}
      <div className="rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)]">
        <div className="border-b border-[var(--line)] px-4 py-2 font-semibold text-[var(--ink)]">
          {t('ai.mcpTools', { count: status?.tool_count ?? tools.length })}
        </div>
        <div className="grid grid-cols-1 divide-y divide-[var(--line)] md:grid-cols-2 md:divide-x">
          {tools.map((tool) => (
            <div key={tool.name} className="flex items-start justify-between gap-2 px-4 py-2.5">
              <div className="min-w-0">
                <div className="font-mono text-[11px] font-medium text-[var(--ink)]">{tool.name}</div>
                <div className="mt-0.5 text-[11px] text-[var(--ink-2)]">{tool.description}</div>
              </div>
              <Badge tone={tool.read_only ? 'ok' : 'star'}>
                {tool.read_only ? t('ai.mcpReadOnly') : t('ai.mcpWriteGuarded')}
              </Badge>
            </div>
          ))}
        </div>
      </div>

      {/* Live JSON-RPC Tester */}
      <div className="rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)] p-4 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-[var(--ink)]">{t('ai.mcpTester')}</span>
          {rpcMs !== null && (
            <span className="font-mono text-[10px] tabular-nums text-[var(--ink-3)]">{rpcMs}ms</span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <CustomSelect
            value={rpcMethod}
            onChange={setRpcMethod}
            className="w-48"
            ariaLabel="MCP JSON-RPC method"
            options={[
              { value: 'tools/list', label: 'tools/list' },
              { value: 'resources/list', label: 'resources/list' },
              { value: 'prompts/list', label: 'prompts/list' },
              { value: 'tools/call', label: 'tools/call' },
              { value: 'ping', label: 'ping' },
            ]}
          />
          <Button variant="primary" size="sm" disabled={running} onClick={() => void handleRunRpc()}>
            <Play className="h-3 w-3" />
            <span>{t('ai.mcpRunRpc')}</span>
          </Button>
        </div>
        <textarea
          rows={3}
          value={rpcParams}
          onChange={(e) => setRpcParams(e.target.value)}
          className="w-full rounded-[6px] border border-[var(--line)] bg-[var(--bg-canvas)] p-2 font-mono text-[11px] text-[var(--ink)] focus:border-[var(--line-strong)] focus:outline-none"
        />
        {rpcOutput && (
          <pre
            data-testid="mcp-rpc-output"
            className="max-h-64 overflow-auto rounded-[6px] border border-[var(--line)] bg-[var(--bg-canvas)] p-3 font-mono text-[11px] text-[var(--ink-2)]"
          >
            {rpcOutput}
          </pre>
        )}
      </div>
    </div>
  )
}
