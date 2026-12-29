import { useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Copy, Download, FileText, ImageDown, ImagePlus, Loader2 } from 'lucide-react'
import { exportCanvasMarkdown, exportCanvasToProject, type CanvasEdgeDTO, type CanvasNodeDTO } from '../../api/endpoints/canvas'
import type { ResearchDigestDTO } from '../../api/endpoints/research'
import type { TaskDTO } from '../../api/endpoints/tasks'
import type { TopicDTO } from '../../api/endpoints/topics'
import { ingestAsset } from '../../api/endpoints/vault'
import type { AssetDTO } from '../../api/types.gen'
import { stripMarkdownToPlainText } from '../../components/markdown/markdownBlocks'
import type { ContextMenuItem } from '../../components/ui/ContextMenu'
import { host } from '../../host'
import { translate, useI18n } from '../../i18n'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { useM20CanvasT } from '../../i18n/m20CanvasCopy'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { objectPicture } from '../vault/objects/objectMedia'
import { buildCanvasSvgSnapshot, type CardWords } from './canvasExportSvg'
import { canvasKindLabelKey, effectiveNodeHeight, type CanvasEdgeRouting } from './canvasHelpers'
import { splitNoteMarkdownSegments } from './canvasJsonModel'
import { taskStatusLabelKey } from './taskHelpers'

export interface CanvasExportOptions {
  boardId: string
  boardTitle?: string
  nodeCount: number
  nodes: readonly CanvasNodeDTO[]
  edges: readonly CanvasEdgeDTO[]
  /** Who a line ends at, also where its card went into a folded group. */
  ends?: ReadonlyMap<string, CanvasNodeDTO>
  assetsById?: ReadonlyMap<string, AssetDTO>
  tasksById?: ReadonlyMap<string, TaskDTO>
  topicsById?: ReadonlyMap<string, TopicDTO>
  digestsById?: ReadonlyMap<string, ResearchDigestDTO>
  edgeRouting: CanvasEdgeRouting
  readOnly: boolean
  onExportedProject: (projectId: string) => void
}

const readPicture = async (url: string): Promise<string> => {
  const blob = await (await fetch(url)).blob()
  return new Promise((done, fail) => {
    const reader = new FileReader()
    reader.onload = () => done(String(reader.result))
    reader.onerror = () => fail(reader.error ?? new Error('unreadable'))
    reader.readAsDataURL(blob)
  })
}

