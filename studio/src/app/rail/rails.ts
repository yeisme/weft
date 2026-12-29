import type { ComponentType } from 'react'
import { DeliveryRail } from './DeliveryRail'
import { DocsRail } from './DocsRail'
import { InsightsRail } from './InsightsRail'
import { LibraryRail } from './LibraryRail'
import { MusicRail } from './MusicRail'
import { PlaybookRail } from './PlaybookRail'
import { PrototypesRail } from './PrototypesRail'
import { SettingsRail } from './SettingsRail'
import { TasksRail } from './TasksRail'
import { TopicsRail } from './TopicsRail'

interface Rail {
  zh: string
  en: string
  Content: ComponentType
}

const LIBRARY: Rail = { zh: '素材库', en: 'Library', Content: LibraryRail }

/** What the side bar shows on a page: what is inside that page. Pages with nothing of their own show the library. */
const RAILS: Record<string, Rail> = {
  '/build': { zh: '文档', en: 'Documents', Content: DocsRail },
  '/tasks': { zh: '任务', en: 'Tasks', Content: TasksRail },
  '/topics': { zh: '话题', en: 'Topics', Content: TopicsRail },
  '/playbook': { zh: '沉淀库', en: 'Playbook', Content: PlaybookRail },
  '/prototypes': { zh: '原型', en: 'Prototypes', Content: PrototypesRail },
  '/music': { zh: '音乐', en: 'Music', Content: MusicRail },
  '/share': { zh: '交付', en: 'Deliver', Content: DeliveryRail },
  '/insights': { zh: '洞察', en: 'Insights', Content: InsightsRail },
  '/settings': { zh: '设置', en: 'Settings', Content: SettingsRail },
}

/** By the first part of the address: what lies below a page belongs to it. */
export const railOf = (pathname: string): Rail => RAILS[`/${pathname.split('/')[1]}`] ?? LIBRARY
