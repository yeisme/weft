import { useContext, useState, type DragEvent, type ReactNode } from 'react'
import { QueryClientContext } from '@tanstack/react-query'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  BarChart3, BookMarked, CheckSquare, Clock, Cpu, FolderSearch, Hammer, Inbox, Layers, LayoutGrid, Library, ListChecks, Music, Tag, type LucideIcon,
} from 'lucide-react'
import type { CollectionDTO, VaultFacetsResponse } from '../api/types.gen'
import { PackBoxIcon } from '../components/icons/WeftIcons'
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
const icon = (Icon: LucideIcon) => <Icon className="h-4 w-4" strokeWidth={1.75} />

export interface LeftRailGroupsProps {
  facets?: VaultFacetsResponse
  smartFolders: CollectionDTO[]
  folders: CollectionDTO[]
  activeTopicsCount: number
  openTasksCount?: number
  projectsCount?: number
  deliveredCount?: number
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
  facets, smartFolders, folders, activeTopicsCount, openTasksCount, projectsCount, deliveredCount, urlParams, daemonReadonly,
  openSections, onToggleSection, onOpenSmartFolderModal, onOpenContextMenu, onFolderDrop, onFolderMove,
}: LeftRailGroupsProps) {
  const { t } = useI18n()
  const gc = useGalleryCraftT()
  const st = useShellT()
  const tm = useMusicMobileT()
  const pt = useProtoPlaybookT()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const queryClient = useContext(QueryClientContext)
  const [showAllSmart, setShowAllSmart] = useState(false)

  const isLibrary = pathname === '/' || pathname === '/library'
  const q = urlParams.q ?? ''
  // An older service does not count them. What this window has loaded is the next best answer.
  const unfiled = facets?.unfiled_count ?? filterUnfiledSparkAssets(queryClient ? cachedAssets(queryClient) : []).length

  const openTriage = () => {
    if (isLibrary && typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(OPEN_INBOX_TRIAGE_EVENT))
    else navigate('/library?triage=1')
  }

  const visibleSmart = showAllSmart || smartFolders.length <= COLLAPSE_LIMIT ? smartFolders : smartFolders.slice(0, COLLAPSE_LIMIT)

  // A saved query, the inbox and the recent order can all match the same address. Each stays marked, one of them is current.
  const folderCurrent = openSections.folders && folders.some((folder) => folder.id === urlParams.folder)
  const inbox = isLibrary && q === 'stage:spark'
  const recent = isLibrary && urlParams.sort === 'recent'
  const smartCurrent = openSections.smart && q && !inbox ? visibleSmart.find((folder) => folder.query_expr === q)?.id : undefined

  const page = (path: string, label: string, node: ReactNode, count?: number, active = pathname === path || pathname.startsWith(`${path}/`)) => (
    <NavRow key={path} label={label} count={count} active={active} icon={node} onClick={() => navigate(path)} />
  )

  return (
    <>
      <div className="weft-rail-group">
        <NavRow testId="left-rail-all" label={t('nav.all')} count={facets?.total} active={isLibrary && !q && !urlParams.folder && !recent} icon={icon(Library)} onClick={() => navigate('/library')} />
        <NavRow label={t('nav.sparks')} count={facets?.by_stage?.spark} active={inbox} current={inbox && !folderCurrent} icon={icon(Inbox)}
          onClick={() => navigate(buildLibraryUrl({ q: 'stage:spark' }))} />
        {!daemonReadonly && unfiled > 0 && (
          <NavRow testId="left-rail-triage-btn" label={gc('triage.trigger')} count={unfiled} active={false} icon={icon(ListChecks)} onClick={openTriage} />
        )}
        <NavRow label={t('nav.recent')} active={recent} current={recent && !folderCurrent && !inbox && !smartCurrent} icon={icon(Clock)}
          onClick={() => navigate(buildLibraryUrl({ sort: 'recent' }))} />
        {page('/tags', t('nav.tags'), icon(Tag), facets?.tags?.length)}
      </div>

      <div className="weft-rail-group">
        <LeftRailSectionHeader label={t('nav.creator')} open={openSections.creator} onToggle={() => onToggleSection('creator')} />
        {openSections.creator && (
          <>
            {page('/tasks', t('nav.tasks'), icon(CheckSquare), openTasksCount)}
            {page('/topics', t('nav.topics'), icon(LayoutGrid), activeTopicsCount)}
            {page('/build', t('nav.build'), icon(Hammer), projectsCount)}
            {page('/prototypes', pt('nav.prototypes'), icon(Layers))}
            {page('/playbook', pt('nav.playbook'), icon(BookMarked))}
            {page('/share', t('nav.monetize'), <PackBoxIcon size={16} />, deliveredCount, pathname === '/share' || pathname === '/monetize')}
          </>
        )}
      </div>

      <div className="weft-rail-group">
        <LeftRailSectionHeader label={t('nav.folders')} open={openSections.folders} onToggle={() => onToggleSection('folders')}
          addLabel={daemonReadonly ? undefined : t('nav.newFolder')} onAdd={daemonReadonly ? undefined : () => onOpenSmartFolderModal({ kind: 'folder' })} />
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

      <div className="weft-rail-group">
        <LeftRailSectionHeader label={t('nav.smartFolders')} open={openSections.smart} onToggle={() => onToggleSection('smart')}
          addLabel={daemonReadonly ? undefined : t('nav.newSmartFolder')} onAdd={daemonReadonly ? undefined : () => onOpenSmartFolderModal({ kind: 'smart', initialQuery: q })} />
        {openSections.smart && (
          <>
            {visibleSmart.map((folder) => {
              const expr = folder.query_expr || ''
              return (
                <NavRow key={folder.id} testId={`left-rail-smart-${folder.id}`} label={localizeSmartFolderName(folder, t)}
                  count={facets?.smart_folder_counts?.[folder.id] ?? folder.item_count}
                  active={isLibrary && Boolean(expr) && q === expr} current={isLibrary && !folderCurrent && smartCurrent === folder.id}
                  icon={folder.color ? <span className="m-1 h-2 w-2 rounded-full" style={{ backgroundColor: folder.color }} /> : icon(FolderSearch)}
                  onClick={() => navigate(buildLibraryUrl({ q: expr || undefined }))} onContextMenu={(e) => onOpenContextMenu(e, folder)} />
              )
            })}
            {smartFolders.length > COLLAPSE_LIMIT && (
              <button type="button" onClick={() => setShowAllSmart((was) => !was)} className="weft-rail-row weft-rail-extra">
                {showAllSmart ? st('showFewerItems') : st('showAllItems', { count: smartFolders.length })}
              </button>
            )}
          </>
        )}
      </div>

      <div className="weft-rail-group">
        <LeftRailSectionHeader label={st('railMore')} open={openSections.more} onToggle={() => onToggleSection('more')} />
        {openSections.more && (
          <>
            {page('/music', tm('music'), icon(Music))}
            {page('/insights', t('nav.insights'), icon(BarChart3))}
            {page('/ai', t('nav.aiMcp'), icon(Cpu))}
          </>
        )}
      </div>
    </>
  )
}
