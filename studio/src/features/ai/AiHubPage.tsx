import { UNSAFE_LocationContext, UNSAFE_NavigationContext } from 'react-router-dom'
import { useContext, useMemo, useState } from 'react'
import { Cpu, KeyRound, Puzzle, Sparkles } from 'lucide-react'
import { AcpNodeIcon, EngineBoltIcon } from '../../components/icons/WeftIcons'
import { PageFrame } from '../../components/ui/PageFrame'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { useI18n } from '../../i18n'
import { AgentManagerPanel } from './AgentManagerPanel'
import { AutomationRulesPanel } from './AutomationRulesPanel'
import { MCP_HUB_VIEWS, McpHubTab, type McpHubView } from './McpHubTab'
import { PluginsPacksPanel } from './PluginsPacksPanel'
import { ProvidersPanel } from './ProvidersPanel'
import { ResearchSettingsPanel } from './ResearchSettingsPanel'
import { SkillsPanel } from './SkillsPanel'

type AiHubTab = 'skills' | 'agents' | 'rules' | 'providers' | 'mcp' | 'extensions'
const AI_HUB_TABS: readonly AiHubTab[] = ['skills', 'agents', 'rules', 'providers', 'mcp', 'extensions']

export function AiHubPage() {
  const { t } = useI18n()
  const location = useContext(UNSAFE_LocationContext)?.location
  const navigation = useContext(UNSAFE_NavigationContext)
  const [localTab, setLocalTab] = useState<AiHubTab>('skills')
  const [localMcpView, setLocalMcpView] = useState<McpHubView>('server')
  const search = new URLSearchParams(location?.search)
  const requested = search.get('tab') as AiHubTab | null
  const tab = requested && AI_HUB_TABS.includes(requested) ? requested : localTab
  const requestedView = search.get('view') as McpHubView | null
  const mcpView = requestedView && MCP_HUB_VIEWS.includes(requestedView) ? requestedView : localMcpView
  const replaceSearch = (key: 'tab' | 'view', next: string, fallback: () => void) => {
    if (!navigation || !location) return fallback()
    const params = new URLSearchParams(location.search)
    params.set(key, next)
    if (key === 'tab' && next !== 'mcp') params.delete('view')
    navigation.navigator.replace({ pathname: location.pathname, search: '?' + params.toString(), hash: location.hash })
  }
  const setTab = (next: AiHubTab) => replaceSearch('tab', next, () => setLocalTab(next))
  const setMcpView = (next: McpHubView) => replaceSearch('view', next, () => setLocalMcpView(next))

  const tabOptions = useMemo(
    () =>
      [
        {
          value: 'skills' as AiHubTab,
          label: t('ai.tabSkills'),
          icon: <Sparkles className="h-3.5 w-3.5" />,
          testId: 'ai-tab-skills',
        },
        {
          value: 'agents' as AiHubTab,
          label: t('ai.tabAgents'),
          icon: <AcpNodeIcon size={14} />,
          testId: 'ai-tab-agents',
        },
        {
          value: 'rules' as AiHubTab,
          label: t('ai.tabRules'),
          icon: <EngineBoltIcon size={14} />,
          testId: 'ai-tab-rules',
        },
        {
          value: 'providers' as AiHubTab,
          label: t('ai.tabProviders'),
          icon: <KeyRound className="h-3.5 w-3.5" />,
          testId: 'ai-tab-providers',
        },
        {
          value: 'mcp' as AiHubTab,
          label: t('ai.tabMcp'),
          icon: <Cpu className="h-3.5 w-3.5" />,
          testId: 'ai-tab-mcp',
        },
        {
          value: 'extensions' as AiHubTab,
          label: t('ai.tabExtensions'),
          icon: <Puzzle className="h-3.5 w-3.5" />,
          testId: 'ai-tab-extensions',
        },
      ] as const,
    [t],
  )

  return (
    <PageFrame
      testId="ai-hub-page"
      kicker={t('nav.creator')}
      title={t('ai.title')}
      subtitle={t('ai.subtitle')}
      toolbar={
        <SegmentedPill
          value={tab}
          onChange={setTab}
          options={tabOptions}
          size="sm"
          ariaLabel={t('ai.title')}
        />
      }
    >
      {/* pb-28: the floating Agent dock sits over the last ~100px of the stage, so the end of every hub
          tab scrolls fully clear of it with room to breathe. */}
      <div className="pb-28">
        {tab === 'agents' ? (
          <AgentManagerPanel />
        ) : tab === 'rules' ? (
          <div className="space-y-10">
            <ResearchSettingsPanel />
            <AutomationRulesPanel />
          </div>
        ) : tab === 'providers' ? (
          <ProvidersPanel />
        ) : tab === 'mcp' ? (
          <McpHubTab view={mcpView} onViewChange={setMcpView} />
        ) : tab === 'extensions' ? (
          <PluginsPacksPanel />
        ) : (
          <SkillsPanel />
        )}
      </div>
    </PageFrame>
  )
}
