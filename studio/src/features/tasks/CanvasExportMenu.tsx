import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Copy, Download, FileCode2, FolderKanban, ImagePlus, Loader2 } from 'lucide-react'
import {
  exportCanvasMarkdown,
  exportCanvasToProject,
  type CanvasEdgeDTO,
  type CanvasNodeDTO,
} from '../../api/endpoints/canvas'
import { ingestAsset } from '../../api/endpoints/vault'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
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
  const [open, setOpen] = useState(false)
  const [busyAction, setBusyAction] = useState<'project' | 'markdown' | 'svg' | 'vault' | null>(null)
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

  const handleExportProject = async () => {
    if (readOnly || busyAction || nodeCount === 0) return
    setBusyAction('project')
    try {
      const res = await exportCanvasToProject(
        boardId,
        boardTitle ? { title: boardTitle } : {},
      )
      void qc.invalidateQueries({ queryKey: queryKeys.projectsAll })
      setOpen(false)
      pushToast({
        tone: 'success',
        title: st('canvas.exportProjectToast', {
          title: res.project.title || boardTitle || boardId,
          count: res.linked_asset_count ?? 0,
        }),
      })
      onExportedProject(res.project.id)
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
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
    setOpen(false)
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
      setOpen(false)
      pushToast({ tone: 'success', title: m20t('canvas.saveSvgVaultToast') })
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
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
      setOpen(false)
      pushToast({
        tone: 'success',
        title: copied
          ? st('canvas.exportMarkdownToast', { count: res.node_count ?? nodeCount })
          : st('canvas.exportMarkdownFallback', { count: res.node_count ?? nodeCount }),
      })
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    } finally {
      setBusyAction(null)
    }
  }

  return (
    <div
      ref={rootRef}
      className="relative"
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        data-testid="canvas-export-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={st('canvas.exportAria')}
        title={st('canvas.exportAria')}
        disabled={nodeCount === 0}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 text-[11px] font-medium text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] disabled:pointer-events-none disabled:opacity-35 cursor-pointer"
      >
        {busyAction ? (
          <Loader2 className="h-3 w-3 animate-spin" />
        ) : (
          <Download className="h-3 w-3" />
        )}
        <span className="hidden md:inline">{st('canvas.export')}</span>
      </button>

      {open && (
        <div
          data-testid="canvas-export-menu"
          role="menu"
          className="absolute bottom-full right-0 z-[82] mb-2 w-64 rounded-[12px] border border-[var(--line-strong)] bg-[var(--bg-surface)] p-1.5 shadow-[var(--shadow-float)]"
        >
          <button
            type="button"
            role="menuitem"
            data-testid="canvas-export-project-btn"
            disabled={readOnly || busyAction !== null || nodeCount === 0}
            onClick={() => void handleExportProject()}
            className="flex w-full items-start gap-2.5 rounded-[9px] px-2.5 py-2 text-left transition-colors hover:bg-[var(--bg-hover)] disabled:pointer-events-none disabled:opacity-40 cursor-pointer"
          >
            {busyAction === 'project' ? (
              <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin text-[var(--signal)]" />
            ) : (
              <FolderKanban className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--signal)]" />
            )}
            <span className="min-w-0 flex-1">
              <span className="block text-xs font-medium text-[var(--ink)]">
                {st('canvas.exportProject')}
              </span>
              <span className="mt-0.5 block text-[10.5px] leading-snug text-[var(--ink-3)]">
                {st('canvas.exportProjectHint')}
              </span>
            </span>
          </button>

          <button
            type="button"
            role="menuitem"
            data-testid="canvas-export-markdown-btn"
            disabled={busyAction !== null || nodeCount === 0}
            onClick={() => void handleExportMarkdown()}
            className="mt-0.5 flex w-full items-start gap-2.5 rounded-[9px] px-2.5 py-2 text-left transition-colors hover:bg-[var(--bg-hover)] disabled:pointer-events-none disabled:opacity-40 cursor-pointer"
          >
            {busyAction === 'markdown' ? (
              <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin text-[var(--ink-2)]" />
            ) : (
              <Copy className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--ink-2)]" />
            )}
            <span className="min-w-0 flex-1">
              <span className="block text-xs font-medium text-[var(--ink)]">
                {st('canvas.exportMarkdown')}
              </span>
              <span className="mt-0.5 block text-[10.5px] leading-snug text-[var(--ink-3)]">
                {st('canvas.exportMarkdownHint')}
              </span>
            </span>
          </button>

          <button
            type="button"
            role="menuitem"
            data-testid="canvas-export-svg-btn"
            disabled={busyAction !== null || nodeCount === 0}
            onClick={handleExportSvg}
            className="mt-0.5 flex w-full items-center gap-2.5 rounded-[9px] px-2.5 py-2 text-left text-xs font-medium text-[var(--ink)] transition-colors hover:bg-[var(--bg-hover)] disabled:pointer-events-none disabled:opacity-40 cursor-pointer"
          >
            <FileCode2 className="h-3.5 w-3.5 shrink-0 text-[var(--ink-2)]" />
            <span>{m20t('canvas.exportSvg')}</span>
          </button>

          <button
            type="button"
            role="menuitem"
            data-testid="canvas-save-svg-vault-btn"
            disabled={readOnly || busyAction !== null || nodeCount === 0}
            onClick={() => void handleSaveSvgToVault()}
            className="mt-0.5 flex w-full items-center gap-2.5 rounded-[9px] px-2.5 py-2 text-left text-xs font-medium text-[var(--ink)] transition-colors hover:bg-[var(--bg-hover)] disabled:pointer-events-none disabled:opacity-40 cursor-pointer"
          >
            {busyAction === 'vault' ? (
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--signal)]" />
            ) : (
              <ImagePlus className="h-3.5 w-3.5 shrink-0 text-[var(--signal)]" />
            )}
            <span>{busyAction === 'vault' ? m20t('canvas.savingSvg') : m20t('canvas.saveSvgVault')}</span>
          </button>
        </div>
      )}
    </div>
  )
}
