import { useState } from 'react'
import { ArrowUpRight, Ellipsis, FileText, Pencil, Plus } from 'lucide-react'
import type { TaskDTO } from '../../api/endpoints/tasks'
import type { ModuleStatus, TopicModuleDTO } from '../../api/endpoints/topics'
import type { AssetDTO, CreatorProjectDTO } from '../../api/types.gen'
import { DocsIcon, DoingIcon, DoneIcon } from '../../components/icons/places'
import { ContextMenu, useContextMenu } from '../../components/ui/ContextMenu'
import { useI18n } from '../../i18n'
import { TaskFacts } from '../tasks/TaskFacts'
import { TaskTick } from '../tasks/TaskLine'
import { useTaskChange } from '../tasks/useTaskChange'
import { pictureUrl } from '../vault/media/mediaKind'
import { MODULE_STATUSES, moduleKindLabelKey, moduleStatusLabelKey } from './topicHelpers'

const NO_TOPICS = new Map<string, { name: string }>()
const MOST = 6

function Thumb({ id, asset, onOpen }: { id: string; asset?: AssetDTO; onOpen: () => void }) {
  const [lost, setLost] = useState(false)
  const src = pictureUrl(asset)
  const label = asset?.title || id
  return (
    <button type="button" className="weft-module-thumb" title={label} aria-label={label} data-testid={`module-asset-${id}`} onClick={onOpen}>
      {src && !lost ? <img src={src} alt="" loading="lazy" onError={() => setLost(true)} /> : <><FileText size={14} aria-hidden="true" /><span>{label}</span></>}
    </button>
  )
}

/** One module of a topic, as a part of its page: on the left what it is and how far, on the right what belongs to it and what is still to do. */
export function TopicModuleCard({ module, tasks, assetsById, project, highlighted, readOnly, onEdit, onStatus, onQuickAddTask, onOpenAsset, onOpenProject, onOpenTask }: {
  module: TopicModuleDTO
  tasks: readonly TaskDTO[]
  assetsById: Map<string, AssetDTO>
  project?: CreatorProjectDTO
  highlighted: boolean
  readOnly: boolean
  onEdit: () => void
  onStatus: (status: ModuleStatus) => void
  onQuickAddTask: (title: string) => Promise<boolean | void>
  onOpenAsset: (assetId: string) => void
  onOpenProject: (projectId: string) => void
  onOpenTask: (taskId: string) => void
}) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const { change } = useTaskChange()
  const menu = useContextMenu()
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const ids = module.asset_ids ?? []
  const add = async () => {
    const title = draft.trim()
    if (!title || busy) return
    setBusy(true)
    try {
      if ((await onQuickAddTask(title)) !== false) setDraft('')
    } finally {
      setBusy(false)
    }
  }
  const toggle = (task: TaskDTO) => {
    const status = task.status === 'done' ? 'todo' : 'done'
    void change(task, { status }, zh ? `「${task.title}」${status === 'done' ? '完成' : '改回待办'}` : `“${task.title}” is ${status === 'done' ? 'done' : 'open again'}`)
  }

  return (
    <section className="weft-part weft-module" data-testid={`module-card-${module.id}`} data-chosen={highlighted || undefined} onContextMenu={(e) => { if (!readOnly) menu.openMenu(e) }}>
      <header className="weft-part-head">
        <h2>{module.name}</h2>
        {!readOnly && (
          <button type="button" className="weft-icon-btn" data-size="sm" data-testid={`module-more-${module.id}`} aria-haspopup="menu" aria-label={`${zh ? '更多' : 'More'} · ${module.name}`}
            onClick={(e) => { const box = e.currentTarget.getBoundingClientRect(); menu.openAt(box.left, box.bottom + 5) }}><Ellipsis size={16} /></button>
        )}
        <p className="weft-module-state" data-status={module.status}>
          {module.status === 'done' ? <DoneIcon size={15} /> : module.status === 'active' ? <DoingIcon size={15} /> : <i />}
          {t(moduleKindLabelKey(module.kind))} · {t(moduleStatusLabelKey(module.status))}
        </p>
        {Boolean(module.tags?.length) && <p>{module.tags!.map((tag) => `#${tag}`).join('  ')}</p>}
      </header>

      <div className="weft-part-body">
        {module.summary && <p className="weft-module-about">{module.summary}</p>}
        {ids.length > 0 && (
          <div className="weft-module-thumbs">
            {ids.slice(0, MOST).map((id) => <Thumb key={id} id={id} asset={assetsById.get(id)} onOpen={() => onOpenAsset(id)} />)}
            {ids.length > MOST && <button type="button" className="weft-module-rest" onClick={onEdit}>+{ids.length - MOST}</button>}
          </div>
        )}
        <div className="weft-module-tasks">
          {tasks.map((task) => (
            <div key={task.id} className="weft-line" data-testid={`module-task-${task.id}`}>
              <TaskTick task={task} readOnly={readOnly} onToggle={() => toggle(task)} />
              <button type="button" className="weft-line-name" data-done={task.status === 'done' || undefined} onClick={() => onOpenTask(task.id)}>{task.title}</button>
              <div className="weft-line-facts"><TaskFacts task={task} show={task.status === 'done' ? [] : ['priority', 'due']} topicLookup={NO_TOPICS} /></div>
            </div>
          ))}
          {!readOnly && (
            <form className="weft-column-write" onSubmit={(e) => { e.preventDefault(); void add() }}>
              <Plus size={16} aria-hidden="true" />
              <input className="weft-bare-input" data-testid={`module-quick-task-input-${module.id}`} value={draft} onChange={(e) => setDraft(e.target.value)} aria-label={`${t('topics.addModuleTask')} · ${module.name}`} placeholder={zh ? '添加任务' : 'Add a task'} />
            </form>
          )}
        </div>
        {module.project_id && (
          <button type="button" className="weft-more" data-testid={`module-open-project-${module.id}`} onClick={() => onOpenProject(module.project_id!)}><DocsIcon size={16} /><span className="truncate">{project?.title || t('topics.openProject')}</span><ArrowUpRight size={13} /></button>
        )}
      </div>

      <ContextMenu open={menu.menu.open} x={menu.menu.x} y={menu.menu.y} onClose={menu.closeMenu} ariaLabel={module.name} testId="module-menu"
        items={[
          { id: 'edit', label: t('topics.editModule'), icon: <Pencil className="h-4 w-4" />, onSelect: onEdit },
          { id: 'line', divider: true },
          ...MODULE_STATUSES.map((status) => ({ id: `status-${status}`, label: t(moduleStatusLabelKey(status)), checked: module.status === status, onSelect: () => { if (module.status !== status) onStatus(status) } })),
        ]} />
    </section>
  )
}
