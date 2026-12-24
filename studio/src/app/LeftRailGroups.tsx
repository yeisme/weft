import { useContext, useState, type DragEvent } from 'react'
import { QueryClientContext } from '@tanstack/react-query'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  BarChart3,
  BookMarked,
  Clock,
  Cpu,
  FolderSearch,
  Inbox,
  Layers,
  LayoutGrid,
  ListChecks,
  Music,
  Tag,
} from 'lucide-react'
import type { CollectionDTO, VaultFacetsResponse } from '../api/types.gen'
import { FolderPocket } from '../components/tactile/FolderPocket'
import { pictureUrl } from '../features/vault/media/mediaKind'
import { useNextLook } from '../look/nextLook'
import { useUnfiled } from '../look/useUnfiled'
import { filterUnfiledSparkAssets, OPEN_INBOX_TRIAGE_EVENT } from '../features/vault/TriageCardDeck'
import { localizeSmartFolderName, useI18n } from '../i18n'
import { useGalleryCraftT } from '../i18n/galleryCraftCopy'
import { useShellT } from '../i18n/m18ShellCopy'
import { useMusicMobileT } from '../i18n/m17MusicMobileCopy'
import { useProtoPlaybookT } from '../i18n/protoPlaybookCopy'
import { cachedAssets } from '../state/assetLists'
import { LeftRailFolderTree } from './LeftRailFolderTree'
import { LeftRailNavRow as NavRow, LeftRailSectionHeader } from './LeftRailNavRow'
import { buildLibraryUrl, type LibraryUrlParams } from './router'
import type { LeftRailSectionKey } from './useLeftRailSections'

const COLLAPSE_LIMIT = 6

export interface LeftRailGroupsProps {
  facets?: VaultFacetsResponse
  smartFolders: CollectionDTO[]
  folders: CollectionDTO[]
  activeTopicsCount: number
  urlParams: LibraryUrlParams
  daemonReadonly: boolean
  openSections: Record<LeftRailSectionKey, boolean>
  onToggleSection: (key: LeftRailSectionKey) => void
  onOpenSmartFolderModal: (opts: { kind: 'smart' | 'folder'; initialQuery?: string; parentId?: string }) => void
  onOpenContextMenu: (e: React.MouseEvent, item: CollectionDTO) => void
  onFolderDrop: (e: DragEvent, folderId: string, folderName: string) => void
  onFolderMove?: (folderId: string, targetParentId: string) => void
}

