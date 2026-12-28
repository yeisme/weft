import type { ComponentType } from 'react'
import {
  DeliverIcon, DocsIcon, InsightsIcon, LibraryIcon, MusicIcon, PlaybookIcon, PrototypesIcon, TasksIcon, TopicsIcon, type PlaceIconProps,
} from '../../components/icons/places'
import { SettingsIcon } from '../../components/icons/settings'

export interface RailPage {
  path: string
  zh: string
  en: string
  Icon: ComponentType<PlaceIconProps>
  /** What one finds there, in one sentence. */
  about: { zh: string; en: string }
  /** Other addresses that belong to it. */
  also?: readonly string[]
}

/** The pages people go to every day. They stay in sight; the rest is one press further away. */
export const MAIN_PAGES: readonly RailPage[] = [
  { path: '/library', zh: '素材库', en: 'Library', Icon: LibraryIcon, about: { zh: '收进来的一切：图片、视频、网页、笔记。', en: 'Everything you have taken in: pictures, films, web pages, notes.' }, also: ['/', '/tags', '/trash', '/search'] },
  { path: '/build', zh: '落地', en: 'Build', Icon: DocsIcon, about: { zh: '把素材写成文档。', en: 'Where assets become documents.' } },
  { path: '/tasks', zh: '任务', en: 'Tasks', Icon: TasksIcon, about: { zh: '要做的事，按天、按状态看，或者摆在画布上。', en: 'What is to be done: by day, by state or on a canvas.' } },
  { path: '/topics', zh: '话题', en: 'Topics', Icon: TopicsIcon, about: { zh: '围绕一件事的素材、任务和调研。', en: 'The assets, tasks and research about one thing.' } },
  { path: '/playbook', zh: '沉淀库', en: 'Playbook', Icon: PlaybookIcon, about: { zh: '决定过的事和好用的做法，下次直接用。', en: 'What was decided and what worked, ready for next time.' } },
]

export const MORE_PAGES: readonly RailPage[] = [
  { path: '/prototypes', zh: '原型', en: 'Prototypes', Icon: PrototypesIcon, about: { zh: '能点的界面稿。', en: 'Screens one can click through.' } },
  { path: '/share', zh: '交付', en: 'Deliver', Icon: DeliverIcon, about: { zh: '把做好的东西打包、导出、发出去。', en: 'Packs, exports and pages to hand over.' } },
  { path: '/music', zh: '音乐', en: 'Music', Icon: MusicIcon, about: { zh: '素材库里的声音，按专辑和歌单听。', en: 'The sounds of the library, by album and playlist.' } },
  { path: '/insights', zh: '洞察', en: 'Insights', Icon: InsightsIcon, about: { zh: '这段时间收了什么，做成了什么。', en: 'What came in lately, and what became of it.' } },
  { path: '/settings', zh: '设置', en: 'Settings', Icon: SettingsIcon, about: { zh: '外观、Agent、连接、账号与设备。', en: 'Appearance, Agents, connections, account and devices.' } },
]

export const isPage = (page: RailPage, pathname: string) =>
  pathname === page.path || pathname.startsWith(`${page.path}/`) || Boolean(page.also?.includes(pathname))
