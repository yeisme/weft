import { useState, type DragEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import {
  BarChart3, CheckSquare, Clock, Code2, Cpu, Film, Folder, FolderSearch, Hammer,
  Image as ImageIcon, Inbox, Layers, LayoutGrid, Moon, Music, PanelLeftClose, Pin,
  Search, Sun, Tag, Terminal, X,
} from 'lucide-react'
import { listProjects } from '../api/endpoints/projects'
import { listTasks, tasksQueryKeys } from '../api/endpoints/tasks'
import { listTopics, topicsQueryKeys } from '../api/endpoints/topics'
import { addCollectionItem, getVaultFacets, listCollections } from '../api/endpoints/vault'
import { PackBoxIcon, WeftMarkIcon } from '../components/icons/WeftIcons'
import { ContextMenu } from '../components/ui/ContextMenu'
import { localizeSmartFolderName, useI18n } from '../i18n'
import { queryKeys } from '../state/queryClient'
import { useUIStore } from '../state/ui'
import { useLeftRailCollectionMenu } from './leftRailContextItems'
import { LeftRailNavRow as NavRow, LeftRailSectionHeader } from './LeftRailNavRow'
import { buildLibraryUrl, parseLibraryUrlParams } from './router'

export interface LeftRailProps {
  mode?: 'pinned' | 'peek'
  onPin?: () => void
  onClosePeek?: () => void
}

const MEDIA_KIND_ROWS = [
  ['image', 'media.image', ImageIcon],
  ['document', 'media.document', Code2],
  ['video', 'media.video', Film],
  ['audio', 'media.audio', Music],
  ['interactive', 'media.interactive', Terminal],
] as const

export function LeftRail({ mode = 'pinned', onPin, onClosePeek }: LeftRailProps) {
  const { locale, toggleLocale, t } = useI18n()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const urlParams = parseLibraryUrlParams(searchParams)

  const theme = useUIStore((s) => s.theme)
  const toggleTheme = useUIStore((s) => s.toggleTheme)
  const toggleSidebar = useUIStore((s) => s.toggleSidebar)
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const openSmartFolderModal = useUIStore((s) => s.openSmartFolderModal)
  const setShortcutsOpen = useUIStore((s) => s.setShortcutsOpen)
  const pushToast = useUIStore((s) => s.pushToast)

  const [smartOpen, setSmartOpen] = useState(true)
  const [foldersOpen, setFoldersOpen] = useState(true)
  const [typesOpen, setTypesOpen] = useState(true)
  const [dropFolderId, setDropFolderId] = useState<string | null>(null)

  const facets = useQuery({ queryKey: queryKeys.vaultFacets, queryFn: ({ signal }) => getVaultFacets(signal), staleTime: 15_000 }).data
  const collections = useQuery({ queryKey: queryKeys.vaultCollectionsAll, queryFn: ({ signal }) => listCollections(undefined, signal), staleTime: 20_000 }).data?.items ?? []
  const projects = useQuery({ queryKey: queryKeys.projectsAll, queryFn: ({ signal }) => listProjects(undefined, signal), staleTime: 20_000 }).data?.items ?? []
  const tasks = useQuery({ queryKey: tasksQueryKeys.all, queryFn: ({ signal }) => listTasks(undefined, signal), staleTime: 20_000 }).data?.items ?? []
  const topics = useQuery({ queryKey: topicsQueryKeys.all, queryFn: ({ signal }) => listTopics(signal), staleTime: 20_000 }).data?.items ?? []

  const smartFolders = collections.filter((c) => c.kind === 'smart')
  const folders = collections.filter((c) => c.kind === 'folder' || c.kind === 'board')
  const openTasksCount = tasks.filter((tk) => tk.status !== 'done').length
  const activeTopicsCount = topics.filter((tp) => tp.status !== 'archived').length
  const monetizedCount = projects.filter((p) => p.stage === 'realized' || p.stage === 'monetized').length

  const isLibrary = location.pathname === '/' || location.pathname === '/library'
  const q = urlParams.q ?? ''
  const { ctxMenu, contextItems } = useLeftRailCollectionMenu({
    isLibrary,
    activeFolderId: urlParams.folder,
    onClosePeek,
  })

  const handleFolderDrop = async (e: DragEvent, folderId: string, folderName: string) => {
    e.preventDefault()
    setDropFolderId(null)
    const assetId = e.dataTransfer.getData('application/x-weft-asset-id')
    if (!assetId || daemonReadonly) return
    try {
      await addCollectionItem(folderId, assetId)
      void qc.invalidateQueries({ queryKey: queryKeys.vaultCollectionsAll })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
      pushToast({ tone: 'success', title: t('library.droppedToFolder', { name: folderName }) })
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    }
  }

  const iconBtnCls =
    'flex h-6 w-6 items-center justify-center rounded-[7px] text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer'

  const content = (
    <>
      <div className="flex h-[48px] shrink-0 items-center justify-between border-b border-[var(--line)] px-3">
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
          <button
            type="button"
            title={t('nav.switchLanguage')}
            onClick={toggleLocale}
            className="flex h-6 items-center justify-center rounded-[7px] px-1.5 font-mono text-[10px] font-medium text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
          >
            {locale === 'zh-CN' ? 'EN' : '中'}
          </button>
          <button
            type="button"
            data-testid="theme-toggle-btn"
            title={t('nav.toggleTheme')}
            aria-label={t('nav.toggleTheme')}
            onClick={toggleTheme}
            className={iconBtnCls}
          >
            {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </button>

          {mode === 'peek' ? (
            <>
              <button
                type="button"
                data-testid="left-drawer-pin-btn"
                title={t('drawer.leftPin')}
                aria-label={t('drawer.leftPin')}
                onClick={() => (onPin ? onPin() : toggleSidebar())}
                className={iconBtnCls}
              >
                <Pin className="h-3.5 w-3.5" />
              </button>
              {onClosePeek && (
                <button
                  type="button"
                  data-testid="left-drawer-close-peek-btn"
                  title={t('common.close')}
                  aria-label={t('common.close')}
                  onClick={onClosePeek}
                  className={iconBtnCls}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </>
          ) : (
            <button
              type="button"
              data-testid="left-rail-collapse-btn"
              title={t('drawer.leftCollapseToEdge')}
              aria-label={t('drawer.leftCollapseToEdge')}
              onClick={toggleSidebar}
              className={iconBtnCls}
            >
              <PanelLeftClose className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      <nav className="min-h-0 flex-1 space-y-4 overflow-y-auto px-2 py-3">
        <div>
          <div className="mb-1 px-2 text-[10px] font-medium uppercase tracking-wider text-[var(--ink-3)]">
            {t('nav.workspace')}
          </div>
          <div className="space-y-0.5">
            <NavRow
              label={t('nav.all')}
              count={facets?.total}
              active={isLibrary && !q && !urlParams.folder && urlParams.sort !== 'recent'}
              icon={<Layers className="h-3.5 w-3.5" />}
              onClick={() => navigate('/library')}
            />
            <NavRow
              label={t('nav.search')}
              active={location.pathname === '/search'}
              icon={<Search className="h-3.5 w-3.5" />}
              onClick={() => navigate('/search')}
            />
            <NavRow
              label={t('nav.sparks')}
              count={facets?.by_stage?.spark}
              active={isLibrary && q === 'stage:spark'}
              icon={<Inbox className="h-3.5 w-3.5" />}
              onClick={() => navigate(buildLibraryUrl({ q: 'stage:spark' }))}
            />
            <NavRow
              label={t('nav.recent')}
              active={isLibrary && urlParams.sort === 'recent'}
              icon={<Clock className="h-3.5 w-3.5" />}
              onClick={() => navigate(buildLibraryUrl({ sort: 'recent' }))}
            />
            <NavRow
              label={t('nav.tags')}
              count={facets?.tags?.length}
              active={location.pathname === '/tags'}
              icon={<Tag className="h-3.5 w-3.5" />}
              onClick={() => navigate('/tags')}
            />
          </div>
        </div>

        <div>
          <LeftRailSectionHeader
            label={t('nav.smartFolders')}
            open={smartOpen}
            onToggle={() => setSmartOpen((v) => !v)}
            addLabel={!daemonReadonly ? t('nav.newSmartFolder') : undefined}
            onAdd={
              !daemonReadonly
                ? () => openSmartFolderModal({ kind: 'smart', initialQuery: q })
                : undefined
            }
          />
          {smartOpen && (
            <div className="space-y-0.5">
              {smartFolders.map((sf) => {
                const expr = sf.query_expr || ''
                const liveCount = facets?.smart_folder_counts?.[sf.id] ?? sf.item_count
                return (
                  <NavRow
                    key={sf.id}
                    testId={`left-rail-smart-${sf.id}`}
                    label={localizeSmartFolderName(sf, t)}
                    count={liveCount}
                    active={isLibrary && Boolean(expr) && q === expr}
                    icon={
                      sf.color ? (
                        <span
                          className="inline-block h-2 w-2 rounded-full"
                          style={{ backgroundColor: sf.color }}
                        />
                      ) : (
                        <FolderSearch className="h-3.5 w-3.5" />
                      )
                    }
                    onClick={() => navigate(buildLibraryUrl({ q: expr || undefined }))}
                    onContextMenu={(e) => ctxMenu.openMenu(e, sf)}
                  />
                )
              })}
            </div>
          )}
        </div>

        <div>
          <LeftRailSectionHeader
            label={t('nav.folders')}
            open={foldersOpen}
            onToggle={() => setFoldersOpen((v) => !v)}
            addLabel={!daemonReadonly ? t('nav.newFolder') : undefined}
            onAdd={!daemonReadonly ? () => openSmartFolderModal({ kind: 'folder' }) : undefined}
          />
          {foldersOpen && (
            <div className="space-y-0.5">
              {folders.map((folder) => (
                <NavRow
                  key={folder.id}
                  testId={`left-rail-folder-${folder.id}`}
                  label={folder.name}
                  count={folder.item_count}
                  active={isLibrary && urlParams.folder === folder.id}
                  dropActive={dropFolderId === folder.id}
                  icon={<Folder className="h-3.5 w-3.5" />}
                  onClick={() => navigate(buildLibraryUrl({ folder: folder.id }))}
                  onContextMenu={(e) => ctxMenu.openMenu(e, folder)}
                  onDragOver={(e) => {
                    if (
                      daemonReadonly ||
                      !e.dataTransfer.types.includes('application/x-weft-asset-id')
                    ) {
                      return
                    }
                    e.preventDefault()
                    e.dataTransfer.dropEffect = 'copy'
                    setDropFolderId(folder.id)
                  }}
                  onDragLeave={() => setDropFolderId((id) => (id === folder.id ? null : id))}
                  onDrop={(e) => void handleFolderDrop(e, folder.id, folder.name)}
                />
              ))}
            </div>
          )}
        </div>

        <div>
          <div className="mb-1 px-2 text-[10px] font-medium uppercase tracking-wider text-[var(--ink-3)]">
            {t('nav.creator')}
          </div>
          <div className="space-y-0.5">
            {(
              [
                ['/tasks', t('nav.tasks'), openTasksCount, location.pathname === '/tasks', <CheckSquare className="h-3.5 w-3.5" />],
                ['/topics', t('nav.topics'), activeTopicsCount, location.pathname === '/topics', <LayoutGrid className="h-3.5 w-3.5" />],
                ['/build', t('nav.build'), projects.length, location.pathname.startsWith('/build'), <Hammer className="h-3.5 w-3.5" />],
                ['/monetize', t('nav.monetize'), monetizedCount, location.pathname === '/monetize', <PackBoxIcon size={14} />],
                ['/insights', t('nav.insights'), undefined, location.pathname === '/insights', <BarChart3 className="h-3.5 w-3.5" />],
                ['/ai', t('nav.aiMcp'), undefined, location.pathname === '/ai', <Cpu className="h-3.5 w-3.5" />],
              ] as const
            ).map(([path, label, count, active, icon]) => (
              <NavRow key={path} label={label} count={count} active={active} icon={icon} onClick={() => navigate(path)} />
            ))}
          </div>
        </div>

        <div>
          <LeftRailSectionHeader
            label={t('nav.types')}
            open={typesOpen}
            onToggle={() => setTypesOpen((v) => !v)}
          />
          {typesOpen && (
            <div className="space-y-0.5">
              {MEDIA_KIND_ROWS.map(([kind, labelKey, Icon]) => (
                <NavRow
                  key={kind}
                  label={t(labelKey)}
                  count={facets?.by_media_kind?.[kind]}
                  active={isLibrary && q === `type:${kind}`}
                  icon={<Icon className="h-3.5 w-3.5" />}
                  onClick={() => navigate(buildLibraryUrl({ q: `type:${kind}` }))}
                />
              ))}
            </div>
          )}
        </div>
      </nav>

      <div className="flex h-9 shrink-0 items-center justify-between border-t border-[var(--line)] px-3 text-[11px] text-[var(--ink-3)]">
        <span className="font-mono text-[10px] tabular-nums">
          {facets?.total !== undefined
            ? t('common.itemsCount', { count: facets.total })
            : t('nav.localVault')}
        </span>
        <button
          type="button"
          title={t('nav.shortcuts')}
          onClick={() => setShortcutsOpen(true)}
          className="inline-flex items-center gap-1 rounded-[6px] px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
        >
          <span>?</span>
        </button>
      </div>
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

  if (mode === 'peek') {
    return (
      <div data-testid="left-rail" className="flex h-full w-full flex-col overflow-hidden select-none">
        {content}
      </div>
    )
  }

  return (
    <aside
      data-testid="left-rail"
      className="weft-glass flex h-full w-[220px] shrink-0 flex-col overflow-hidden rounded-[16px] select-none"
    >
      {content}
    </aside>
  )
}
