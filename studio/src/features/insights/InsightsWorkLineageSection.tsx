import { ArrowRight, CheckSquare, FolderKanban, Sparkles } from 'lucide-react'
import type { CreatorProjectDTO } from '../../api/types.gen'
import type { TaskDTO } from '../../api/endpoints/tasks'
import { Tooltip } from '../../components/ui/Tooltip'
import { getStageColor } from '../../design/stageColors'
import { useI18nStore } from '../../i18n'
import { useUIStore } from '../../state/ui'

interface InsightsWorkLineageSectionProps {
  projects: CreatorProjectDTO[]
  tasks: TaskDTO[]
  onOpenProject: (projectId: string) => void
  onOpenTasks: () => void
}

const STAGE_LABELS: Record<string, { zh: string; en: string }> = {
  spark: { zh: '收集箱', en: 'Spark' },
  idea: { zh: '构想', en: 'Idea' },
  curated: { zh: '已整理', en: 'Curated' },
  building: { zh: '实现中', en: 'Building' },
  realized: { zh: '已落地', en: 'Realized' },
  monetized: { zh: '已变现', en: 'Monetized' },
}

function formatStageLabel(stage: string, zh: boolean): string {
  const mapped = STAGE_LABELS[stage.trim().toLowerCase()]
  return mapped ? (zh ? mapped.zh : mapped.en) : stage
}

/**
 * Connects Insights charts directly to real creator works (Projects & Tasks) via
 * restrained typographic rows and 1-click Agent synthesis triggers.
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
      className="@container rounded-[var(--radius-card,14px)] border border-[var(--line)] bg-[var(--bg-surface)] shadow-[var(--shadow-card)]"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-3.5 sm:px-5">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-[var(--ink)]">
            {zh ? '作品链路与实体关联' : 'Work Lineage'}
          </h3>
          <p className="mt-0.5 text-xs text-[var(--ink-2)]">
            {zh
              ? '把统计洞察直接锚定到具体作品与任务，点击直达页面或交由 Agent 复盘。'
              : 'Connect metrics directly to active projects and tasks, or hand off to Agent for review.'}
          </p>
        </div>
        <span className="shrink-0 text-[11px] font-medium tabular-nums text-[var(--ink-3)]">
          {recentProjects.length} {zh ? '作品' : 'projects'} · {activeTasks.length}{' '}
          {zh ? '待办' : 'open tasks'}
        </span>
      </div>

      <div
        data-testid="insights-work-lineage-grid"
        className="grid grid-cols-1 divide-y divide-[var(--line)] border-t border-[var(--line)] @2xl:grid-cols-2 @2xl:divide-x @2xl:divide-y-0"
      >
        <div className="min-w-0 px-4 py-3 sm:px-5">
          <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold text-[var(--ink-2)]">
            <FolderKanban className="h-3.5 w-3.5 text-[var(--ink-3)]" />
            <span>{zh ? '近期推进中的作品' : 'Active Works & Projects'}</span>
          </div>

          {recentProjects.length > 0 ? (
            <div className="divide-y divide-[var(--line)]">
              {recentProjects.map((p) => (
                <div
                  key={p.id}
                  className="group flex items-center justify-between gap-2 py-2 first:pt-1 last:pb-0.5"
                >
                  <button
                    type="button"
                    data-testid={`insights-project-pill-${p.id}`}
                    onClick={() => onOpenProject(p.id)}
                    className="flex min-w-0 flex-1 items-center gap-2 rounded-[var(--radius-chip,6px)] py-0.5 text-left transition-colors hover:text-[var(--signal)] cursor-pointer"
                  >
                    <span
                      aria-hidden="true"
                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: getStageColor(p.stage) }}
                    />
                    <span className="truncate text-[13px] font-medium text-[var(--ink)] group-hover:text-[var(--signal)]">
                      {p.title}
                    </span>
                    <span className="shrink-0 text-[11px] text-[var(--ink-3)]">
                      {formatStageLabel(p.stage, zh)}
                    </span>
                  </button>
                  <Tooltip label={zh ? '发给 Agent 复盘' : 'Ask Agent to review'}>
                    <button
                      type="button"
                      aria-label={zh ? `发给 Agent 复盘：${p.title}` : `Ask Agent about ${p.title}`}
                      onClick={() => askAgentAboutWork(p.title, 'project', p.id)}
                      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-control-sm,8px)] text-[var(--ink-3)] opacity-75 transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--signal)] group-hover:opacity-100 focus-visible:opacity-100 cursor-pointer"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                    </button>
                  </Tooltip>
                </div>
              ))}
            </div>
          ) : (
            <p className="py-1 text-xs text-[var(--ink-3)]">
              {zh ? '暂无推进中的作品' : 'No active projects yet'}
            </p>
          )}
        </div>

        <div className="min-w-0 px-4 py-3 sm:px-5">
          <div className="mb-2 flex items-center justify-between gap-2 text-[11px] font-semibold text-[var(--ink-2)]">
            <span className="inline-flex items-center gap-1.5">
              <CheckSquare className="h-3.5 w-3.5 text-[var(--ink-3)]" />
              <span>{zh ? '待推进关键任务' : 'Open Creator Tasks'}</span>
            </span>
            <button
              type="button"
              onClick={onOpenTasks}
              className="inline-flex items-center gap-0.5 text-[11px] font-medium text-[var(--signal)] hover:underline cursor-pointer"
            >
              <span>{zh ? '全部' : 'All'}</span>
              <ArrowRight className="h-3 w-3" />
            </button>
          </div>

          {activeTasks.length > 0 ? (
            <div className="divide-y divide-[var(--line)]">
              {activeTasks.map((tk) => (
                <div
                  key={tk.id}
                  className="group flex items-center justify-between gap-2 py-2 first:pt-1 last:pb-0.5"
                >
                  <button
                    type="button"
                    data-testid={`insights-task-pill-${tk.id}`}
                    onClick={onOpenTasks}
                    className="flex min-w-0 flex-1 items-center gap-2 rounded-[var(--radius-chip,6px)] py-0.5 text-left transition-colors hover:text-[var(--signal)] cursor-pointer"
                  >
                    <span
                      aria-hidden="true"
                      className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--ok)]"
                    />
                    <span className="truncate text-[13px] font-medium text-[var(--ink)] group-hover:text-[var(--signal)]">
                      {tk.title}
                    </span>
                  </button>
                  <Tooltip label={zh ? '发给 Agent 拆解' : 'Ask Agent to break down'}>
                    <button
                      type="button"
                      aria-label={zh ? `发给 Agent 拆解：${tk.title}` : `Ask Agent about ${tk.title}`}
                      onClick={() => askAgentAboutWork(tk.title, 'task', tk.id)}
                      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-control-sm,8px)] text-[var(--ink-3)] opacity-75 transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--signal)] group-hover:opacity-100 focus-visible:opacity-100 cursor-pointer"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                    </button>
                  </Tooltip>
                </div>
              ))}
            </div>
          ) : (
            <p className="py-1 text-xs text-[var(--ink-3)]">
              {zh ? '当前所有任务均已完成' : 'All creator tasks are completed'}
            </p>
          )}
        </div>
      </div>
    </section>
  )
}
