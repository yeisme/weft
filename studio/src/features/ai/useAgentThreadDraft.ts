import { createContext, useContext, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type SetStateAction } from 'react'
import { useUIStore } from '../../state/ui'
import type { AttachedEntity } from './agentEntities'
import type { AgentOutputFormat } from './OutputFormatChips'
import type { PastedLink, PastedText } from './layer/pasted'

interface Draft {
  dismissedAssetId?: string | null
  reply: string
  entities: AttachedEntity[]
  selectedSkillSlug: string | null
  outputFormat: AgentOutputFormat | null
  links: PastedLink[]
  texts: PastedText[]
  mode: 'chat' | 'research'
  /** Only talk about the links; do not go and read them. `null` follows the setting. */
  keepLinks: boolean | null
}

type Drafts = Map<string | null, Draft>

const KEPT = 'weft-agent-drafts'
const MAX_DRAFTS = 32
const empty: Draft = { reply: '', entities: [], selectedSkillSlug: null, outputFormat: null, links: [], texts: [], mode: 'chat', keepLinks: null }
const holds = (d: Draft) => Boolean(d.dismissedAssetId || d.reply || d.entities.length || d.selectedSkillSlug || d.outputFormat || d.links.length || d.texts.length || d.mode !== 'chat')

function keptDrafts(): Drafts {
  try {
    const raw = JSON.parse(localStorage.getItem(KEPT) ?? '[]') as [string | null, Partial<Draft>][]
    return new Map(raw.map(([id, draft]) => [id, { ...empty, ...draft }]))
  } catch {
    return new Map()
  }
}

// The ref closes the gap between two input events before React commits sending.
export function useAgentDraftState() {
  const [drafts, setDrafts] = useState<Drafts>(keptDrafts)
  // Half a thought survives a reload. Written a moment later, so typing never waits for the disk.
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        if (drafts.size === 0) localStorage.removeItem(KEPT)
        else localStorage.setItem(KEPT, JSON.stringify([...drafts]))
      } catch { /* a full or closed storage only costs the draft */ }
    }, 300)
    return () => clearTimeout(timer)
  }, [drafts])
  const [sending, setSending] = useState(false)
  const pending = useRef<{ navigated: boolean; unsubscribe: () => void } | null>(null)
  useLayoutEffect(() => () => {
    if (pending.current) {
      pending.current.navigated = true
      pending.current.unsubscribe()
    }
  }, [])
  const beginSend = useCallback(() => {
    if (pending.current) return false
    // Track even batched null -> session -> null changes while both composers are hidden.
    const unsubscribe = useUIStore.subscribe((next, prev) => {
      if (pending.current && next.activeSessionId !== prev.activeSessionId) pending.current.navigated = true
    })
    pending.current = { navigated: false, unsubscribe }
    setSending(true)
    return true
  }, [])
  const endSend = useCallback(() => {
    pending.current?.unsubscribe()
    pending.current = null
    setSending(false)
  }, [])
  const markNavigated = useCallback(() => {
    if (pending.current) pending.current.navigated = true
  }, [])
  const canActivate = useCallback(() => !pending.current?.navigated, [])
  return { drafts, setDrafts, sending, beginSend, endSend, markNavigated, canActivate }
}

export const AgentDraftContext = createContext<ReturnType<typeof useAgentDraftState> | null>(null)

export function useAgentThreadDraft(activeSessionId: string | null) {
  const standalone = useAgentDraftState()
  const { drafts, setDrafts, sending, beginSend, endSend, markNavigated, canActivate } = useContext(AgentDraftContext) ?? standalone
  useLayoutEffect(() => {
    if (activeSessionId !== null) markNavigated()
  }, [activeSessionId, markNavigated])
  const draft = drafts.get(activeSessionId) ?? empty

  const setters = useMemo(() => {
    function setter<K extends keyof Draft>(field: K) {
      return (action: SetStateAction<Draft[K]>) => {
        setDrafts((previous) => {
          const current = previous.get(activeSessionId) ?? empty
          const value = typeof action === 'function' ? action(current[field]) : action
          if (Object.is(value, current[field])) return previous
          const updated = { ...current, [field]: value }
          const next = new Map(previous)
          next.delete(activeSessionId)
          if (holds(updated)) {
            next.set(activeSessionId, updated)
            const oldest = next.keys().next()
            if (next.size > MAX_DRAFTS && !oldest.done) next.delete(oldest.value)
          }
          return next
        })
      }
    }
    return {
      setDismissedAssetId: setter('dismissedAssetId'),
      setReply: setter('reply'),
      setEntities: setter('entities'),
      setSelectedSkillSlug: setter('selectedSkillSlug'),
      setOutputFormat: setter('outputFormat'),
      setLinks: setter('links'),
      setTexts: setter('texts'),
      setMode: setter('mode'),
      setKeepLinks: setter('keepLinks'),
    }
  }, [activeSessionId, setDrafts])

  // Only explicit session creation promotes the unsaved draft. Navigation never does.
  const onSessionCreated = useCallback((sid: string) => {
    if (activeSessionId !== null || !canActivate()) return false
    setDrafts((previous) => {
      const current = previous.get(null)
      if (!current || previous.has(sid)) return previous
      const next = new Map(previous)
      next.delete(null)
      next.set(sid, current)
      return next
    })
    return true
  }, [activeSessionId, canActivate, setDrafts])

  // A send captures one immutable snapshot. Keep the entire draft if any field changed.
  const acknowledgeSend = useCallback((sid: string) => {
    setDrafts((previous) => {
      const key = activeSessionId ?? sid
      if (previous.get(key) !== draft) return previous
      const next = new Map(previous)
      next.delete(key)
      return next
    })
  }, [activeSessionId, draft, setDrafts])

  const clear = useCallback(() => {
    setDrafts((previous) => {
      if (!previous.has(activeSessionId)) return previous
      const next = new Map(previous)
      next.delete(activeSessionId)
      return next
    })
  }, [activeSessionId, setDrafts])

  return { ...draft, ...setters, clear, sending, beginSend, endSend, onSessionCreated, acknowledgeSend }
}
