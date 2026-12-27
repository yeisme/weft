import type { ComponentType } from 'react'
import { LibraryRail } from './LibraryRail'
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
  '/tasks': { zh: '任务', en: 'Tasks', Content: TasksRail },
  '/topics': { zh: '话题', en: 'Topics', Content: TopicsRail },
  '/settings': { zh: '设置', en: 'Settings', Content: SettingsRail },
}

/** By the first part of the address: what lies below a page belongs to it. */
export const railOf = (pathname: string): Rail => RAILS[`/${pathname.split('/')[1]}`] ?? LIBRARY
