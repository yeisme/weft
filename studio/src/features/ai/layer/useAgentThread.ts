import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { acpQueryKeys, listAcpAgents } from '../../../api/endpoints/acp'
import { agentActivityKeys, rewindAgentSession } from '../../../api/endpoints/agentActivity'
import { agentRunQueryKeys, getAgentSessionStatus, mapSessionStatusToHydrateInput, type AgentStreamEventDTO } from '../../../api/endpoints/agents'
import { isResearchOpen, researchRunKeys } from '../../../api/endpoints/researchRuns'
import { formatActionError } from '../../../api/errorMessage'
import { isWeftAPIError } from '../../../api/client'
import { subscribeAgentSSE } from '../../../api/sse'
import { useI18n } from '../../../i18n'
import { isAgentRunRunning, normalizeAgentRunPhase, selectRunBySession, useAgentRunStore } from '../../../state/agentRunStore'
import { useUIStore } from '../../../state/ui'
import { assetIds, comparisonAssets, entityPrompt, isBareComposerTrigger, splitEntityText, workspaceReferences, type AttachedEntity } from '../agentEntities'
import { makeDefaultByokAgent, sessionAgent } from '../agentLabels'
import type { AgentSlashItem } from '../agentMentionData'
import { refreshAgentSession, threadMessages, useSessionStream } from '../agentStream'
import { applyAgentStreamEventToStore } from '../agentStreamEvents'
import { runAgentSlashCommand, saveMarkdownNoteToCanvas } from '../canvasNoteHelper'
import { buildDecisionAgentInstruction, useDecisionModelSync } from '../decisionModels'
import { lastDispatchKey, sendAgentPrompt, stopAgentTurn, type SavedDispatch } from '../FloatingAgentIslandParts'
import { useAgentTarget } from '../ModelPicker'
import { appendOutputFormatInstruction } from '../OutputFormatChips'
import { threadPages } from '../threadLayout'
import { useAgentThreadDraft } from '../useAgentThreadDraft'
import { mergeLinks, splitLinks } from './pasted'
import { useAgentScope } from './useAgentScope'
import { useResearchSettings, useStartResearch } from './useStartResearch'
import { useResearchRuns } from './useResearchRuns'

/**
 * One conversation: what was said, what is running, and what is being written. The box over the page and the panel on the
 * right show the same one, so everything about it is decided here once.
 */
