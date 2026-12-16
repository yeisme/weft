import { useMemo, useState } from 'react'
import { Cpu, KeyRound, Sparkles } from 'lucide-react'
import { AcpNodeIcon, EngineBoltIcon } from '../../components/icons/WeftIcons'
import { PageFrame } from '../../components/ui/PageFrame'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { useI18n } from '../../i18n'
import { AgentManagerPanel } from './AgentManagerPanel'
import { AutomationRulesPanel } from './AutomationRulesPanel'
import { ExternalMcpPanel } from './ExternalMcpPanel'
import { McpPanel } from './McpPanel'
import { ProvidersPanel } from './ProvidersPanel'
import { SkillsPanel } from './SkillsPanel'

type AiHubTab = 'skills' | 'agents' | 'rules' | 'providers' | 'mcp'

export function AiHubPage() {
  const { t } = useI18n()
  const [tab, setTab] = useState<AiHubTab>('skills')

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
      ] as const,
    [t],
  )

  return (
    <PageFrame
      testId="ai-hub-page"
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
      <div className="pb-6">
        {tab === 'agents' ? (
          <AgentManagerPanel />
        ) : tab === 'rules' ? (
          <AutomationRulesPanel />
        ) : tab === 'providers' ? (
          <ProvidersPanel />
        ) : tab === 'mcp' ? (
          <>
            <McpPanel />
            <ExternalMcpPanel />
          </>
        ) : (
          <SkillsPanel />
        )}
      </div>
    </PageFrame>
  )
}
