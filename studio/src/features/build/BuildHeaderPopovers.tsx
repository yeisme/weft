import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowRight,
  ChevronDown,
  FileText,
  Layers,
  MoreHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { CreatorProjectDTO } from '../../api/types.gen'
import { useI18n } from '../../i18n'
import { useMdBuildT } from '../../i18n/mdBuildCopy'
import { ProjectAssetAttachModal, ProjectAssetStrip } from './ProjectAssetStrip'

function calcAnchoredRect(el: HTMLElement | null, width: number, height: number) {
  if (!el || typeof el.getBoundingClientRect !== 'function' || typeof window === 'undefined') {
    return { top: 88, left: 24, width }
  }
  const rect = el.getBoundingClientRect()
  const clampedW = Math.min(width, Math.max(220, window.innerWidth - 24))
  const left = Math.max(12, Math.min(rect.right - clampedW, window.innerWidth - clampedW - 12))
  const top = Math.min(rect.bottom + 6, Math.max(12, window.innerHeight - height - 12))
  return { top, left, width: clampedW }
}

export function LinkedAssetsPopoverButton({
  project,
  readOnly,
  onInsertAssetRef,
  onUpdated,
  openSignal = 0,
}: {
  project: CreatorProjectDTO
  readOnly: boolean
  onInsertAssetRef: (assetId: string, title?: string) => void
  onUpdated: () => void
  /** Increment to open the popover from outside (e.g. the header `⋯` mirror). */
  openSignal?: number
}) {
  const { t } = useI18n()
  const { mbt } = useMdBuildT()
  const triggerRef = useRef<HTMLButtonElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)
  const lastSignal = useRef(openSignal)

  const [open, setOpen] = useState(false)
  const [rect, setRect] = useState({ top: 96, left: 200, width: 356 })
  const [attachModalOpen, setAttachModalOpen] = useState(false)

  useEffect(() => {
    if (openSignal === lastSignal.current) return
    lastSignal.current = openSignal
    setRect(calcAnchoredRect(triggerRef.current, 360, 340))
    setOpen(true)
  }, [openSignal])

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (!triggerRef.current?.contains(target) && !popoverRef.current?.contains(target)) {
        setOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const linkedAssets = project.assets ?? []
  const previewThumbs = linkedAssets.slice(0, 2)

  const popoverNode = open ? (
    <div
      ref={popoverRef}
      role="dialog"
      aria-label={t('build.linkedAssets')}
      data-testid="build-linked-assets-popover"
      style={{ top: rect.top, left: rect.left, width: rect.width }}
      className="weft-glass-float fixed z-50 rounded-[14px] border border-[var(--line-strong)] p-2"
    >
      <ProjectAssetStrip
        project={project}
        readOnly={readOnly}
        variant="popover"
        onInsertRef={(assetId, assetTitle) => {
          onInsertAssetRef(assetId, assetTitle)
          setOpen(false)
        }}
        onUpdated={onUpdated}
        onOpenAttachModal={() => {
          setOpen(false)
          setAttachModalOpen(true)
        }}
      />
    </div>
  ) : null

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        data-testid="build-linked-assets-trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          if (!open) setRect(calcAnchoredRect(triggerRef.current, 360, 340))
          setOpen((v) => !v)
        }}
        className="inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[8px] px-2 text-[11px] font-medium text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] cursor-pointer"
      >
        {previewThumbs.length > 0 ? (
          <span className="flex -space-x-1">
            {previewThumbs.map((item) => (
              <img
                key={item.asset_id}
                src={item.asset?.thumb_url || resolveAssetMediaUrl(item.asset_id, 'thumb256')}
                alt=""
                onError={(e) => {
                  e.currentTarget.style.display = 'none'
                }}
                className="h-3.5 w-3.5 rounded-full border border-[var(--bg-surface)] bg-[var(--bg-rail)] object-cover"
              />
            ))}
          </span>
        ) : (
          <Layers className="h-3 w-3 text-[var(--ink-3)]" />
        )}
        <span>
          {mbt('build.linkedAssetsPill')} ({linkedAssets.length})
        </span>
        <ChevronDown
          className={`h-3 w-3 text-[var(--ink-3)] transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {popoverNode && typeof document !== 'undefined'
        ? createPortal(popoverNode, document.body)
        : popoverNode}

      <ProjectAssetAttachModal
        open={attachModalOpen}
        onClose={() => setAttachModalOpen(false)}
        project={project}
        onUpdated={onUpdated}
      />
    </>
  )
}

export function BuildMoreMenuButton({
  stage,
  readOnly,
  runningSkill,
  summaryOpen,
  onToggleSummary,
  onRunBlueprintSkill,
  onPromoteMonetize,
  onDelete,
}: {
  stage: CreatorProjectDTO['stage']
  readOnly: boolean
  runningSkill: boolean
  summaryOpen: boolean
  onToggleSummary: () => void
  onRunBlueprintSkill: () => void
  onPromoteMonetize: () => void
  onDelete: () => void
}) {
  const { t } = useI18n()
  const { mbt } = useMdBuildT()
  const triggerRef = useRef<HTMLButtonElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [rect, setRect] = useState({ top: 56, left: 200, width: 204 })

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (!triggerRef.current?.contains(target) && !popoverRef.current?.contains(target)) {
        setOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const menuNode = open ? (
    <div
      ref={popoverRef}
      role="menu"
      aria-label={mbt('build.moreActions')}
      data-testid="build-more-popover"
      style={{ top: rect.top, left: rect.left, width: rect.width }}
      className="weft-glass-float fixed z-50 rounded-[12px] border border-[var(--line-strong)] p-1.5 text-xs"
    >
      <button
        type="button"
        onClick={() => {
          onToggleSummary()
          setOpen(false)
        }}
        className="flex w-full items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-left text-[var(--ink)] hover:bg-[var(--bg-hover)] cursor-pointer"
      >
        <FileText className="h-3.5 w-3.5 text-[var(--ink-3)]" />
        <span>{summaryOpen ? mbt('build.hideSummary') : mbt('build.editSummary')}</span>
      </button>
      {!readOnly && (
        <>
          <button
            type="button"
            disabled={runningSkill}
            onClick={() => {
              setOpen(false)
              onRunBlueprintSkill()
            }}
            className="flex w-full items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-left text-[var(--ink)] hover:bg-[var(--bg-hover)] disabled:opacity-40 cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5 text-[var(--signal)]" />
            <span>{t('build.runBlueprintSkill')}</span>
          </button>
          {stage !== 'monetized' && (
            <button
              type="button"
              onClick={() => {
                setOpen(false)
                onPromoteMonetize()
              }}
              className="flex w-full items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-left text-[var(--ink)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <ArrowRight className="h-3.5 w-3.5 text-[var(--ink-3)]" />
              <span>{t('build.promoteMonetize')}</span>
            </button>
          )}
          <div className="my-1 border-t border-[var(--line)]" />
          <button
            type="button"
            onClick={() => {
              setOpen(false)
              onDelete()
            }}
            className="flex w-full items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-left text-[var(--danger)] hover:bg-[var(--danger-bg)] cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>{t('common.delete')}</span>
          </button>
        </>
      )}
    </div>
  ) : null

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        data-testid="build-more-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={mbt('build.moreActions')}
        title={mbt('build.moreActions')}
        onClick={() => {
          if (!open) setRect(calcAnchoredRect(triggerRef.current, 204, 180))
          setOpen((v) => !v)
        }}
        className="inline-flex h-6 w-6 items-center justify-center rounded-[7px] border border-[var(--line)] bg-[var(--bg-surface)] text-[var(--ink-2)] hover:border-[var(--line-strong)] hover:text-[var(--ink)] cursor-pointer"
      >
        <MoreHorizontal className="h-3.5 w-3.5" />
      </button>

      {menuNode && typeof document !== 'undefined' ? createPortal(menuNode, document.body) : menuNode}
    </>
  )
}
