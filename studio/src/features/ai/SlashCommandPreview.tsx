import { Sparkles } from 'lucide-react'
import { useI18nStore } from '../../i18n'
import type { AgentSlashItem } from './agentMentionData'

interface SlashCommandPreviewProps {
  item: AgentSlashItem | undefined
}

function CommandVisualStage({ icon }: { icon?: string }) {
  if (icon === 'tag') {
    return (
      <div className="flex flex-wrap items-center justify-center gap-1.5 py-2">
        {['#editorial', '#swiss', '#ui-kit', '#warm-paper'].map((tag, i) => (
          <span
            key={tag}
            className="weft-slash-demo-pop rounded-full border border-[var(--signal)]/30 bg-[var(--signal-bg)] px-2 py-0.5 font-mono text-[10px] text-[var(--signal)]"
            style={{ animationDelay: `${i * 70}ms` }}
          >
            {tag}
          </span>
        ))}
      </div>
    )
  }
  if (icon === 'chart') {
    return (
      <div className="flex h-14 items-end justify-center gap-2 px-4 pt-2">
        {[42, 76, 58, 92, 68].map((h, i) => (
          <span
            key={i}
            className="weft-slash-demo-bar w-4 rounded-t-[4px] bg-[var(--signal)]/80"
            style={{ height: `${h}%`, animationDelay: `${i * 60}ms` }}
          />
        ))}
      </div>
    )
  }
  if (icon === 'canvas' || icon === 'diagram') {
    return (
      <div className="flex items-center justify-center gap-2 py-3 text-[10px] font-medium text-[var(--ink)]">
        <span className="weft-slash-demo-pop rounded-[7px] border border-[var(--line-strong)] bg-[var(--bg-surface)] px-2 py-1">Sparks</span>
        <span className="text-[var(--signal)]">→</span>
        <span className="weft-slash-demo-pop rounded-[7px] border border-[var(--signal)]/40 bg-[var(--signal-bg)] px-2 py-1 text-[var(--signal)]" style={{ animationDelay: '90ms' }}>
          Flow
        </span>
        <span className="text-[var(--signal)]">→</span>
        <span className="weft-slash-demo-pop rounded-[7px] border border-[var(--line-strong)] bg-[var(--bg-surface)] px-2 py-1" style={{ animationDelay: '180ms' }}>
          Ship
        </span>
      </div>
    )
  }
  return (
    <div className="space-y-1.5 px-3 py-2">
      <div className="weft-slash-demo-pop h-2 w-3/4 rounded-full bg-[var(--signal)]/30" />
      <div className="weft-slash-demo-pop h-2 w-full rounded-full bg-[var(--line-strong)]" style={{ animationDelay: '80ms' }} />
      <div className="weft-slash-demo-pop h-2 w-5/6 rounded-full bg-[var(--line)]" style={{ animationDelay: '150ms' }} />
    </div>
  )
}

/**
 * Right-hand live visual preview pane for wide-screen `/` slash command menus.
 * Explains what the highlighted command does with lightweight GPU-only micro-motion.
 */
export function SlashCommandPreview({ item }: SlashCommandPreviewProps) {
  const zh = useI18nStore((s) => s.locale) === 'zh-CN'
  if (!item) return null

  return (
    <aside
      data-testid="slash-command-preview"
      className="hidden flex-col justify-between gap-2.5 border-l border-[var(--line)] bg-[var(--bg-well)]/60 p-3 md:flex"
    >
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1 rounded-[6px] bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--signal)] shadow-[inset_0_0_0_1px_var(--line)]">
            {item.command}
          </span>
          <span className="inline-flex items-center gap-1 text-[10px] text-[var(--ink-3)]">
            <Sparkles className="h-3 w-3 text-[var(--signal)]" />
            {item.isSkill ? (zh ? '技能' : 'Skill') : zh ? '快捷命令' : 'Command'}
          </span>
        </div>
        <div className="text-xs font-semibold text-[var(--ink)]">{item.label}</div>
        <p className="text-[11px] leading-relaxed text-[var(--ink-2)]">{item.description}</p>
      </div>

      <div className="rounded-[10px] border border-[var(--line)] bg-[var(--bg-canvas)]/80 p-2">
        <CommandVisualStage key={item.id} icon={item.icon} />
      </div>

      <div className="flex items-center justify-between text-[10px] text-[var(--ink-3)]">
        <span>{zh ? 'Enter 选中 · ⌘Z 可撤回' : 'Enter to apply · ⌘Z to undo'}</span>
        <span className="font-mono">{item.skillSlug ? `skill:${item.skillSlug}` : 'instant'}</span>
      </div>
    </aside>
  )
}
