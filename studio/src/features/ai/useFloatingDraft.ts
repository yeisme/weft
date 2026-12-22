import { useContext, useEffect, useState } from 'react'
import { UNSAFE_LocationContext } from 'react-router-dom'
import { useAudioPlayerStore } from '../../state/audioPlayerStore'
import { useUIStore } from '../../state/ui'
import { useAgentThreadDraft } from './useAgentThreadDraft'

export function useFloatingDraft(streamRunning: boolean, visible: boolean) {
  const floatingComposerOpen = useUIStore((s) => s.floatingComposerOpen)
  const setFloatingComposerOpen = useUIStore((s) => s.setFloatingComposerOpen)
  const agentFocusNonce = useUIStore((s) => s.agentFocusNonce)
  const agentContextPrompt = useUIStore((s) => s.agentContextPrompt)
  const setAgentContextPrompt = useUIStore((s) => s.setAgentContextPrompt)
  const agentStreaming = useUIStore((s) => s.agentStreaming)

  const routerCtx = useContext(UNSAFE_LocationContext)
  const pathname =
    routerCtx?.location?.pathname ??
    (typeof window !== 'undefined' ? window.location.pathname : '/library')

  const selectedAssetId = useUIStore(s =>
    !s.agentLocked && (pathname === '/' || pathname === '/library') ? s.selectedAssetId : null,
  )
  const currentTrack = useAudioPlayerStore((s) =>
    s.currentIndex >= 0 && s.currentIndex < s.queue.length ? s.queue[s.currentIndex] : null,
  )

  const activeSessionId = useUIStore((s) => s.activeSessionId)
  const { reply: input, setReply: setInput, dismissedAssetId, setDismissedAssetId, entities, setEntities, selectedSkillSlug, setSelectedSkillSlug, outputFormat, setOutputFormat, onSessionCreated, acknowledgeSend, sending: submitting, beginSend, endSend } =
    useAgentThreadDraft(activeSessionId)
  const [focused, setFocused] = useState(false)
  const [mentionOpen, setMentionOpen] = useState(false)
  const [dismissedScopeKey, setDismissedScopeKey] = useState<string | null>(null)

  const buildMatch = /^\/build\/([^/]+)/.exec(pathname)
  const routeProjectId = buildMatch ? decodeURIComponent(buildMatch[1]) : null
  const activePrototypeContext = useUIStore((s) => s.activePrototypeContext)
  const activeCanvasBoardId = useUIStore((s) => s.activeCanvasBoardId)
  const contextScopeKey = `${selectedAssetId ?? ''}|${routeProjectId ?? ''}|${activePrototypeContext?.prototypeId ?? ''}:${activePrototypeContext?.screenId ?? ''}|${activeCanvasBoardId ?? ''}|${currentTrack?.asset_id ?? ''}|${agentFocusNonce}`
  const contextDismissed = selectedAssetId ? dismissedAssetId === selectedAssetId : dismissedScopeKey === contextScopeKey

  useEffect(() => {
    if (!visible || agentContextPrompt === null) return
    setInput((cur) => cur.trim() ? cur.trimEnd() + '\n' + agentContextPrompt : agentContextPrompt)
    setAgentContextPrompt(null)
  }, [agentContextPrompt, setAgentContextPrompt, setInput, visible])

  const isEngaged =
    focused ||
    floatingComposerOpen ||
    mentionOpen ||
    Boolean(input.trim()) ||
    Boolean(selectedSkillSlug) ||
    Boolean(outputFormat) ||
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
    outputFormat,
    setOutputFormat,
    entities,
    setEntities,
    submitting,
    beginSend,
    endSend,
    input,
    setInput,
    onSessionCreated,
    acknowledgeSend,
    isEngaged,
    contextDismissed,
    dismissContext: () => selectedAssetId ? setDismissedAssetId(selectedAssetId) : setDismissedScopeKey(contextScopeKey),
  }
}
