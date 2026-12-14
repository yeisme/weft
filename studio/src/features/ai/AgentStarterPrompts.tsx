import { Sparkles } from 'lucide-react'
import { EmptyState } from '../../components/ui/EmptyState'
import { useI18n } from '../../i18n'
import { AgentVisualPresets } from './AgentVisualPresets'

const STARTER_PROMPTS = {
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
} as const

export function AgentStarterPrompts({
  disabled,
  onPick,
}: {
  disabled: boolean
  onPick: (prompt: string) => void
}) {
  const { locale, t } = useI18n()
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
        {(locale === 'zh-CN' ? STARTER_PROMPTS['zh-CN'] : STARTER_PROMPTS.en).map((prompt, idx) => (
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
