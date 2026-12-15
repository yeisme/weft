import { useState, type DragEvent } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  BarChart3,
  BookMarked,
  Clock,
  Code2,
  Cpu,
  Film,
  Folder,
  FolderSearch,
  Image as ImageIcon,
  Inbox,
  Layers,
  LayoutGrid,
  Music,
  Search,
  Tag,
  Terminal,
} from 'lucide-react'
import type { CollectionDTO, VaultFacetsResponse } from '../api/types.gen'
import { PackBoxIcon } from '../components/icons/WeftIcons'
import { localizeSmartFolderName, useI18n } from '../i18n'
import { useShellT } from '../i18n/m18ShellCopy'
import { useMusicMobileT } from '../i18n/m17MusicMobileCopy'
import { useProtoPlaybookT } from '../i18n/protoPlaybookCopy'
import { LeftRailNavRow as NavRow, LeftRailSectionHeader } from './LeftRailNavRow'
import { buildLibraryUrl, type LibraryUrlParams } from './router'
import type { LeftRailSectionKey } from './useLeftRailSections'

const MEDIA_KIND_ROWS = [
  ['image', 'media.image', ImageIcon],
  ['document', 'media.document', Code2],
  ['video', 'media.video', Film],
  ['audio', 'media.audio', Music],
  ['interactive', 'media.interactive', Terminal],
] as const

const COLLAPSE_LIMIT = 6

export interface LeftRailGroupsProps {
  facets?: VaultFacetsResponse
  smartFolders: CollectionDTO[]
  folders: CollectionDTO[]
  activeTopicsCount: number
  monetizedCount: number
  urlParams: LibraryUrlParams
  daemonReadonly: boolean
  openSections: Record<LeftRailSectionKey, boolean>
  onToggleSection: (key: LeftRailSectionKey) => void
  onOpenSmartFolderModal: (opts: { kind: 'smart' | 'folder'; initialQuery?: string }) => void
  onOpenContextMenu: (e: React.MouseEvent, item: CollectionDTO) => void
  onFolderDrop: (e: DragEvent, folderId: string, folderName: string) => void
}

export function LeftRailGroups({
  facets,
  smartFolders,
  folders,
  activeTopicsCount,
  monetizedCount,
  urlParams,
  daemonReadonly,
  openSections,
  onToggleSection,
  onOpenSmartFolderModal,
  onOpenContextMenu,
  onFolderDrop,
}: LeftRailGroupsProps) {
  const { t } = useI18n()
  const st = useShellT()
  const tm = useMusicMobileT()
  const pt = useProtoPlaybookT()
  const navigate = useNavigate()
  const location = useLocation()
  const [dropFolderId, setDropFolderId] = useState<string | null>(null)
  const [showAllSmart, setShowAllSmart] = useState(false)
  const [showAllFolders, setShowAllFolders] = useState(false)

  const isLibrary = location.pathname === '/' || location.pathname === '/library'
  const q = urlParams.q ?? ''

  const visibleSmart =
    showAllSmart || smartFolders.length <= COLLAPSE_LIMIT
      ? smartFolders
      : smartFolders.slice(0, COLLAPSE_LIMIT)

  const visibleFolders =
    showAllFolders || folders.length <= COLLAPSE_LIMIT
      ? folders
      : folders.slice(0, COLLAPSE_LIMIT)

  const hasAssetDragPayload = (e: DragEvent) =>
    e.dataTransfer.types.includes('application/x-weft-asset-ids') ||
    e.dataTransfer.types.includes('application/x-weft-asset-id')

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
              label={t('nav.search')}
              active={location.pathname === '/search'}
              icon={<Search className="h-3.5 w-3.5" />}
              onClick={() => navigate('/search')}
            />
            <NavRow
              label={tm('music')}
              active={location.pathname.startsWith('/music')}
              icon={<Music className="h-3.5 w-3.5" />}
              onClick={() => navigate('/music')}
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
          <div className="space-y-0.5">
            {visibleFolders.map((folder) => (
              <NavRow
                key={folder.id}
                testId={`left-rail-folder-${folder.id}`}
                label={folder.name}
                count={folder.item_count}
                active={isLibrary && urlParams.folder === folder.id}
                dropActive={dropFolderId === folder.id}
                icon={<Folder className="h-3.5 w-3.5" />}
                onClick={() => navigate(buildLibraryUrl({ folder: folder.id }))}
                onContextMenu={(e) => onOpenContextMenu(e, folder)}
                onDragOver={(e) => {
                  if (daemonReadonly || !hasAssetDragPayload(e)) return
                  e.preventDefault()
                  e.dataTransfer.dropEffect = 'copy'
                  setDropFolderId(folder.id)
                }}
                onDragLeave={() => setDropFolderId((id) => (id === folder.id ? null : id))}
                onDrop={(e) => {
                  setDropFolderId(null)
                  onFolderDrop(e, folder.id, folder.name)
                }}
              />
            ))}
            {folders.length > COLLAPSE_LIMIT && (
              <button
                type="button"
                onClick={() => setShowAllFolders((v) => !v)}
                className="w-full px-2 py-1 text-left text-[11px] text-[var(--ink-3)] hover:text-[var(--ink)] cursor-pointer"
              >
                {showAllFolders
                  ? st('showFewerItems')
                  : st('showAllItems', { count: folders.length })}
              </button>
            )}
          </div>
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
                ['/prototypes', pt('nav.prototypes'), undefined, location.pathname.startsWith('/prototypes'), <Layers className="h-3.5 w-3.5" />],
                ['/playbook', pt('nav.playbook'), undefined, location.pathname.startsWith('/playbook'), <BookMarked className="h-3.5 w-3.5" />],
                ['/topics', t('nav.topics'), activeTopicsCount, location.pathname === '/topics', <LayoutGrid className="h-3.5 w-3.5" />],
                ['/monetize', t('nav.monetize'), monetizedCount, location.pathname === '/monetize', <PackBoxIcon size={14} />],
                ['/insights', t('nav.insights'), undefined, location.pathname === '/insights', <BarChart3 className="h-3.5 w-3.5" />],
                ['/ai', t('nav.aiMcp'), undefined, location.pathname === '/ai', <Cpu className="h-3.5 w-3.5" />],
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

      <div>
        <LeftRailSectionHeader
          label={t('nav.types')}
          open={openSections.types}
          onToggle={() => onToggleSection('types')}
        />
        {openSections.types && (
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
    </>
  )
}
