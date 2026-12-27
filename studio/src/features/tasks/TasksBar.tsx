import { CalendarRange, Columns3, LayoutDashboard, List, ListFilter, Rows3, SlidersHorizontal } from 'lucide-react'
import { Choice, Kinds } from '../../components/page/PageBar'
import { SheetRow, ToolSheet, ViewMenu, type ViewOption } from '../../components/page/PageTools'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { Switch } from '../../components/ui/Switch'
import { useI18n } from '../../i18n'
import type { TaskBoardPreferences } from './taskBoardPreferences'
import { TASK_PRIORITIES, TASK_STATUSES, taskPriorityLabelKey, taskStatusLabelKey } from './taskHelpers'
import type { TasksViewMode } from './taskPlace'
import type { SwimlaneGroupBy } from './TasksSwimlaneView'

interface Settings { prefs: TaskBoardPreferences; change: (patch: Partial<TaskBoardPreferences>) => void }

/** Whose tasks. */
export function TasksKinds({ prefs, change }: Settings) {
  const { locale, t } = useI18n()
  return (
    <Kinds label={t('tasks.filterAssigneeAria')} value={prefs.assignee} onChange={(assignee) => change({ assignee })} options={[
      { value: 'all', label: t('tasks.assigneeAll'), testId: 'tasks-assignee-all' },
      { value: 'user', label: t('tasks.assigneeUser'), testId: 'tasks-assignee-user' },
      { value: 'agent', label: locale === 'zh-CN' ? 'Agent 的' : 'Agents', testId: 'tasks-assignee-agent' },
    ]} />
  )
}

/** Which tasks, and how they are shown. */
export function TasksTools({ prefs, change, view, onView }: Settings & { view: TasksViewMode; onView: (view: TasksViewMode) => void }) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const views: ViewOption<TasksViewMode>[] = [
    { id: 'timeline', label: zh ? '时间线' : 'Timeline', Icon: CalendarRange },
    { id: 'checklist', label: zh ? '清单' : 'List', Icon: List },
    { id: 'kanban', label: zh ? '看板' : 'Board', Icon: Columns3 },
    { id: 'swimlane', label: zh ? '泳道' : 'Lanes', Icon: Rows3 },
    { id: 'canvas', label: zh ? '画布' : 'Canvas', Icon: LayoutDashboard },
  ]
  const columns = view === 'kanban' || view === 'swimlane'
  return (
    <>
      {view !== 'canvas' && (
        <ToolSheet name="filter" label={t('query.filter')} icon={<ListFilter className="h-4 w-4" />} count={prefs.priority === 'all' ? 0 : 1} width={300} testId="tasks-filter-btn" sheetTestId="tasks-filter-sheet">
          <SheetRow label={zh ? '紧急程度' : 'Priority'} tall>
            <Choice wide label={t('tasks.filterPriorityAria')} value={prefs.priority} onChange={(priority) => change({ priority })}
              options={[{ value: 'all' as const, label: zh ? '不限' : 'Any', testId: 'tasks-priority-all' }, ...TASK_PRIORITIES.map((value) => ({ value, label: value.toUpperCase(), testId: `tasks-priority-${value}` }))]} />
          </SheetRow>
          <p className="text-[12px] leading-[18px] text-[var(--ink-3)]">{prefs.priority === 'all' ? (zh ? 'P0 最急，P3 最不急。' : 'P0 is the most urgent, P3 the least.') : t(taskPriorityLabelKey(prefs.priority))}</p>
        </ToolSheet>
      )}
      <ViewMenu value={view} options={views} onChange={onView} label={zh ? '视图' : 'View'} testId="tasks-view-btn" menuTestId="tasks-view-menu" />
      {columns && (
        <ToolSheet name="display" label={zh ? '显示' : 'Display'} icon={<SlidersHorizontal className="h-4 w-4" />} width={312} testId="tasks-display-btn" sheetTestId="tasks-display-sheet">
          {view === 'swimlane' && (
            <SheetRow label={zh ? '每一行是' : 'One lane for each'} tall>
              <Choice<SwimlaneGroupBy> wide label={zh ? '泳道分组' : 'Lanes by'} value={prefs.group} onChange={(group) => change({ group })} options={[
                { value: 'priority', label: zh ? '紧急程度' : 'Priority', testId: 'swimlane-group-priority' },
                { value: 'topic', label: zh ? '话题' : 'Topic', testId: 'swimlane-group-topic' },
                { value: 'assignee', label: zh ? '谁来做' : 'Who', testId: 'swimlane-group-assignee' },
                { value: 'project', label: zh ? '文档' : 'Document', testId: 'swimlane-group-project' },
              ]} />
            </SheetRow>
          )}
          <SheetRow label={zh ? '排序' : 'Order'}>
            <div className="w-40"><CustomSelect variant="compact" align="right" ariaLabel={zh ? '排序' : 'Order'} dataTestId="tasks-order" value={prefs.manual ? 'manual' : 'auto'} onChange={(value) => change({ manual: value === 'manual' })}
              options={[{ value: 'auto', label: zh ? '紧急程度和日期' : 'Priority and date' }, { value: 'manual', label: zh ? '自己排' : 'My own' }]} /></div>
          </SheetRow>
          <SheetRow label={zh ? '紧凑一点' : 'Compact'}><Switch checked={prefs.compact} ariaLabel={zh ? '紧凑一点' : 'Compact'} dataTestId="tasks-compact" onCheckedChange={() => change({ compact: !prefs.compact })} /></SheetRow>
          <SheetRow label={zh ? '每列最多几个（超过时数字变红）' : 'At most in a column (the number turns red beyond it)'} tall>
            <div className="grid grid-cols-4 gap-2">
              {TASK_STATUSES.map((status) => (
                <label key={status} className="min-w-0 text-[12px] leading-[18px] text-[var(--ink-3)]">
                  <span className="block truncate">{t(taskStatusLabelKey(status))}</span>
                  <input type="number" min="1" inputMode="numeric" placeholder={zh ? '不限' : 'Any'} aria-label={`${zh ? '最多' : 'At most'} · ${t(taskStatusLabelKey(status))}`} value={prefs.limits[status] ?? ''} className="weft-number"
                    onChange={(e) => { const n = e.target.valueAsNumber; change({ limits: { ...prefs.limits, [status]: Number.isSafeInteger(n) && n > 0 ? n : undefined } }) }} />
                </label>
              ))}
            </div>
          </SheetRow>
        </ToolSheet>
      )}
    </>
  )
}
