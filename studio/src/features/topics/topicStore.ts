import { create } from 'zustand'
import type { TopicDTO } from '../../api/endpoints/topics'

interface TopicSheets {
  /** The topic whose sheet is open; `new` for one that is being made. */
  editing: TopicDTO | 'new' | null
  /** The topic that is to be looked up on the web from time to time. */
  watching: TopicDTO | null
  /** The topic somebody wants to delete, before they were asked. */
  deleting: TopicDTO | null
}

/** The side bar and the page open the same sheets, and the page draws them. */
export const useTopicSheets = create<TopicSheets>(() => ({ editing: null, watching: null, deleting: null }))
