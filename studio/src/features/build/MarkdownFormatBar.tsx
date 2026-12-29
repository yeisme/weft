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
import { listAssets } from '../../api/endpoints/vault'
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
import { pictureUrl } from '../vault/media/mediaKind'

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
        thumbUrl: pictureUrl(link.asset),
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
      thumbUrl: pictureUrl(a),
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
  }> = [
    { id: 'h1', label: ct('mdBar.h1'), icon: Heading1 },
    { id: 'h2', label: ct('mdBar.h2'), icon: Heading2 },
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
        className="weft-popover fixed z-50 rounded-[var(--radius-card)] p-2.5"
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
    <div data-testid="markdown-format-bar" role="toolbar" aria-label={ct('mdBar.name')} className="weft-format-bar">
      {buttons.map(({ id, label, icon: Icon }) => (
        <button key={id} type="button" disabled={disabled} data-testid={`md-btn-${id}`} title={label} aria-label={label} onClick={() => handleAction(id)} className="weft-icon-btn"><Icon size={16} /></button>
      ))}

      <div ref={triggerRef}>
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
          className="weft-tool"
        >
          <Layers size={15} />
          {ct('mdBar.insertAsset')}
        </button>

        {pickerDialog && typeof document !== 'undefined'
          ? createPortal(pickerDialog, document.body)
          : pickerDialog}
      </div>
    </div>
  )
}
