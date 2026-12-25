import { Columns2, MessageCircle, Sparkle, SquarePen } from 'lucide-react'
import type { AgentSessionDTO } from '../../api/endpoints/acp'
import { useI18n } from '../../i18n'
import { agentPromptLabel } from './agentPromptLabel'

export interface StarterAction {
  label: string
  prompt: string
  /** The skill this goes to. */
  skill?: string
}

type StarterSet = {
  'zh-CN': readonly StarterAction[]
  en: readonly StarterAction[]
}

const ROUTE_STARTERS: Record<string, StarterSet> = {
  prototype: {
    'zh-CN': [
      { label: '看一遍，挑出问题', prompt: '实时观察当前原型页面的 DOM 状态、对比度与可访问性问题' },
      { label: '把能修的问题修掉', prompt: '自动修复当前原型页面的可访问性、外链与布局问题并复验' },
      { label: '整理开发交接清单', prompt: '把当前原型整理成给开发 Agent 的交接清单' },
    ],
    en: [
      { label: 'Look for problems', prompt: 'Observe this prototype screen live DOM telemetry, contrast, and accessibility issues' },
      { label: 'Fix what can be fixed', prompt: 'Auto-fix accessibility, CDN, token, and layout issues on this screen and re-verify' },
      { label: 'Draft handoff checklist', prompt: 'Prepare an engineering handoff checklist for this flow' },
    ],
  },
  share: {
    'zh-CN': [
      { label: '起草上架文案', prompt: '为当前作品起草简洁的上架介绍与核心卖点。', skill: 'monetize-pack' },
      { label: '检查交付项', prompt: '检查当前项目的交付清单、封面、摘要、正文文档与非私密素材就绪度。', skill: 'monetize-pack' },
      { label: '补全双语文案', prompt: '补全当前项目与产品包缺失的中英文双语文案。' },
    ],
    en: [
      { label: 'Draft the listing', prompt: 'Draft a concise listing intro and key selling points for this work.', skill: 'monetize-pack' },
      { label: 'Check deliverables', prompt: 'Check the deliverables, cover, summary, documents and non-private assets of this project.', skill: 'monetize-pack' },
      { label: 'Fill in both languages', prompt: 'Fill in the missing Chinese and English copy of this project and its pack.' },
    ],
  },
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
      { label: '把画布排整齐', prompt: '检查当前空间画布是否存在卡片重叠并给出自动整理方案' },
      { label: '排定本周优先级', prompt: '按优先级排出本周要完成的任务' },
    ],
    en: [
      { label: 'Find blocked tasks', prompt: 'Find blocked tasks on the board and suggest next steps' },
      { label: 'Turn canvas into blueprint', prompt: 'Synthesize this canvas board into a Build blueprint' },
      { label: 'Tidy up the canvas', prompt: 'Inspect this spatial canvas board for overlapping cards and arrange the layout' },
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
      { label: '给没标签的补上标签', prompt: '找出未标记的素材，建议一组标签', skill: 'auto-tagger' },
      { label: '对比配色与构图', prompt: '比较同风格参考图的配色与构图' },
    ],
    en: [
      { label: 'Group recent assets', prompt: 'Group recent assets by theme' },
      { label: 'Tag untagged items', prompt: 'Find untagged assets and suggest tags', skill: 'auto-tagger' },
      { label: 'Compare references', prompt: 'Compare color and composition in similar references' },
    ],
  },
  librarySelected: {
    'zh-CN': [
      { label: '提炼视觉特征', prompt: '提炼当前选中素材的核心灵感与视觉特征', skill: 'distill-sparks' },
      { label: '提取 DESIGN.md', prompt: '基于选中参考图提取 DESIGN.md 配色与字体规范' },
      { label: '补充标签与模式', prompt: '为选中素材补充六维标签与模式沉淀' },
    ],
    en: [
      { label: 'Distill visual traits', prompt: 'Distill key visual insights from selection', skill: 'distill-sparks' },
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
  if (path.startsWith('/prototypes/')) return ROUTE_STARTERS.prototype
  if (path.startsWith('/prototypes')) return ROUTE_STARTERS.prototypes
  if (path === '/share' || path === '/monetize') return ROUTE_STARTERS.share
  if (path.startsWith('/build')) return ROUTE_STARTERS.build
  if (path.startsWith('/tasks')) return ROUTE_STARTERS.tasks
  if (path.startsWith('/playbook')) return ROUTE_STARTERS.playbook
  if (path.startsWith('/search')) return ROUTE_STARTERS.search
  if (hasSelection && (path === '' || path === '/' || path.startsWith('/library'))) return ROUTE_STARTERS.librarySelected
  if (path.startsWith('/library')) return ROUTE_STARTERS.library
  return ROUTE_STARTERS.default
}

interface Props {
  disabled: boolean
  pathname?: string
  hasSelection?: boolean
  onPick: (action: StarterAction) => void
  onCompare?: () => void
  /** Conversations to go back to. The first one is the one that is open. */
  sessions?: readonly AgentSessionDTO[]
  activeId?: string | null
  onSession?: (id: string | null) => void
}

/** A few ways to begin, for the page that is open and what is picked on it. */
export function AgentStarterPrompts({ disabled, pathname, hasSelection, onPick, onCompare, sessions = [], activeId, onSession }: Props) {
  const zh = useI18n().locale === 'zh-CN'
  const prompts = pickStarterSet(pathname, hasSelection)
  const library = prompts === ROUTE_STARTERS.library || prompts === ROUTE_STARTERS.librarySelected
  return (
    <div className="agent-starters">
      {sessions.length > 0 && (
        <div>
          {activeId && <button type="button" className="weft-menu-row" onClick={() => onSession?.(null)}><SquarePen size={16} /><span>{zh ? '开始新对话' : 'Start a new conversation'}</span></button>}
          {sessions.map((session) => (
            <button key={session.id} type="button" className="weft-menu-row" onClick={() => onSession?.(session.id)}>
              <MessageCircle size={16} /><span>{agentPromptLabel(session.title?.trim()) || (zh ? '没有标题的对话' : 'Untitled conversation')}</span>
              {session.id === activeId && <em>{zh ? '正在聊' : 'Open'}</em>}
            </button>
          ))}
        </div>
      )}
      <div data-testid="agent-starter-prompts">
        {(zh ? prompts['zh-CN'] : prompts.en).map((action, i) => (
          <button key={action.label} type="button" className="weft-menu-row" disabled={disabled} data-testid={`agent-starter-prompt-${i}`} onClick={() => onPick(action)}>
            <Sparkle size={16} /><span>{action.label}</span>
          </button>
        ))}
        {onCompare && library && (
          <button type="button" className="weft-menu-row" disabled={disabled} data-testid="agent-starter-compare" onClick={onCompare}>
            <Columns2 size={16} /><span>{zh ? '对照几件素材' : 'Compare assets'}</span>
          </button>
        )}
      </div>
    </div>
  )
}
