import { ExternalMcpPanel } from './ExternalMcpPanel'
import { HostConnectPanel } from './HostConnectPanel'
import { McpAppsSandboxStage } from './McpAppsSandboxStage'
import { McpPanel } from './McpPanel'

export type McpHubView = 'server' | 'connect' | 'apps'
export const MCP_HUB_VIEWS: readonly McpHubView[] = ['server', 'connect', 'apps']

/** The three sides of MCP. Only the one that is looked at is there, so the others ask the daemon for nothing. */
export function McpHubTab({ view }: { view: McpHubView }) {
  if (view === 'connect') return <HostConnectPanel />
  if (view === 'apps') return <McpAppsSandboxStage />
  return (
    <>
      <McpPanel />
      <ExternalMcpPanel />
    </>
  )
}
