import type { DragEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { AlertTriangle, PanelLeftClose, Pin } from 'lucide-react'
import { listProjects } from '../api/endpoints/projects'
import { listTasks, tasksQueryKeys } from '../api/endpoints/tasks'
import { listTopics, topicsQueryKeys } from '../api/endpoints/topics'
import { addCollectionItem, getVaultFacets, listCollections } from '../api/endpoints/vault'
import { WeftMarkIcon } from '../components/icons/WeftIcons'
import { ContextMenu } from '../components/ui/ContextMenu'
import { Tooltip } from '../components/ui/Tooltip'
import { useI18n } from '../i18n'
import { queryKeys } from '../state/queryClient'
import { useUIStore } from '../state/ui'
import { useLeftRailCollectionMenu } from './leftRailContextItems'
import { LeftRailGroups } from './LeftRailGroups'
import { PinnedSpacesGrid } from './PinnedSpacesGrid'
import { useLeftRailSections } from './useLeftRailSections'
import { UserSyncFooter } from './UserSyncFooter'
import { parseLibraryUrlParams } from './router'

export interface LeftRailProps {
  /** `sheet` is the phone drawer: same content as `peek`, minus the pin / collapse control. */
  mode?: 'pinned' | 'peek' | 'sheet'
  onPin?: () => void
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

export function LeftRail({ mode = 'pinned', onPin, onClosePeek }: LeftRailProps) {
  const { locale, toggleLocale, t } = useI18n()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const urlParams = parseLibraryUrlParams(searchParams)

  const toggleSidebar = useUIStore((s) => s.toggleSidebar)
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const openSmartFolderModal = useUIStore((s) => s.openSmartFolderModal)
  const pushToast = useUIStore((s) => s.pushToast)
  const { open: openSections, toggle: toggleSection } = useLeftRailSections()
  const navigateClose = mode === 'sheet' ? undefined : onClosePeek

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
  const monetizedCount = projects.filter(
    (p) => p.stage === 'realized' || p.stage === 'monetized',
  ).length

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
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    }
  }

  const iconBtnCls =
    'flex h-6 w-6 items-center justify-center rounded-[var(--radius-control-sm,8px)] text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer'

  const content = (
    <>
      <div
        className={`flex shrink-0 items-center justify-between border-b border-[var(--line)] ${
          mode === 'sheet' ? 'h-[56px] pl-3 pr-14' : 'h-[48px] px-3'
        }`}
      >
        <button
          type="button"
          onClick={() => navigate('/library')}
          className="flex items-center gap-2 text-[13px] font-semibold tracking-tight text-[var(--ink)] cursor-pointer"
        >
          <span className="flex h-6 w-6 items-center justify-center rounded-[7px] bg-[var(--accent)] text-[var(--accent-fg)] shadow-xs">
            <WeftMarkIcon size={13} />
          </span>
          <span>Weft</span>
        </button>

        <div className="flex items-center gap-0.5">
          <Tooltip label={t('nav.switchLanguage')} side="bottom">
            <button
              type="button"
              onClick={toggleLocale}
              className="flex h-6 items-center justify-center rounded-[7px] px-1.5 font-mono text-[10px] font-medium text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
            >
              {locale === 'zh-CN' ? 'EN' : '中'}
            </button>
          </Tooltip>
          {mode !== 'sheet' && (
            <Tooltip
              label={t(mode === 'peek' ? 'drawer.leftPin' : 'drawer.leftCollapseToEdge')}
              keys={['⌘', 'B']}
              side="bottom"
            >
              <button
                type="button"
                data-testid={mode === 'peek' ? 'left-drawer-pin-btn' : 'left-rail-collapse-btn'}
                aria-label={t(mode === 'peek' ? 'drawer.leftPin' : 'drawer.leftCollapseToEdge')}
                onClick={mode === 'peek' ? (onPin ?? toggleSidebar) : toggleSidebar}
                className={iconBtnCls}
              >
                {mode === 'peek' ? <Pin size={14} /> : <PanelLeftClose size={14} />}
              </button>
            </Tooltip>
          )}
        </div>
      </div>

      <nav className="min-h-0 flex-1 space-y-4 overflow-y-auto px-2 py-3">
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
          monetizedCount={monetizedCount}
          isAllActive={isLibrary && !q && !urlParams.folder && urlParams.sort !== 'recent'}
          isBuildActive={location.pathname.startsWith('/build')}
          isTasksActive={location.pathname === '/tasks'}
          isMonetizeActive={location.pathname === '/monetize'}
          onNavigate={navigateClose}
        />

        <LeftRailGroups
          facets={facets}
          smartFolders={smartFolders}
          folders={folders}
          activeTopicsCount={activeTopicsCount}
          monetizedCount={monetizedCount}
          urlParams={urlParams}
          daemonReadonly={daemonReadonly}
          openSections={openSections}
          onToggleSection={toggleSection}
          onOpenSmartFolderModal={openSmartFolderModal}
          onOpenContextMenu={ctxMenu.openMenu}
          onFolderDrop={(e, folderId, folderName) => void handleFolderDrop(e, folderId, folderName)}
        />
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

  if (mode === 'peek' || mode === 'sheet') {
    return (
      <div
        data-testid="left-rail"
        className="weft-paper flex h-full w-full flex-col overflow-hidden select-none"
      >
        {content}
      </div>
    )
  }

  return (
    <aside
      data-testid="left-rail"
      className="weft-glass weft-paper flex h-full w-[220px] shrink-0 flex-col overflow-hidden rounded-[var(--radius-stage,16px)] select-none"
    >
      {content}
    </aside>
  )
}
