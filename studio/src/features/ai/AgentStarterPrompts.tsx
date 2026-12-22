import { ArrowUpRight, Columns2 } from 'lucide-react'
import { useI18n } from '../../i18n'
import { AgentVisualPresets } from './AgentVisualPresets'
import type { AgentOutputFormat } from './OutputFormatChips'

interface StarterAction {
  label: string
  prompt: string
}

type StarterSet = {
  'zh-CN': readonly StarterAction[]
  en: readonly StarterAction[]
}

const ROUTE_STARTERS: Record<string, StarterSet> = {
  prototypes: {
    'zh-CN': [
      { label: '体检对比度与布局', prompt: '体检当前原型的对比度与布局，给出修改建议' },
      { label: '探索 2 版视觉变体', prompt: '基于当前设计系统生成 2 版视觉探索变体' },
      { label: '整理开发交接清单', prompt: '把当前原型整理成给开发 Agent 的交接清单' },
    ],
    en: [
      { label: 'Audit contrast & layout', prompt: 'Audit current prototype contrast and layout issues' },
      { label: 'Explore 2 visual variants', prompt: 'Explore 2 visual variants using this design system' },
      { label: 'Draft handoff checklist', prompt: 'Prepare an engineering handoff checklist for this flow' },
    ],
  },
  build: {
    'zh-CN': [
      { label: '清单同步为任务', prompt: '把当前文档未完成的清单项同步为创作任务' },
      { label: '生成交互原型', prompt: '基于这篇蓝图生成可交互多屏原型' },
      { label: '核对双语术语', prompt: '检查当前文档双语文案与术语一致性' },
    ],
    en: [
      { label: 'Sync checklist to tasks', prompt: 'Sync unchecked blueprint items into Creator Tasks' },
      { label: 'Generate prototype', prompt: 'Synthesize an interactive prototype from this document' },
      { label: 'Check bilingual glossary', prompt: 'Audit bilingual copy and glossary consistency' },
    ],
  },
  tasks: {
    'zh-CN': [
      { label: '定位受阻任务', prompt: '找出看板上受阻的任务并列出下一步' },
      { label: '画布汇总为蓝图', prompt: '把当前画布卡片汇总成一篇项目蓝图' },
      { label: '排定本周优先级', prompt: '按优先级排出本周要完成的任务' },
    ],
    en: [
      { label: 'Find blocked tasks', prompt: 'Find blocked tasks on the board and suggest next steps' },
      { label: 'Turn canvas into blueprint', prompt: 'Synthesize this canvas board into a Build blueprint' },
      { label: 'Prioritize this week', prompt: "Prioritize this week's tasks" },
    ],
  },
  playbook: {
    'zh-CN': [
      { label: '提炼模式卡', prompt: '从近期精选素材提炼可复用模式卡' },
      { label: '检查品味规则冲突', prompt: '检查个人品味规则 TASTE.md 是否冲突' },
      { label: '汇总领域简报', prompt: '按高频标签汇总一份领域设计简报' },
    ],
    en: [
      { label: 'Distill pattern cards', prompt: 'Distill recent curated assets into Pattern Cards' },
      { label: 'Check TASTE.md conflicts', prompt: 'Review TASTE.md guardrails for conflicts' },
      { label: 'Draft domain brief', prompt: 'Synthesize a domain playbook brief by tag' },
    ],
  },
  search: {
    'zh-CN': [
      { label: '工作区待整理概览', prompt: '汇总当前工作区概览与待整理项' },
      { label: '拟定智能文件夹', prompt: '把常用筛选条件整理成智能文件夹规则' },
      { label: '生成本周任务计划', prompt: '按当前库生成本周创作任务清单' },
    ],
    en: [
      { label: 'Workspace inbox summary', prompt: 'Summarize workspace overview and untagged inbox' },
      { label: 'Draft smart folder query', prompt: 'Draft a reusable Smart Folder filter query' },
      { label: "Plan this week's tasks", prompt: "Draft this week's creator task plan" },
    ],
  },
  library: {
    'zh-CN': [
      { label: '按主题归纳素材', prompt: '按主题归纳最近收集的素材' },
      { label: '清理未标记项', prompt: '找出未标记的素材，建议一组标签' },
      { label: '对比配色与构图', prompt: '比较同风格参考图的配色与构图' },
    ],
    en: [
      { label: 'Group recent assets', prompt: 'Group recent assets by theme' },
      { label: 'Tag untagged items', prompt: 'Find untagged assets and suggest tags' },
      { label: 'Compare references', prompt: 'Compare color and composition in similar references' },
    ],
  },
  librarySelected: {
    'zh-CN': [
      { label: '提炼视觉特征', prompt: '提炼当前选中素材的核心灵感与视觉特征' },
      { label: '提取 DESIGN.md', prompt: '基于选中参考图提取 DESIGN.md 配色与字体规范' },
      { label: '补充标签与模式', prompt: '为选中素材补充六维标签与模式沉淀' },
    ],
    en: [
      { label: 'Distill visual traits', prompt: 'Distill key visual insights from selection' },
      { label: 'Extract DESIGN.md', prompt: 'Extract a DESIGN.md palette and type spec from selection' },
      { label: 'Suggest tags & patterns', prompt: 'Propose tags and pattern notes for selection' },
    ],
  },
  default: {
    'zh-CN': [
      { label: '提炼视觉特征', prompt: '提炼当前选中素材的核心灵感' },
      { label: '规划本周创作任务', prompt: '按当前库生成本周创作任务清单' },
      { label: '核对文案与标签', prompt: '检查双语文案与标签一致性' },
    ],
    en: [
      { label: 'Distill visual traits', prompt: 'Distill key insights from selection' },
      { label: "Plan this week's tasks", prompt: "Draft this week's task plan" },
      { label: 'Check copy & tags', prompt: 'Audit bilingual copy and tags' },
    ],
  },
}

