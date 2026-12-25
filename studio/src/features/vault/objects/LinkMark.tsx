import { useI18nStore } from '../../../i18n'
import { AgentFigure } from '../../ai/layer/AgentFigure'
import { researchNow, type FigureState } from '../../ai/layer/agentNow'
import { useRecentResearch } from '../../ai/layer/useResearchRuns'

type Mark = { state: FigureState; words: string } | null

/** On a saved link: what the Agent is doing with it, and that its report has come, until somebody has looked. */
export function LinkMark({ assetId }: { assetId: string }) {
  const zh = useI18nStore((s) => s.locale) === 'zh-CN'
  const mark = useRecentResearch((runs): Mark => {
    const run = runs.find((item) => item.links.some((link) => link.asset_id === assetId))
    if (!run || (run.read && run.status !== 'running' && run.status !== 'queued')) return null
    const { busy, state, words } = researchNow(run, zh)
    return { state, words: !busy && run.report ? (zh ? '报告好了，点开看' : 'The report is ready') : words }
  })
  if (!mark) return null
  return <div className="obj-mark" data-testid={`link-mark-${assetId}`}><AgentFigure size={20} state={mark.state} /><span>{mark.words}</span></div>
}
