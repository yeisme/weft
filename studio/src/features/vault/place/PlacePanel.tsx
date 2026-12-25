import { useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { FolderInput, ListChecks, Upload } from 'lucide-react'
import { getPlaceSummary, placeQueryKeys, type PlaceParams } from '../../../api/endpoints/folders'
import { listCollections, resolveAssetMediaUrl } from '../../../api/endpoints/vault'
import { IMPORT_HERE } from '../../../app/PlaceTitle'
import { UNSORTED } from '../../../app/rail/RailThumbs'
import type { LibraryUrlParams } from '../../../app/router'
import { FolderGlyph, LibraryIcon, SmartFolderGlyph, TrayIcon } from '../../../components/icons/places'
import { Skeleton } from '../../../components/ui/Skeleton'
import { localizeSmartFolderName, useI18n } from '../../../i18n'
import { stamp } from '../../../i18n/ago'
import { queryKeys } from '../../../state/queryClient'
import { useUIStore } from '../../../state/ui'
import { fileSize } from '../FileCard'
import { useFolderActions } from '../folders/useFolderActions'
import { getDirectSubfolders, getFolderAncestors } from '../folderTree'
import { OPEN_INBOX_TRIAGE_EVENT } from '../TriageCardDeck'
import { ColorDots } from './ColorDots'
import { Facts } from './Facts'
import './place.css'

const KINDS: Record<string, [string, string]> = {
  image: ['图片', 'Images'], video: ['视频', 'Video'], audio: ['音频', 'Audio'], document: ['文档', 'Documents'], interactive: ['交互', 'Interactive'],
}

interface PlacePanelProps {
  url: LibraryUrlParams
  onFilter: (field: 'tag' | 'color' | 'type', value: string) => void
}

/** What lies in the place on screen when nothing in it is picked: like "Get Info" in the Finder, for the library, a folder or a search. */
export function PlacePanel({ url, onFilter }: PlacePanelProps) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const readOnly = useUIStore((s) => s.daemonReadonly)
  const actions = useFolderActions()
  const { data } = useQuery({ queryKey: queryKeys.vaultCollectionsAll, queryFn: ({ signal }) => listCollections(undefined, signal), staleTime: 20_000 })
  const all = data?.items ?? []
  const here = url.folder ? all.find((c) => c.id === url.folder) : url.q ? all.find((c) => c.kind === 'smart' && c.query_expr === url.q) : undefined
  const folder = here && here.kind !== 'smart' ? here : undefined
  const params: PlaceParams = { q: [url.view === 'unsorted' && UNSORTED, url.q].filter(Boolean).join(' ') || undefined, collection_id: url.folder, deep: Boolean(url.folder) || undefined }
  const query = useQuery({ queryKey: placeQueryKeys.one(params), queryFn: ({ signal }) => getPlaceSummary(params, signal), staleTime: 10_000, placeholderData: keepPreviousData, retry: false })
  const sum = query.data
  const [lost, setLost] = useState<readonly string[]>([])

  if (query.isLoading) {
    return <div className="weft-panel" aria-busy="true" data-testid="place-panel"><Skeleton shape="block" w="100%" h={168} radius={12} /><div className="mt-4"><Skeleton shape="line" lines={4} /></div></div>
  }

  const pictures = (sum?.preview_asset_ids ?? []).filter((id) => !lost.includes(id)).slice(0, 3)
  const inside = folder ? getDirectSubfolders(all, folder.id).length : 0
  const way = folder ? getFolderAncestors(all, folder.id).slice(0, -1) : []
  const name = here ? (here.kind === 'smart' ? localizeSmartFolderName(here, t) : here.name) : url.view === 'unsorted' ? (zh ? '未整理' : 'Unsorted') : url.q ? (zh ? '搜索结果' : 'Search') : t('nav.all')
  const glyph = folder ? <FolderGlyph size={20} color={folder.color} /> : here ? <SmartFolderGlyph size={20} color={here.color} /> : url.view === 'unsorted' ? <TrayIcon size={20} /> : <LibraryIcon size={20} />
  const most = Math.max(1, ...(sum?.kinds ?? []).map((kind) => kind.count))

  return (
    <div className="weft-panel" data-testid="place-panel">
      {pictures.length > 0 && <div className="weft-cover" data-count={pictures.length} aria-hidden="true">{pictures.map((id, i) => <img key={id} src={resolveAssetMediaUrl(id, i === 0 ? 'preview1024' : 'thumb256')} alt="" draggable={false} onError={() => setLost((was) => [...was, id])} />)}</div>}
      <header className="flex items-start gap-2 text-[var(--ink-2)]">
        <span className="mt-px flex-none">{glyph}</span>
        <div className="min-w-0">
          <h2 className="weft-panel-name">{name}</h2>
          {way.length > 0 && <p className="weft-panel-sub truncate">{way.map((c) => c.name).join(' / ')}</p>}
          {sum && <p className="weft-panel-sub" data-testid="place-numbers">{[
            zh ? `${sum.total.toLocaleString()} 个素材` : `${sum.total.toLocaleString()} item${sum.total === 1 ? '' : 's'}`,
            inside > 0 && (zh ? `${inside} 个子文件夹` : `${inside} folder${inside === 1 ? '' : 's'}`),
            sum.size_bytes > 0 && fileSize(sum.size_bytes),
          ].filter(Boolean).join(' · ')}</p>}
        </div>
      </header>

      {url.view === 'unsorted' && !readOnly && Boolean(sum?.total) && (
        <button type="button" className="weft-panel-go" data-testid="start-triage" onClick={() => window.dispatchEvent(new CustomEvent(OPEN_INBOX_TRIAGE_EVENT))}><ListChecks size={16} />{zh ? '一张张整理' : 'Sort them one by one'}</button>
      )}

      {query.isError && !sum && (
        <p role="status" className="mt-4 text-[var(--ink-2)]">{zh ? '没能读出这里的内容。' : 'Could not read this place.'} <button type="button" className="cursor-pointer text-[var(--signal)] underline underline-offset-2" onClick={() => void query.refetch()}>{t('common.refresh')}</button></p>
      )}

      {sum && (sum.total > 0 || folder) && (
        <div className="weft-panel-card mt-4">
          {folder && (!readOnly || folder.note) && (
            <section>
              <h3>{zh ? '说明' : 'Note'}</h3>
              <textarea key={folder.id + (folder.note ?? '')} className="weft-panel-note" defaultValue={folder.note ?? ''} readOnly={readOnly} rows={folder.note ? Math.min(6, Math.ceil(folder.note.length / 18) + folder.note.split('\n').length - 1) : 1}
                placeholder={zh ? '这个文件夹放什么' : 'What belongs in this folder'} aria-label={zh ? '文件夹说明' : 'Folder note'}
                onBlur={(e) => { const note = e.target.value.trim(); if (note !== (folder.note ?? '')) void actions.describe(folder, note) }} />
            </section>
          )}
          {sum.kinds.length > 0 && (
            <section>
              <h3>{zh ? '内容' : 'Contents'}</h3>
              <div className="weft-kinds">
                {sum.kinds.map((kind) => (
                  <button key={kind.value} type="button" data-testid={`place-kind-${kind.value}`} onClick={() => onFilter('type', kind.value)}>
                    <span>{KINDS[kind.value]?.[zh ? 0 : 1] ?? kind.value}</span><b>{kind.count.toLocaleString()}</b><small>{fileSize(kind.size_bytes)}</small>
                    <i style={{ width: `calc((100% - 12px) * ${kind.count / most})` }} />
                  </button>
                ))}
              </div>
            </section>
          )}
          {sum.colors.length > 0 && <section><h3>{zh ? '颜色' : 'Colours'}</h3><ColorDots colors={sum.colors} onFind={(hex) => onFilter('color', hex)} /></section>}
          {sum.tags.length > 0 && (
            <section>
              <h3>{zh ? '标签' : 'Tags'}{sum.untagged > 0 && <span>{zh ? `${sum.untagged} 个没有标签` : `${sum.untagged} untagged`}</span>}</h3>
              <div className="weft-panel-chips">
                {sum.tags.slice(0, 10).map((tag) => {
                  const label = tag.value.replace(/^tag:/, '')
                  return <span key={tag.value} className="weft-tagchip"><button type="button" title={label} onClick={() => onFilter('tag', label)}><span>{label}</span><small className="text-[12px] text-[var(--ink-3)] tabular-nums">{tag.count}</small></button></span>
                })}
              </div>
            </section>
          )}
        </div>
      )}

      {sum && <Facts rows={[
        [zh ? '最早收入' : 'First added', stamp(sum.oldest_at)],
        [zh ? '最近收入' : 'Last added', stamp(sum.newest_at)],
        [zh ? '最近改动' : 'Last changed', stamp(sum.changed_at)],
        [zh ? '建立时间' : 'Made', stamp(folder?.created_at)],
        [zh ? '来自网站' : 'From sites', sum.sites.slice(0, 3).map((site) => site.value).join(zh ? '、' : ', ')],
        [zh ? '主要格式' : 'Formats', sum.formats.slice(0, 4).map((format) => format.value.toUpperCase()).join(' · ')],
      ]} />}

      {!readOnly && url.view !== 'unsorted' && !url.q && (
        <div className="mt-4 flex gap-2">
          <button type="button" className="weft-panel-go" onClick={() => window.dispatchEvent(new CustomEvent(IMPORT_HERE))}><Upload size={15} />{zh ? '导入文件' : 'Import files'}</button>
          <button type="button" className="weft-panel-go" onClick={() => window.dispatchEvent(new CustomEvent(IMPORT_HERE, { detail: 'move' }))}><FolderInput size={15} />{zh ? '从别处迁入' : 'Move in'}</button>
        </div>
      )}
    </div>
  )
}
