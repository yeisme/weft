import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Check, Copy, Play, Terminal } from 'lucide-react'
import { callMcpJsonRpc, getMCPStatus } from '../../api/endpoints/mcp'
import { formatActionError } from '../../api/errorMessage'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'

interface McpClientCardDef {
  id: 'claude' | 'cursor' | 'windsurf' | 'antigravity' | 'codex'
  name: string
  monogram: string
  format: 'JSON' | 'TOML'
  configPath: string
  snippetKey?: string
  defaultConfig: string
}

const STANDARD_MCP_JSON = JSON.stringify(
  {
    mcpServers: {
      weft: {
        command: 'weft',
        args: ['mcp', '--allow-write'],
      },
    },
  },
  null,
  2,
)

const CODEX_TOML_CONFIG = `[mcp_servers.weft]
command = "weft"
args = ["mcp", "--allow-write"]`

const MCP_CLIENT_CARDS: readonly McpClientCardDef[] = [
  {
    id: 'claude',
    name: 'Claude Desktop',
    monogram: 'CD',
    format: 'JSON',
    configPath: 'claude_desktop_config.json',
    defaultConfig: STANDARD_MCP_JSON,
  },
  {
    id: 'cursor',
    name: 'Cursor',
    monogram: 'CU',
    format: 'JSON',
    configPath: '.cursor/mcp.json',
    snippetKey: 'cursor',
    defaultConfig: STANDARD_MCP_JSON,
  },
  {
    id: 'windsurf',
    name: 'Windsurf',
    monogram: 'WS',
    format: 'JSON',
    configPath: '~/.codeium/windsurf/mcp_config.json',
    defaultConfig: STANDARD_MCP_JSON,
  },
  {
    id: 'antigravity',
    name: 'Antigravity',
    monogram: 'AG',
    format: 'JSON',
    configPath: '~/.gemini/antigravity/mcp_config.json',
    defaultConfig: STANDARD_MCP_JSON,
  },
  {
    id: 'codex',
    name: 'Codex CLI',
    monogram: 'CX',
    format: 'TOML',
    configPath: '~/.codex/config.toml',
    defaultConfig: CODEX_TOML_CONFIG,
  },
]

