import type { QueryClient } from '@tanstack/react-query'
import { canvasQueryKeys, createCanvasNode, deleteCanvasNode } from '../../api/endpoints/canvas'
import type { TranslatorFn } from '../../i18n'
import type { QuickCreateActionId, ToastItem } from '../../state/ui'
import { useUndoStore } from '../../state/undoStore'
import { emitWeftUndo } from '../vault/undoEvent'
import type { AgentSlashItem } from './agentMentionData'

export function extractNoteTitle(markdown: string, fallback: string): string {
  const firstLine = markdown
    .split('\n')
    .map((line) => line.replace(/^#+\s*/, '').replace(/[*_`>-]+/g, '').trim())
    .find(Boolean)
  if (!firstLine) return fallback
  return firstLine.length > 52 ? `${firstLine.slice(0, 52)}…` : firstLine
}

export interface SaveCanvasNoteOptions {
  qc: QueryClient
  markdown: string
  fallbackTitle: string
  undoLabel: (title: string) => string
  boardId?: string
}

export async function saveMarkdownNoteToCanvas({
  qc,
  markdown,
  fallbackTitle,
  undoLabel,
  boardId = 'default',
}: SaveCanvasNoteOptions) {
  const body = markdown.trim()
  const title = extractNoteTitle(body, fallbackTitle)
  const spec = {
    board_id: boardId,
    kind: 'note' as const,
    title,
    body_md: body,
    x: 140 + Math.round(Math.random() * 140),
    y: 140 + Math.round(Math.random() * 120),
    w: 280,
    h: 204,
  }
  const created = await createCanvasNode(spec)
  void qc.invalidateQueries({ queryKey: canvasQueryKeys.board(boardId) })
  void qc.invalidateQueries({ queryKey: canvasQueryKeys.boards })

  let currentNodeId = created.id
  emitWeftUndo({
    label: undoLabel(title),
    undo: async () => {
      await deleteCanvasNode(currentNodeId)
      void qc.invalidateQueries({ queryKey: canvasQueryKeys.board(boardId) })
      void qc.invalidateQueries({ queryKey: canvasQueryKeys.boards })
    },
    redo: async () => {
      const recreated = await createCanvasNode(spec)
      currentNodeId = recreated.id
      void qc.invalidateQueries({ queryKey: canvasQueryKeys.board(boardId) })
      void qc.invalidateQueries({ queryKey: canvasQueryKeys.boards })
    },
  })

  return created
}

export interface RunSlashCommandOptions {
  item: AgentSlashItem
  remainingText?: string
  currentInput: string
  t: TranslatorFn
  openQuickCreate: (action?: QuickCreateActionId) => void
  pushToast: (toast: Omit<ToastItem, 'id' | 'createdAt'>) => string
  setInput: (val: string) => void
  setSelectedSkillSlug: (slug: string | null) => void
  onDropCanvasNote: (text: string) => Promise<void> | void
}

export function runAgentSlashCommand({
  item,
  remainingText,
  currentInput,
  t,
  openQuickCreate,
  pushToast,
  setInput,
  setSelectedSkillSlug,
  onDropCanvasNote,
}: RunSlashCommandOptions): void {
  if (item.action === 'undo') {
    void useUndoStore
      .getState()
      .undo()
      .then((entry) => {
        pushToast({
          tone: 'info',
          title: entry ? t('undo.undidToast', { label: entry.label }) : t('agentBar.cmdUndoDone'),
        })
      })
      .catch((err) => {
        pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
      })
    return
  }
  if (item.action === 'new_task') {
    openQuickCreate('task')
    return
  }
  if (item.action === 'new_topic') {
    openQuickCreate('topic')
    return
  }
  if (item.action === 'add_canvas_note') {
    const text = (remainingText ?? '').trim()
    if (text) {
      void onDropCanvasNote(text)
    } else {
      setInput('/canvas ')
    }
    return
  }
  if (item.action === 'research') {
    const text = (remainingText ?? '').trim()
    if (!text) {
      openQuickCreate('url')
    } else if (item.promptTemplate) {
      setInput(`${item.promptTemplate}: ${text}`)
    }
    return
  }
  if (item.skillSlug) {
    setSelectedSkillSlug(item.skillSlug)
  }
  if (item.promptTemplate && !currentInput.trim()) {
    setInput(item.promptTemplate)
  }
}
