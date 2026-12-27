import type { ReactNode } from 'react'
import type { SearchEntityKind, SearchScope } from '../../api/endpoints/search'
import { DocsIcon, LibraryIcon, PrototypesIcon, RecentIcon, TagsIcon, TasksIcon, TopicsIcon } from '../../components/icons/places'

/** What can be found, in the order in which it is shown. */
export const SEARCH_KINDS: readonly { kind: SearchEntityKind; scope: Exclude<SearchScope, 'all'>; zh: string; en: string; icon: ReactNode }[] = [
  { kind: 'asset', scope: 'assets', zh: '素材', en: 'Assets', icon: <LibraryIcon /> },
  { kind: 'task', scope: 'tasks', zh: '任务', en: 'Tasks', icon: <TasksIcon /> },
  { kind: 'topic', scope: 'topics', zh: '话题', en: 'Topics', icon: <TopicsIcon /> },
  { kind: 'project', scope: 'projects', zh: '文档', en: 'Documents', icon: <DocsIcon /> },
  { kind: 'prototype', scope: 'prototypes', zh: '原型', en: 'Prototypes', icon: <PrototypesIcon /> },
  { kind: 'digest', scope: 'digests', zh: '调研简报', en: 'Digests', icon: <RecentIcon /> },
  { kind: 'tag', scope: 'tags', zh: '标签', en: 'Tags', icon: <TagsIcon /> },
]
export const searchKind = (kind: SearchEntityKind) => SEARCH_KINDS.find((item) => item.kind === kind) ?? SEARCH_KINDS[0]
