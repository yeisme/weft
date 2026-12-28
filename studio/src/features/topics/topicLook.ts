import { useCallback, useState } from 'react'
import type { CoverShape } from './TopicCover'

export interface TopicLook {
  view: 'wall' | 'stages'
  columns: '2' | '3' | '4'
  shape: CoverShape
}

const KEY = 'weft-topics-look:v1'
const USUAL: TopicLook = { view: 'wall', columns: '3', shape: 'auto' }

function load(): TopicLook {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<TopicLook>
    return {
      view: saved.view === 'stages' ? 'stages' : 'wall',
      columns: saved.columns === '2' || saved.columns === '4' ? saved.columns : '3',
      shape: saved.shape === 'square' || saved.shape === 'wide' ? saved.shape : 'auto',
    }
  } catch {
    return USUAL
  }
}

/** How somebody likes to see their topics. It is still so the next time. */
export function useTopicLook() {
  const [look, setLook] = useState(load)
  const change = useCallback((patch: Partial<TopicLook>) => setLook((was) => {
    const next = { ...was, ...patch }
    try { localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* works without */ }
    return next
  }), [])
  return { look, change }
}
