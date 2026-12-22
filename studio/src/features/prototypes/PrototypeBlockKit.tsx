import {
  BarChart3,
  ChevronRight,
  CreditCard,
  FormInput,
  GitCommitHorizontal,
  HelpCircle,
  Moon,
  PanelTop,
  Sparkles,
  Table2,
  Wrench,
} from 'lucide-react'
import type { ComponentType } from 'react'

export interface PrototypeEngineInfo {
  isLive: boolean
  label: string
}

export interface PrototypeBlockKitProps {
  locale: string
  engine: PrototypeEngineInfo
  busy?: boolean
  onInsertBlock: (instruction: string) => void
  onOpenAiSettings: () => void
}

interface BlockChipDef {
  id: string
  labelZh: string
  labelEn: string
  promptZh: string
  promptEn: string
  Icon: ComponentType<{ className?: string }>
}

const BLOCK_CHIPS: BlockChipDef[] = [
  {
    id: 'kpi',
    labelZh: '+ 指标 KPI',
    labelEn: '+ KPI Metrics',
    promptZh: '插入核心指标 KPI 卡片区',
    promptEn: 'Insert KPI metrics grid',
    Icon: BarChart3,
  },
  {
    id: 'form',
    labelZh: '+ 交互表单',
    labelEn: '+ Form Card',
    promptZh: '插入可校验交互表单卡片',
    promptEn: 'Insert interactive validated form card',
    Icon: FormInput,
  },
  {
    id: 'pricing',
    labelZh: '+ 定价方案',
    labelEn: '+ Pricing',
    promptZh: '插入三档定价方案对比',
    promptEn: 'Insert 3-tier pricing comparison grid',
    Icon: CreditCard,
  },
  {
    id: 'table',
    labelZh: '+ 数据表格',
    labelEn: '+ Data Table',
    promptZh: '插入可筛选数据表格',
    promptEn: 'Insert searchable data table',
    Icon: Table2,
  },
  {
    id: 'timeline',
    labelZh: '+ 时间线',
    labelEn: '+ Timeline',
    promptZh: '插入阶段推进时间线',
    promptEn: 'Insert interactive step timeline',
    Icon: GitCommitHorizontal,
  },
  {
    id: 'navbar',
    labelZh: '+ 导航栏',
    labelEn: '+ Navbar',
    promptZh: '插入顶部导航栏',
    promptEn: 'Insert top navigation bar',
    Icon: PanelTop,
  },
  {
    id: 'faq',
    labelZh: '+ FAQ 折叠',
    labelEn: '+ FAQ',
    promptZh: '插入 FAQ 常见问题折叠区',
    promptEn: 'Insert expandable FAQ accordion',
    Icon: HelpCircle,
  },
  {
    id: 'dark',
    labelZh: '+ 暗色表面',
    labelEn: '+ Dark Surface',
    promptZh: '切换为高对比度暗色主题表面',
    promptEn: 'Switch to dark surface theme',
    Icon: Moon,
  },
]

export function PrototypeBlockKit({
  locale,
  engine,
  busy = false,
  onInsertBlock,
  onOpenAiSettings,
}: PrototypeBlockKitProps) {
  const isZh = locale === 'zh-CN'

  return (
    <div className="space-y-2.5">
      <div
        data-testid="proto-engine-banner"
        className={`l8-inspector-callout rounded-[10px] border p-2.5 text-[11px] leading-snug ${
          engine.isLive
            ? 'border-[var(--ok-border)] bg-[var(--ok-bg)] text-[var(--ink)]'
            : 'border-[var(--line)] bg-[var(--bg-well)] text-[var(--ink-2)]'
        }`}
      >
        <div className="flex items-start gap-2">
          {engine.isLive ? (
            <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--ok)]" />
          ) : (
            <Wrench className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--signal)]" />
          )}
          <div className="min-w-0 flex-1 space-y-1.5">
            <p className="m-0">
              {engine.isLive
                ? isZh
                  ? `已连接 ${engine.label} — 输入任意自然语言重构页面或点击下方组件块插入`
                  : `Connected to ${engine.label} — describe any edit or click a block below to insert`
                : isZh
                  ? '当前为本地可视化构建引擎 — 点击下方组件块即时插入，或去「AI 与连接」配置模型开启全自由生成'
                  : 'Local visual builder engine active — click a block below to insert instantly, or configure AI in AI & Connections for freeform generation'}
            </p>
            {!engine.isLive && (
              <button
                type="button"
                data-testid="proto-setup-ai-btn"
                onClick={onOpenAiSettings}
                className="inline-flex items-center gap-0.5 font-medium text-[var(--signal)] hover:underline cursor-pointer"
              >
                <span>{isZh ? '前往「AI 与连接」配置模型' : 'Configure AI Provider'}</span>
                <ChevronRight className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>
      </div>

      <div data-testid="proto-block-kit" className="space-y-1.5">
        <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-3)]">
          <span>{isZh ? '一键插入交互组件块' : 'Visual Block Kit'}</span>
          <span>{isZh ? '即时生效' : 'Instant'}</span>
        </div>
        <div className="l8-inspector-actions grid grid-cols-2 gap-1.5">
          {BLOCK_CHIPS.map(({ id, labelZh, labelEn, promptZh, promptEn, Icon }) => (
            <button
              key={id}
              type="button"
              disabled={busy}
              data-testid={`proto-block-${id}`}
              onClick={() => onInsertBlock(isZh ? promptZh : promptEn)}
              className="l8-inspector-action flex items-center gap-1.5 rounded-[8px] border border-[var(--line)] bg-[var(--bg-well)] px-2 py-1.5 text-left text-[11px] font-medium text-[var(--ink-2)] transition-colors hover:border-[var(--line-strong)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] disabled:opacity-50 cursor-pointer"
            >
              <Icon className="h-3 w-3 shrink-0 text-[var(--signal)]" />
              <span className="truncate">{isZh ? labelZh : labelEn}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
