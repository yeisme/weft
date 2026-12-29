import type { ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import type { StudioPulseDTO } from '../../api/endpoints/insights'
import type { CreatorInsightsResponse } from '../../api/types.gen'
import { Part } from '../../components/page/Part'
import { useI18n } from '../../i18n'
import { settingsUrl, type SettingsId } from '../settings/sections'
import { RankedList } from './RankedList'

/** What was done by somebody else than the person at the keys: rules, skills, Agents and other tools. Each line leads to where it is set. */
export function InsightsTools({ pulse, telemetry }: { pulse?: StudioPulseDTO; telemetry: CreatorInsightsResponse['telemetry'] }) {
  const zh = useI18n().locale === 'zh-CN'
  const navigate = useNavigate()
  const line = (id: string, to: SettingsId, name: string, fact: ReactNode) => (
    <div className="weft-line" key={id}>
      <button type="button" className="weft-line-name weft-line-reach" data-testid={`insights-tool-${id}`} onClick={() => navigate(settingsUrl(to))}>{name}</button>
      <span className="weft-line-facts"><span>{fact}</span><ChevronRight size={14} strokeWidth={1.9} aria-hidden="true" /></span>
    </div>
  )
  return (
    <>
      <Part name={zh ? 'Agent 与自动化' : 'Agents and automation'} id="insights-tools" testId="insights-tools">
        {pulse && line('rules', 'rules', zh ? '自动化' : 'Automation', zh ? `最近 7 天跑了 ${pulse.automation_runs_7d.toLocaleString()} 次` : `${pulse.automation_runs_7d.toLocaleString()} runs in 7 days`)}
        {pulse && pulse.remote_acp_nodes > 0 && line('agents', 'agents', zh ? '远程 Agent' : 'Remote Agents', [
          zh ? `${pulse.remote_acp_nodes} 台里 ${pulse.remote_acp_online} 台在线` : `${pulse.remote_acp_online} of ${pulse.remote_acp_nodes} online`,
          pulse.remote_acp_redactions > 0 && (zh ? `挡住了 ${pulse.remote_acp_redactions} 处密钥一类的内容` : `${pulse.remote_acp_redactions} secrets held back`),
        ].filter(Boolean).join(' · '))}
        {line('skills', 'skills', zh ? '技能' : 'Skills', [
          zh ? `跑了 ${telemetry.total_skill_runs.toLocaleString()} 次` : `${telemetry.total_skill_runs.toLocaleString()} runs`,
          telemetry.total_skill_runs > 0 && (zh ? `建议用上了 ${telemetry.adoption_pct}%` : `${telemetry.adoption_pct}% of proposals taken`),
        ].filter(Boolean).join(' · '))}
        {line('connections', 'connections', zh ? '别的工具来取素材' : 'Other tools using the library', zh ? `${telemetry.total_mcp_calls.toLocaleString()} 次` : `${telemetry.total_mcp_calls.toLocaleString()} calls`)}
      </Part>
      {telemetry.top_tools.length > 0 && (
        <Part name={zh ? '用得最多的功能' : 'Used the most'} note={zh ? '别的工具通过 MCP 用到的' : 'By other tools, over MCP'} testId="insights-top-tools">
          <RankedList empty="" items={telemetry.top_tools.slice(0, 6).map((tool) => ({
            id: tool.name, name: <code className="text-[12px]">{tool.name}</code>, count: tool.calls,
            note: [tool.avg_ms < 1 ? (zh ? '不到 1 ms' : 'under 1 ms') : `${tool.avg_ms} ms`, tool.error_count > 0 && (zh ? `${tool.error_count} 次出错` : `${tool.error_count} failed`)].filter(Boolean).join(' · '),
          }))} />
        </Part>
      )}
    </>
  )
}
