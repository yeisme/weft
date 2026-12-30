import {TemplatePicker} from '../playbook/TemplatePicker'
import {instantiate,type WorkspaceTemplate} from '../../api/endpoints/templates'
import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react'
import { Check, ChevronDown, Loader2, Plus } from 'lucide-react'
import type { CanvasBoardSummaryDTO } from '../../api/endpoints/canvas'
import type { TopicDTO } from '../../api/endpoints/topics'
import type { CreatorProjectDTO } from '../../api/types.gen'
import { BoardIcon, DocsIcon } from '../../components/icons/places'
import { Popover } from '../../components/ui/Popover'
import { useI18n } from '../../i18n'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { normalizeCustomBoardId, resolveCanvasBoardMeta, type ResolvedBoardMeta } from './canvasBoardMeta'

export { normalizeCustomBoardId, resolveCanvasBoardMeta, type ResolvedBoardMeta }

export interface CanvasBoardSelectorProps {
  activeBoardId: string
  activeNodeCount?: number
  boards: readonly CanvasBoardSummaryDTO[]
  topics: readonly TopicDTO[]
  projects?: readonly CreatorProjectDTO[]
  readOnly: boolean
  hydrating?: boolean
  onSelectBoard: (boardId: string) => void
}

const dot = (color?: string) => <span className="flex w-[18px] justify-center"><i className="weft-dot" style={color ? { background: color } : undefined} /></span>

/** The name of the board, and behind it every other board there is or could be: one for each topic, one for each document, and your own. */
export function CanvasBoardSelector({ activeBoardId, activeNodeCount, boards, topics, projects = [], readOnly, hydrating = false, onSelectBoard }: CanvasBoardSelectorProps) {
  const [template,setTemplate]=useState<WorkspaceTemplate>()
  const zh = useI18n().locale === 'zh-CN'
  const { st } = useM13SpatialT()
  const button = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [name, setName] = useState('')
  const close = useCallback(() => setOpen(false), [])
  const counts = useMemo(() => {
    const map = new Map(boards.map((board) => [board.board_id, board.node_count]))
    if (typeof activeNodeCount === 'number') map.set(activeBoardId, activeNodeCount)
    return map
  }, [activeBoardId, activeNodeCount, boards])
  const meta = resolveCanvasBoardMeta(activeBoardId, topics, st('canvas.boardDefault'), projects)
  const own = boards.map((board) => board.board_id).filter((id) => id !== 'default' && !/^(topic|project):/.test(id))
  if (meta.kind === 'custom' && !own.includes(activeBoardId)) own.unshift(activeBoardId)

  const pick = (id: string) => { close(); onSelectBoard(id) }
  const row = (id: string, label: string, icon: ReactNode) => (
    <button key={id} type="button" role="menuitem" className="weft-menu-row" data-testid={`canvas-board-option-${id}`} aria-current={id === activeBoardId || undefined} onClick={() => pick(id)}>
      {icon}<span className="min-w-0 flex-1 truncate">{label}</span>
      {Boolean(counts.get(id)) && <span className="weft-rail-count">{counts.get(id)}</span>}
      {id === activeBoardId && <Check size={15} className="!text-[var(--signal)]" aria-hidden="true" />}
    </button>
  )
  const part = (label: string, rows: ReactNode[]) => rows.length > 0 && <div className="mt-1 border-t border-[var(--line)] pt-1"><p className="px-2 pt-1 text-[12px] leading-[22px] text-[var(--ink-3)]">{label}</p>{rows}</div>

  return (
    <>
      <button ref={button} type="button" className="weft-place-here" data-testid="canvas-board-selector-btn" aria-haspopup="menu" aria-expanded={open} aria-label={`${st('canvas.boardSelectorAria')} · ${meta.label}`} onClick={() => setOpen((was) => !was)}>
        {hydrating ? <Loader2 size={16} className="animate-spin text-[var(--ink-3)]" /> : meta.kind === 'topic' ? <i className="weft-dot mx-1" style={{ background: meta.color }} /> : meta.kind === 'project' ? <DocsIcon size={18} /> : <BoardIcon size={18} />}
        <span className="weft-place-name" data-testid="canvas-board-current-name">{meta.label}</span>
        <ChevronDown size={14} strokeWidth={2} aria-hidden="true" />
      </button>
      <small data-testid="canvas-board-current-count" title={zh ? '画布上的卡片' : 'Cards on the board'}>{counts.get(activeBoardId) ?? 0}</small>
      <Popover open={open} anchorRef={button} onClose={close} name="boards" role="menu" label={st('canvas.boardSelectorAria')} align="start" width={280} testId="canvas-board-selector-popover" className="max-h-[70vh] p-1.5">
        {row('default', st('canvas.boardDefault'), <BoardIcon size={18} />)}
        {own.map((id) => row(id, id.replace(/^custom:/, ''), <BoardIcon size={18} />))}
        {part(zh ? '话题的画布' : 'Boards of topics', topics.map((topic) => row(`topic:${topic.id}`, topic.name, dot(topic.color))))}
        {part(zh ? '文档的画布' : 'Boards of documents', projects.map((project) => row(`project:${project.id}`, project.title, <DocsIcon size={18} />)))}
        {!readOnly && (
          <form className="mt-1 flex flex-wrap items-center gap-2 border-t border-[var(--line)] px-2 pt-1.5" data-testid="canvas-board-new-form" onSubmit={async (e) => {
            e.preventDefault()
            const id = normalizeCustomBoardId(name)
            if(!id||busy)return
 if(template){
 setBusy(true);setError('')
 try{const v=await instantiate(template.id,id);if(v.board_id){pick(v.board_id);setName('');setTemplate(undefined)}}catch{setError(zh?'画布创建失败':'Could not create board')}finally{setBusy(false)}
 return
 }
            setName('')
            pick(id)
          }}>
            <TemplatePicker kind="board" value={template} onPick={setTemplate}/>
            {error&&<p role="alert">{error}</p>}
            <Plus size={16} className="shrink-0 text-[var(--ink-3)]" aria-hidden="true" />
            <input data-testid="canvas-board-new-input" value={name} onChange={(e) => setName(e.target.value)} aria-label={st('canvas.boardNewLabel')} placeholder={zh ? '新画布的名称' : 'Name of a new board'} className="weft-bare-input h-8 min-w-0 flex-1 bg-transparent text-[13px] text-[var(--ink)] outline-none placeholder:text-[var(--ink-3)]" />
            <button type="submit" className="weft-chip" data-size="sm" data-testid="canvas-board-new-submit" disabled={busy||!normalizeCustomBoardId(name)}>{zh ? '新建' : 'Create'}</button>
          </form>
        )}
      </Popover>
    </>
  )
}
