import { useState } from 'react'
import { Cpu, KeyRound, Sparkles } from 'lucide-react'
import { AcpNodeIcon, EngineBoltIcon } from '../../components/icons/WeftIcons'
import { useI18n } from '../../i18n'
import { AgentManagerPanel } from './AgentManagerPanel'
import { AutomationRulesPanel } from './AutomationRulesPanel'
import { McpPanel } from './McpPanel'
import { ProvidersPanel } from './ProvidersPanel'
import { SkillsPanel } from './SkillsPanel'

type AiHubTab = 'skills' | 'agents' | 'rules' | 'providers' | 'mcp'

export function AiHubPage() {
  const { t } = useI18n()
  const [tab, setTab] = useState<AiHubTab>('skills')

  const tabs: ReadonlyArray<{ id: AiHubTab; label: string }> = [
    { id: 'skills', label: t('ai.tabSkills') },
    { id: 'agents', label: t('ai.tabAgents') },
    { id: 'rules', label: t('ai.tabRules') },
    { id: 'providers', label: t('ai.tabProviders') },
    { id: 'mcp', label: t('ai.tabMcp') },
  ]

  const renderIcon = (id: AiHubTab) => {
    switch (id) {
      case 'skills':
        return <Sparkles className="h-3.5 w-3.5" />
      case 'agents':
        return <AcpNodeIcon size={14} />
      case 'rules':
        return <EngineBoltIcon size={14} />
      case 'providers':
        return <KeyRound className="h-3.5 w-3.5" />
      case 'mcp':
        return <Cpu className="h-3.5 w-3.5" />
    }
  }

  return (
    <div data-testid="ai-hub-page" className="flex h-full min-h-0 flex-col bg-[var(--bg-canvas)]">
      {/* Header + 5-Tab Hub */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] px-6 py-3">
        <div>
          <h1 className="text-sm font-semibold tracking-tight text-[var(--ink)]">{t('ai.title')}</h1>
          <p className="mt-0.5 text-xs text-[var(--ink-2)]">{t('ai.subtitle')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-1 rounded-[6px] border border-[var(--line)] bg-[var(--bg-rail)] p-0.5 text-xs">
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              data-testid={`ai-tab-${item.id}`}
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-1.5 rounded-[5px] px-2.5 py-1 font-medium transition-colors cursor-pointer ${
                tab === item.id
                  ? 'bg-[var(--bg-surface)] text-[var(--ink)] shadow-2xs'
                  : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
              }`}
            >
              {renderIcon(item.id)}
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Tab Body */}
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5 pb-16">
        {tab === 'agents' ? (
          <AgentManagerPanel />
        ) : tab === 'rules' ? (
          <AutomationRulesPanel />
        ) : tab === 'providers' ? (
          <ProvidersPanel />
        ) : tab === 'mcp' ? (
          <McpPanel />
        ) : (
          <SkillsPanel />
        )}
      </div>
    </div>
  )
}
