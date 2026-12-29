import { BookOpen, CalendarDays, ChartNoAxesColumn, CheckSquare, Images, Sparkles, Tags } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useI18nStore } from '../../i18n'
import { RailRow } from './RailRow'

const sections = [
  ['now', ChartNoAxesColumn, '现在', 'Now'],
  ['days', CalendarDays, '最近 30 天', 'Last 30 days'],
  ['kinds', Images, '素材', 'Assets'],
  ['tags', Tags, '标签和颜色', 'Tags and colours'],
  ['docs', BookOpen, '文档', 'Documents'],
  ['tasks', CheckSquare, '任务', 'Tasks'],
  ['tools', Sparkles, 'Agent 与自动化', 'Automation'],
] as const

export function InsightsRail() {
  const zh = useI18nStore((s) => s.locale === 'zh-CN')
  const navigate = useNavigate()
  const { pathname, search, hash } = useLocation()
  const current = sections.find(([id]) => hash === `#insights-${id}`)?.[0] ?? 'now'
  return (
    <div className="weft-rail-group">
      {sections.map(([id, Icon, cn, en]) => (
        <RailRow key={id} label={zh ? cn : en} icon={<Icon size={16} />} active={current === id}
          testId={`insights-rail-${id}`} onClick={() => navigate({ pathname, search, hash: `#insights-${id}` })} />
      ))}
    </div>
  )
}
