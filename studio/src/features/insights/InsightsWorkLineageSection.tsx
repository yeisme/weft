import { ArrowRight, CheckSquare, FolderKanban, Sparkles } from 'lucide-react'
import type { CreatorProjectDTO } from '../../api/types.gen'
import type { TaskDTO } from '../../api/endpoints/tasks'
import { Badge } from '../../components/ui/Badge'
import { useI18nStore } from '../../i18n'
import { useUIStore } from '../../state/ui'

interface InsightsWorkLineageSectionProps {
  projects: CreatorProjectDTO[]
  tasks: TaskDTO[]
  onOpenProject: (projectId: string) => void
  onOpenTasks: () => void
}

/**
 * Connects Insights charts directly to real creator works (Projects & Tasks) via
 * clickable, animated `@` mention pills and 1-click Agent synthesis triggers.
 */
export function InsightsWorkLineageSection({
  projects,
  tasks,
  onOpenProject,
  onOpenTasks,
}: InsightsWorkLineageSectionProps) {
  const zh = useI18nStore((s) => s.locale) === 'zh-CN'
  const setAgentContextPrompt = useUIStore((s) => s.setAgentContextPrompt)
  const revealAiDrawer = useUIStore((s) => s.revealAiDrawer)

  const recentProjects = projects.slice(0, 6)
  const activeTasks = tasks.filter((t) => t.status !== 'done').slice(0, 6)

  if (recentProjects.length === 0 && activeTasks.length === 0) return null

  const askAgentAboutWork = (title: string, kind: 'project' | 'task', id: string) => {
    setAgentContextPrompt(
      zh
        ? `结合 @[${title}](weft://${kind}/${id}) 分析当前推进瓶颈并给出下一步建议`
        : `Analyze @[${title}](weft://${kind}/${id}) and suggest the next highest-leverage step`,
    )
    revealAiDrawer('thread')
  }

  return (
    <section
      data-testid="insights-work-lineage"
      className="rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)] p-4 shadow-xs space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-[var(--ink)]">
            {zh ? '作品链路与 @ 实体关联' : 'Work Lineage & @Entity Links'}
          </h3>
          <p className="text-xs text-[var(--ink-2)]">
            {zh
              ? '把统计洞察直接锚定到具体作品与任务；点击 @ 胶囊直达页面，或一键发给 Agent 复盘。'
              : 'Connect metrics directly to active projects & tasks. Click any @pill to jump in, or ask Agent to review.'}
          </p>
        </div>
        <Badge tone="neutral">
          {recentProjects.length} {zh ? '作品' : 'projects'} · {activeTasks.length} {zh ? '待办' : 'open tasks'}
        </Badge>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <div className="rounded-[12px] border border-[var(--line)] bg-[var(--bg-well)]/60 p-3 space-y-2">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--ink-2)]">
            <FolderKanban className="h-3.5 w-3.5 text-[var(--signal)]" />
            <span>{zh ? '近期推进中的作品' : 'Active Works & Projects'}</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {recentProjects.map((p) => (
              <div key={p.id} className="inline-flex items-center gap-1">
                <button
                  type="button"
                  data-testid={`insights-project-pill-${p.id}`}
                  onClick={() => onOpenProject(p.id)}
                  className="weft-pill-anim-project inline-flex items-center gap-1.5 rounded-full border border-[var(--line-strong)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--ink)] hover:border-[var(--signal)] cursor-pointer"
                >
                  <span className="text-[var(--signal)]">@</span>
                  <span className="max-w-[160px] truncate">{p.title}</span>
                  <span className="font-mono text-[9.5px] text-[var(--ink-3)]">{p.stage}</span>
                </button>
                <button
                  type="button"
                  title={zh ? '发给 Agent 复盘' : 'Ask Agent'}
                  onClick={() => askAgentAboutWork(p.title, 'project', p.id)}
                  className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--bg-surface)] text-[var(--ink-3)] hover:text-[var(--signal)] cursor-pointer"
                >
                  <Sparkles className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-[12px] border border-[var(--line)] bg-[var(--bg-well)]/60 p-3 space-y-2">
          <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--ink-2)]">
            <span className="inline-flex items-center gap-1.5">
              <CheckSquare className="h-3.5 w-3.5 text-[var(--ok)]" />
              <span>{zh ? '待推进关键任务' : 'Open Creator Tasks'}</span>
            </span>
            <button
              type="button"
              onClick={onOpenTasks}
              className="inline-flex items-center gap-0.5 text-[10.5px] font-medium text-[var(--signal)] hover:underline cursor-pointer"
            >
              <span>{zh ? '全部' : 'All'}</span>
              <ArrowRight className="h-3 w-3" />
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {activeTasks.map((tk) => (
              <div key={tk.id} className="inline-flex items-center gap-1">
                <button
                  type="button"
                  data-testid={`insights-task-pill-${tk.id}`}
                  onClick={onOpenTasks}
                  className="weft-pill-anim-task inline-flex items-center gap-1.5 rounded-full border border-[var(--line-strong)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--ink)] hover:border-[var(--ok)] cursor-pointer"
                >
                  <span className="text-[var(--ok)]">@</span>
                  <span className="max-w-[160px] truncate">{tk.title}</span>
                </button>
                <button
                  type="button"
                  title={zh ? '发给 Agent 拆解' : 'Ask Agent'}
                  onClick={() => askAgentAboutWork(tk.title, 'task', tk.id)}
                  className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--bg-surface)] text-[var(--ink-3)] hover:text-[var(--signal)] cursor-pointer"
                >
                  <Sparkles className="h-3 w-3" />
                </button>
              </div>
            ))}
            {activeTasks.length === 0 && (
              <span className="text-[11px] text-[var(--ink-3)]">
                {zh ? '当前所有任务均已完成' : 'All creator tasks are completed'}
              </span>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}
