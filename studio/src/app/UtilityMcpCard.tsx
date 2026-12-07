import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Check, Copy, Server, Terminal } from 'lucide-react'
import { getMCPStatus } from '../api/endpoints/mcp'
import { Button } from '../components/ui/Button'
import { host } from '../host'
import { useI18n } from '../i18n'
import { queryKeys } from '../state/queryClient'
import { useUIStore } from '../state/ui'

interface UtilityMcpCardProps {
  enabled: boolean
}

export function UtilityMcpCard({ enabled }: UtilityMcpCardProps) {
  const { t } = useI18n()
  const pushToast = useUIStore((s) => s.pushToast)
  const setUtilityDrawerOpen = useUIStore((s) => s.setUtilityDrawerOpen)
  const setMcpHubOpen = useUIStore((s) => s.setMcpHubOpen)
  const [mcpCopied, setMcpCopied] = useState(false)

  const mcpQuery = useQuery({
    queryKey: queryKeys.mcpStatus,
    queryFn: ({ signal }) => getMCPStatus(signal),
    enabled,
    staleTime: 20_000,
  })

  const mcp = mcpQuery.data

  const handleCopyMcpConfig = async () => {
    const command = mcp?.command || 'weft'
    const args = mcp?.args?.length ? mcp.args : ['mcp']
    const payload = JSON.stringify({ command, args }, null, 2)
    await host.copyText(payload)
    setMcpCopied(true)
    setTimeout(() => setMcpCopied(false), 1800)
    pushToast({ tone: 'success', title: t('utility.mcpCopied') })
  }

  return (
    <section data-testid="utility-mcp-card" className="weft-card space-y-3 rounded-2xl p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-medium text-[var(--text-primary)]">
          <Server className="h-4 w-4 text-[var(--text-secondary)]" />
          <span>{t('utility.mcpTitle')}</span>
        </div>
        <span
          className={`h-2 w-2 rounded-full ${
            mcp?.ready ? 'bg-[var(--emerald)]' : 'bg-[var(--text-muted)]'
          }`}
        />
      </div>

      {mcp ? (
        <div className="space-y-2.5">
          <div className="text-[var(--text-primary)]">
            {t('utility.mcpReady', {
              count: mcp.tool_count,
              transport: mcp.transport || 'stdio',
            })}
          </div>
          <div className="text-[11px] text-[var(--text-secondary)]">
            {t('utility.mcpStats', {
              assets: mcp.vault_asset_count,
              kits: mcp.kit_count,
              repos: mcp.repo_count,
            })}
          </div>
          {mcp.tools?.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {mcp.tools.map((tool) => (
                <span
                  key={tool.name}
                  title={tool.description}
                  className="rounded-full bg-[var(--bg-well)] px-2.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]"
                >
                  {tool.name}
                </span>
              ))}
            </div>
          )}
        </div>
      ) : (
        <p className="text-[11px] text-[var(--text-muted)]">{t('utility.mcpOffline')}</p>
      )}

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <Button
          variant="secondary"
          size="sm"
          className="w-full justify-center"
          data-testid="utility-copy-mcp-btn"
          onClick={() => void handleCopyMcpConfig()}
        >
          {mcpCopied ? (
            <Check className="h-3.5 w-3.5 text-[var(--emerald)]" />
          ) : (
            <Copy className="h-3.5 w-3.5" />
          )}
          {mcpCopied ? t('utility.mcpCopied') : t('utility.mcpCopyConfig')}
        </Button>
        <Button
          variant="primary"
          size="sm"
          className="w-full justify-center"
          data-testid="utility-open-mcp-hub-btn"
          onClick={() => {
            setUtilityDrawerOpen(false)
            setMcpHubOpen(true)
          }}
        >
          <Terminal className="h-3.5 w-3.5" />
          <span>{t('agent.openMcpHub')}</span>
        </Button>
      </div>
    </section>
  )
}