export function useAgentThread({ activeQuery }: { activeQuery?: string }) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const qc = useQueryClient()
  const sessionId = useUIStore((s) => s.activeSessionId)
  const setSession = useUIStore((s) => s.setActiveSessionId)
  const agentId = useUIStore((s) => s.activeAgentId)
  const readonly = useUIStore((s) => s.daemonReadonly)
  const pushToast = useUIStore((s) => s.pushToast)
  const { lens } = useDecisionModelSync()
  const draft = useAgentThreadDraft(sessionId)
  const scope = useAgentScope(draft.entities)
  const [stopping, setStopping] = useState(false)
  // What kept the last words from being sent stands in the box with them, and goes when they are changed.
  const [trouble, setTrouble] = useState<{ said: string; of: string } | null>(null)
  const written = draft.reply.trim()
  const asWritten = [sessionId, written, draft.texts.length, ...draft.links.map((link) => link.url)].join('\n')
  const inTheBox = useRef(asWritten)
  useEffect(() => { inTheBox.current = asWritten })

  const agentsQuery = useQuery({ queryKey: acpQueryKeys.agents, queryFn: ({ signal }) => listAcpAgents(signal), staleTime: 20_000, retry: false })
  const sessionQuery = useQuery({
    queryKey: sessionId ? acpQueryKeys.session(sessionId) : ['agentSession', 'none'],
    queryFn: ({ signal }) => refreshAgentSession(qc, sessionId!, signal), enabled: Boolean(sessionId), staleTime: 5_000, retry: false,
  })
  const statusQuery = useQuery({
    queryKey: sessionId ? agentRunQueryKeys.status(sessionId) : ['agentSessionStatus', 'none'],
    queryFn: ({ signal }) => getAgentSessionStatus(sessionId!, signal), enabled: Boolean(sessionId), staleTime: 2_000, refetchOnMount: 'always', retry: false,
  })

  // The conversation from before a reload may be gone by now.
  const gone = isWeftAPIError(sessionQuery.error) && sessionQuery.error.status === 404
  useEffect(() => { if (gone) setSession(null) }, [gone, setSession])

  useEffect(() => {
    const data = statusQuery.data
    if (!data || typeof data.session_id !== 'string' || !data.session_id) return
    const incoming = normalizeAgentRunPhase(data.phase)
    if (!data.active && incoming === 'idle' && !(data.steps?.length || data.artifacts?.length)) return
    const known = useAgentRunStore.getState().runsBySession[data.session_id]
    if (known && data.run_id && known.runId === data.run_id && !isAgentRunRunning(known.phase) && known.phase !== 'idle' && isAgentRunRunning(incoming)) return
    useAgentRunStore.getState().hydrateRun(mapSessionStatusToHydrateInput(data))
  }, [statusQuery.data])
  useEffect(() => subscribeAgentSSE((evt) => {
    if (evt.type === 'agent.chunk') applyAgentStreamEventToStore(evt.payload as AgentStreamEventDTO, false)
    else if (evt.type === 'agent.status') applyAgentStreamEventToStore(evt.payload as unknown as AgentStreamEventDTO, true)
  }), [])

  const agents = useMemo(() => {
    const list = (agentsQuery.data?.items ?? []).filter((agent) => agent.enabled)
    return agentsQuery.isError ? [] : list.length > 0 ? list : [makeDefaultByokAgent(t)]
  }, [agentsQuery.data?.items, agentsQuery.isError, t])
  const research = useResearchRuns(sessionId)
  const openResearch = research.find((item) => isResearchOpen(item.status))
  // Whoever reads the links is who answers here. The conversation itself takes that over when the report is in it.
  const session = sessionQuery.data && !sessionQuery.data.agent_id && openResearch?.agent_id
    ? { ...sessionQuery.data, agent_id: openResearch.agent_id, model: openResearch.model } : sessionQuery.data
  const picker = useAgentTarget(sessionId, session, sessionAgent(agents, agentId, session), agents)

  const messages = useMemo(() => sessionQuery.data?.messages ?? [], [sessionQuery.data?.messages])
  const stream = useSessionStream(sessionId, sessionQuery.data?.status)
  const run = useAgentRunStore(selectRunBySession(sessionId))
  const latest = stream.turns.at(-1)
  const running = run && (latest?.runId === run.runId || !latest) ? isAgentRunRunning(run.phase) : stream.running || isAgentRunRunning(run?.phase)
  const visible = threadMessages(messages, stream.turns, sessionId ?? '', running)
  const pages = threadPages(visible, sessionId ?? '')
  const current = [...visible].reverse().find((row) => row.msg.role === 'assistant' && run && row.msg.run_id === run.runId)
    ?? (visible.at(-1)?.msg.role === 'assistant' && !visible.at(-1)?.msg.run_id ? visible.at(-1) : undefined)
  const settings = useResearchSettings().data
  const startResearch = useStartResearch()
  const keepLinks = draft.keepLinks ?? settings?.auto === false

  useEffect(() => {
    const ui = useUIStore.getState()
    if (ui.activeSessionId === sessionId && run) ui.setAgentStreaming(running)
  }, [run, running, sessionId])

  const fail = useCallback((err: unknown) => pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) }), [pushToast, t])
  const compare = () => useUIStore.getState().openAssetComparison(comparisonAssets(draft.entities, scope.assetIds[0], scope.label))

  const toCanvas = async (markdown: string) => {
    if (!markdown.trim() || readonly || !draft.beginSend()) return
    try {
      await saveMarkdownNoteToCanvas({ qc, markdown: markdown.trim(), fallbackTitle: t('dock.saveToCanvas'), undoLabel: (title) => t('agentBar.canvasUndoLabel', { title }) })
      draft.clear()
      pushToast({ tone: 'success', title: t('agentBar.canvasAddedToast') })
    } catch (err) { fail(err) } finally { draft.endSend() }
  }
  const slash = (item: AgentSlashItem, rest?: string) => {
    if (item.action === 'compare') return compare()
    runAgentSlashCommand({
      item, remainingText: rest, currentInput: rest ?? '', t, openQuickCreate: useUIStore.getState().openQuickCreate, pushToast,
      setInput: draft.setReply, setSelectedSkillSlug: draft.setSelectedSkillSlug, setOutputFormat: draft.setOutputFormat, onDropCanvasNote: toCanvas,
    })
  }

  const dispatch = (payload: SavedDispatch, opts: { queue: boolean; redirect?: boolean; onCreated?: (id: string) => boolean }) => sendAgentPrompt({
    qc, ...payload, activeSessionId: sessionId, confirmHistory: picker.confirmHistory, locale, queue: opts.queue, redirect: opts.redirect, onSessionCreated: opts.onCreated,
    currentAgent: payload.target ? agents.find((agent) => agent.id === payload.target?.agent_id) : picker.current,
  })

  const typed = splitLinks(written.replace(/^\/research\b\s*/i, ''))
  const links = mergeLinks(draft.links, typed.links)
  const asked = draft.mode === 'research' || /^\/research\b/i.test(written)
  const something = Boolean(written || draft.links.length || draft.texts.length || draft.selectedSkillSlug || draft.entities.length || draft.outputFormat)
  const goes = !keepLinks && !openResearch && (links.length > 0 || asked)
  const blocked = readonly || agentsQuery.isError || draft.sending || isBareComposerTrigger(draft.reply)
  /** Reading links needs no model, so a missing one does not stop it. */
  const canSend = something && !blocked && (!picker.unavailable || (goes && links.length > 0))

  /** Sends what is in the box. While something runs it waits in line; with `redirect` it takes over at once. */
  const send = async (opts: { redirect?: boolean } = {}): Promise<boolean> => {
    if (!canSend) return false
    if (written.toLowerCase() === '/compare') { draft.clear(); compare(); return false }
    const note = /^\/canvas(?:\s+([\s\S]*))?$/i.exec(written)
    if (note) { await toCanvas(note[1] ?? ''); return false }
    if (!draft.beginSend()) return false
    setTrouble(null)
    try {
      if (goes) {
        const words = entityPrompt([typed.rest ? written.replace(/^\/research\b\s*/i, '') : '', ...draft.texts.map((piece) => piece.text)].filter(Boolean).join('\n\n'), draft.entities)
        const started = await startResearch({
          urls: links.map((link) => link.url), question: words || undefined, origin: 'composer', session_id: sessionId ?? undefined,
          agent_id: picker.target?.agent_id, provider_id: picker.target?.provider_id, model: picker.target?.model,
        })
        // In a new conversation the draft moves there first, and is emptied where it lies then. Whoever went somewhere else
        // in the meantime is not fetched back.
        if (started.session_id && (sessionId || draft.onSessionCreated(started.session_id))) setSession(started.session_id)
        if (started.session_id) draft.acknowledgeSend(started.session_id)
        draft.clear()
        return true
      }
      const words = entityPrompt([written, ...draft.texts.map((piece) => piece.text), ...draft.links.map((link) => link.url)].filter(Boolean).join('\n\n'), draft.entities)
      const hint = lens !== 'none' ? buildDecisionAgentInstruction(lens, locale) : ''
      const prompt = appendOutputFormatInstruction(hint && words ? `${words}\n\n${hint}` : words, draft.outputFormat, locale)
      const ids = [...new Set([...assetIds(draft.entities), ...scope.assetIds])]
      const sid = await dispatch({
        target: picker.target, prompt, skillSlug: draft.selectedSkillSlug, assetIds: ids, references: workspaceReferences(draft.entities, prompt),
        projectId: scope.projectId, workspaceContext: scope.workspace(), activeQuery: scope.off ? undefined : activeQuery,
      }, { queue: running, redirect: opts.redirect, onCreated: draft.onSessionCreated })
      if (!sid) return false
      draft.acknowledgeSend(sid)
      if (running) void qc.invalidateQueries({ queryKey: agentActivityKeys.queue(sid) })
      return true
    } catch (err) {
      const { title, description } = formatActionError(err, t('common.actionFailed'))
      // About a link the service says what is wrong in the person's own language.
      setTrouble({ of: inTheBox.current, said: goes && isWeftAPIError(err) && err.status < 500 ? err.message : description ?? title })
      return false
    } finally { draft.endSend() }
  }

  const end = async (opts: { queue?: boolean }) => {
    if (!sessionId || readonly || stopping) return
    setStopping(true)
    try {
      await stopAgentTurn(qc, sessionId, opts)
      void qc.invalidateQueries({ queryKey: agentActivityKeys.queue(sessionId) })
      if (openResearch) void qc.invalidateQueries({ queryKey: researchRunKeys.all })
    } finally { setStopping(false) }
  }
  const stop = () => end({})
  /** The running one and everything that waits behind it. */
  const stopAll = () => end({ queue: true })

  const askAgain = async (prompt: string) => {
    if (!sessionId || !prompt || !draft.beginSend()) return
    const last = [...messages].reverse().find((msg) => msg.role === 'user')
    const saved = qc.getQueryData<SavedDispatch>(lastDispatchKey(sessionId))
    const refs = splitEntityText(prompt).filter((part): part is AttachedEntity => typeof part !== 'string')
    const target = last?.agent_id ? { agent_id: last.agent_id, provider_id: last.provider_id, model: last.model } : undefined
    const payload = saved && (saved.prompt || `/${saved.skillSlug}`) === prompt
      ? saved : { target, prompt, skillSlug: null, assetIds: assetIds(refs), references: workspaceReferences(refs, prompt), activeQuery }
    try { await dispatch(payload, { queue: false }) } catch (err) { fail(err) } finally { draft.endSend() }
  }
  /** The same question once more, after an answer that failed or was stopped. */
  const retry = () => askAgain(run?.lastPrompt || run?.goal || [...messages].reverse().find((msg) => msg.role === 'user')?.content_markdown || '')

  /** Goes back to before a message. Its words return, to be changed or to be sent again as they are. */
  const rewind = async (messageId: string, then: 'edit' | 'again') => {
    if (!sessionId || readonly || running) return
    try {
      const { prompt } = await rewindAgentSession(sessionId, messageId)
      await qc.invalidateQueries({ queryKey: acpQueryKeys.session(sessionId) })
      qc.removeQueries({ queryKey: ['agentStream', sessionId] })
      if (then === 'edit') draft.setReply(prompt)
      else await askAgain(prompt)
    } catch (err) { fail(err) }
  }

  return {
    zh, sessionId, setSession, session: sessionQuery.data, agents, agentsQuery, picker, draft, scope, messages, pages, visible, current,
    run, running, stopping, queued: stream.queued, research, openResearch, keepLinks, settings, canSend, blocked, readonly, activeQuery,
    trouble: trouble?.of === asWritten ? trouble.said : null,
    send, stop, stopAll, retry, rewind, slash, compare, fail,
  }
}

export type AgentThread = ReturnType<typeof useAgentThread>
