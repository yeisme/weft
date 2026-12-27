import { useMemo, type RefObject } from 'react'
import { useQuery } from '@tanstack/react-query'
import { listCollections } from '../../../api/endpoints/vault'
import type { AssetDTO, CollectionDTO } from '../../../api/types.gen'
import { FolderGlyph } from '../../../components/icons/places'
import { Picker, type PickOption } from '../../../components/ui/Picker'
import { useI18n } from '../../../i18n'
import { queryKeys } from '../../../state/queryClient'
import { buildFolderPathOptions } from '../folderTree'
import { useFolderTree } from './folderStore'
import { useFolderActions } from './useFolderActions'

/** The folders of the library, the same list everywhere. */
export function useFolders() {
  const query = useQuery({
    queryKey: queryKeys.vaultCollections('folder'),
    queryFn: ({ signal }) => listCollections({ kind: 'folder' }, signal),
    staleTime: 30_000,
    retry: false,
  })
  return { folders: query.data?.items ?? NONE, isError: query.isError, isPending: query.isPending, refetch: query.refetch }
}
const NONE: CollectionDTO[] = []

/** How many of these lie in each folder. */
export function heldBy(assets: readonly AssetDTO[]): Map<string, number> {
  const held = new Map<string, number>()
  for (const asset of assets) for (const id of asset.collection_ids ?? []) held.set(id, (held.get(id) ?? 0) + 1)
  return held
}

interface FolderPickerProps {
  open: boolean
  assets: readonly AssetDTO[]
  anchorRef: RefObject<HTMLElement | null>
  onClose: () => void
  align?: 'start' | 'end'
  side?: 'bottom' | 'top'
  testId?: string
}

/** The folders to choose from, with a tick where these lie already, and the words around the list. */
export function useFolderOptions(on: boolean, assets: readonly AssetDTO[]) {
  const zh = useI18n().locale === 'zh-CN'
  const { folders } = useFolders()
  const recent = useFolderTree((s) => s.recent)
  const byId = useMemo(() => new Map(folders.map((f) => [f.id, f])), [folders])
  const options = useMemo(() => {
    if (!on) return []
    const held = heldBy(assets)
    const rows = buildFolderPathOptions(folders).map(({ value, pathLabel, depth }): PickOption => {
      const n = held.get(value) ?? 0
      const folder = byId.get(value)
      return {
        id: value, label: folder?.name ?? pathLabel, path: pathLabel, depth, group: zh ? '全部文件夹' : 'All folders',
        icon: <FolderGlyph size={16} color={folder?.color} />, has: !n ? undefined : n === assets.length ? 'all' : 'some',
      }
    })
    const lately = recent.flatMap((id) => rows.filter((row) => row.id === id && row.has !== 'all'))
    // A short list is seen at one glance and needs no shortcut into itself.
    return rows.length > 8 && lately.length ? [...lately.map((row) => ({ ...row, depth: 0, group: zh ? '最近用过' : 'Recent' })), ...rows] : rows.map((row) => ({ ...row, group: undefined }))
  }, [assets, byId, folders, on, recent, zh])
  return {
    options, byId, label: zh ? '放进文件夹' : 'Put in a folder', placeholder: zh ? '找文件夹，或输入新名字' : 'Find a folder, or type a new name',
    empty: zh ? '还没有文件夹，输入名字新建一个' : 'No folders yet. Type a name to make one.',
  }
}

/** Files what is picked by typing two letters and Return. A tick says where it lies already, and one more press takes it out there. */
export function FolderPicker({ open, assets, anchorRef, onClose, align, side, testId = 'folder-picker' }: FolderPickerProps) {
  const { options, byId, label, placeholder, empty } = useFolderOptions(open, assets)
  const actions = useFolderActions()
  const ids = assets.map((a) => a.id)
  return (
    <Picker open={open} anchorRef={anchorRef} onClose={onClose} name="folders" label={label} testId={testId} align={align} side={side} placeholder={placeholder} empty={empty} options={options}
      onPick={(option) => {
        const folder = byId.get(option.id)
        if (folder) void (option.has === 'all' ? actions.takeOut(ids, folder) : actions.file(ids, folder))
      }}
      onCreate={(name) => void actions.create(name).then((made) => made && actions.file(ids, made))} />
  )
}