export function LeftRailGroups({
  facets,
  smartFolders,
  folders,
  activeTopicsCount,
  urlParams,
  daemonReadonly,
  openSections,
  onToggleSection,
  onOpenSmartFolderModal,
  onOpenContextMenu,
  onFolderDrop,
  onFolderMove,
}: LeftRailGroupsProps) {
  const { t } = useI18n()
  const gc = useGalleryCraftT()
  const st = useShellT()
  const tm = useMusicMobileT()
  const pt = useProtoPlaybookT()
  const navigate = useNavigate()
  const location = useLocation()
  const queryClient = useContext(QueryClientContext)
  const [showAllSmart, setShowAllSmart] = useState(false)

  const isLibrary = location.pathname === '/' || location.pathname === '/library'
  const q = urlParams.q ?? ''

  const uniqueCached = queryClient ? cachedAssets(queryClient) : []
  const next = useNextLook()
  const loose = useUnfiled(next)
  const pile = (loose ?? []).filter((asset) => pictureUrl(asset)).slice(0, 3).map((asset) => asset.id)
  const unfiledCount = loose
    ? loose.length
    : uniqueCached.length > 0
      ? filterUnfiledSparkAssets(uniqueCached).length
      : (facets?.by_stage?.spark ?? 0)

  const handleOpenTriage = () => {
    if (isLibrary && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(OPEN_INBOX_TRIAGE_EVENT))
      return
    }
    navigate('/library?triage=1')
  }

  const visibleSmart =
    showAllSmart || smartFolders.length <= COLLAPSE_LIMIT
      ? smartFolders
      : smartFolders.slice(0, COLLAPSE_LIMIT)

  // A saved query, spark filter and recent sort can all match the same URL.
  // Retain each filter's visual state while identifying a single visible destination.
  const folderCurrent = openSections.folders && folders.some((folder) => folder.id === urlParams.folder)
  const directQuery = openSections.workspace && q === 'stage:spark'
  const smartCurrent = openSections.smart && q && !directQuery
    ? visibleSmart.find((folder) => folder.query_expr === q)?.id
    : undefined

  return (
    <>
      <div>
        <LeftRailSectionHeader
          label={t('nav.workspace')}
          open={openSections.workspace}
          onToggle={() => onToggleSection('workspace')}
        />
        {openSections.workspace && (
          <div className="space-y-0.5">
            <NavRow
              label={t('nav.sparks')}
              count={facets?.by_stage?.spark}
              active={isLibrary && q === 'stage:spark'}
              current={isLibrary && q === 'stage:spark' && !folderCurrent}
              icon={<Inbox className="h-3.5 w-3.5" />}
              onClick={() => navigate(buildLibraryUrl({ q: 'stage:spark' }))}
            />
            {!daemonReadonly && unfiledCount > 0 && (
              <NavRow
                testId="left-rail-triage-btn"
                label={gc('triage.trigger')}
                count={unfiledCount}
                active={false}
                icon={pile.length ? <FolderPocket pile ids={pile} /> : <ListChecks className="h-3.5 w-3.5" />}
                onClick={handleOpenTriage}
              />
            )}
            <NavRow
              label={pt('nav.prototypes')}
              active={location.pathname.startsWith('/prototypes')}
              icon={<Layers className="h-3.5 w-3.5" />}
              onClick={() => navigate('/prototypes')}
            />
            <NavRow
              label={pt('nav.playbook')}
              active={location.pathname.startsWith('/playbook')}
              icon={<BookMarked className="h-3.5 w-3.5" />}
              onClick={() => navigate('/playbook')}
            />
            <NavRow
              label={t('nav.recent')}
              active={isLibrary && urlParams.sort === 'recent'}
              current={isLibrary && urlParams.sort === 'recent' && !folderCurrent && !directQuery && !smartCurrent}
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
        )}
      </div>

      <div>
        <LeftRailSectionHeader
          label={t('nav.smartFolders')}
          open={openSections.smart}
          onToggle={() => onToggleSection('smart')}
          addLabel={!daemonReadonly ? t('nav.newSmartFolder') : undefined}
          onAdd={
            !daemonReadonly
              ? () => onOpenSmartFolderModal({ kind: 'smart', initialQuery: q })
              : undefined
          }
        />
        {openSections.smart && (
          <div className="space-y-0.5">
            {visibleSmart.map((sf) => {
              const expr = sf.query_expr || ''
              const liveCount = facets?.smart_folder_counts?.[sf.id] ?? sf.item_count
              return (
                <NavRow
                  key={sf.id}
                  testId={`left-rail-smart-${sf.id}`}
                  label={localizeSmartFolderName(sf, t)}
                  count={liveCount}
                  active={isLibrary && Boolean(expr) && q === expr}
                  current={isLibrary && !folderCurrent && smartCurrent === sf.id}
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
                  onContextMenu={(e) => onOpenContextMenu(e, sf)}
                />
              )
            })}
            {smartFolders.length > COLLAPSE_LIMIT && (
              <button
                type="button"
                onClick={() => setShowAllSmart((v) => !v)}
                className="w-full px-2 py-1 text-left text-[11px] text-[var(--ink-3)] hover:text-[var(--ink)] cursor-pointer"
              >
                {showAllSmart
                  ? st('showFewerItems')
                  : st('showAllItems', { count: smartFolders.length })}
              </button>
            )}
          </div>
        )}
      </div>

      <div>
        <LeftRailSectionHeader
          label={t('nav.folders')}
          open={openSections.folders}
          onToggle={() => onToggleSection('folders')}
          addLabel={!daemonReadonly ? t('nav.newFolder') : undefined}
          onAdd={!daemonReadonly ? () => onOpenSmartFolderModal({ kind: 'folder' }) : undefined}
        />
        {openSections.folders && (
          <LeftRailFolderTree
            folders={folders}
            activeFolderId={urlParams.folder}
            isLibrary={isLibrary}
            daemonReadonly={daemonReadonly}
            onSelectFolder={(folderId) => navigate(buildLibraryUrl({ folder: folderId }))}
            onCreateSubfolder={(parentId) => onOpenSmartFolderModal({ kind: 'folder', parentId })}
            onOpenContextMenu={onOpenContextMenu}
            onFolderDrop={onFolderDrop}
            onFolderMove={onFolderMove}
          />
        )}
      </div>

      <div>
        <LeftRailSectionHeader
          label={t('nav.creator')}
          open={openSections.creator}
          onToggle={() => onToggleSection('creator')}
        />
        {openSections.creator && (
          <div className="space-y-0.5">
            {(
              [
                ['/topics', t('nav.topics'), activeTopicsCount, location.pathname === '/topics', <LayoutGrid className="h-3.5 w-3.5" />],
                ['/insights', t('nav.insights'), undefined, location.pathname === '/insights', <BarChart3 className="h-3.5 w-3.5" />],
                ['/ai', t('nav.aiMcp'), undefined, location.pathname === '/ai', <Cpu className="h-3.5 w-3.5" />],
                ['/music', tm('music'), undefined, location.pathname.startsWith('/music'), <Music className="h-3.5 w-3.5" />],
              ] as const
            ).map(([path, label, count, active, icon]) => (
              <NavRow
                key={path}
                label={label}
                count={count}
                active={active}
                icon={icon}
                onClick={() => navigate(path)}
              />
            ))}
          </div>
        )}
      </div>
    </>
  )
}