/** Takes the board out of Weft, or puts a picture of it into the library. */
export function useCanvasExport({ boardId, boardTitle, nodeCount, nodes, edges, ends, assetsById, tasksById, topicsById, digestsById, edgeRouting, readOnly, onExportedProject }: CanvasExportOptions): { items: ContextMenuItem[]; icon: ReactNode } {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const { st } = useM13SpatialT()
  const { m20t } = useM20CanvasT()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const [busy, setBusy] = useState(false)
  const name = boardTitle || boardId
  const slug = name.replace(/[^a-zA-Z0-9\u4e00-\u9fff-_]+/g, '-').slice(0, 48) || 'canvas'

  const run = (does: () => Promise<void>) => async () => {
    if (busy || nodeCount === 0) return
    setBusy(true)
    try { await does() } catch { pushToast({ tone: 'error', title: translate('common.actionFailed') }) } finally { setBusy(false) }
  }
  /** A day by its date: "tomorrow" is no longer true in a picture that is looked at next week. */
  const day = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString(locale, { month: 'long', day: 'numeric' }) : '')
  /** Plain words, with their lines kept. A table or a chart in a note has no place in so small a text. */
  const plain = (markdown?: string) => stripMarkdownToPlainText(splitNoteMarkdownSegments(markdown ?? '').map((part) => (part.kind === 'markdown' ? part.content : '')).join('\n'), locale)
    .replace(/^\s*[-+]\s+\[x\]\s+/gim, '✓ ').replace(/^\s*[-+]\s+(?:\[ \]\s+)?/gm, '· ')
  const wordsOf = (node: CanvasNodeDTO): CardWords => {
    const ref = node.ref_id ?? ''
    const task = node.kind === 'task' ? tasksById?.get(ref) : undefined
    const topic = node.kind === 'topic' ? topicsById?.get(ref) : undefined
    const digest = node.kind === 'digest' ? digestsById?.get(ref) : undefined
    const name = task?.title || topic?.name || digest?.title || (node.kind === 'asset' && assetsById?.get(ref)?.title) || node.title || (node.kind === 'note' ? '' : st(canvasKindLabelKey(node.kind)))
    return {
      name, done: task?.status === 'done', dot: topic?.color || (node.kind === 'frame' && node.color?.startsWith('#') ? node.color : undefined),
      facts: (task ? [task.priority === 'p0' || task.priority === 'p1' ? task.priority.toUpperCase() : '', task.status === 'in_progress' || task.status === 'review' ? t(taskStatusLabelKey(task.status)) : '', day(task.due_at)] : digest ? [st(canvasKindLabelKey('digest')), day(digest.created_at)] : []).filter(Boolean).join('  '),
      text: plain(task?.description_md || topic?.description || digest?.diff_highlights?.[0] || digest?.summary_md || node.body_md),
    }
  }
  const draw = async () => {
    const pictures = new Map<string, string>()
    await Promise.all(nodes.map(async (node) => {
      const asset = node.kind === 'asset' && node.ref_id ? assetsById?.get(node.ref_id) : undefined
      const url = asset && !node.collapsed ? objectPicture(asset, effectiveNodeHeight(node)) : ''
      // A picture that cannot be read leaves its name on the board, and does not keep the rest from being saved.
      if (url) await readPicture(url).then((data) => pictures.set(node.id, data), () => undefined)
    }))
    return buildCanvasSvgSnapshot({ nodes, edges, ends, boardTitle: name, edgeRouting, pictures, says: new Map(nodes.map((node) => [node.id, wordsOf(node)])) })
  }

  const project = run(async () => {
    const res = await exportCanvasToProject(boardId, boardTitle ? { title: boardTitle } : {})
    void qc.invalidateQueries({ queryKey: queryKeys.projectsAll })
    pushToast({ tone: 'success', title: st('canvas.exportProjectToast', { title: res.project.title || name, count: res.linked_asset_count ?? 0 }) })
    onExportedProject(res.project.id)
  })
  const markdown = run(async () => {
    const res = await exportCanvasMarkdown(boardId)
    const copied = await host.copyText(res.markdown || '').then(() => true, () => false)
    pushToast({ tone: 'success', title: st(copied ? 'canvas.exportMarkdownToast' : 'canvas.exportMarkdownFallback', { count: res.node_count ?? nodeCount }) })
  })
  const picture = run(async () => {
    const url = URL.createObjectURL(new Blob([await draw()], { type: 'image/svg+xml;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `${slug}.svg`
    link.click()
    URL.revokeObjectURL(url)
    pushToast({ tone: 'success', title: m20t('canvas.exportSvgToast', { name: slug }) })
  })
  const keep = run(async () => {
    await ingestAsset({ file: new File([await draw()], `${slug}.svg`, { type: 'image/svg+xml' }), source_label: 'canvas-snapshot', title: zh ? `画布：${name}` : `Board: ${name}`, source_type: 'local', tags: ['canvas-snapshot'] })
    void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
    pushToast({ tone: 'success', title: m20t('canvas.saveSvgVaultToast') })
  })

  const blocked = busy || nodeCount === 0
  const icon = 'h-4 w-4'
  return {
    icon: busy ? <Loader2 className={`${icon} animate-spin`} /> : <Download className={icon} strokeWidth={1.8} />,
    items: [
      { id: 'export-svg', label: m20t('canvas.exportSvg'), icon: <ImageDown className={icon} />, disabled: blocked, onSelect: () => void picture() },
      { id: 'export-vault', label: m20t('canvas.saveSvgVault'), icon: <ImagePlus className={icon} />, disabled: readOnly || blocked, onSelect: () => void keep() },
      { id: 'export-markdown', label: st('canvas.exportMarkdown'), icon: <Copy className={icon} />, disabled: blocked, onSelect: () => void markdown() },
      { id: 'export-project', label: st('canvas.exportProject'), icon: <FileText className={icon} />, disabled: readOnly || blocked, onSelect: () => void project() },
    ],
  }
}
