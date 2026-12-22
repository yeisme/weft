import type { DragEvent, ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { AlertTriangle, PanelLeftClose } from 'lucide-react'
import { listProjects } from '../api/endpoints/projects'
import { listTasks, tasksQueryKeys } from '../api/endpoints/tasks'
import { listTopics, topicsQueryKeys } from '../api/endpoints/topics'
import { formatActionError } from '../api/errorMessage'
import { addCollectionItem, getVaultFacets, listCollections, patchCollection } from '../api/endpoints/vault'
import { WeftMarkIcon } from '../components/icons/WeftIcons'
import { ContextMenu } from '../components/ui/ContextMenu'
import { Tooltip } from '../components/ui/Tooltip'
import { useI18n } from '../i18n'
import { queryKeys } from '../state/queryClient'
import { useUIStore } from '../state/ui'
import { dispatchRegisterUndo } from '../state/undoStore'
import { useLeftRailCollectionMenu } from './leftRailContextItems'
import { LeftRailGroups } from './LeftRailGroups'
import { PinnedSpacesGrid } from './PinnedSpacesGrid'
import { useLeftRailSections } from './useLeftRailSections'
import { useRailIndicator } from './useRailIndicator'
import { UserSyncFooter } from './UserSyncFooter'
import { formatShortcutKeys, usePlatformInfo } from './platform'
import { parseLibraryUrlParams } from './router'
import './railMotion.css'

export interface LeftRailProps {
  /** `sheet` is the phone drawer: same content as `pinned`, minus the collapse control and resizer. */
  mode?: 'pinned' | 'sheet'
  width?: number
  resizing?: boolean
  resizer?: ReactNode
  onClosePeek?: () => void
}

function parseDraggedAssetIds(e: DragEvent): string[] {
  const multi = e.dataTransfer.getData('application/x-weft-asset-ids')
  if (multi) {
    try {
      const parsed = JSON.parse(multi) as unknown
      if (Array.isArray(parsed)) {
        const ids = parsed.filter((id): id is string => typeof id === 'string' && id.length > 0)
        if (ids.length > 0) return ids
      }
    } catch {
      // Fall through to single-id payload.
    }
  }
  const single = e.dataTransfer.getData('application/x-weft-asset-id')
  return single ? [single] : []
}

export function LeftRail({ mode = 'pinned', width, resizing = false, resizer, onClosePeek }: LeftRailProps) {
  const { locale, toggleLocale, t } = useI18n()
  const platform = usePlatformInfo()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const urlParams = parseLibraryUrlParams(searchParams)

  const toggleSidebar = useUIStore((s) => s.toggleSidebar)
  const leftDrawerWidth = useUIStore((s) => s.leftDrawerWidth)
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const openSmartFolderModal = useUIStore((s) => s.openSmartFolderModal)
  const pushToast = useUIStore((s) => s.pushToast)
  const { open: openSections, toggle: toggleSection } = useLeftRailSections()
  const indicatorRef = useRailIndicator('vertical', mode)
  const navigateClose = mode === 'sheet' ? undefined : onClosePeek
  const resolvedWidth = width ?? leftDrawerWidth

  const facetsQuery = useQuery({
    queryKey: queryKeys.vaultFacets,
    queryFn: ({ signal }) => getVaultFacets(signal),
    staleTime: 15_000,
  })
  const collectionsQuery = useQuery({
    queryKey: queryKeys.vaultCollectionsAll,
    queryFn: ({ signal }) => listCollections(undefined, signal),
    staleTime: 20_000,
  })
  const projectsQuery = useQuery({
    queryKey: queryKeys.projectsAll,
    queryFn: ({ signal }) => listProjects(undefined, signal),
    staleTime: 20_000,
  })
  const tasksQuery = useQuery({
    queryKey: tasksQueryKeys.all,
    queryFn: ({ signal }) => listTasks(undefined, signal),
    staleTime: 20_000,
  })
  const topicsQuery = useQuery({
    queryKey: topicsQueryKeys.all,
    queryFn: ({ signal }) => listTopics(signal),
    staleTime: 20_000,
  })

  const facets = facetsQuery.data
  const collections = collectionsQuery.data?.items ?? []
  const projects = projectsQuery.data?.items ?? []
  const tasks = tasksQuery.data?.items ?? []
  const topics = topicsQuery.data?.items ?? []
  const hasNavigationError = [
    facetsQuery,
    collectionsQuery,
    projectsQuery,
    tasksQuery,
    topicsQuery,
  ].some((query) => query.isError)

  const smartFolders = collections.filter((c) => c.kind === 'smart')
  const folders = collections.filter((c) => c.kind === 'folder' || c.kind === 'board')
  const openTasksCount = tasks.filter((tk) => tk.status !== 'done').length
  const activeTopicsCount = topics.filter((tp) => tp.status !== 'archived').length

  const isLibrary = location.pathname === '/' || location.pathname === '/library'
  const q = urlParams.q ?? ''
  const { ctxMenu, contextItems } = useLeftRailCollectionMenu({
    isLibrary,
    activeFolderId: urlParams.folder,
    onClosePeek,
  })

  const handleFolderDrop = async (e: DragEvent, folderId: string, folderName: string) => {
    e.preventDefault()
    const assetIds = parseDraggedAssetIds(e)
    if (assetIds.length === 0 || daemonReadonly) return
    try {
      await Promise.all(assetIds.map((assetId) => addCollectionItem(folderId, assetId)))
      void qc.invalidateQueries({ queryKey: queryKeys.vaultCollectionsAll })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
      pushToast({
        tone: 'success',
        title: t('library.droppedToFolder', { name: folderName }),
      })
    } catch (err) {
      pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
    }
  }

  const handleFolderMove = async (folderId: string, targetParentId: string) => {
    if (daemonReadonly) return
    const target = folders.find((f) => f.id === folderId)
    if (!target) return
    const prevParentId = target.parent_id ?? ''
    if (prevParentId === targetParentId) return
    const invalidate = () => {
      void qc.invalidateQueries({ queryKey: queryKeys.vaultCollectionsAll })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultFacets })
    }
    try {
      await patchCollection(folderId, { parent_id: targetParentId })
      invalidate()
      dispatchRegisterUndo({
        label: `${t('folder.movedToast', { name: target.name })}`,
        undo: async () => {
          await patchCollection(folderId, { parent_id: prevParentId })
          invalidate()
        },
        redo: async () => {
          await patchCollection(folderId, { parent_id: targetParentId })
          invalidate()
        },
      })
      pushToast({
        tone: 'success',
        title: targetParentId
          ? t('folder.movedToast', { name: target.name })
          : t('folder.movedToRootToast', { name: target.name }),
      })
    } catch (err) {
      pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
    }
  }

  const iconBtnCls =
    'flex h-6 w-6 items-center justify-center rounded-[var(--radius-control-sm,8px)] text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer'

  const sidebarShortcutKeys = formatShortcutKeys(['mod', 'B'], platform.platform)
  const collapseLabel = locale === 'zh-CN' ? '收起左侧栏' : 'Collapse left sidebar'

  const content = (
    <>
      <div
        data-testid="left-rail-header"
        className={`relative z-10 flex shrink-0 items-center justify-between gap-1 border-b border-[var(--line)] ${
          mode === 'pinned'
            ? `weft-titlebar-drag h-[44px] ${platform.isDesktopMac ? 'pl-0 pr-2.5' : 'px-3'}`
            : 'h-[56px] pl-3 pr-14'
        }`}
      >
        <div className="flex min-w-0 items-center">
          {mode === 'pinned' && (
            <div
              aria-hidden="true"
              data-testid="left-rail-mac-drag-strip"
              className={`weft-mac-traffic-strip weft-titlebar-drag shrink-0 ${
                platform.isDesktopMac ? '!block h-[44px] w-[max(var(--mygo-titlebar-inset-left,78px),78px)]' : ''
              }`}
            />
          )}
          <button
            type="button"
            onClick={() => navigate('/library')}
            className="flex min-w-0 items-center gap-2 text-[15px] font-semibold tracking-[-0.035em] text-[var(--ink)] cursor-pointer"
          >
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] bg-[var(--accent)] text-[var(--accent-fg)] shadow-xs">
              <WeftMarkIcon size={15} />
            </span>
            <span className="truncate">Weft</span>
          </button>
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          <Tooltip label={t('nav.switchLanguage')} side="bottom">
            <button
              type="button"
              aria-label={t('nav.switchLanguage')}
              onClick={toggleLocale}
              className="flex h-6 items-center justify-center rounded-[7px] px-1.5 font-mono text-[10px] font-medium text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
            >
              {locale === 'zh-CN' ? 'EN' : '中'}
            </button>
          </Tooltip>
          {mode !== 'sheet' && (
            <Tooltip label={collapseLabel} keys={sidebarShortcutKeys} side="bottom">
              <button
                type="button"
                data-testid="left-rail-collapse-btn"
                aria-label={collapseLabel}
                onClick={toggleSidebar}
                className={iconBtnCls}
              >
                <PanelLeftClose size={14} />
              </button>
            </Tooltip>
          )}
        </div>
      </div>

      <nav className="relative min-h-0 flex-1 overflow-y-auto px-2 py-3">
        <span ref={indicatorRef} aria-hidden="true" className="weft-rail-indicator" />
        <div className="space-y-4">
          {hasNavigationError && (
            <div
              data-testid="left-rail-query-error"
              role="status"
              className="rounded-[var(--radius-control,10px)] border border-[var(--danger-border)] bg-[var(--danger-bg)] px-2.5 py-2 text-[11px] text-[var(--danger)]"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <div className="min-w-0 flex-1">
                  <p>{t('nav.dataUnavailable')}</p>
                  <button
                    type="button"
                    className="mt-1 font-medium underline underline-offset-2 hover:no-underline cursor-pointer"
                    onClick={() => {
                      void Promise.all([
                        facetsQuery.refetch(),
                        collectionsQuery.refetch(),
                        projectsQuery.refetch(),
                        tasksQuery.refetch(),
                        topicsQuery.refetch(),
                      ])
                    }}
                  >
                    {t('nav.retryData')}
                  </button>
                </div>
              </div>
            </div>
          )}
          <PinnedSpacesGrid
            totalAssets={facets?.total}
            projectsCount={projects.length}
            openTasksCount={openTasksCount}
            isAllActive={isLibrary && !q && !urlParams.folder && urlParams.sort !== 'recent'}
            isBuildActive={location.pathname.startsWith('/build')}
            isTasksActive={location.pathname === '/tasks'}
            isMonetizeActive={location.pathname === '/monetize' || location.pathname === '/share'}
            monetizedCount={projects.filter((p) => p.stage === 'realized' || p.stage === 'monetized').length}
            onNavigate={navigateClose}
          />

          <LeftRailGroups
            facets={facets}
            smartFolders={smartFolders}
            folders={folders}
            activeTopicsCount={activeTopicsCount}
            urlParams={urlParams}
            daemonReadonly={daemonReadonly}
            openSections={openSections}
            onToggleSection={toggleSection}
            onOpenSmartFolderModal={openSmartFolderModal}
            onOpenContextMenu={ctxMenu.openMenu}
            onFolderDrop={(e, folderId, folderName) => void handleFolderDrop(e, folderId, folderName)}
            onFolderMove={(folderId, targetParentId) => void handleFolderMove(folderId, targetParentId)}
          />
        </div>
      </nav>

      <UserSyncFooter assetCount={facets?.total} onNavigate={navigateClose} />
      <ContextMenu
        open={ctxMenu.menu.open}
        x={ctxMenu.menu.x}
        y={ctxMenu.menu.y}
        items={contextItems}
        onClose={ctxMenu.closeMenu}
        ariaLabel={t('folder.contextMenuAria')}
        testId="left-rail-context-menu"
      />
    </>
  )

  if (mode === 'sheet') {
    return (
      <div
        data-testid="left-rail"
      className="weft-rail weft-paper at-paper flex h-full w-full flex-col overflow-hidden select-none"
      >
        {content}
      </div>
    )
  }

  return (
    <aside
      data-testid="left-rail"
      data-resizing={resizing ? 'true' : undefined}
      style={{ width: `${resolvedWidth}px` }}
      className="weft-rail weft-glass weft-paper at-paper relative flex h-full shrink-0 flex-col overflow-hidden border-r border-[var(--line)] rounded-none select-none transition-none"
    >
      {content}
      {resizer}
    </aside>
  )
}
