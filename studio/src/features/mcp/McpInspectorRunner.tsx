import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Copy, Loader2, Play, Shield, Terminal } from 'lucide-react'
import { callMcpJsonRpc } from '../../api/endpoints/mcp'
import type {
  MCPPromptDTO,
  MCPResourceDTO,
  MCPStatusResponse,
  MCPToolDetailDTO,
} from '../../api/types.gen'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { buildDefaultToolArgs } from './mcpDefaults'

interface McpInspectorRunnerProps {
  status?: MCPStatusResponse
}

type InspectorKind = 'tools' | 'resources' | 'prompts'

export function McpInspectorRunner({ status }: McpInspectorRunnerProps) {
  const { t } = useI18n()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)

  const [kind, setKind] = useState<InspectorKind>('tools')
  const [selectedName, setSelectedName] = useState('')
  const [argsJson, setArgsJson] = useState('{}')
  const [calling, setCalling] = useState(false)
  const [lastLatency, setLastLatency] = useState<number | null>(null)
  const [responseJson, setResponseJson] = useState('')
  const [error, setError] = useState('')
  const [copiedResp, setCopiedResp] = useState(false)

  const resourcesQuery = useQuery({
    queryKey: ['mcpResourcesList'],
    queryFn: async ({ signal }) => {
      const { response } = await callMcpJsonRpc('resources/list', {}, signal)
      const res = response.result as { resources?: MCPResourceDTO[] } | undefined
      return res?.resources ?? []
    },
    enabled: kind === 'resources',
    staleTime: 30_000,
  })

  const promptsQuery = useQuery({
    queryKey: ['mcpPromptsList'],
    queryFn: async ({ signal }) => {
      const { response } = await callMcpJsonRpc('prompts/list', {}, signal)
      const res = response.result as { prompts?: MCPPromptDTO[] } | undefined
      return res?.prompts ?? []
    },
    enabled: kind === 'prompts',
    staleTime: 30_000,
  })

  const tools = useMemo<MCPToolDetailDTO[]>(() => status?.tools ?? [], [status?.tools])
  const resources = useMemo<MCPResourceDTO[]>(() => resourcesQuery.data ?? [], [resourcesQuery.data])
  const prompts = useMemo<MCPPromptDTO[]>(() => promptsQuery.data ?? [], [promptsQuery.data])

  const activeTool = tools.find((item) => item.name === selectedName) ?? tools[0]
  const activeResource = resources.find((item) => item.uri === selectedName) ?? resources[0]
  const activePrompt = prompts.find((item) => item.name === selectedName) ?? prompts[0]

  const selectTool = (tool: MCPToolDetailDTO) => {
    setSelectedName(tool.name)
    setArgsJson(buildDefaultToolArgs(tool))
    setError('')
  }

  const selectResource = (res: MCPResourceDTO) => {
    setSelectedName(res.uri)
    setArgsJson(JSON.stringify({ uri: res.uri }, null, 2))
    setError('')
  }

  const selectPrompt = (prompt: MCPPromptDTO) => {
    setSelectedName(prompt.name)
    const argObj: Record<string, string> = {}
    for (const arg of prompt.arguments ?? []) {
      argObj[arg.name] = ''
    }
    setArgsJson(JSON.stringify(argObj, null, 2))
    setError('')
  }

  const handleRun = async () => {
    if (calling) return
    setError('')
    let parsedArgs: Record<string, unknown> = {}
    if (argsJson.trim()) {
      try {
        const parsed = JSON.parse(argsJson) as unknown
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new Error('Arguments must be a JSON object')
        }
        parsedArgs = parsed as Record<string, unknown>
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
        return
      }
    }

    setCalling(true)
    try {
      let rpcMethod = 'tools/call'
      let rpcParams: Record<string, unknown> = {}
      if (kind === 'tools' && activeTool) {
        rpcMethod = 'tools/call'
        rpcParams = { name: activeTool.name, arguments: parsedArgs }
      } else if (kind === 'resources' && activeResource) {
        rpcMethod = 'resources/read'
        rpcParams = { uri: (parsedArgs.uri as string) || activeResource.uri }
      } else if (kind === 'prompts' && activePrompt) {
        rpcMethod = 'prompts/get'
        rpcParams = { name: activePrompt.name, arguments: parsedArgs }
      }

      const { response, latencyMs } = await callMcpJsonRpc(rpcMethod, rpcParams)
      setLastLatency(latencyMs)
      setResponseJson(JSON.stringify(response, null, 2))
      void qc.invalidateQueries({ queryKey: queryKeys.mcpStatus })
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setCalling(false)
    }
  }

  const handleCopyResponse = async () => {
    if (!responseJson) return
    await host.copyText(responseJson)
    setCopiedResp(true)
    setTimeout(() => setCopiedResp(false), 1500)
    pushToast({ tone: 'success', title: t('designer.copied') })
  }

  return (
    <div data-testid="mcp-inspector-runner" className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      {/* Left Explorer */}
      <div className="space-y-3 lg:col-span-5">
        <div className="grid grid-cols-3 gap-1 rounded-2xl bg-[var(--bg-well)] p-1 text-[11px]">
          <button
            type="button"
            data-testid="mcp-kind-tools"
            onClick={() => {
              setKind('tools')
              setSelectedName('')
            }}
            className={`rounded-xl px-2 py-1 font-medium cursor-pointer ${
              kind === 'tools'
                ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {t('mcp.toolsSection', { count: tools.length })}
          </button>
          <button
            type="button"
            data-testid="mcp-kind-resources"
            onClick={() => {
              setKind('resources')
              setSelectedName('')
            }}
            className={`rounded-xl px-2 py-1 font-medium cursor-pointer ${
              kind === 'resources'
                ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {t('mcp.resourcesSection', { count: status?.resources_count ?? resources.length })}
          </button>
          <button
            type="button"
            data-testid="mcp-kind-prompts"
            onClick={() => {
              setKind('prompts')
              setSelectedName('')
            }}
            className={`rounded-xl px-2 py-1 font-medium cursor-pointer ${
              kind === 'prompts'
                ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {t('mcp.promptsSection', { count: status?.prompts_count ?? prompts.length })}
          </button>
        </div>

        <div className="max-h-[340px] space-y-1.5 overflow-y-auto pr-1">
          {kind === 'tools' &&
            tools.map((tool) => {
              const active = activeTool?.name === tool.name
              return (
                <button
                  key={tool.name}
                  type="button"
                  data-testid={`mcp-tool-item-${tool.name}`}
                  onClick={() => selectTool(tool)}
                  className={`flex w-full flex-col gap-1 rounded-2xl p-3 text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--bg-active)] ring-1 ring-[var(--border-strong)]'
                      : 'bg-[var(--bg-well)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-mono text-[11px] font-semibold text-[var(--text-primary)]">
                      {tool.name}
                    </span>
                    <Badge tone={tool.read_only === false ? 'amber' : 'emerald'}>
                      {tool.read_only === false ? t('mcp.writeGuardedBadge') : t('mcp.readOnlyBadge')}
                    </Badge>
                  </div>
                  <p className="line-clamp-2 text-[10.5px] text-[var(--text-secondary)]">
                    {tool.description}
                  </p>
                </button>
              )
            })}

          {kind === 'resources' &&
            resources.map((res) => (
              <button
                key={res.uri}
                type="button"
                data-testid={`mcp-resource-item-${res.uri}`}
                onClick={() => selectResource(res)}
                className={`flex w-full flex-col gap-1 rounded-2xl p-3 text-left transition-colors cursor-pointer ${
                  activeResource?.uri === res.uri
                    ? 'bg-[var(--bg-active)] ring-1 ring-[var(--border-strong)]'
                    : 'bg-[var(--bg-well)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <span className="truncate font-mono text-[11px] font-semibold text-[var(--pal-sky)]">
                  {res.uri}
                </span>
                <span className="text-[10.5px] text-[var(--text-secondary)]">
                  {res.description || res.name}
                </span>
              </button>
            ))}

          {kind === 'prompts' &&
            prompts.map((pr) => (
              <button
                key={pr.name}
                type="button"
                data-testid={`mcp-prompt-item-${pr.name}`}
                onClick={() => selectPrompt(pr)}
                className={`flex w-full flex-col gap-1 rounded-2xl p-3 text-left transition-colors cursor-pointer ${
                  activePrompt?.name === pr.name
                    ? 'bg-[var(--bg-active)] ring-1 ring-[var(--border-strong)]'
                    : 'bg-[var(--bg-well)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <span className="truncate font-mono text-[11px] font-semibold text-[var(--pal-violet)]">
                  {pr.name}
                </span>
                {pr.description && (
                  <span className="line-clamp-2 text-[10.5px] text-[var(--text-secondary)]">
                    {pr.description}
                  </span>
                )}
              </button>
            ))}
        </div>
      </div>

      {/* Right JSON-RPC Runner */}
      <div className="flex flex-col gap-3 rounded-2xl bg-[var(--bg-well)] p-4 lg:col-span-7">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 font-mono text-xs font-semibold text-[var(--text-primary)]">
              <Terminal className="h-3.5 w-3.5 text-[var(--pal-amber)]" />
              <span className="truncate">
                {kind === 'tools'
                  ? activeTool?.name || 'tools/call'
                  : kind === 'resources'
                    ? activeResource?.uri || 'resources/read'
                    : activePrompt?.name || 'prompts/get'}
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
              {kind === 'tools'
                ? activeTool?.description
                : kind === 'resources'
                  ? activeResource?.description
                  : activePrompt?.description}
            </p>
          </div>
          {activeTool && kind === 'tools' && activeTool.read_only === false && (
            <Badge tone="amber">
              <Shield className="h-3 w-3" />
              {t('mcp.writeGuardedBadge')}
            </Badge>
          )}
        </div>

        <div className="space-y-1">
          <label htmlFor="mcp-args-json" className="block text-[10.5px] font-medium text-[var(--text-secondary)]">
            {t('mcp.argsJsonLabel')}
          </label>
          <textarea
            id="mcp-args-json"
            data-testid="mcp-args-textarea"
            rows={5}
            value={argsJson}
            onChange={(e) => setArgsJson(e.target.value)}
            className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3 font-mono text-[11px] text-[var(--text-primary)]"
          />
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-[10px] text-[var(--text-muted)]">
            POST {status?.http_endpoint || '/api/v1/mcp'}
          </span>
          <Button
            variant="primary"
            size="sm"
            data-testid="mcp-run-call-btn"
            disabled={calling}
            onClick={() => void handleRun()}
          >
            {calling ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
            <span>{calling ? t('mcp.runningCall') : t('mcp.runCall')}</span>
          </Button>
        </div>

        {error && (
          <div className="rounded-xl bg-[var(--danger-bg)] px-3 py-2 text-[11px] text-[var(--danger)]">
            {error}
          </div>
        )}

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-[10.5px]">
            <span className="font-medium text-[var(--text-secondary)]">
              {t('mcp.responseTitle')}
              {lastLatency !== null ? ` · ${lastLatency}ms` : ''}
            </span>
            {responseJson && (
              <Button variant="ghost" size="xs" onClick={() => void handleCopyResponse()}>
                {copiedResp ? <Check className="h-3 w-3 text-[var(--emerald)]" /> : <Copy className="h-3 w-3" />}
                <span>{copiedResp ? t('designer.copied') : t('markdown.copyCode')}</span>
              </Button>
            )}
          </div>
          <pre
            data-testid="mcp-response-output"
            className="max-h-52 min-h-[120px] overflow-auto whitespace-pre-wrap break-words rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3 font-mono text-[11px] leading-relaxed text-[var(--text-primary)]"
          >
            {responseJson || '// JSON-RPC 2.0 response will appear here'}
          </pre>
        </div>
      </div>
    </div>
  )
}
