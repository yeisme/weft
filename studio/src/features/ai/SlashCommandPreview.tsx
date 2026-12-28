import { Sparkles } from 'lucide-react'
import { useI18nStore } from '../../i18n'
import type { AgentSlashItem } from './agentMentionData'

interface SlashCommandPreviewProps {
  item: AgentSlashItem | undefined
}

export function SlashCommandPreview({ item }: SlashCommandPreviewProps) {
  const zh = useI18nStore((s) => s.locale) === 'zh-CN'
  if (!item) return null

  return (
    <aside
      data-testid="slash-command-preview"
      className="min-w-0 overflow-y-auto border-l border-[var(--line)] px-3 py-2 text-[var(--ink-2)] [overflow-wrap:anywhere]"
    >
      <div className="mb-2 flex items-center gap-1.5 text-[12px] text-[var(--ink-3)]">
        <Sparkles size={12} />
        {item.skillSlug ? (zh ? '技能' : 'Skill') : zh ? '快捷命令' : 'Command'}
      </div>
      <div className="text-[14px] font-semibold text-[var(--ink)]">{item.label}</div>
      <p className="mt-1 text-[13px] leading-5">{item.description}</p>
      {item.skillSlug && (
        <p className="mt-3 text-[12px] text-[var(--ink-3)]">
          {zh ? '选中后，可在输入框补充要求或参数。' : 'Add instructions or parameters in the composer after selecting.'}
        </p>
      )}
    </aside>
  )
}
