import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Check, ChevronDown, FolderKanban, LayoutDashboard, Loader2, Plus } from 'lucide-react'
import type { CanvasBoardSummaryDTO } from '../../api/endpoints/canvas'
import type { TopicDTO } from '../../api/endpoints/topics'
import type { CreatorProjectDTO } from '../../api/types.gen'
import { getStageColor } from '../../design/stageColors'
import { useI18n } from '../../i18n'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import {
  normalizeCustomBoardId,
  resolveCanvasBoardMeta,
  type ResolvedBoardMeta,
} from './canvasBoardMeta'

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

export function CanvasBoardSelector({
  activeBoardId,
  activeNodeCount,
  boards,
  topics,
  projects = [],
  readOnly,
  hydrating = false,
  onSelectBoard,
}: CanvasBoardSelectorProps) {
  const { t } = useI18n()
  const { st } = useM13SpatialT()
  const [open, setOpen] = useState(false)
  const [newName, setNewName] = useState('')
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  const countsByBoard = useMemo(() => {
    const map = new Map<string, number>()
    for (const b of boards) {
      map.set(b.board_id, b.node_count)
    }
    if (typeof activeNodeCount === 'number') {
      map.set(activeBoardId, activeNodeCount)
    }
    return map
  }, [activeBoardId, activeNodeCount, boards])

  const activeMeta = useMemo(
    () => resolveCanvasBoardMeta(activeBoardId, topics, st('canvas.boardDefault'), projects),
    [activeBoardId, projects, st, topics],
  )

  const customBoards = useMemo(() => {
    const list = boards.filter(
      (b) =>
        b.board_id !== 'default' &&
        !b.board_id.startsWith('topic:') &&
        !b.board_id.startsWith('project:'),
    )
    if (activeMeta.kind === 'custom' && !list.some((b) => b.board_id === activeBoardId)) {
      return [
        {
          board_id: activeBoardId,
          node_count: activeNodeCount ?? 0,
          edge_count: 0,
          updated_at: '',
        },
        ...list,
      ]
    }
    return list
  }, [activeBoardId, activeMeta.kind, activeNodeCount, boards])

  const currentCount = countsByBoard.get(activeBoardId) ?? 0
  const defaultCount = countsByBoard.get('default') ?? 0

  const handleSelect = (boardId: string) => {
    setOpen(false)
    onSelectBoard(boardId)
  }

  const handleCreateCustom = (e: FormEvent) => {
    e.preventDefault()
    if (readOnly) return
    const nextId = normalizeCustomBoardId(newName)
    if (!nextId) return
    setNewName('')
    setOpen(false)
    onSelectBoard(nextId)
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        data-testid="canvas-board-selector-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={st('canvas.boardSelectorAria')}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex h-8 max-w-[240px] items-center gap-1.5 rounded-[9px] border border-[var(--line-strong)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--ink)] shadow-2xs transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
      >
        {hydrating ? (
          <Loader2 className="h-3 w-3 shrink-0 animate-spin text-[var(--signal)]" />
        ) : (
          <span
            className="h-2 w-2 shrink-0 rounded-full"
            style={{ backgroundColor: activeMeta.color }}
          />
        )}
        <span data-testid="canvas-board-current-name" className="truncate">
          {activeMeta.label}
        </span>
        <span
          data-testid="canvas-board-current-count"
          className="shrink-0 rounded-full bg-[var(--bg-well)] px-1.5 py-0.5 font-mono text-[10px] leading-none tabular-nums text-[var(--ink-2)]"
        >
          {currentCount}
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-[var(--ink-3)] transition-transform ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && (
        <div
          data-testid="canvas-board-selector-popover"
          role="menu"
          style={{ zIndex: 'var(--z-canvas-popover)' }}
          className="absolute right-0 top-full z-[82] mt-1.5 max-h-[70vh] w-72 overflow-y-auto rounded-[14px] border border-[var(--line-strong)] bg-[var(--bg-surface)] p-1.5 shadow-[var(--shadow-float)]"
        >
          {/* Main default board */}
          <div className="px-2 pb-1 pt-1 text-[10px] font-semibold tracking-wider text-[var(--ink-3)] uppercase">
            {st('canvas.boardSectionMain')}
          </div>
          <button
            type="button"
            role="menuitem"
            data-testid="canvas-board-option-default"
            onClick={() => handleSelect('default')}
            className={`flex w-full items-center justify-between gap-2 rounded-[9px] px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer ${
              activeBoardId === 'default'
                ? 'bg-[var(--signal-bg)] font-semibold text-[var(--signal)]'
                : 'text-[var(--ink)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            <span className="flex min-w-0 items-center gap-2">
              <LayoutDashboard className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{st('canvas.boardDefault')}</span>
            </span>
            <span className="flex shrink-0 items-center gap-1.5 font-mono text-[10px] tabular-nums text-[var(--ink-3)]">
              <span>{st('canvas.boardNodeCount', { count: defaultCount })}</span>
              {activeBoardId === 'default' && <Check className="h-3 w-3 text-[var(--signal)]" />}
            </span>
          </button>

          {/* Topic boards */}
          <div className="mt-2 border-t border-[var(--line)] px-2 pb-1 pt-2 text-[10px] font-semibold tracking-wider text-[var(--ink-3)] uppercase">
            {st('canvas.boardSectionTopics')}
          </div>
          {topics.length === 0 ? (
            <div className="px-2.5 py-1.5 text-[11px] text-[var(--ink-3)]">
              {st('canvas.boardEmptyTopics')}
            </div>
          ) : (
            <div className="space-y-0.5">
              {topics.map((topic) => {
                const targetId = `topic:${topic.id}`
                const isActive = activeBoardId === targetId
                const modCount = topic.modules?.length ?? 0
                const nodeCount = countsByBoard.get(targetId)
                return (
                  <button
                    key={topic.id}
                    type="button"
                    role="menuitem"
                    data-testid={`canvas-board-option-${targetId}`}
                    onClick={() => handleSelect(targetId)}
                    className={`flex w-full items-center justify-between gap-2 rounded-[9px] px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-[var(--signal-bg)] font-semibold text-[var(--signal)]'
                        : 'text-[var(--ink)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: topic.color || 'var(--signal)' }}
                      />
                      <span className="truncate">{topic.name}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5 font-mono text-[10px] tabular-nums text-[var(--ink-3)]">
                      <span>
                        {typeof nodeCount === 'number' && nodeCount > 0
                          ? st('canvas.boardNodeCount', { count: nodeCount })
                          : st('canvas.boardModuleCount', { count: modCount })}
                      </span>
                      {isActive && <Check className="h-3 w-3 text-[var(--signal)]" />}
                    </span>
                  </button>
                )
              })}
            </div>
          )}

          {/* Build Project boards */}
          <div className="mt-2 border-t border-[var(--line)] px-2 pb-1 pt-2 text-[10px] font-semibold tracking-wider text-[var(--ink-3)] uppercase">
            {st('canvas.boardSectionProjects')}
          </div>
          {projects.length === 0 ? (
            <div className="px-2.5 py-1.5 text-[11px] text-[var(--ink-3)]">
              {st('canvas.boardEmptyProjects')}
            </div>
          ) : (
            <div className="space-y-0.5">
              {projects.map((project) => {
                const targetId = `project:${project.id}`
                const isActive = activeBoardId === targetId
                const nodeCount = countsByBoard.get(targetId)
                const accent = getStageColor(project.stage)
                return (
                  <button
                    key={project.id}
                    type="button"
                    role="menuitem"
                    data-testid={`canvas-board-option-${targetId}`}
                    onClick={() => handleSelect(targetId)}
                    className={`flex w-full items-center justify-between gap-2 rounded-[9px] px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-[var(--signal-bg)] font-semibold text-[var(--signal)]'
                        : 'text-[var(--ink)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: accent }}
                      />
                      <span className="truncate">{project.title}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5 font-mono text-[10px] tabular-nums text-[var(--ink-3)]">
                      <span>
                        {typeof nodeCount === 'number' && nodeCount > 0
                          ? st('canvas.boardNodeCount', { count: nodeCount })
                          : t(`stage.${project.stage}` as const)}
                      </span>
                      {isActive && <Check className="h-3 w-3 text-[var(--signal)]" />}
                    </span>
                  </button>
                )
              })}
            </div>
          )}

          {/* Extra custom boards */}
          {customBoards.length > 0 && (
            <>
              <div className="mt-2 border-t border-[var(--line)] px-2 pb-1 pt-2 text-[10px] font-semibold tracking-wider text-[var(--ink-3)] uppercase">
                {st('canvas.boardSectionCustom')}
              </div>
              <div className="space-y-0.5">
                {customBoards.map((board) => {
                  const isActive = activeBoardId === board.board_id
                  const label = board.board_id.startsWith('custom:')
                    ? board.board_id.slice('custom:'.length)
                    : board.board_id
                  const count = countsByBoard.get(board.board_id) ?? board.node_count
                  return (
                    <button
                      key={board.board_id}
                      type="button"
                      role="menuitem"
                      data-testid={`canvas-board-option-${board.board_id}`}
                      onClick={() => handleSelect(board.board_id)}
                      className={`flex w-full items-center justify-between gap-2 rounded-[9px] px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-[var(--signal-bg)] font-semibold text-[var(--signal)]'
                          : 'text-[var(--ink)] hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <FolderKanban className="h-3.5 w-3.5 shrink-0 text-[var(--ink-3)]" />
                        <span className="truncate">{label}</span>
                      </span>
                      <span className="flex shrink-0 items-center gap-1.5 font-mono text-[10px] tabular-nums text-[var(--ink-3)]">
                        <span>{st('canvas.boardNodeCount', { count })}</span>
                        {isActive && <Check className="h-3 w-3 text-[var(--signal)]" />}
                      </span>
                    </button>
                  )
                })}
              </div>
            </>
          )}

          {/* Inline create standalone board */}
          {!readOnly && (
            <form
              data-testid="canvas-board-new-form"
              onSubmit={handleCreateCustom}
              className="mt-2 border-t border-[var(--line)] px-1.5 pb-1 pt-2"
            >
              <label
                htmlFor="canvas-board-new-input"
                className="mb-1 block px-1 text-[10px] font-semibold tracking-wider text-[var(--ink-3)] uppercase"
              >
                {st('canvas.boardNewLabel')}
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  id="canvas-board-new-input"
                  data-testid="canvas-board-new-input"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder={st('canvas.boardNewPlaceholder')}
                  className="h-7 min-w-0 flex-1 rounded-[8px] border border-[var(--line)] bg-[var(--bg-canvas)] px-2 text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--line-strong)] focus:outline-none"
                />
                <button
                  type="submit"
                  data-testid="canvas-board-new-submit"
                  disabled={!normalizeCustomBoardId(newName)}
                  className="inline-flex h-7 shrink-0 items-center gap-1 rounded-[8px] bg-[var(--accent)] px-2 text-[11px] font-medium text-[var(--accent-fg)] transition-opacity hover:opacity-90 disabled:opacity-40 cursor-pointer"
                >
                  <Plus className="h-3 w-3" />
                  <span>{st('canvas.boardNewCreate')}</span>
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </div>
  )
}
