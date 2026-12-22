import { AppWindow, Cable, Server } from 'lucide-react'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { useV3InteropT } from '../../i18n/v3InteropCopy'
import { ExternalMcpPanel } from './ExternalMcpPanel'
import { HostConnectPanel } from './HostConnectPanel'
import { McpAppsSandboxStage } from './McpAppsSandboxStage'
import { McpPanel } from './McpPanel'

export type McpHubView = 'server' | 'connect' | 'apps'
export const MCP_HUB_VIEWS: readonly McpHubView[] = ['server', 'connect', 'apps']

/**
 * `/ai?tab=mcp`: one quiet switcher instead of one long page. "Weft server" keeps the original
 * server cards + external connections; "Host connect" and "MCP Apps" mount only when chosen, so
 * their requests never run in the background.
 */
export function McpHubTab({ view, onViewChange }: { view: McpHubView; onViewChange: (next: McpHubView) => void }) {
  const t = useV3InteropT()
  return (
    <div className="space-y-4">
      <SegmentedPill
        size="xs"
        value={view}
        onChange={onViewChange}
        ariaLabel={t('hub.viewAria')}
        options={[
          { value: 'server', label: t('hub.viewServer'), icon: <Server className="h-3 w-3" />, testId: 'mcp-view-server' },
          { value: 'connect', label: t('hub.viewConnect'), icon: <Cable className="h-3 w-3" />, testId: 'mcp-view-connect' },
          { value: 'apps', label: t('hub.viewApps'), icon: <AppWindow className="h-3 w-3" />, testId: 'mcp-view-apps' },
        ]}
      />
      {view === 'connect' ? (
        <HostConnectPanel />
      ) : view === 'apps' ? (
        <McpAppsSandboxStage />
      ) : (
        <>
          <McpPanel />
          <ExternalMcpPanel />
        </>
      )}
    </div>
  )
}
