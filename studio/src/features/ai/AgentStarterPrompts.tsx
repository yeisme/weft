import { Sparkles } from 'lucide-react'
import { EmptyState } from '../../components/ui/EmptyState'
import { useI18n } from '../../i18n'
import { AgentVisualPresets } from './AgentVisualPresets'

type StarterSet = {
  'zh-CN': readonly string[]
  en: readonly string[]
}

const ROUTE_STARTERS: Record<string, StarterSet> = {
  prototypes: {
    'zh-CN': [
      '体检当前原型对比度与布局并给出修复建议',
      '基于当前设计系统生成 2 版视觉探索变体',
      '把当前原型整理成给开发 Agent 的交接清单',
    ],
    en: [
      'Audit current prototype contrast & layout issues',
      'Explore 2 visual variants using this design system',
      'Prepare an engineering handoff checklist for this flow',
    ],
  },
  build: {
    'zh-CN': [
      '把当前文档的未完成清单同步为创作任务',
      '基于这篇蓝图生成可交互多屏原型',
      '检查双语文案与标签术语一致性',
    ],
    en: [
      'Sync unchecked blueprint items into Creator Tasks',
      'Synthesize an interactive prototype from this doc',
      'Audit bilingual copy & glossary consistency',
    ],
  },
  tasks: {
    'zh-CN': [
      '诊断当前画布节点重叠并整理布局',
      '把当前画布卡片汇总成一篇项目蓝图',
      '按当前库生成本周创作任务清单',
    ],
    en: [
      'Check canvas overlaps and tidy the board layout',
      'Synthesize this canvas board into a Build blueprint',
      "Draft this week's creator task plan",
    ],
  },
  playbook: {
    'zh-CN': [
      '从近期精选素材提炼可复用模式卡',
      '检查个人品味规则 TASTE.md 是否冲突',
      '按高频标签汇总一份领域设计简报',
    ],
    en: [
      'Distill recent curated assets into Pattern Cards',
      'Review TASTE.md guardrails for conflicts',
      'Synthesize a domain playbook brief by tag',
    ],
  },
  search: {
    'zh-CN': [
      '汇总当前工作区全局概览与待整理项',
      '把常用筛选条件整理成自动更新的智能文件夹',
      '按当前库生成本周创作任务清单',
    ],
    en: [
      'Summarize workspace overview and untagged inbox',
      'Draft a reusable Smart Folder filter query',
      "Draft this week's creator task plan",
    ],
  },
  librarySelected: {
    'zh-CN': [
      '提炼当前选中素材的核心灵感与视觉特征',
      '基于选中参考图提取 DESIGN.md 配色与字体规范',
      '为选中素材补充六维标签与模式沉淀',
    ],
    en: [
      'Distill key visual insights from selection',
      'Extract a DESIGN.md palette & type spec from selection',
      'Propose 6-dim tags and pattern notes for selection',
    ],
  },
  default: {
    'zh-CN': [
      '提炼当前选中素材的核心灵感',
      '按当前库生成本周创作任务清单',
      '检查双语文案与标签一致性',
    ],
    en: [
      'Distill key insights from selection',
      "Draft this week's task plan",
      'Audit bilingual copy & tags',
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
  if (hasSelection && (path === '' || path === '/' || path.startsWith('/library'))) {
    return ROUTE_STARTERS.librarySelected
  }
  return ROUTE_STARTERS.default
}

export function AgentStarterPrompts({
  disabled,
  pathname,
  hasSelection,
  onPick,
}: {
  disabled: boolean
  pathname?: string
  hasSelection?: boolean
  onPick: (prompt: string) => void
}) {
  const { locale, t } = useI18n()
  const prompts = pickStarterSet(pathname, hasSelection)
  return (
    <div className="flex flex-col items-center">
      <EmptyState
        icon={<Sparkles className="h-4 w-4" />}
        title={t('inspector.ai')}
        body={t('dock.emptyThread')}
      />
      <div
        data-testid="agent-starter-prompts"
        className="mt-1 flex max-w-full flex-wrap justify-center gap-1.5 px-2"
      >
        {(locale === 'zh-CN' ? prompts['zh-CN'] : prompts.en).map((prompt, idx) => (
          <button
            key={prompt}
            type="button"
            disabled={disabled}
            data-testid={`agent-starter-prompt-${idx}`}
            onClick={() => onPick(prompt)}
            className="cursor-pointer rounded-full border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] text-[var(--ink-2)] transition-colors hover:border-[var(--line-strong)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {prompt}
          </button>
        ))}
      </div>
      <AgentVisualPresets disabled={disabled} onPick={onPick} />
    </div>
  )
}
