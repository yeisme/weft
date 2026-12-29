import { Fragment, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, Check, ChevronRight, Copy, Play } from 'lucide-react'
import { callMcpJsonRpc, getMCPStatus } from '../../api/endpoints/mcp'
import { formatActionError } from '../../api/errorMessage'
import { Part, Say, SetRow } from '../../components/page/Part'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import './connectPages.css'

interface McpClient {
  id: 'claude' | 'cursor' | 'windsurf' | 'antigravity' | 'codex'
  name: string
  format: 'JSON' | 'TOML'
  configPath: string
  snippetKey?: string
}

const STANDARD_MCP_JSON = JSON.stringify({ mcpServers: { weft: { command: 'weft', args: ['mcp', '--allow-write'] } } }, null, 2)

const CODEX_TOML_CONFIG = `[mcp_servers.weft]
command = "weft"
args = ["mcp", "--allow-write"]`

const CLIENTS: readonly McpClient[] = [
  { id: 'claude', name: 'Claude Desktop', format: 'JSON', configPath: 'claude_desktop_config.json' },
  { id: 'cursor', name: 'Cursor', format: 'JSON', configPath: '.cursor/mcp.json', snippetKey: 'cursor' },
  { id: 'windsurf', name: 'Windsurf', format: 'JSON', configPath: '~/.codeium/windsurf/mcp_config.json' },
  { id: 'antigravity', name: 'Antigravity', format: 'JSON', configPath: '~/.gemini/antigravity/mcp_config.json' },
  { id: 'codex', name: 'Codex CLI', format: 'TOML', configPath: '~/.codex/config.toml' },
]

const RPC_METHODS = ['tools/list', 'resources/list', 'prompts/list', 'tools/call', 'ping']
/** The list is long; this many stand there before it is asked for. */
const TOOLS_SHOWN = 6

