import { useContext, useState } from 'react'
import { UNSAFE_LocationContext } from 'react-router-dom'
import { useAudioPlayerStore } from '../../state/audioPlayerStore'
import { useUIStore } from '../../state/ui'
import type { AttachedEntity } from './agentEntities'

export function useFloatingDraft(streamRunning: boolean) {
  const floatingComposerOpen = useUIStore((s) => s.floatingComposerOpen)
  const setFloatingComposerOpen = useUIStore((s) => s.setFloatingComposerOpen)
  const selectedAssetId = useUIStore((s) => s.selectedAssetId)
  const agentFocusNonce = useUIStore((s) => s.agentFocusNonce)
  const agentContextPrompt = useUIStore((s) => s.agentContextPrompt)
  const setAgentContextPrompt = useUIStore((s) => s.setAgentContextPrompt)
  const agentStreaming = useUIStore((s) => s.agentStreaming)

  const routerCtx = useContext(UNSAFE_LocationContext)
  const pathname =
    routerCtx?.location?.pathname ??
    (typeof window !== 'undefined' ? window.location.pathname : '/library')

  const currentTrack = useAudioPlayerStore((s) =>
    s.currentIndex >= 0 && s.currentIndex < s.queue.length ? s.queue[s.currentIndex] : null,
  )

  const [draft, setDraft] = useState<{ nonce: number; value: string }>({ nonce: 0, value: '' })
  const [focused, setFocused] = useState(false)
  const [mentionOpen, setMentionOpen] = useState(false)
  const [selectedSkillSlug, setSelectedSkillSlug] = useState<string | null>(null)
  const [entities, setEntities] = useState<AttachedEntity[]>([])
  const [dismissedScopeKey, setDismissedScopeKey] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const buildMatch = /^\/build\/([^/]+)/.exec(pathname)
  const routeProjectId = buildMatch ? decodeURIComponent(buildMatch[1]) : null
  const activePrototypeContext = useUIStore((s) => s.activePrototypeContext)
  const activeCanvasBoardId = useUIStore((s) => s.activeCanvasBoardId)
  const contextScopeKey = `${selectedAssetId ?? ''}|${routeProjectId ?? ''}|${activePrototypeContext?.prototypeId ?? ''}:${activePrototypeContext?.screenId ?? ''}|${activeCanvasBoardId ?? ''}|${currentTrack?.asset_id ?? ''}|${agentFocusNonce}`
  const contextDismissed = dismissedScopeKey === contextScopeKey

  const input =
    draft.nonce === agentFocusNonce ? draft.value : (agentContextPrompt ?? draft.value)

  const setInput = (next: string | ((prev: string) => string)) => {
    setDraft((prev) => {
      const current =
        prev.nonce === agentFocusNonce ? prev.value : (agentContextPrompt ?? prev.value)
      const resolved = typeof next === 'function' ? next(current) : next
      return { nonce: agentFocusNonce, value: resolved }
    })
    if (agentContextPrompt !== null) setAgentContextPrompt(null)
  }

  const isEngaged =
    focused ||
    floatingComposerOpen ||
    mentionOpen ||
    Boolean(input.trim()) ||
    Boolean(selectedSkillSlug) ||
    entities.length > 0 ||
    agentStreaming ||
    streamRunning

  return {
    pathname,
    routeProjectId,
    activePrototypeContext,
    activeCanvasBoardId,
    currentTrack,
    selectedAssetId,
    agentFocusNonce,
    floatingComposerOpen,
    setFloatingComposerOpen,
    focused,
    setFocused,
    mentionOpen,
    setMentionOpen,
    selectedSkillSlug,
    setSelectedSkillSlug,
    entities,
    setEntities,
    submitting,
    setSubmitting,
    input,
    setInput,
    isEngaged,
    contextDismissed,
    dismissContext: () => setDismissedScopeKey(contextScopeKey),
  }
}
