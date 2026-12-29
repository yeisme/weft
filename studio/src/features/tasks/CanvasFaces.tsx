import type { CSSProperties, ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Check, Flag, ListChecks } from 'lucide-react'
import type { CanvasNodeDTO } from '../../api/endpoints/canvas'
import { getPrototype, prototypeQueryKeys } from '../../api/endpoints/prototypes'
import type { ResearchDigestDTO } from '../../api/endpoints/research'
import type { TaskDTO } from '../../api/endpoints/tasks'
import type { TopicDTO } from '../../api/endpoints/topics'
import type { AssetDTO } from '../../api/types.gen'
import { renderInlineMarkdown, type InlineMarkdownHandlers } from '../../components/markdown/WeftMarkdownInline'
import { useI18n } from '../../i18n'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { ScreenPicture } from '../prototypes/ScreenPicture'
import '../prototypes/prototypesCraft.css'
import { computeTopicProgress } from '../topics/topicHelpers'
import { ObjectThing } from '../vault/objects/ObjectThing'
import type { CanvasNodeActs } from './canvasActs'
import { useCanvasCopyT } from './canvasCopy'
import { canvasKindLabelKey, effectiveNodeHeight, resolveNodeVariant } from './canvasHelpers'
import { assetLook, CAPTION } from './canvasLook'
import { CanvasNameField } from './CanvasNameField'
import { TaskFacts } from './TaskFacts'

const NO_TOPICS: ReadonlyMap<string, { name: string }> = new Map()

/** A file as it looks in the library. Its name stands under it where it does not say it itself. */
export function AssetFace({ node, asset }: { node: CanvasNodeDTO; asset: AssetDTO }) {
  const { kind, named } = assetLook(asset)
  const height = effectiveNodeHeight(node) - (named ? CAPTION : 0)
  return (
    <>
      <div className="obj" data-object={kind} style={{ '--h': `${height}px` } as CSSProperties}>
        <div className="obj-body"><ObjectThing asset={asset} kind={kind} height={height} /></div>
      </div>
      {named && <p className="weft-node-caption">{asset.title || asset.id}</p>}
    </>
  )
}

/** A screen of a prototype, as it is and made small. */
export function ScreenFace({ node, title }: { node: CanvasNodeDTO; title: string }) {
  const id = String(node.meta?.prototype_id ?? '')
  const { data } = useQuery({ queryKey: prototypeQueryKeys.prototype(id), queryFn: ({ signal }) => getPrototype(id, signal), enabled: Boolean(id), staleTime: 30_000, retry: false })
  const screen = data?.screens?.find((item) => item.id === node.meta?.screen_id)
  return (
    <>
      <div className="weft-node-screen">{screen && <ScreenPicture prototypeId={id} screen={screen} device={String(node.meta?.device_type ?? 'desktop')} />}</div>
      <p className="weft-node-caption">{title}</p>
    </>
  )
}

/** The sign somebody gave a card, in words. */
export function NodeMark({ node }: { node: CanvasNodeDTO }) {
  const ct = useCanvasCopyT()
  const variant = resolveNodeVariant(node)
  if (variant === 'sticky') return null
  const Icon = variant === 'milestone' ? Flag : ListChecks
  return <span data-testid={`canvas-node-variant-badge-${node.id}`}><Icon size={13} strokeWidth={1.8} aria-hidden="true" />{ct(variant === 'milestone' ? 'markMilestone' : 'markChecklist')}</span>
}

function TaskFace({ task, readOnly, onToggle }: { task: TaskDTO; readOnly: boolean; onToggle: (task: TaskDTO) => void }) {
  const ct = useCanvasCopyT()
  const done = task.status === 'done'
  return (
    <button type="button" tabIndex={-1} className="weft-tick" data-testid={`canvas-task-toggle-${task.id}`} disabled={readOnly} aria-pressed={done} aria-label={`${ct(done ? 'notDone' : 'done')} · ${task.title}`}
      onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); onToggle(task) }}><Check size={11} strokeWidth={3} /></button>
  )
}

function TopicProgress({ topic }: { topic: TopicDTO }) {
  const ct = useCanvasCopyT()
  const { doneModules, totalModules, pct } = computeTopicProgress(topic)
  if (!totalModules) return null
  return <><span>{ct('parts', { done: doneModules, total: totalModules })}</span><i className="weft-meter" data-full={pct >= 100 || undefined}><i style={{ transform: `scaleX(${pct / 100})` }} /></i></>
}

export interface WordsFaceProps {
  node: CanvasNodeDTO
  title: string
  readOnly: boolean
  task?: TaskDTO
  topic?: TopicDTO
  digest?: ResearchDigestDTO
  handlers: InlineMarkdownHandlers
  /** Its name is asked for from outside, for a task that has just been made. */
  writing: boolean
  acts: CanvasNodeActs
}

/** Everything that is told in words: what it is called, how it stands, and what it is about for as long as there is room. */
export function WordsFace({ node, title, readOnly, task, topic, digest, handlers, writing, acts }: WordsFaceProps) {
  const { locale } = useI18n()
  const { st } = useM13SpatialT()
  const ct = useCanvasCopyT()
  const text = (task?.description_md || topic?.description || digest?.diff_highlights?.[0] || digest?.summary_md || node.body_md || '').trim()
  const facts: ReactNode = task ? <TaskFacts task={task} show={['priority', 'state', 'who', 'due']} topicLookup={NO_TOPICS} />
    : topic ? <TopicProgress topic={topic} />
      : node.kind === 'digest' ? <><span>{st(canvasKindLabelKey('digest'))}</span>{digest && <span>{new Date(digest.created_at).toLocaleDateString(locale, { month: 'long', day: 'numeric' })}</span>}{digest && !digest.read_at && <span className="weft-node-new">{ct('unread')}</span>}</>
        : node.kind === 'asset' ? <span>{ct('gone')}</span> : null
  return (
    <>
      <div className="weft-node-head">
        {task ? <TaskFace task={task} readOnly={readOnly} onToggle={acts.onToggleTask} /> : node.kind === 'topic' && <i className="weft-dot" style={topic?.color ? { background: topic.color } : undefined} />}
        {task ? <CanvasNameField name={title} label={ct('rename')} testId={`canvas-task-name-${task.id}`} writing={writing} readOnly={readOnly} done={task.status === 'done'} onWriting={acts.onWriting} onName={(name) => acts.onNameTask(task, name)} /> : <h3 className="weft-node-name">{title}</h3>}
      </div>
      <div className="weft-node-facts"><NodeMark node={node} />{facts}</div>
      {text && <div className="weft-node-text">{renderInlineMarkdown(text, `canvas-${node.id}`, handlers)}</div>}
    </>
  )
}
