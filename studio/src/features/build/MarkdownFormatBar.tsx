import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { useQuery } from '@tanstack/react-query'
import {
  Bold,
  CheckSquare,
  ChevronRightSquare,
  Code2,
  Heading1,
  Heading2,
  Info,
  Layers,
} from 'lucide-react'
import { listAssets, resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { AssetDTO, ProjectAssetLinkDTO } from '../../api/types.gen'
import { formatReadableWeftRef } from '../../components/markdown/markdownTokens'
import { useCraftT } from '../../i18n/craftCopy'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import {
  applyMarkdownSnippet,
  buildFormatSnippet,
  type MarkdownInsertAction,
} from './buildMarkdownUtils'
import { FormatBarAssetPicker, type AssetPickerItem } from './FormatBarAssetPicker'

export interface MarkdownFormatBarProps {
  textareaRef: RefObject<HTMLTextAreaElement | null>
  value: string
  onChange: (nextValue: string) => void
  projectAssets: ProjectAssetLinkDTO[]
  disabled?: boolean
}

export function MarkdownFormatBar({
  textareaRef,
  value,
  onChange,
  projectAssets,
  disabled = false,
}: MarkdownFormatBarProps) {
  const { ct } = useCraftT()
  const pushToast = useUIStore((s) => s.pushToast)
  const triggerRef = useRef<HTMLDivElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)

  const [pickerOpen, setPickerOpen] = useState(false)
  const [popoverPos, setPopoverPos] = useState<{ top: number; left: number; width: number } | null>(
    null,
  )
  const [pickerTab, setPickerTab] = useState<'project' | 'vault'>(
    projectAssets.length > 0 ? 'project' : 'vault',
  )
  const [search, setSearch] = useState('')
  const [brokenThumbs, setBrokenThumbs] = useState<Record<string, boolean>>({})

  const updatePopoverPos = useCallback(() => {
    const rect = triggerRef.current?.getBoundingClientRect()
    if (!rect || typeof window === 'undefined') return
    const width = Math.min(340, Math.max(260, window.innerWidth - 24))
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12))
    const estHeight = 320
    const belowTop = rect.bottom + 6
    const top =
      belowTop + estHeight <= window.innerHeight - 12
        ? belowTop
        : Math.max(12, Math.min(rect.top - estHeight - 6, window.innerHeight - estHeight - 12))
    setPopoverPos({ top, left, width })
  }, [])

  useEffect(() => {
    if (!pickerOpen) return
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (!triggerRef.current?.contains(target) && !popoverRef.current?.contains(target)) {
        setPickerOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPickerOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('resize', updatePopoverPos)
    window.addEventListener('scroll', updatePopoverPos, true)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('resize', updatePopoverPos)
      window.removeEventListener('scroll', updatePopoverPos, true)
    }
  }, [pickerOpen, updatePopoverPos])

  const vaultQuery = useQuery({
    queryKey: queryKeys.vaultAssets({ q: search || undefined, limit: 24 }),
    queryFn: ({ signal }) => listAssets({ q: search || undefined, limit: 24 }, signal),
    enabled: pickerOpen && pickerTab === 'vault',
    staleTime: 20_000,
    retry: false,
  })

  const projectItems = useMemo<AssetPickerItem[]>(() => {
    const q = search.trim().toLowerCase()
    return projectAssets
      .map((link) => ({
        id: link.asset_id,
        title: link.asset?.title || link.asset_id,
        mediaKind: link.asset?.blob?.media_kind,
        thumbUrl: link.asset?.thumb_url || resolveAssetMediaUrl(link.asset_id, 'thumb256'),
        summary: link.asset?.summary,
      }))
      .filter((item) => !q || item.title.toLowerCase().includes(q))
  }, [projectAssets, search])

  const vaultItems = useMemo<AssetPickerItem[]>(() => {
    const raw: AssetDTO[] = vaultQuery.data?.items ?? []
    return raw.map((a) => ({
      id: a.id,
      title: a.title || a.id,
      mediaKind: a.blob?.media_kind,
      thumbUrl: a.thumb_url || resolveAssetMediaUrl(a.id, 'thumb256'),
      summary: a.summary,
    }))
  }, [vaultQuery.data?.items])

  const visibleItems = pickerTab === 'project' ? projectItems : vaultItems

  const commitInsert = (
    build: (selected: string, needsBreak: boolean) => {
      snippet: string
      selectFrom: number
      selectTo: number
    },
  ) => {
    if (disabled) return
    const el = textareaRef.current
    const start = el ? (el.selectionStart ?? value.length) : value.length
    const end = el ? (el.selectionEnd ?? start) : value.length
    const selected = value.slice(start, end)
    const needsBreak = start > 0 && value[start - 1] !== '\n'
    const { snippet, selectFrom, selectTo } = build(selected, needsBreak)
    const { nextValue, nextStart, nextEnd } = applyMarkdownSnippet(
      value,
      start,
      end,
      snippet,
      selectFrom,
      selectTo,
    )
    onChange(nextValue)
    requestAnimationFrame(() => {
      if (!textareaRef.current) return
      textareaRef.current.focus()
      textareaRef.current.setSelectionRange(nextStart, nextEnd)
    })
  }

  const handleAction = (action: MarkdownInsertAction) => {
    commitInsert((selected, needsBreak) =>
      buildFormatSnippet(action, selected, needsBreak, {
        heading: ct('mdBar.sampleHeading'),
        bold: ct('mdBar.sampleBold'),
        task: ct('mdBar.sampleTask'),
        tip: ct('mdBar.sampleTip'),
        collapseTitle: ct('mdBar.sampleCollapseTitle'),
        collapseBody: ct('mdBar.sampleCollapseBody'),
      }),
    )
  }

  const handleInsertAsset = (assetId: string, title?: string) => {
    const token = formatReadableWeftRef('asset', assetId, title)
    commitInsert((_, needsBreak) => {
      const snippet = `${needsBreak ? '\n' : ''}${token}\n`
      return { snippet, selectFrom: snippet.length, selectTo: snippet.length }
    })
    setPickerOpen(false)
    pushToast({ tone: 'success', title: ct('mdBar.assetInserted') })
  }

  const buttons: ReadonlyArray<{
    id: MarkdownInsertAction
    label: string
    icon: typeof Heading1
    iconOnly?: boolean
  }> = [
    { id: 'h1', label: ct('mdBar.h1'), icon: Heading1, iconOnly: true },
    { id: 'h2', label: ct('mdBar.h2'), icon: Heading2, iconOnly: true },
    { id: 'bold', label: ct('mdBar.bold'), icon: Bold },
    { id: 'code', label: ct('mdBar.code'), icon: Code2 },
    { id: 'checklist', label: ct('mdBar.checklist'), icon: CheckSquare },
    { id: 'callout', label: ct('mdBar.callout'), icon: Info },
    { id: 'collapse', label: ct('mdBar.collapse'), icon: ChevronRightSquare },
  ]

  const pickerDialog =
    pickerOpen ? (
      <div
        ref={popoverRef}
        role="dialog"
        aria-label={ct('mdBar.insertAsset')}
        data-testid="md-asset-picker-popover"
        style={
          popoverPos
            ? { top: popoverPos.top, left: popoverPos.left, width: popoverPos.width }
            : { top: 80, left: 16, width: 320 }
        }
        className="weft-glass-float fixed z-50 rounded-[14px] p-2.5"
      >
        <FormatBarAssetPicker
          search={search}
          onSearchChange={setSearch}
          tab={pickerTab}
          onTabChange={setPickerTab}
          projectCount={projectAssets.length}
          items={visibleItems}
          brokenThumbs={brokenThumbs}
          onThumbError={(id) => setBrokenThumbs((prev) => ({ ...prev, [id]: true }))}
          onPick={handleInsertAsset}
          unavailable={pickerTab === 'vault' && vaultQuery.isError}
          onRetry={() => void vaultQuery.refetch()}
          labels={{
            search: ct('mdBar.assetSearch'),
            tabProject: ct('mdBar.assetTabProject'),
            tabVault: ct('mdBar.assetTabVault'),
            empty: ct('mdBar.assetEmpty'),
            error: ct('mdBar.assetError'),
            retry: ct('mdBar.assetRetry'),
          }}
        />
      </div>
    ) : null

  return (
    <div
      data-testid="markdown-format-bar"
      className="at-float @container flex flex-wrap items-center justify-between gap-1.5 border-b border-[var(--line)] bg-[var(--bg-surface)]/85 px-3 py-1.5"
    >
      <div className="flex flex-wrap items-center gap-0.5">
        {buttons.map(({ id, label, icon: Icon, iconOnly }) => (
          <button
            key={id}
            type="button"
            disabled={disabled}
            data-testid={`md-btn-${id}`}
            title={label}
            aria-label={label}
            onClick={() => handleAction(id)}
            className={`inline-flex h-6 items-center gap-1 rounded-[7px] text-[11px] font-medium text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] active:scale-[0.98] disabled:pointer-events-none disabled:opacity-40 cursor-pointer ${
              iconOnly ? 'px-1.5' : 'px-2'
            }`}
          >
            <Icon className="h-3.5 w-3.5 shrink-0" />
            {!iconOnly && <span className="hidden @min-[720px]:inline">{label}</span>}
          </button>
        ))}
      </div>

      <div ref={triggerRef} className="relative">
        <button
          type="button"
          disabled={disabled}
          data-testid="md-btn-insert-asset"
          aria-haspopup="dialog"
          aria-expanded={pickerOpen}
          onClick={() => {
            if (!pickerOpen) updatePopoverPos()
            setPickerOpen((v) => !v)
          }}
          className="inline-flex h-6 items-center gap-1 rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] px-2 text-[11px] font-medium text-[var(--signal)] shadow-2xs transition-[scale,opacity] duration-[var(--dur-micro)] ease-[var(--ease-spring)] hover:border-[var(--line-strong)] hover:bg-[var(--signal-bg)] active:scale-[0.98] disabled:pointer-events-none disabled:opacity-40 cursor-pointer"
        >
          <Layers className="h-3 w-3 shrink-0" />
          <span>{ct('mdBar.insertAsset')}</span>
        </button>

        {pickerDialog && typeof document !== 'undefined'
          ? createPortal(pickerDialog, document.body)
          : pickerDialog}
      </div>
    </div>
  )
}
