import { useMemo, useState, type DragEvent, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { AlertTriangle, Ellipsis, PanelLeftClose, Plus } from 'lucide-react'
import { getVaultFacets, listCollections } from '../api/endpoints/vault'
import { LibraryIcon, RecentIcon, TagsIcon, TrayIcon } from '../components/icons/places'
import { WeftMarkIcon } from '../components/icons/WeftIcons'
import { ContextMenu, useContextMenu } from '../components/ui/ContextMenu'
import { Tooltip } from '../components/ui/Tooltip'
import { dragNow } from '../features/vault/dragSession'
import { FolderTree } from '../features/vault/folders/FolderTree'
import { useFolderTree } from '../features/vault/folders/folderStore'
import { useFolderActions } from '../features/vault/folders/useFolderActions'
import { TrashDock } from '../features/vault/trash/TrashDock'
import { useI18n } from '../i18n'
import { queryKeys } from '../state/queryClient'
import { useUIStore } from '../state/ui'
import { formatShortcutKeys, usePlatformInfo } from './platform'
import { RailHeading, RailRow } from './rail/RailRow'
import { RailPages } from './rail/RailPages'
import { PinnedShelf, SmartShelf } from './rail/RailShelves'
import { UnsortedStrip } from './rail/RailThumbs'
import { buildLibraryUrl, parseLibraryUrlParams } from './router'
import { useLeftRailSections } from './useLeftRailSections'
import { useRailIndicator } from './useRailIndicator'
import { UserSyncFooter } from './UserSyncFooter'
import './rail/rail.css'

export interface LeftRailProps {
  /** `sheet` is the phone drawer: same content as `pinned`, minus the collapse control and resizer. */
  mode?: 'pinned' | 'sheet'
  width?: number
  resizing?: boolean
  resizer?: ReactNode
  onClosePeek?: () => void
}

export function LeftRail({ mode = 'pinned', width, resizing = false, resizer, onClosePeek }: LeftRailProps) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const platform = usePlatformInfo()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [searchParams] = useSearchParams()
  const url = parseLibraryUrlParams(searchParams)
  const toggleSidebar = useUIStore((s) => s.toggleSidebar)
  const leftDrawerWidth = useUIStore((s) => s.leftDrawerWidth)
  const readOnly = useUIStore((s) => s.daemonReadonly)
  const openSmartFolderModal = useUIStore((s) => s.openSmartFolderModal)
  const { open: sections, toggle } = useLeftRailSections()
  const markerRef = useRailIndicator('vertical', mode)
  const actions = useFolderActions()
  const editFolder = useFolderTree((s) => s.edit)
  const setOpen = useFolderTree((s) => s.setOpen)
  const folderMenu = useContextMenu()
  const [overNew, setOverNew] = useState(false)

  const facetsQuery = useQuery({ queryKey: queryKeys.vaultFacets, queryFn: ({ signal }) => getVaultFacets(signal), staleTime: 15_000 })
  const foldersQuery = useQuery({ queryKey: queryKeys.vaultCollectionsAll, queryFn: ({ signal }) => listCollections(undefined, signal), staleTime: 20_000 })
  const facets = facetsQuery.data
  const all = useMemo(() => foldersQuery.data?.items ?? [], [foldersQuery.data])
  const folders = useMemo(() => all.filter((c) => c.kind !== 'smart'), [all])

  // One line is the current one. A folder wins over a saved search, that wins over the fixed lines.
  const inLibrary = pathname === '/' || pathname === '/library'
  const smart = inLibrary && url.q && !url.folder ? all.find((c) => c.kind === 'smart' && c.query_expr === url.q)?.id : undefined
  const place = !inLibrary ? pathname : url.folder ? 'folder' : smart ? 'smart' : url.view === 'unsorted' ? 'unsorted' : url.sort === 'recent' ? 'recent' : url.q ? '' : 'all'
  const activeId = url.folder && inLibrary ? url.folder : smart
  // A folder that is pinned stands in the list twice. The marker goes to the pinned one, which is always in sight.
  const pinnedActive = all.some((c) => c.id === activeId && c.pinned)

  const newFolder = () => {
    if (!sections.folders) toggle('folders')
    editFolder({ parentId: '' })
  }
  /** Things dropped on the plus start a folder of their own. */
  const newFolderWith = async (e: DragEvent) => {
    const drag = dragNow()
    setOverNew(false)
    if (drag?.kind !== 'assets' || readOnly) return
    e.preventDefault()
    e.stopPropagation()
    const made = await actions.create(zh ? '未命名文件夹' : 'Untitled folder')
    if (!made) return
    await actions.file(drag.assetIds, made, drag.from, e.altKey)
    editFolder({ id: made.id })
  }
  const byName = [...folders].filter((c) => !c.parent_id).sort((a, b) => a.name.localeCompare(b.name, locale))
  const shelf = { all, facets, readOnly }
  const collapseLabel = zh ? '收起左侧栏' : 'Collapse left sidebar'

  const content = (
    <>
      <div data-testid="left-rail-header" className={`relative z-10 flex shrink-0 items-center justify-between gap-1 ${
        mode === 'pinned' ? `weft-titlebar-drag h-[52px] ${platform.isDesktopMac ? 'pl-0 pr-2.5' : 'pl-[18px] pr-2.5'}` : 'h-[56px] pl-[18px] pr-14'}`}>
        <div className="flex min-w-0 items-center">
          {mode === 'pinned' && (
            <div aria-hidden="true" data-testid="left-rail-mac-drag-strip" className={`weft-mac-traffic-strip weft-titlebar-drag shrink-0 ${
              platform.isDesktopMac ? '!block h-[52px] w-[max(var(--mygo-titlebar-inset-left,78px),78px)]' : ''}`} />
          )}
          <button type="button" onClick={() => navigate('/library')} className="flex min-w-0 cursor-pointer items-center gap-2 text-[16px] font-semibold tracking-[-0.03em] text-[var(--ink)]">
            <WeftMarkIcon size={20} className="shrink-0" />
            <span className="truncate">Weft</span>
          </button>
        </div>
        {mode !== 'sheet' && (
          <Tooltip label={collapseLabel} keys={formatShortcutKeys(['mod', 'B'], platform.platform)} side="bottom">
            <button type="button" data-testid="left-rail-collapse-btn" aria-label={collapseLabel} onClick={toggleSidebar} className="weft-icon-btn">
              <PanelLeftClose size={16} strokeWidth={1.75} />
            </button>
          </Tooltip>
        )}
      </div>

      <RailPages counts={{}} />

      <nav className="relative min-h-0 flex-1 overflow-y-auto px-2 pt-1 pb-4" aria-label={zh ? '素材库' : 'Library'}>
        <span ref={markerRef} aria-hidden="true" className="weft-rail-indicator" />
        {(facetsQuery.isError || foldersQuery.isError) && (
          <div data-testid="left-rail-query-error" role="status" className="mb-2 flex items-start gap-2 rounded-[9px] bg-[var(--danger-bg)] px-2.5 py-2 text-[12px] text-[var(--danger)]">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <div className="min-w-0 flex-1">
              <p>{t('nav.dataUnavailable')}</p>
              <button type="button" className="mt-1 cursor-pointer font-medium underline underline-offset-2 hover:no-underline" onClick={() => { void facetsQuery.refetch(); void foldersQuery.refetch() }}>{t('nav.retryData')}</button>
            </div>
          </div>
        )}
        <div className="weft-rail-group">
          <RailRow testId="left-rail-all" label={t('nav.all')} count={facets?.total} active={place === 'all'} icon={<LibraryIcon />} onClick={() => navigate('/library')} />
          <RailRow testId="left-rail-unsorted" label={zh ? '未整理' : 'Unsorted'} count={facets?.unfiled_count} active={place === 'unsorted'} icon={<TrayIcon />} onClick={() => navigate(buildLibraryUrl({ view: 'unsorted' }))} />
          {Boolean(facets?.unfiled_count) && <UnsortedStrip label={zh ? '打开未整理' : 'Open unsorted'} onOpen={() => navigate(buildLibraryUrl({ view: 'unsorted' }))} />}
          <RailRow testId="left-rail-recent" label={t('nav.recent')} active={place === 'recent'} icon={<RecentIcon />} onClick={() => navigate(buildLibraryUrl({ sort: 'recent' }))} />
          <RailRow testId="left-rail-tags" label={t('nav.tags')} count={facets?.tags?.length} active={place === '/tags'} icon={<TagsIcon />} onClick={() => navigate('/tags')} />
        </div>

        <PinnedShelf {...shelf} activeId={activeId} />

        <div className="weft-rail-group">
          <RailHeading label={t('nav.folders')} open={sections.folders} onToggle={() => toggle('folders')}>
            {!readOnly && (
              <span className="weft-rail-tools">
                {folders.length > 1 && (
                  <button type="button" className="weft-icon-btn" data-size="sm" aria-label={zh ? '文件夹选项' : 'Folder options'} aria-haspopup="menu"
                    onClick={(e) => { const box = e.currentTarget.getBoundingClientRect(); folderMenu.openAt(box.left, box.bottom + 4) }}><Ellipsis size={14} /></button>
                )}
                <button type="button" className="weft-icon-btn" data-size="sm" data-testid="left-rail-new-folder" data-over={overNew || undefined} aria-label={t('nav.newFolder')} title={t('nav.newFolder')} onClick={newFolder}
                  onDragOver={(e) => { if (dragNow()?.kind === 'assets') { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; setOverNew(true) } }} onDragLeave={() => setOverNew(false)} onDrop={(e) => void newFolderWith(e)}>
                  <Plus size={15} />
                </button>
              </span>
            )}
          </RailHeading>
          {sections.folders && (
            <>
              <FolderTree folders={folders} activeId={pinnedActive ? undefined : url.folder && inLibrary ? url.folder : undefined} readOnly={readOnly} onOpen={(id, quiet) => navigate(buildLibraryUrl({ folder: id }), { replace: quiet })} />
              {foldersQuery.isSuccess && !folders.length && !readOnly && (
                <button type="button" className="weft-rail-empty" onClick={newFolder}>{zh ? '还没有文件夹，点这里新建' : 'No folders yet. Make one.'}</button>
              )}
            </>
          )}
        </div>

        <div className="weft-rail-group">
          <RailHeading label={t('nav.smartFolders')} open={sections.smart} onToggle={() => toggle('smart')}>
            {!readOnly && (
              <span className="weft-rail-tools">
                <button type="button" className="weft-icon-btn" data-size="sm" aria-label={t('nav.newSmartFolder')} title={t('nav.newSmartFolder')} onClick={() => openSmartFolderModal({ kind: 'smart', initialQuery: url.q })}><Plus size={15} /></button>
              </span>
            )}
          </RailHeading>
          {sections.smart && <SmartShelf {...shelf} activeId={pinnedActive ? undefined : smart} />}
        </div>
        <ContextMenu open={folderMenu.menu.open} x={folderMenu.menu.x} y={folderMenu.menu.y} onClose={folderMenu.closeMenu} ariaLabel={zh ? '文件夹选项' : 'Folder options'} testId="left-rail-folders-menu"
          items={[
            { id: 'expand', label: zh ? '全部展开' : 'Open all', onSelect: () => setOpen(folders.map((c) => c.id), true) },
            { id: 'collapse', label: zh ? '全部收起' : 'Close all', onSelect: () => setOpen(folders.map((c) => c.id), false) },
            { id: 'line', divider: true },
            { id: 'sort', label: zh ? '按名称排好' : 'Sort by name', onSelect: () => void actions.move(all, byName.map((c) => c.id), '') },
          ]} />
      </nav>

      <div className="weft-rail-foot">
        <TrashDock count={facets?.trash_count} active={place === '/trash'} readOnly={readOnly} />
        <UserSyncFooter assetCount={facets?.total} onNavigate={mode === 'sheet' ? undefined : onClosePeek} />
      </div>
    </>
  )

  if (mode === 'sheet') return <div data-testid="left-rail" className="weft-rail flex h-full w-full flex-col overflow-hidden select-none">{content}</div>

  return (
    <aside data-testid="left-rail" data-resizing={resizing ? 'true' : undefined} style={{ width: `${width ?? leftDrawerWidth}px` }}
      className="weft-rail relative flex h-full shrink-0 flex-col overflow-hidden rounded-none select-none transition-none">
      {content}
      {resizer}
    </aside>
  )
}
