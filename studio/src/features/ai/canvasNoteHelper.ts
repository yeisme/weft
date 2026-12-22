import type { QueryClient } from '@tanstack/react-query'
import {
  canvasQueryKeys,
  createCanvasNode,
  deleteCanvasNode,
  getCanvasBoard,
  type CanvasBoardResponse,
  type CanvasNodeDTO,
} from '../../api/endpoints/canvas'
import { parseWeftUi } from '../../components/markdown/generativeUiSpec'
import type { TranslatorFn } from '../../i18n'
import type { QuickCreateActionId, ToastItem } from '../../state/ui'
import { useUndoStore } from '../../state/undoStore'
import { emitWeftUndo } from '../vault/undoEvent'
import type { AgentSlashItem } from './agentMentionData'
import type { AgentOutputFormat } from './OutputFormatChips'
import { stripFencedBlocks } from './replyBlockExtractor'

export const CANVAS_FOCUS_NODE_EVENT = 'weft:canvas-focus-node'

const NOTE_W = 280
const NOTE_H = 204
const SNAP_PX = 16
const SLOT_GAP_X = 32
const SLOT_GAP_Y = 32
const OVERLAP_PAD = 24

function snap16(value: number): number {
  return Math.round(value / SNAP_PX) * SNAP_PX
}

function nodeHeight(node: CanvasNodeDTO): number {
  return node.collapsed ? 42 : Math.max(88, node.h || 150)
}

function overlapsExistingNode(
  x: number,
  y: number,
  w: number,
  h: number,
  nodes: readonly CanvasNodeDTO[],
): boolean {
  for (const n of nodes) {
    const nw = n.w || 260
    const nh = nodeHeight(n)
    if (
      x - OVERLAP_PAD < n.x + nw &&
      x + w + OVERLAP_PAD > n.x &&
      y - OVERLAP_PAD < n.y + nh &&
      y + h + OVERLAP_PAD > n.y
    ) {
      return true
    }
  }
  return false
}

export function findFreeCanvasSlot(
  existingNodes: readonly CanvasNodeDTO[],
  w = NOTE_W,
  h = NOTE_H,
): { x: number; y: number; z_index: number } {
  if (existingNodes.length === 0) {
    return { x: 64, y: 64, z_index: 12 }
  }

  let minX = Infinity
  let maxY = -Infinity
  let maxZ = 10
  for (const n of existingNodes) {
    minX = Math.min(minX, n.x)
    maxY = Math.max(maxY, n.y + nodeHeight(n))
    maxZ = Math.max(maxZ, n.z_index ?? 0)
  }

  const baseX = Math.max(48, snap16(Number.isFinite(minX) ? minX : 48))
  const baseY = snap16((Number.isFinite(maxY) ? maxY : 48) + 48)
  const stepX = snap16(w + SLOT_GAP_X)
  const stepY = snap16(h + SLOT_GAP_Y)

  for (let row = 0; row < 12; row++) {
    for (let col = 0; col < 3; col++) {
      const cx = baseX + col * stepX
      const cy = baseY + row * stepY
      if (!overlapsExistingNode(cx, cy, w, h, existingNodes)) {
        return { x: cx, y: cy, z_index: maxZ + 1 }
      }
    }
  }

  return { x: baseX, y: baseY + 12 * stepY, z_index: maxZ + 1 }
}

function resolveActiveBoardId(explicitBoardId?: string): string {
  if (explicitBoardId && explicitBoardId.trim()) return explicitBoardId.trim()
  if (typeof window !== 'undefined' && window.location.pathname === '/tasks') {
    const param = new URLSearchParams(window.location.search).get('board')?.trim()
    if (param) return param
  }
  return 'default'
}

function leadingCard(markdown: string) {
  const match = /^```weft-ui[ \t]*\r?\n([\s\S]*?)\r?\n```(?:\s|$)/i.exec(markdown.trimStart())
  if (!match) return null
  const parsed = parseWeftUi(match[1])
  return parsed.ok ? parsed.specs[0] : null
}

function cardTitle(card: NonNullable<ReturnType<typeof leadingCard>>): string {
  return card.kind === 'asset-compare'
    ? card.items.slice(0, 2).map(item => item.title).join(' / ')
    : card.title ?? ''
}