function pickStarterSet(pathname?: string, hasSelection?: boolean): StarterSet {
  const path = (pathname ?? '').toLowerCase()
  if (path.startsWith('/prototypes')) return ROUTE_STARTERS.prototypes
  if (path.startsWith('/build')) return ROUTE_STARTERS.build
  if (path.startsWith('/tasks')) return ROUTE_STARTERS.tasks
  if (path.startsWith('/playbook')) return ROUTE_STARTERS.playbook
  if (path.startsWith('/search')) return ROUTE_STARTERS.search
  if (hasSelection && (path === '' || path === '/' || path.startsWith('/library'))) return ROUTE_STARTERS.librarySelected
  if (path.startsWith('/library')) return ROUTE_STARTERS.library
  return ROUTE_STARTERS.default
}

export function AgentStarterPrompts({
  disabled,
  pathname,
  hasSelection,
  activeFormat = null,
  onSelectFormat,
  onPick,
  onCompare,
}: {
  disabled: boolean
  pathname?: string
  hasSelection?: boolean
  activeFormat?: AgentOutputFormat | null
  onSelectFormat?: (format: AgentOutputFormat | null) => void
  onPick: (prompt: string) => void
  onCompare?: () => void
}) {
  const { locale } = useI18n()
  const isZh = locale === 'zh-CN'
  const prompts = pickStarterSet(pathname, hasSelection)
  const heading =
    prompts === ROUTE_STARTERS.librarySelected
      ? isZh ? '使用选中素材' : 'Work with selection'
      : prompts === ROUTE_STARTERS.library
        ? isZh ? '整理素材库' : 'Organize your library'
        : isZh ? '从这里开始' : 'Start here'

  return (
    <div className="at-agent-starters min-w-0 pt-2 text-left">
      <h3 className="mb-1.5 px-1 text-[11px] font-medium text-[var(--ink-3)]">{heading}</h3>
      <div data-testid="agent-starter-prompts" className="divide-y divide-[var(--line)]/70">
        {(isZh ? prompts['zh-CN'] : prompts.en).map((action, idx) => (
          <button
            key={action.label}
            type="button"
            disabled={disabled}
            data-testid={`agent-starter-prompt-${idx}`}
            onClick={() => onPick(action.prompt)}
            className="weft-entry flex min-h-9 w-full cursor-pointer items-center justify-between gap-2 px-1 py-2 text-left text-[12.5px] leading-5 text-[var(--ink-2)] transition-colors enabled:hover:bg-[var(--bg-hover)] enabled:hover:text-[var(--ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <span className="min-w-0 flex-1 truncate">{action.label}</span>
            <ArrowUpRight aria-hidden="true" className="weft-entry-arrow h-3.5 w-3.5 shrink-0 text-[var(--ink-3)]" />
          </button>
        ))}
      </div>
      {onCompare && (prompts === ROUTE_STARTERS.library || prompts === ROUTE_STARTERS.librarySelected) && (
        <button
          type="button"
          onClick={onCompare}
          disabled={disabled}
          data-testid="agent-starter-compare"
          className="weft-entry mt-1 flex min-h-9 w-full cursor-pointer items-center gap-2 rounded-[var(--radius-control-sm)] px-1 text-left text-[12.5px] text-[var(--ink)] transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-50"
        >
          <Columns2 size={14} className="shrink-0 text-[var(--signal)]" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate">{isZh ? '对照素材 · 决策 PK' : 'Compare assets · PK'}</span>
          <span className="text-[11px] text-[var(--ink-3)]">{isZh ? '本地' : 'Local'}</span>
        </button>
      )}
      <AgentVisualPresets
        disabled={disabled}
        activeFormat={activeFormat}
        onSelectFormat={onSelectFormat}
        onPick={onPick}
      />
    </div>
  )
}