export function McpPanel() {
  const { t } = useI18n()
  const pushToast = useUIStore((s) => s.pushToast)

  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [rpcMethod, setRpcMethod] = useState('tools/list')
  const [rpcParams, setRpcParams] = useState('{}')
  const [rpcOutput, setRpcOutput] = useState<string>('')
  const [rpcMs, setRpcMs] = useState<number | null>(null)
  const [running, setRunning] = useState(false)

  const mcpQuery = useQuery({
    queryKey: queryKeys.mcpStatus,
    queryFn: ({ signal }) => getMCPStatus(signal),
    staleTime: 20_000,
    retry: false,
  })

  const status = mcpQuery.data
  const serverSnippets = status?.client_snippets ?? {}
  const tools = status?.tools ?? []

  const resolveCardConfig = (card: McpClientCardDef): string => {
    if (card.snippetKey && serverSnippets[card.snippetKey]) {
      return serverSnippets[card.snippetKey]
    }
    return card.defaultConfig
  }

  const handleCopyConfig = async (card: McpClientCardDef) => {
    try {
      await host.copyText(resolveCardConfig(card))
      setCopiedId(card.id)
      pushToast({ tone: 'success', title: `${card.name} · ${t('common.copied')}` })
      setTimeout(() => {
        setCopiedId((curr) => (curr === card.id ? null : curr))
      }, 1800)
    } catch (err) {
      pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
    }
  }

  const handleRunRpc = async () => {
    setRunning(true)
    try {
      const parsed = rpcParams.trim() ? (JSON.parse(rpcParams) as Record<string, unknown>) : undefined
      const { response, latencyMs } = await callMcpJsonRpc(rpcMethod, parsed)
      setRpcMs(latencyMs)
      setRpcOutput(JSON.stringify(response, null, 2))
    } catch (err) {
      const formatted = formatActionError(err, t('common.actionFailed'))
      setRpcMs(null)
      setRpcOutput(formatted.description ? `${formatted.title}: ${formatted.description}` : formatted.title)
    } finally {
      setRunning(false)
    }
  }

  return (
    <div className="l8-ai-mcp-root space-y-5 text-xs">
      {/* 5 Visual MCP Client One-Click Config Cards */}
      {/* Leaf container: the card columns follow the page column (window - rails - drawer), not the
          window. A card needs ~220px (monogram + name + format badge + 10px JSON preview), so two
          columns from 448px and three from 672px. */}
      <div className="@container space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="font-semibold text-[var(--ink)]">{t('ai.mcpClients')}</div>
            <div className="mt-0.5 text-[11px] text-[var(--ink-2)]">
              {t('ai.mcpConfigSubtitle')} · MCP {status?.protocol_version ?? t('ai.dataUnavailable')} ·{' '}
              <span className="font-mono text-[10px] text-[var(--ink-3)]">
                {status?.http_endpoint ?? t('ai.dataUnavailable')}
              </span>
            </div>
          </div>
        </div>
        {mcpQuery.isError && (
          <div
            data-testid="mcp-status-query-error"
            role="status"
            className="flex items-center gap-2 rounded-[10px] border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-3 py-2 text-[11px] text-[var(--danger)]"
          >
            <span className="min-w-0 flex-1">{t('ai.dataUnavailable')}</span>
            <button
              type="button"
              className="cursor-pointer font-medium underline underline-offset-2"
              onClick={() => void mcpQuery.refetch()}
            >
              {t('ai.retryData')}
            </button>
          </div>
        )}

        <div
          data-testid="mcp-client-cards"
          className="grid grid-cols-1 gap-3 @md:grid-cols-2 @2xl:grid-cols-3"
        >
          {MCP_CLIENT_CARDS.map((card) => {
            const configText = resolveCardConfig(card)
            const isCopied = copiedId === card.id
            return (
              <div
                key={card.id}
                data-testid={`mcp-client-card-${card.id}`}
                className="weft-card-interactive flex flex-col justify-between gap-2.5 rounded-[14px] bg-[var(--bg-surface)] p-3.5"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] border border-[var(--line)] bg-[var(--bg-canvas)] font-mono text-[10px] font-semibold text-[var(--ink)]">
                        {card.monogram}
                      </span>
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-[var(--ink)]" title={card.name}>
                          {card.name}
                        </div>
                        <div className="truncate font-mono text-[10px] text-[var(--ink-3)]" title={card.configPath}>
                          {card.configPath}
                        </div>
                      </div>
                    </div>
                    <Badge tone="neutral" className="shrink-0 whitespace-nowrap">
                      {card.format}
                    </Badge>
                  </div>

                  <pre className="l8-mcp-code-well max-h-24 overflow-auto rounded-[10px] border border-[var(--line)] bg-[var(--bg-canvas)] p-2.5 font-mono text-[10px] leading-relaxed text-[var(--ink-2)]">
                    {configText}
                  </pre>
                </div>

                <Button
                  size="xs"
                  variant={isCopied ? 'primary' : 'secondary'}
                  data-testid={`mcp-copy-${card.id}`}
                  onClick={() => void handleCopyConfig(card)}
                  className="w-full"
                >
                  {isCopied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  <span>{isCopied ? t('ai.mcpCopiedConfig') : t('ai.mcpCopyConfig')}</span>
                </Button>
              </div>
            )
          })}
        </div>
      </div>

      {/* MCP 2.0 Tools Catalog: two columns once each tool row (name + description + badge) has ~256px */}
      <div className="@container rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)]">
        <div className="flex items-center gap-2 border-b border-[var(--line)] px-4 py-2.5 font-semibold text-[var(--ink)]">
          <Terminal className="h-3.5 w-3.5 text-[var(--ink-2)]" />
          <span>{t('ai.mcpTools', { count: status ? status.tool_count ?? tools.length : 0 })}</span>
        </div>
        {mcpQuery.isError ? (
          <div className="px-4 py-6 text-center text-[11px] text-[var(--ink-3)]">
            {t('ai.dataUnavailable')}
          </div>
        ) : (
          <div className="grid grid-cols-1 divide-y divide-[var(--line)] @lg:grid-cols-2 @lg:divide-x">
            {tools.map((tool) => (
              <div key={tool.name} className="flex items-start justify-between gap-2 px-4 py-2.5">
                <div className="min-w-0">
                  <div className="font-mono text-[11px] font-medium text-[var(--ink)]">{tool.name}</div>
                  <div className="mt-0.5 text-[11px] text-[var(--ink-2)]">{tool.description}</div>
                </div>
                <Badge
                  tone={tool.read_only ? 'ok' : 'star'}
                  className="shrink-0 whitespace-nowrap"
                >
                  {tool.read_only ? t('ai.mcpReadOnly') : t('ai.mcpWriteGuarded')}
                </Badge>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Live JSON-RPC Tester */}
      <div className="space-y-2.5 rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)] p-4">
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
          <Button
            variant="primary"
            size="sm"
            disabled={running || mcpQuery.isError}
            onClick={() => void handleRunRpc()}
          >
            <Play className="h-3 w-3" />
            <span>{t('ai.mcpRunRpc')}</span>
          </Button>
        </div>
        <textarea
          rows={3}
          value={rpcParams}
          onChange={(e) => setRpcParams(e.target.value)}
          className="w-full rounded-[10px] border border-[var(--line)] bg-[var(--bg-canvas)] p-2.5 font-mono text-[11px] text-[var(--ink)] focus:border-[var(--line-strong)] focus:outline-none"
        />
        {rpcOutput && (
          <pre
            data-testid="mcp-rpc-output"
            className="max-h-64 overflow-auto rounded-[10px] border border-[var(--line)] bg-[var(--bg-canvas)] p-3 font-mono text-[11px] text-[var(--ink-2)]"
          >
            {rpcOutput}
          </pre>
        )}
      </div>
    </div>
  )
}
