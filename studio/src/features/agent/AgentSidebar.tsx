import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Minimize2, Server } from 'lucide-react'
import { useLocation } from 'react-router-dom'
import { listAgentProfiles, listAgentProviders } from '../../api/endpoints/agents'
import { CreativeIconBadge } from '../../components/icons/CreativeIcon'
import { FloatingRightRail, type FloatingRailTab } from '../../components/ui/FloatingRightRail'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore, type AgentSidebarTab } from '../../state/ui'
import { AgentChatTab } from './AgentChatTab'
import { AgentProvidersTab } from './AgentProvidersTab'
import { AgentTeamTab } from './AgentTeamTab'
import { BUILTIN_FALLBACK_AGENTS, deriveLiveAgentContext } from './agentContext'

interface AgentSidebarProps {
  activeRepoId?: string
}

export function AgentSidebar({ activeRepoId }: AgentSidebarProps) {
  const { t } = useI18n()
  const location = useLocation()

  const agentMode = useUIStore((s) => s.agentMode)
  const setAgentMode = useUIStore((s) => s.setAgentMode)
  const agentActiveTab = useUIStore((s) => s.agentActiveTab)
  const setAgentActiveTab = useUIStore((s) => s.setAgentActiveTab)
  const activeAgentId = useUIStore((s) => s.activeAgentId)
  const agentSidebarWidth = useUIStore((s) => s.agentSidebarWidth)
  const setAgentSidebarWidth = useUIStore((s) => s.setAgentSidebarWidth)
  const setMcpHubOpen = useUIStore((s) => s.setMcpHubOpen)
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const authLocked = useUIStore((s) => s.authLocked)
  const writeDisabled = daemonReadonly || authLocked

  const isOpen = agentMode === 'docked'

  const agentsQuery = useQuery({
    queryKey: queryKeys.agentProfiles,
    queryFn: ({ signal }) => listAgentProfiles(signal),
    enabled: isOpen,
    staleTime: 30_000,
  })

  const providersQuery = useQuery({
    queryKey: queryKeys.agentProviders,
    queryFn: ({ signal }) => listAgentProviders(signal),
    enabled: isOpen,
    staleTime: 30_000,
  })

  const agents = useMemo(
    () => (agentsQuery.data?.items?.length ? agentsQuery.data.items : BUILTIN_FALLBACK_AGENTS),
    [agentsQuery.data?.items],
  )
  const providers = useMemo(
    () => providersQuery.data?.items ?? [],
    [providersQuery.data?.items],
  )
  const activeAgent = agents.find((a) => a.id === activeAgentId) ?? agents[0]

  const liveContext = useMemo(
    () => deriveLiveAgentContext(location.pathname, location.search, activeRepoId),
    [activeRepoId, location.pathname, location.search],
  )

  const tabs: FloatingRailTab[] = [
    { id: 'chat', label: t('agent.tabChat') },
    { id: 'team', label: t('agent.tabTeam'), badge: agents.length },
    { id: 'providers', label: t('agent.tabProviders'), badge: providers.length || undefined },
  ]

  return (
    <FloatingRightRail
      open={isOpen}
      backdrop={false}
      testId="agent-sidebar-rail"
      width={agentSidebarWidth}
      onWidthChange={setAgentSidebarWidth}
      minWidth={380}
      maxWidth={560}
      onClose={() => setAgentMode('closed')}
      title={
        <span className="flex items-center gap-2">
          <CreativeIconBadge
            icon={activeAgent.icon}
            accent={activeAgent.accent_color}
            size="xs"
          />
          <span className="truncate">{activeAgent.name}</span>
        </span>
      }
      subtitle={activeAgent.description}
      headerActions={
        <>
          <button
            type="button"
            data-testid="agent-sidebar-mcp-btn"
            title={t('agent.openMcpHub')}
            aria-label={t('agent.openMcpHub')}
            onClick={() => setMcpHubOpen(true)}
            className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <Server className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            data-testid="agent-sidebar-minimize-btn"
            title={t('agent.minimizeToOrb')}
            aria-label={t('agent.minimizeToOrb')}
            onClick={() => setAgentMode('mini')}
            className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <Minimize2 className="h-3.5 w-3.5" />
          </button>
        </>
      }
      tabs={tabs}
      activeTab={agentActiveTab}
      onSelectTab={(id) => setAgentActiveTab(id as AgentSidebarTab)}
    >
      {agentActiveTab === 'chat' ? (
        <AgentChatTab
          agents={agents}
          providers={providers}
          liveContext={liveContext}
          writeDisabled={writeDisabled}
        />
      ) : agentActiveTab === 'team' ? (
        <AgentTeamTab
          agents={agents}
          providers={providers}
          writeDisabled={writeDisabled}
        />
      ) : (
        <AgentProvidersTab
          providers={providers}
          writeDisabled={writeDisabled}
          onOpenMcpHub={() => setMcpHubOpen(true)}
        />
      )}
    </FloatingRightRail>
  )
}
