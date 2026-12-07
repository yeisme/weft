import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Activity, Check, Copy, Plug, Server, Terminal } from 'lucide-react'
import { getMCPStatus } from '../../api/endpoints/mcp'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { McpInspectorRunner } from './McpInspectorRunner'
import { MCP_CLIENT_TABS, resolveClientSnippet, type McpClientKind } from './mcpDefaults'

interface McpHubPanelProps {
  open: boolean
  onClose: () => void
}

type HubTab = 'clients' | 'inspector' | 'telemetry'

export function McpHubPanel({ open, onClose }: McpHubPanelProps) {
  const { t } = useI18n()
  const pushToast = useUIStore((s) => s.pushToast)

  const [hubTab, setHubTab] = useState<HubTab>('inspector')
  const [clientTab, setClientTab] = useState<McpClientKind>('claude')
  const [copiedClient, setCopiedClient] = useState(false)

  const statusQuery = useQuery({
    queryKey: queryKeys.mcpStatus,
    queryFn: ({ signal }) => getMCPStatus(signal),
    enabled: open,
    staleTime: 10_000,
  })

  const status = statusQuery.data
  const snippet = resolveClientSnippet(clientTab, status)
  const recentCalls = status?.recent_calls ?? []

  const handleCopySnippet = async () => {
    await host.copyText(snippet)
    setCopiedClient(true)
    setTimeout(() => setCopiedClient(false), 1600)
    pushToast({ tone: 'success', title: t('mcp.copiedSnippet') })
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      widthClass="max-w-5xl"
      title={t('mcp.hubTitle')}
      subtitle={t('mcp.hubSubtitle')}
    >
      <div data-testid="mcp-hub-panel" className="space-y-4 text-xs">
        {/* Top Status Bar & Section Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-full bg-[var(--bg-well)] p-1">
            {(
              [
                ['inspector', Terminal, t('mcp.tabInspector')],
                ['clients', Plug, t('mcp.tabClients')],
                ['telemetry', Activity, t('mcp.tabTelemetry')],
              ] as const
            ).map(([id, Icon, label]) => (
              <button
                key={id}
                type="button"
                data-testid={`mcp-hub-tab-${id}`}
                onClick={() => setHubTab(id)}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 font-medium transition-colors cursor-pointer ${
                  hubTab === id
                    ? 'bg-[var(--accent)] font-semibold text-[var(--accent-fg)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{label}</span>
              </button>
            ))}
          </div>

          {status && (
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge tone={status.ready ? 'emerald' : 'neutral'}>
                <Server className="h-3 w-3" />
                {status.tool_count} tools
              </Badge>
              {status.resources_count !== undefined && (
                <Badge tone="info">{status.resources_count} resources</Badge>
              )}
              {status.prompts_count !== undefined && (
                <Badge tone="amber">{status.prompts_count} prompts</Badge>
              )}
              {status.http_endpoint && (
                <Badge tone="neutral" className="font-mono">
                  {status.http_endpoint}
                </Badge>
              )}
            </div>
          )}
        </div>

        {/* Tab 1: Client Config Snippets */}
        {hubTab === 'clients' && (
          <div data-testid="mcp-clients-view" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {MCP_CLIENT_TABS.map((ct) => (
                  <button
                    key={ct.id}
                    type="button"
                    data-testid={`mcp-client-tab-${ct.id}`}
                    onClick={() => setClientTab(ct.id)}
                    className={`rounded-full px-3 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                      clientTab === ct.id
                        ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                        : 'bg-[var(--bg-well)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {ct.label}
                  </button>
                ))}
              </div>

              <Button
                variant="primary"
                size="xs"
                data-testid="mcp-copy-snippet-btn"
                onClick={() => void handleCopySnippet()}
              >
                {copiedClient ? (
                  <Check className="h-3 w-3 text-[var(--emerald)]" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
                <span>{copiedClient ? t('mcp.copiedSnippet') : t('mcp.copySnippet')}</span>
              </Button>
            </div>

            <pre
              data-testid="mcp-client-snippet"
              className="overflow-x-auto rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 font-mono text-[12px] leading-relaxed text-[var(--text-primary)]"
            >
              {snippet}
            </pre>

            <div className="rounded-2xl bg-[var(--bg-well)] p-3.5 font-mono text-[11px] text-[var(--text-secondary)]">
              <div># CLI Quick Commands</div>
              <div className="mt-1 text-[var(--text-primary)]">
                weft mcp setup --client {clientTab === 'http' ? 'json --http' : clientTab}
              </div>
              <div className="mt-0.5 text-[var(--text-primary)]">
                weft mcp call weft_drama_list --args &apos;{'{}'}&apos; --json
              </div>
            </div>
          </div>
        )}

        {/* Tab 2: Live Visual MCP 2.0 Inspector */}
        {hubTab === 'inspector' && <McpInspectorRunner status={status} />}

        {/* Tab 3: Recent MCP Telemetry Audit Stream */}
        {hubTab === 'telemetry' && (
          <div data-testid="mcp-telemetry-stream" className="space-y-2">
            {recentCalls.length === 0 ? (
              <div className="rounded-2xl bg-[var(--bg-well)] p-8 text-center text-[11px] text-[var(--text-muted)]">
                {t('mcp.emptyTelemetry')}
              </div>
            ) : (
              <div className="divide-y divide-[var(--border-hairline)] overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]">
                {recentCalls.map((ev) => (
                  <div
                    key={ev.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-[11px]"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <Badge tone={ev.status === 'ok' ? 'emerald' : 'danger'}>{ev.status}</Badge>
                      <span className="truncate font-mono font-medium text-[var(--text-primary)]">
                        {ev.name}
                      </span>
                      <Badge tone="neutral" className="font-mono text-[9px]">
                        {ev.kind}
                      </Badge>
                    </div>
                    <div className="flex shrink-0 items-center gap-3 font-mono text-[10px] text-[var(--text-muted)]">
                      <span>{ev.duration_ms}ms</span>
                      <span>{ev.created_at.replace('T', ' ').slice(0, 19)}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  )
}