/** This Weft as a server: whether it answers, how to point a tool at it, and what it offers. */
export function McpPanel() {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const pushToast = useUIStore((s) => s.pushToast)
  const [openId, setOpenId] = useState<string | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [allTools, setAllTools] = useState(false)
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
  const tools = status?.tools ?? []
  const count = status ? status.tool_count ?? tools.length : 0

  const configOf = (client: McpClient) => (client.snippetKey && status?.client_snippets?.[client.snippetKey]) || (client.format === 'TOML' ? CODEX_TOML_CONFIG : STANDARD_MCP_JSON)

  const copy = async (client: McpClient) => {
    try {
      await host.copyText(configOf(client))
      setCopiedId(client.id)
      pushToast({ tone: 'success', title: `${client.name} · ${t('common.copied')}` })
      setTimeout(() => setCopiedId((curr) => (curr === client.id ? null : curr)), 1800)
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
    <>
      <Part name={zh ? '状态' : 'State'}>
        {mcpQuery.isError ? (
          <Say tone="bad" role="status" testId="mcp-status-query-error" icon={<AlertTriangle size={15} aria-hidden="true" />}>
            <span>{t('ai.dataUnavailable')}</span>
            <button type="button" className="weft-tool" onClick={() => void mcpQuery.refetch()}>{t('ai.retryData')}</button>
          </Say>
        ) : (
          <SetRow name={status ? (zh ? '正在运行' : 'Running') : (zh ? '正在连接…' : 'Connecting…')}
            help={status && [zh ? `${count} 个工具` : `${count} tools`, status.protocol_version && `MCP ${status.protocol_version}`].filter(Boolean).join(' · ')}>
            {status && <code className="font-mono text-[12px]">{status.http_endpoint}</code>}
          </SetRow>
        )}
      </Part>

      <Part name={zh ? '接到别的工具' : 'Connect a tool'} testId="mcp-client-cards"
        note={zh ? '把配置复制进那个工具自己的配置文件。配置里有 --allow-write 时，它能改你的素材。' : 'Copy the settings into the tool’s own file. Where they say --allow-write, it can change your library.'}>
        {CLIENTS.map((client) => {
          const open = openId === client.id
          const copied = copiedId === client.id
          return (
            <Fragment key={client.id}>
              <div className="weft-line" data-tall="" data-testid={`mcp-client-card-${client.id}`}>
                <span className="weft-line-sign"><ChevronRight size={15} data-turn={open || undefined} aria-hidden="true" /></span>
                <div className="weft-line-words">
                  <button type="button" className="weft-line-reach" aria-expanded={open} onClick={() => setOpenId(open ? null : client.id)}>{client.name}</button>
                  <small data-wrap="" className="break-all">{client.configPath}</small>
                </div>
                <div className="weft-line-facts"><span>{client.format}</span></div>
                <div className="weft-line-acts !mr-0" data-on="">
                  <button type="button" className="weft-tool" data-testid={`mcp-copy-${client.id}`} onClick={() => void copy(client)}>
                    {copied ? <Check size={14} className="text-[var(--ok)]" /> : <Copy size={14} />}
                    <span>{copied ? t('ai.mcpCopiedConfig') : t('ai.mcpCopyConfig')}</span>
                  </button>
                </div>
              </div>
              {open && <pre className="weft-snippet" data-indent="">{configOf(client)}</pre>}
            </Fragment>
          )
        })}
      </Part>

      <Part name={zh ? '提供的工具' : 'Tools'} count={status && !mcpQuery.isError ? count : undefined}>
        {mcpQuery.isError ? <p className="weft-part-none">{t('ai.dataUnavailable')}</p>
          : !status ? <p className="weft-part-none" aria-busy="true">{zh ? '加载中…' : 'Loading…'}</p>
            : (allTools ? tools : tools.slice(0, TOOLS_SHOWN)).map((tool) => (
              <div key={tool.name} className="weft-line" data-tall="" data-still="">
                <div className="weft-line-words"><b className="weft-code-name">{tool.name}</b><small data-wrap="">{tool.description}</small></div>
                <div className="weft-line-facts"><span>{tool.read_only ? (zh ? '只读' : 'Read only') : (zh ? '会改数据' : 'Writes')}</span></div>
              </div>
            ))}
        {!mcpQuery.isError && tools.length > TOOLS_SHOWN && (
          <button type="button" className="weft-more" data-testid="mcp-tools-more" aria-expanded={allTools} onClick={() => setAllTools((now) => !now)}>
            {allTools ? (zh ? '收起' : 'Show fewer') : zh ? `全部 ${tools.length} 个工具` : `All ${tools.length} tools`}<ChevronRight size={14} aria-hidden="true" />
          </button>
        )}
        <details className="weft-opens">
          <summary className="weft-more"><Play size={14} aria-hidden="true" />{zh ? '试着调用一次' : 'Try a call'}<ChevronRight size={14} aria-hidden="true" /></summary>
          <div className="weft-opened">
            <div className="flex flex-wrap items-center gap-2">
              <CustomSelect value={rpcMethod} onChange={setRpcMethod} className="w-48" ariaLabel="MCP JSON-RPC method" options={RPC_METHODS.map((value) => ({ value, label: value }))} />
              <Button size="sm" variant="secondary" disabled={running || mcpQuery.isError} onClick={() => void handleRunRpc()}><Play className="h-3 w-3" /><span>{t('ai.mcpRunRpc')}</span></Button>
              {rpcMs !== null && <span className="text-[12px] tabular-nums text-[var(--ink-3)]">{rpcMs} ms</span>}
            </div>
            <textarea rows={3} aria-label={zh ? '参数（JSON）' : 'Parameters (JSON)'} value={rpcParams} onChange={(e) => setRpcParams(e.target.value)} className="weft-field weft-field-code mt-2" />
            {rpcOutput && <pre data-testid="mcp-rpc-output" className="weft-snippet">{rpcOutput}</pre>}
          </div>
        </details>
      </Part>
    </>
  )
}
