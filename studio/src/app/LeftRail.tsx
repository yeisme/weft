import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import {
  BarChart3,
  CheckSquare,
  Clock,
  Code2,
  Cpu,
  Film,
  Folder,
  FolderSearch,
  Hammer,
  Image as ImageIcon,
  Inbox,
  Layers,
  LayoutGrid,
  Moon,
  Music,
  PanelLeftClose,
  Sun,
  Tag,
  Terminal,
} from 'lucide-react'
import { listProjects } from '../api/endpoints/projects'
import { listTasks, tasksQueryKeys } from '../api/endpoints/tasks'
import { listTopics, topicsQueryKeys } from '../api/endpoints/topics'
import { addCollectionItem, getVaultFacets, listCollections } from '../api/endpoints/vault'
import { PackBoxIcon, WeftMarkIcon } from '../components/icons/WeftIcons'
import { localizeSmartFolderName, useI18n } from '../i18n'
import { queryKeys } from '../state/queryClient'
import { useUIStore } from '../state/ui'
import { LeftRailNavRow as NavRow, LeftRailSectionHeader } from './LeftRailNavRow'
import { buildLibraryUrl, parseLibraryUrlParams } from './router'

export function LeftRail() {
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
  const smartFolders = collections.filter((c) => c.kind === 'smart')
  const folders = collections.filter((c) => c.kind === 'folder' || c.kind === 'board')
  const projects = projectsQuery.data?.items ?? []
  const openTasksCount = (tasksQuery.data?.items ?? []).filter((t) => t.status !== 'done').length
  const activeTopicsCount = (topicsQuery.data?.items ?? []).filter((tp) => tp.status !== 'archived').length
  const monetizedCount = projects.filter(
    (p) => p.stage === 'realized' || p.stage === 'monetized',
  ).length

  const isLibrary = location.pathname === '/' || location.pathname === '/library'
  const q = urlParams.q ?? ''

  return (
    <aside
      data-testid="left-rail"
      className="weft-glass flex h-full w-[220px] shrink-0 flex-col overflow-hidden rounded-[16px] select-none"
    >
      {/* Top Brand Header & Quiet Utilities */}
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
            className="flex h-6 w-6 items-center justify-center rounded-[7px] text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
          >
            {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            data-testid="left-rail-collapse-btn"
            title={t('nav.collapseSidebar')}
            aria-label={t('nav.collapseSidebar')}
            onClick={toggleSidebar}
            className="flex h-6 w-6 items-center justify-center rounded-[7px] text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
          >
            <PanelLeftClose className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Scrollable Navigation Sections */}
      <nav className="min-h-0 flex-1 space-y-4 overflow-y-auto px-2 py-3">
        {/* WORKSPACE */}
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

        {/* SMART FOLDERS */}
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
                  />
                )
              })}
            </div>
          )}
        </div>

        {/* FOLDERS */}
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
                  label={folder.name}
                  count={folder.item_count}
                  active={isLibrary && urlParams.folder === folder.id}
                  dropActive={dropFolderId === folder.id}
                  icon={<Folder className="h-3.5 w-3.5" />}
                  onClick={() => navigate(buildLibraryUrl({ folder: folder.id }))}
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
                  onDrop={async (e) => {
                    e.preventDefault()
                    setDropFolderId(null)
                    const assetId = e.dataTransfer.getData('application/x-weft-asset-id')
                    if (!assetId || daemonReadonly) return
                    try {
                      await addCollectionItem(folder.id, assetId)
                      void qc.invalidateQueries({ queryKey: queryKeys.vaultCollectionsAll })
                      void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
                      pushToast({
                        tone: 'success',
                        title: t('library.droppedToFolder', { name: folder.name }),
                      })
                    } catch (err) {
                      pushToast({
                        tone: 'error',
                        title: err instanceof Error ? err.message : String(err),
                      })
                    }
                  }}
                />
              ))}
            </div>
          )}
        </div>

        {/* CREATOR SPINE */}
        <div>
          <div className="mb-1 px-2 text-[10px] font-medium uppercase tracking-wider text-[var(--ink-3)]">
            {t('nav.creator')}
          </div>
          <div className="space-y-0.5">
            <NavRow
              label={t('nav.tasks')}
              count={openTasksCount}
              active={location.pathname === '/tasks'}
              icon={<CheckSquare className="h-3.5 w-3.5" />}
              onClick={() => navigate('/tasks')}
            />
            <NavRow
              label={t('nav.topics')}
              count={activeTopicsCount}
              active={location.pathname === '/topics'}
              icon={<LayoutGrid className="h-3.5 w-3.5" />}
              onClick={() => navigate('/topics')}
            />
            <NavRow
              label={t('nav.build')}
              count={projects.length}
              active={location.pathname.startsWith('/build')}
              icon={<Hammer className="h-3.5 w-3.5" />}
              onClick={() => navigate('/build')}
            />
            <NavRow
              label={t('nav.monetize')}
              count={monetizedCount}
              active={location.pathname === '/monetize'}
              icon={<PackBoxIcon size={14} />}
              onClick={() => navigate('/monetize')}
            />
            <NavRow
              label={t('nav.insights')}
              active={location.pathname === '/insights'}
              icon={<BarChart3 className="h-3.5 w-3.5" />}
              onClick={() => navigate('/insights')}
            />
            <NavRow
              label={t('nav.aiMcp')}
              active={location.pathname === '/ai'}
              icon={<Cpu className="h-3.5 w-3.5" />}
              onClick={() => navigate('/ai')}
            />
          </div>
        </div>

        {/* MEDIA TYPES (collapsible — deduplicated, no second Untagged row) */}
        <div>
          <LeftRailSectionHeader
            label={t('nav.types')}
            open={typesOpen}
            onToggle={() => setTypesOpen((v) => !v)}
          />
          {typesOpen && (
            <div className="space-y-0.5">
              {(
                [
                  ['image', t('media.image'), ImageIcon],
                  ['document', t('media.document'), Code2],
                  ['video', t('media.video'), Film],
                  ['audio', t('media.audio'), Music],
                  ['interactive', t('media.interactive'), Terminal],
                ] as const
              ).map(([kind, label, Icon]) => (
                <NavRow
                  key={kind}
                  label={label}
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

      {/* Quiet Anchored Footer */}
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
    </aside>
  )
}
