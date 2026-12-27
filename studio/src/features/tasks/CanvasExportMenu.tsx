import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Copy, Download, FileCode2, FolderKanban, ImagePlus, Loader2 } from 'lucide-react'
import {
  exportCanvasMarkdown,
  exportCanvasToProject,
  type CanvasEdgeDTO,
  type CanvasNodeDTO,
} from '../../api/endpoints/canvas'
import { ingestAsset } from '../../api/endpoints/vault'
import { ToolMenu } from '../../components/page/PageTools'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { translate } from '../../i18n'
import { useM20CanvasT } from '../../i18n/m20CanvasCopy'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { buildCanvasSvgSnapshot } from './canvasExportSvg'
import type { CanvasEdgeRouting } from './canvasHelpers'

export interface CanvasExportMenuProps {
  boardId: string
  boardTitle?: string
  nodeCount: number
  nodes?: readonly CanvasNodeDTO[]
  edges?: readonly CanvasEdgeDTO[]
  edgeRouting?: CanvasEdgeRouting
  readOnly: boolean
  onExportedProject: (projectId: string) => void
}

async function copyTextWithFallback(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // Fall through to execCommand fallback
    }
  }
  if (typeof document === 'undefined') return false
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', 'true')
    ta.style.position = 'fixed'
    ta.style.left = '-9999px'
    document.body.appendChild(ta)
    ta.select()
    const ok = typeof document.execCommand === 'function' ? document.execCommand('copy') : false
    document.body.removeChild(ta)
    return ok
  } catch {
    return false
  }
}

/** Takes the board out of Weft, or puts a picture of it into the library. */
export function CanvasExportMenu({
  boardId,
  boardTitle,
  nodeCount,
  nodes = [],
  edges = [],
  edgeRouting = 'bezier',
  readOnly,
  onExportedProject,
}: CanvasExportMenuProps) {
  const { st } = useM13SpatialT()
  const { m20t } = useM20CanvasT()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const [busyAction, setBusyAction] = useState<'project' | 'markdown' | 'svg' | 'vault' | null>(null)

  const handleExportProject = async () => {
    if (readOnly || busyAction || nodeCount === 0) return
    setBusyAction('project')
    try {
      const res = await exportCanvasToProject(
        boardId,
        boardTitle ? { title: boardTitle } : {},
      )
      void qc.invalidateQueries({ queryKey: queryKeys.projectsAll })
      pushToast({
        tone: 'success',
        title: st('canvas.exportProjectToast', {
          title: res.project.title || boardTitle || boardId,
          count: res.linked_asset_count ?? 0,
        }),
      })
      onExportedProject(res.project.id)
    } catch {
      pushToast({ tone: 'error', title: translate('common.actionFailed') })
    } finally {
      setBusyAction(null)
    }
  }

  const buildSvg = () =>
    buildCanvasSvgSnapshot({
      nodes,
      edges,
      boardTitle: boardTitle || boardId,
      edgeRouting,
    })

  const safeSlug = (boardTitle || boardId).replace(/[^a-zA-Z0-9\u4e00-\u9fff-_]+/g, '-').slice(0, 48) || 'canvas'

  const handleExportSvg = () => {
    if (busyAction || nodeCount === 0) return
    const svg = buildSvg()
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${safeSlug}.svg`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
    pushToast({ tone: 'success', title: m20t('canvas.exportSvgToast', { name: safeSlug }) })
  }

  const handleSaveSvgToVault = async () => {
    if (readOnly || busyAction || nodeCount === 0) return
    setBusyAction('vault')
    try {
      const svg = buildSvg()
      const file = new File([svg], `${safeSlug}.svg`, { type: 'image/svg+xml' })
      await ingestAsset({
        file,
        source_label: 'canvas-snapshot',
        title: `${boardTitle || boardId} Snapshot`,
        source_type: 'local',
        tags: ['canvas-snapshot'],
      })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
      pushToast({ tone: 'success', title: m20t('canvas.saveSvgVaultToast') })
    } catch {
      pushToast({ tone: 'error', title: translate('common.actionFailed') })
    } finally {
      setBusyAction(null)
    }
  }

  const handleExportMarkdown = async () => {
    if (busyAction || nodeCount === 0) return
    setBusyAction('markdown')
    try {
      const res = await exportCanvasMarkdown(boardId)
      const copied = await copyTextWithFallback(res.markdown || '')
      pushToast({
        tone: 'success',
        title: copied
          ? st('canvas.exportMarkdownToast', { count: res.node_count ?? nodeCount })
          : st('canvas.exportMarkdownFallback', { count: res.node_count ?? nodeCount }),
      })
    } catch {
      pushToast({ tone: 'error', title: translate('common.actionFailed') })
    } finally {
      setBusyAction(null)
    }
  }

  const blocked = busyAction !== null || nodeCount === 0
  return (
    <ToolMenu name="canvas-export" label={st('canvas.exportAria')} testId="canvas-export-btn" menuTestId="canvas-export-menu"
      icon={busyAction ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" strokeWidth={1.8} />}
      items={[
        { id: 'export-project', label: st('canvas.exportProject'), icon: <FolderKanban className="h-4 w-4" />, disabled: readOnly || blocked, onSelect: () => void handleExportProject() },
        { id: 'export-markdown', label: st('canvas.exportMarkdown'), icon: <Copy className="h-4 w-4" />, disabled: blocked, onSelect: () => void handleExportMarkdown() },
        { id: 'export-svg', label: m20t('canvas.exportSvg'), icon: <FileCode2 className="h-4 w-4" />, disabled: blocked, onSelect: handleExportSvg },
        { id: 'export-vault', label: m20t('canvas.saveSvgVault'), icon: <ImagePlus className="h-4 w-4" />, disabled: readOnly || blocked, onSelect: () => void handleSaveSvgToVault() },
      ]} />
  )
}