export function extractNoteTitle(markdown: string, fallback: string): string {
  const card = leadingCard(markdown)
  if (card) {
    const title = cardTitle(card)
    return title ? Array.from(title).slice(0, 52).join('') : fallback
  }
  // Fenced blocks are skipped: a reply that opens with code or a card they cannot parse would
  // otherwise be titled by its fence marker.
  const firstLine = stripFencedBlocks(markdown)
    .split('\n')
    .map((line) => line.replace(/^#+\s*/, '').replace(/[*_`>-]+/g, '').trim())
    .find(Boolean)
  if (!firstLine) return fallback
  return firstLine.length > 52 ? `${firstLine.slice(0, 52)}…` : firstLine
}

const HEADLINE_MAX = 60

/**
 * A short plain heading for an artifact made from an agent reply (Save to prototype, Distill into
 * playbook): the title of a leading weft-ui card, else the first line of prose. Fenced blocks are
 * skipped, so a reply that opens with a card is never titled by its fence marker.
 */
export function replyHeadline(markdown: string, fallback: string): string {
  const card = leadingCard(markdown)
  const fromCard = card ? cardTitle(card) : ''
  const line = fromCard || stripFencedBlocks(markdown)
    .split('\n')
    .map((l) => l
      .replace(/^\s*(?:(?:#{1,6}|>|[-*+]|\d+[.)])\s+)+/, '')
      .replace(/^(?:\*\*|__|[*_`])+|(?:\*\*|__|[*_`])+$/g, '')
      .trim())
    .find(Boolean)
  if (!line) return fallback
  const chars = Array.from(line)
  return chars.length > HEADLINE_MAX ? `${chars.slice(0, HEADLINE_MAX).join('').trimEnd()}…` : line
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
  boardId,
}: SaveCanvasNoteOptions) {
  const targetBoardId = resolveActiveBoardId(boardId)
  const body = markdown.trim()
  const title = extractNoteTitle(body, fallbackTitle)

  let existingNodes = qc.getQueryData<CanvasBoardResponse>(canvasQueryKeys.board(targetBoardId))?.nodes
  if (!existingNodes) {
    try {
      const fetched = await getCanvasBoard(targetBoardId)
      existingNodes = fetched.nodes
    } catch {
      existingNodes = []
    }
  }

  const compare = leadingCard(body)?.kind === 'asset-compare'
  const w = compare ? 400 : NOTE_W
  const h = compare ? 496 : NOTE_H
  const slot = findFreeCanvasSlot(existingNodes, w, h)
  const spec = {
    board_id: targetBoardId,
    kind: 'note' as const,
    title,
    body_md: body,
    x: slot.x,
    y: slot.y,
    w, h,
    color: 'amber',
    z_index: slot.z_index,
  }
  const created = await createCanvasNode(spec)
  qc.setQueryData<CanvasBoardResponse>(canvasQueryKeys.board(targetBoardId), (prev) => {
    if (!prev) return prev
    if (prev.nodes.some((n) => n.id === created.id)) return prev
    return { ...prev, nodes: [...prev.nodes, created] }
  })
  void qc.invalidateQueries({ queryKey: canvasQueryKeys.board(targetBoardId) })
  void qc.invalidateQueries({ queryKey: canvasQueryKeys.boards })

  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(CANVAS_FOCUS_NODE_EVENT, {
        detail: { boardId: targetBoardId, node: created },
      }),
    )
  }

  let currentNodeId = created.id
  emitWeftUndo({
    label: undoLabel(title),
    undo: async () => {
      await deleteCanvasNode(currentNodeId)
      void qc.invalidateQueries({ queryKey: canvasQueryKeys.board(targetBoardId) })
      void qc.invalidateQueries({ queryKey: canvasQueryKeys.boards })
    },
    redo: async () => {
      const recreated = await createCanvasNode(spec)
      currentNodeId = recreated.id
      void qc.invalidateQueries({ queryKey: canvasQueryKeys.board(targetBoardId) })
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
  setOutputFormat?: (format: AgentOutputFormat | null) => void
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
  setOutputFormat,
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
      .catch(() => {
        pushToast({ tone: 'error', title: t('common.actionFailed') })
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
  if (item.outputFormat && setOutputFormat) {
    setOutputFormat(item.outputFormat)
    return
  }
  if (item.fillPrompt && item.promptTemplate) {
    // `remainingText` is the composer AFTER the popover removed `/command`; `currentInput` is still the stale pre-strip
    // value, so it cannot tell "empty" from "just the command". Never discard what the user already wrote.
    const rest = (remainingText ?? '').trim()
    setInput(rest ? `${rest}\n${item.promptTemplate}` : item.promptTemplate)
    return
  }
  if (item.skillSlug) {
    setSelectedSkillSlug(item.skillSlug)
  }
  if (item.promptTemplate && !currentInput.trim()) {
    setInput(item.promptTemplate)
  }
}
