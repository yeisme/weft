import { useQuery } from '@tanstack/react-query'
import { ArrowUpRight, Ellipsis, X } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import type { TagWithPreviewDTO } from '../../api/endpoints/tags'
import { getTagEntities, tasksQueryKeys } from '../../api/endpoints/tasks'
import { listAssets } from '../../api/endpoints/vault'
import type { AssetDTO, TagGroupDTO } from '../../api/types.gen'
import { TasksIcon, TopicsIcon } from '../../components/icons/places'
import { Skeleton } from '../../components/ui/Skeleton'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { taskStatusLabelKey } from '../tasks/taskHelpers'
import { pictureUrl } from '../vault/media/mediaKind'
import { Facts } from '../vault/place/Facts'
import '../vault/place/place.css'
import { TagSign } from './TagFace'

export interface TagPanelProps {
  tag: TagWithPreviewDTO
  group?: TagGroupDTO
  onFind: () => void
  onAsset: (asset: AssetDTO) => void
  onMenu: (at: { x: number; y: number }) => void
  onClose: () => void
}

const SHOWN = 12

/** What carries a tag: its assets first, then the tasks and topics that have it too. */
export function TagPanel({ tag, group, onFind, onAsset, onMenu, onClose }: TagPanelProps) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const navigate = useNavigate()
  const params = { q: `tag:${tag.key}`, limit: 24 }
  const listed = useQuery({ queryKey: queryKeys.vaultAssets(params), queryFn: ({ signal }) => listAssets(params, signal), retry: false })
  const others = useQuery({ queryKey: tasksQueryKeys.tagEntities(tag.key), queryFn: ({ signal }) => getTagEntities(tag.key, signal), retry: false })
  const assets = listed.data?.items.length ? listed.data.items : (others.data?.assets ?? [])
  const tasks = others.data?.tasks ?? []
  const topics = others.data?.topics ?? []
  const modules = others.data?.modules ?? []

  return (
    <aside className="weft-panel" data-testid="tag-preview-drawer" aria-label={zh ? `标签「${tag.key}」` : `Tag “${tag.key}”`}
      onKeyDown={(e) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); onClose() } }}>
      <header className="flex items-start gap-1">
        <h2 className="weft-panel-name min-w-0 flex-1 pt-1"><TagSign color={tag.color} />{tag.key}</h2>
        <button type="button" className="weft-icon-btn" data-testid="tag-drawer-more" aria-haspopup="menu" aria-label={`${zh ? '更多' : 'More'} · ${tag.key}`}
          onClick={(e) => { const box = e.currentTarget.getBoundingClientRect(); onMenu({ x: box.right - 208, y: box.bottom + 5 }) }}><Ellipsis size={17} /></button>
        <button type="button" className="weft-icon-btn -mr-2" data-testid="tag-drawer-close" aria-label={zh ? '关上' : 'Close'} onClick={onClose}><X size={16} /></button>
      </header>
      <Facts className="weft-facts-tight" rows={[
        [zh ? '素材' : 'Assets', tag.count.toLocaleString()],
        [zh ? '分组' : 'Group', group && <span className="inline-flex items-center gap-1.5"><i className="weft-dot" style={{ background: group.color }} />{group.name}</span>],
      ]} />
      <button type="button" className="weft-panel-go mb-4 w-full" data-testid="tag-drawer-open-library" onClick={onFind}>{zh ? '在素材库里看' : 'Show in the library'}<ArrowUpRight size={14} strokeWidth={1.9} /></button>

      {listed.isPending && !assets.length ? (
        <div data-testid="tag-drawer-loading" role="status" aria-label={t('common.loading')} className="weft-similar">{[0, 1, 2].map((i) => <Skeleton key={i} shape="block" h={84} radius={6} />)}</div>
      ) : listed.isError && !assets.length ? (
        <p className="weft-panel-none" data-testid="tag-drawer-assets-error" role="status">{zh ? '没能读出它的素材。' : 'Could not read its assets.'} <button type="button" data-testid="tag-drawer-assets-retry" onClick={() => void listed.refetch()}>{zh ? '再试一次' : 'Try again'}</button></p>
      ) : assets.length > 0 && (
        <div className="weft-similar" data-testid="tag-drawer-assets">
          {assets.slice(0, SHOWN).map((asset) => {
            const picture = pictureUrl(asset)
            const name = asset.title || asset.id
            return (
              <button key={asset.id} type="button" title={name} aria-label={name} data-testid={`tag-drawer-asset-${asset.id}`} onClick={() => onAsset(asset)}>
                {picture ? <><img src={picture} alt="" loading="lazy" /><span className="truncate">{name}</span></> : <i>{name}</i>}
              </button>
            )
          })}
        </div>
      )}

      {tasks.length + topics.length + modules.length > 0 && (
        <div className="weft-panel-parts mt-4">
          {tasks.length > 0 && (
            <section>
              <h3>{t('tags.tabTasks')}</h3>
              <div className="weft-panel-rows">
                {tasks.map((task) => <button key={task.id} type="button" className="weft-menu-row" data-testid={`tag-drawer-task-${task.id}`} onClick={() => navigate(`/tasks?task=${encodeURIComponent(task.id)}`)}><TasksIcon size={16} /><span className="min-w-0 flex-1 truncate">{task.title}</span><small>{t(taskStatusLabelKey(task.status))}</small></button>)}
              </div>
            </section>
          )}
          {topics.length + modules.length > 0 && (
            <section>
              <h3>{t('tags.drawerTopicsHeading')}</h3>
              <div className="weft-panel-rows">
                {topics.map((topic) => <button key={topic.id} type="button" className="weft-menu-row" data-testid={`tag-drawer-topic-${topic.id}`} onClick={() => navigate(`/topics?topic=${encodeURIComponent(topic.id)}`)}><TopicsIcon size={16} /><span className="min-w-0 flex-1 truncate">{topic.name}</span></button>)}
                {modules.map((module) => <button key={module.id} type="button" className="weft-menu-row" data-testid={`tag-drawer-module-${module.id}`} onClick={() => navigate(`/topics?module=${encodeURIComponent(module.id)}`)}><TopicsIcon size={16} /><span className="min-w-0 flex-1 truncate">{module.name}</span><small>{zh ? '目录' : 'Section'}</small></button>)}
              </div>
            </section>
          )}
        </div>
      )}
    </aside>
  )
}
