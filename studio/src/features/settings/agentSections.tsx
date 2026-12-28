import { useContext, useState } from 'react'
import { UNSAFE_LocationContext, UNSAFE_NavigationContext } from 'react-router-dom'
import { Kinds } from '../../components/page/PageBar'
import { useI18n } from '../../i18n'
import { useV3InteropT } from '../../i18n/v3InteropCopy'
import { AgentManagerPanel } from '../ai/AgentManagerPanel'
import { AutomationRulesPanel } from '../ai/AutomationRulesPanel'
import { MCP_HUB_VIEWS, McpHubTab, type McpHubView } from '../ai/McpHubTab'
import { PluginsPacksPanel } from '../ai/PluginsPacksPanel'
import { ProvidersPanel } from '../ai/ProvidersPanel'
import { ResearchSettingsPanel } from '../ai/ResearchSettingsPanel'
import { SkillsPanel } from '../ai/SkillsPanel'
import { SettingsSection } from './SettingsSection'

export const AgentSettings = () => <AgentManagerPanel />
export const ModelSettings = () => <ProvidersPanel />
export const SkillSettings = () => <SkillsPanel />
export const ResearchSettings = () => <SettingsSection id="research"><ResearchSettingsPanel /></SettingsSection>
export const RuleSettings = () => <AutomationRulesPanel />
export const ExtensionSettings = () => <PluginsPacksPanel />

/** Three views of one thing. The address says which, so a link leads to it. */
export function ConnectionSettings() {
  const zh = useI18n().locale === 'zh-CN'
  const t = useV3InteropT()
  const location = useContext(UNSAFE_LocationContext)?.location
  const navigation = useContext(UNSAFE_NavigationContext)
  const [local, setLocal] = useState<McpHubView>('server')
  const asked = new URLSearchParams(location?.search).get('view') as McpHubView | null
  const view = asked && MCP_HUB_VIEWS.includes(asked) ? asked : local
  const show = (next: McpHubView) => {
    if (navigation && location) navigation.navigator.replace({ pathname: location.pathname, search: `?view=${next}`, hash: '' })
    else setLocal(next)
  }
  return (
    <SettingsSection id="connections" toolbar={
      <Kinds label={zh ? 'MCP 的几个方面' : 'Parts of MCP'} value={view} onChange={show} options={[
        { value: 'server', label: t('hub.viewServer'), testId: 'mcp-view-server' },
        { value: 'connect', label: t('hub.viewConnect'), testId: 'mcp-view-connect' },
        { value: 'apps', label: t('hub.viewApps'), testId: 'mcp-view-apps' },
      ]} />
    }>
      <McpHubTab view={view} />
    </SettingsSection>
  )
}
