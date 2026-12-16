import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, Plug, Plus, RefreshCw, ShieldCheck, Trash2, XCircle } from 'lucide-react'
import {
  deleteMcpClient,
  listMcpClientPresets,
  listMcpClients,
  mcpClientQueryKeys,
  testMcpClient,
  upsertMcpClient,
  type ExternalMcpClientDTO,
  type ExternalMcpPresetDTO,
  type ExternalMcpTestReportDTO,
} from '../../api/endpoints/mcpClients'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { Switch } from '../../components/ui/Switch'
import { useI18nStore } from '../../i18n'
import { useUIStore } from '../../state/ui'

export function ExternalMcpPanel() {
  const locale = useI18nStore((s) => s.locale)
  const pushToast = useUIStore((s) => s.pushToast)
  const qc = useQueryClient()
  const zh = locale === 'zh-CN'

  const { data: presetsRes } = useQuery({
    queryKey: mcpClientQueryKeys.presets,
    queryFn: ({ signal }) => listMcpClientPresets(signal),
  })
  const { data: clientsRes, isLoading } = useQuery({
    queryKey: mcpClientQueryKeys.clients,
    queryFn: ({ signal }) => listMcpClients(signal),
  })

  const [showForm, setShowForm] = useState(false)
  const [transport, setTransport] = useState<'http' | 'stdio'>('http')
  const [id, setId] = useState('')
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const [command, setCommand] = useState('')
  const [argsText, setArgsText] = useState('')
  const [envText, setEnvText] = useState('')
  const [token, setToken] = useState('')
  const [testResults, setTestResults] = useState<Record<string, ExternalMcpTestReportDTO>>({})

  const clients = clientsRes?.items ?? []
  const presets = presetsRes?.items ?? []

  const refresh = () => void qc.invalidateQueries({ queryKey: mcpClientQueryKeys.clients })

  const upsertMut = useMutation({
    mutationFn: upsertMcpClient,
    onSuccess: (saved) => {
      refresh()
      setShowForm(false)
      setId(''); setName(''); setUrl(''); setCommand(''); setArgsText(''); setEnvText(''); setToken('')
      pushToast({ tone: 'success', title: zh ? `已连接外部 MCP：${saved.name}` : `Saved external MCP: ${saved.name}` })
    },
    onError: () => pushToast({ tone: 'error', title: zh ? '保存外部 MCP 失败' : 'Failed to save external MCP' }),
  })

  const deleteMut = useMutation({
    mutationFn: deleteMcpClient,
    onSuccess: () => {
      refresh()
      pushToast({ tone: 'info', title: zh ? '已移除外部 MCP 连接' : 'Removed external MCP connection' })
    },
  })

  const testMut = useMutation({
    mutationFn: testMcpClient,
    onSuccess: (rep) => {
      setTestResults((prev) => ({ ...prev, [rep.server_id]: rep }))
      pushToast({
        tone: rep.ok ? 'success' : 'error',
        title: rep.ok
          ? zh
            ? `${rep.server_id} 连通成功（发现 ${rep.tool_count} 个工具，${rep.latency_ms}ms）`
            : `${rep.server_id} connected (${rep.tool_count} tools, ${rep.latency_ms}ms)`
          : `${rep.server_id}: ${rep.error || 'failed'}`,
      })
    },
  })

  const handleAddPreset = (preset: ExternalMcpPresetDTO) => {
    upsertMut.mutate({
      id: preset.id,
      name: preset.name,
      description: preset.description,
      transport: preset.transport,
      url: preset.url,
      command: preset.command,
      args: preset.args,
      env_allowlist: preset.env_allowlist,
      preset_id: preset.id,
      enabled: true,
    })
  }

  const handleToggleEnabled = (c: ExternalMcpClientDTO, enabled: boolean) => {
    upsertMut.mutate({
      id: c.id, name: c.name, description: c.description, transport: c.transport,
      url: c.url, command: c.command, args: c.args, env_allowlist: c.env_allowlist, preset_id: c.preset_id, enabled,
    })
  }

  const handleSubmitCustom = () => {
    const cleanId = id.trim().toLowerCase()
    if (!cleanId) return
    upsertMut.mutate({
      id: cleanId,
      name: name.trim() || cleanId,
      transport,
      url: transport === 'http' ? url.trim() : undefined,
      command: transport === 'stdio' ? command.trim() : undefined,
      args:
        transport === 'stdio'
          ? argsText
              .split(/\s+/)
              .map((s) => s.trim())
              .filter(Boolean)
          : undefined,
      env_allowlist: envText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      bearer_token: token.trim() || undefined,
      enabled: true,
    })
  }

  return (
    <section
      data-testid="external-mcp-panel"
      className="mt-6 rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)] p-4 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <Plug className="h-4 w-4 text-[var(--signal)]" />
            <h3 className="text-sm font-semibold text-[var(--ink)]">
              {zh ? '外部 MCP 工具主机（Client / Host）' : 'External MCP Connections (Client / Host)'}
            </h3>
            <Badge tone="neutral">{clients.length}</Badge>
          </div>
          <p className="text-xs text-[var(--ink-2)]">
            {zh
              ? '让内置 Agent 安全调用 Figma、Stitch、Firecrawl、GitHub 等外部 MCP 工具；所有写操作在审核模式下均需确认。'
              : 'Connect Figma, Stitch, Firecrawl, GitHub & custom MCP servers to Weft Agent. All external write actions respect Approve-Before-Apply.'}
          </p>
        </div>
        <Button
          size="xs"
          variant="secondary"
          data-testid="external-mcp-add-btn"
          onClick={() => setShowForm((v) => !v)}
        >
          <Plus className="h-3.5 w-3.5" />
          <span>{zh ? '自定义连接' : 'Custom Server'}</span>
        </Button>
      </div>

      {showForm && (
        <div
          data-testid="external-mcp-form"
          className="rounded-[12px] border border-[var(--line)] bg-[var(--bg-well)] p-3 space-y-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <SegmentedPill
              size="xs"
              value={transport}
              onChange={(v) => setTransport(v as 'http' | 'stdio')}
              options={[
                { value: 'http', label: 'Streamable HTTP' },
                { value: 'stdio', label: 'Stdio Process' },
              ]}
              ariaLabel="MCP transport"
            />
            <span className="inline-flex items-center gap-1 text-[11px] text-[var(--ink-3)]">
              <ShieldCheck className="h-3.5 w-3.5 text-[var(--ok)]" />
              {zh ? '凭据仅存本地 0600 密钥库' : 'Secrets stay in local 0600 store'}
            </span>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <input
              type="text"
              placeholder="server-id (e.g. figma-local)"
              value={id}
              onChange={(e) => setId(e.target.value)}
              className="h-8 rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--ink)] outline-none"
            />
            <input
              type="text"
              placeholder={zh ? '显示名称' : 'Display name'}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="h-8 rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--ink)] outline-none"
            />
          </div>
          {transport === 'http' ? (
            <div className="grid gap-2 sm:grid-cols-2">
              <input
                type="url"
                placeholder="https://... or http://127.0.0.1:3845/mcp"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                className="h-8 rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--ink)] outline-none"
              />
              <input
                type="password"
                placeholder={zh ? 'Bearer Token（可选）' : 'Bearer Token (optional)'}
                value={token}
                onChange={(e) => setToken(e.target.value)}
                className="h-8 rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--ink)] outline-none"
              />
            </div>
          ) : (
            <div className="grid gap-2 sm:grid-cols-3">
              <input
                type="text"
                placeholder="command (e.g. npx)"
                value={command}
                onChange={(e) => setCommand(e.target.value)}
                className="h-8 rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--ink)] outline-none"
              />
              <input
                type="text"
                placeholder="args (e.g. -y firecrawl-mcp)"
                value={argsText}
                onChange={(e) => setArgsText(e.target.value)}
                className="h-8 rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--ink)] outline-none"
              />
              <input
                type="text"
                placeholder="env allowlist (COMMA,SEP)"
                value={envText}
                onChange={(e) => setEnvText(e.target.value)}
                className="h-8 rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--ink)] outline-none"
              />
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button size="xs" variant="ghost" onClick={() => setShowForm(false)}>
              {zh ? '取消' : 'Cancel'}
            </Button>
            <Button
              size="xs"
              variant="primary"
              loading={upsertMut.isPending}
              disabled={!id.trim() || (transport === 'http' ? !url.trim() : !command.trim())}
              onClick={handleSubmitCustom}
            >
              {zh ? '保存连接' : 'Save Connection'}
            </Button>
          </div>
        </div>
      )}

      {presets.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[11px] font-medium text-[var(--ink-3)]">
            {zh ? '一键接入推荐预设' : 'Curated 1-Click Presets'}
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {presets.map((p) => {
              const configured = clients.some((c) => c.id === p.id)
              return (
                <div
                  key={p.id}
                  data-testid={`external-mcp-preset-${p.id}`}
                  className="flex flex-col justify-between gap-2 rounded-[10px] border border-[var(--line)] bg-[var(--bg-well)] p-2.5"
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-medium text-[var(--ink)]">{p.name}</span>
                      <Badge tone="neutral">{p.transport.toUpperCase()}</Badge>
                    </div>
                    <p className="line-clamp-2 text-[11px] leading-relaxed text-[var(--ink-2)]">{p.description}</p>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px] text-[var(--ink-3)]">{p.category}</span>
                    <Button
                      size="xs"
                      variant={configured ? 'ghost' : 'secondary'}
                      disabled={configured || upsertMut.isPending}
                      onClick={() => handleAddPreset(p)}
                    >
                      {configured ? (zh ? '已添加' : 'Added') : zh ? '+ 接入' : '+ Connect'}
                    </Button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      <div className="space-y-2">
        <div className="text-[11px] font-medium text-[var(--ink-3)]">
          {zh ? '已配置的外部 MCP 服务器' : 'Configured External Servers'}
        </div>
        {isLoading ? (
          <div className="text-xs text-[var(--ink-3)]">{zh ? '加载中…' : 'Loading…'}</div>
        ) : clients.length === 0 ? (
          <div className="rounded-[10px] border border-[var(--line)] bg-[var(--bg-well)] p-3 text-xs text-[var(--ink-3)]">
            {zh
              ? '尚未接入外部 MCP 服务器。可点击上方推荐预设或「自定义连接」添加。'
              : 'No external MCP servers configured yet. Click a preset above or add a custom server.'}
          </div>
        ) : (
          clients.map((c) => {
            const rep = testResults[c.id]
            return (
              <div
                key={c.id}
                data-testid={`external-mcp-row-${c.id}`}
                className="rounded-[10px] border border-[var(--line)] bg-[var(--bg-well)] p-3 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-semibold text-[var(--ink)]">{c.name}</span>
                      <Badge tone="neutral">{c.transport.toUpperCase()}</Badge>
                      {c.has_secret && <Badge tone="ok">{zh ? '已配密钥' : 'Secret set'}</Badge>}
                    </div>
                    <div className="truncate font-mono text-[11px] text-[var(--ink-3)]">
                      {c.transport === 'http' ? c.url : `${c.command} ${(c.args ?? []).join(' ')}`}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Switch
                      checked={c.enabled}
                      onChange={(e) => handleToggleEnabled(c, e.target.checked)}
                      aria-label={`Toggle ${c.name}`}
                    />
                    <Button
                      size="xs"
                      variant="secondary"
                      loading={testMut.isPending && testMut.variables === c.id}
                      data-testid={`external-mcp-test-${c.id}`}
                      onClick={() => testMut.mutate(c.id)}
                    >
                      <RefreshCw className="h-3 w-3" />
                      <span>{zh ? '测试' : 'Test'}</span>
                    </Button>
                    <button
                      type="button"
                      aria-label={`Delete ${c.name}`}
                      onClick={() => deleteMut.mutate(c.id)}
                      className="rounded p-1 text-[var(--ink-3)] hover:text-[var(--danger)] cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                {rep && (
                  <div className="rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 py-2 text-[11px] space-y-1">
                    <div className="flex items-center gap-1.5 font-medium">
                      {rep.ok ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-[var(--ok)]" />
                      ) : (
                        <XCircle className="h-3.5 w-3.5 text-[var(--danger)]" />
                      )}
                      <span className="text-[var(--ink)]">
                        {rep.ok
                          ? zh
                            ? `已发现 ${rep.tool_count} 个工具 · ${rep.latency_ms}ms`
                            : `Discovered ${rep.tool_count} tools · ${rep.latency_ms}ms`
                          : rep.error}
                      </span>
                    </div>
                    {rep.tools?.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        {rep.tools.slice(0, 8).map((tool) => (
                          <Badge key={tool.full_name} tone={tool.read_only ? 'ok' : 'star'}>
                            {tool.name} {tool.read_only ? '· R' : '· W'}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )
          })
        )}
      </div>
    </section>
  )
}
