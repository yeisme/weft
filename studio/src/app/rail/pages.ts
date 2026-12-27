import type { ComponentType } from 'react'
import {
  DeliverIcon, DocsIcon, InsightsIcon, LibraryIcon, MusicIcon, PlaybookIcon, PrototypesIcon, TasksIcon, TopicsIcon, type PlaceIconProps,
} from '../../components/icons/places'
import { SettingsIcon } from '../../components/icons/settings'

export interface RailPage {
  path: string
  zh: string
  en: string
  /** The name in full, where there is room for it. */
  full: { zh: string; en: string }
  Icon: ComponentType<PlaceIconProps>
  /** Other addresses that belong to it. */
  also?: readonly string[]
}

/** The pages people go to every day. They stay in sight; the rest is one press further away. */
export const MAIN_PAGES: readonly RailPage[] = [
  { path: '/library', zh: '素材库', en: 'Library', full: { zh: '素材库', en: 'Library' }, Icon: LibraryIcon, also: ['/', '/tags', '/trash', '/search'] },
  { path: '/build', zh: '落地', en: 'Build', full: { zh: '落地实现', en: 'Build' }, Icon: DocsIcon },
  { path: '/tasks', zh: '任务', en: 'Tasks', full: { zh: '任务中心', en: 'Tasks' }, Icon: TasksIcon },
  { path: '/topics', zh: '话题', en: 'Topics', full: { zh: '话题与模块', en: 'Topics & modules' }, Icon: TopicsIcon },
  { path: '/playbook', zh: '沉淀库', en: 'Playbook', full: { zh: '沉淀库', en: 'Playbook' }, Icon: PlaybookIcon },
]

export const MORE_PAGES: readonly RailPage[] = [
  { path: '/prototypes', zh: '原型', en: 'Proto', full: { zh: '原型工坊', en: 'Prototypes' }, Icon: PrototypesIcon },
  { path: '/share', zh: '交付', en: 'Deliver', full: { zh: '作品交付', en: 'Deliver & packs' }, Icon: DeliverIcon, also: ['/monetize'] },
  { path: '/music', zh: '音乐', en: 'Music', full: { zh: '音乐', en: 'Music' }, Icon: MusicIcon },
  { path: '/insights', zh: '洞察', en: 'Insights', full: { zh: '创作洞察', en: 'Insights' }, Icon: InsightsIcon },
  { path: '/settings', zh: '设置', en: 'Settings', full: { zh: '设置', en: 'Settings' }, Icon: SettingsIcon },
]

export const isPage = (page: RailPage, pathname: string) =>
  pathname === page.path || pathname.startsWith(`${page.path}/`) || Boolean(page.also?.includes(pathname))
