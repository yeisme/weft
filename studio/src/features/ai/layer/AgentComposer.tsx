import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent, type MouseEvent, type ReactNode, type RefObject } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ArrowUp, Eye, EyeOff, LoaderCircle, Square } from 'lucide-react'
import { useI18n } from '../../../i18n'
import { useUIStore } from '../../../state/ui'
import { insertComposerTrigger } from '../RichMentionComposer'
import { mergeEntities } from '../agentEntities'
import { agentName } from '../agentLabels'
import { AgentMarkdownComposer } from '../AgentMarkdownComposer'
import { useConsumeAgentContextPrompt } from '../DecisionLensControls'
import { ModelPicker } from '../ModelPicker'
import { useComposerDropZone } from '../useComposerDropZone'
import { AgentFigure, yarnOf } from './AgentFigure'
import { askedWords } from './AgentAsk'
import { clock, type AgentNow } from './agentNow'
import { ComposerPieces, ComposerQueue } from './ComposerPieces'
import { ComposerPlusMenu } from './ComposerPlusMenu'
import { mergeLinks, readPaste } from './pasted'
import { PermissionMenu } from './PermissionMenu'
import type { AgentScope } from './useAgentScope'
import type { AgentThread } from './useAgentThread'

export interface AgentComposerProps {
  thread: AgentThread
  now: AgentNow | null
  /** Where the lists for `@` and `/` open: right above the box, as part of it. */
  slot: HTMLElement | null
  inputRef: RefObject<HTMLTextAreaElement | null>
  testId: string
  /** What the line of words leads to, when there is something to see. */
  look?: { label: string; onClick: () => void }
  onFigure: () => void
  onSent: () => void
  onMenu: (open: boolean) => void
}

function Clock({ since }: { since: number }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer) }, [])
  return <time>{clock(now - since)}</time>
}

function Scope({ scope, zh }: { scope: AgentScope; zh: boolean }) {
  if (!scope.kind) return null
  const label = scope.off ? (zh ? `它现在看不到「${scope.label}」，点一下给它看` : `It does not see “${scope.label}”. Click to show it`) : zh ? `它能看到「${scope.label}」，点一下不给它看` : `It sees “${scope.label}”. Click to hide it`
  return (
    <button type="button" className="weft-tool agent-scope" data-testid="agent-scope" aria-pressed={!scope.off} aria-label={label} title={label} onClick={scope.toggle}>
      {scope.off ? <EyeOff size={15} /> : scope.thumbs.length > 0 ? <i>{scope.thumbs.map((src) => <img key={src} src={src} alt="" />)}</i> : <Eye size={15} />}
      <span>{scope.label}</span>
    </button>
  )
}

/** The box: who answers and what it is doing, what goes along, the words, and one row of controls. */
export function AgentComposer({ thread, now, slot, inputRef, testId, look, onFigure, onSent, onMenu }: AgentComposerProps) {
  const { t } = useI18n()
  const { zh, draft, scope, picker, running, stopping, canSend, readonly, agentsQuery, session, sessionId, messages, queued, openResearch } = thread
  const qc = useQueryClient()
  const boxRef = useRef<HTMLDivElement>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [reopenKey, setReopenKey] = useState(0)
  // The first message gives a conversation its id. Whoever wrote it stays in the same box, with the caret in it.
  const [place, setPlace] = useState({ session: sessionId, box: 0 })
  if (place.session !== sessionId) setPlace({ session: sessionId, box: place.session === null && draft.sending ? place.box : place.box + 1 })
  const busy = Boolean(now?.busy)
  const empty = !draft.reply.trim()
  const { setEntities, setReply, setLinks, setTexts } = draft

  const drop = useComposerDropZone({
    enabled: !readonly && !agentsQuery.isError, qc, textareaRef: inputRef, value: draft.reply, onChangeValue: setReply,
    entities: draft.entities, onChangeEntities: setEntities, pushToast: useUIStore.getState().pushToast, t,
  })
  const takeContext = useMemo(() => (words: string, refs: Parameters<typeof mergeEntities>[1]) => {
    if (refs.length) setEntities((have) => mergeEntities(have, refs))
    setReply((was) => (was.trim() ? `${was.trimEnd()}\n${words}` : words))
  }, [setEntities, setReply])
  useConsumeAgentContextPrompt(inputRef, takeContext)

  const send = (opts?: { redirect?: boolean }) => void thread.send(opts).then((sent) => { if (sent) onSent() })
  const trigger = (token: '@' | '/') => { setReopenKey((n) => n + 1); insertComposerTrigger(inputRef, draft.reply, setReply, token) }
  const hush = (e: { preventDefault: () => void; stopPropagation: () => void }) => { e.preventDefault(); e.stopPropagation() }

  const onPaste = (e: ClipboardEvent<HTMLDivElement>) => {
    if (readonly) return
    const files = Array.from(e.clipboardData.files)
    if (files.length > 0) { hush(e); void drop.addFiles(files); return }
    const got = readPaste(e.clipboardData.getData('text/plain'))
    if (!got) return
    hush(e)
    if ('links' in got) setLinks((have) => mergeLinks(have, got.links))
    else if ('piece' in got) setTexts((have) => [...have, got.piece])
    else setReply((was) => (was.trim() ? `${was.trimEnd()}\n\n${got.insert}\n` : `${got.insert}\n`))
  }
  const onKeys = (e: KeyboardEvent<HTMLDivElement>) => {
    if (menuOpen || e.nativeEvent.isComposing || e.keyCode === 229 || !(e.target instanceof HTMLElement) || !e.target.closest('.weft-composer')) return
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && busy) { hush(e); send({ redirect: true }); return }
    if (!empty || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return
    if (e.key === 'ArrowUp') {
      const last = [...messages].reverse().find((msg) => msg.role === 'user')
      const words = last && askedWords(last.content_markdown ?? '').body
      if (words) { hush(e); setReply(words) }
    } else if (e.key === 'Backspace' && draft.texts.length + draft.links.length > 0) {
      hush(e)
      if (draft.texts.length > 0) setTexts((have) => have.slice(0, -1))
      else setLinks((have) => have.slice(0, -1))
    }
  }
  // A press on the box itself goes on writing, and a press on a control does not take the caret away.
  const onPress = (e: MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement
    if (target.closest('input, textarea, select, [contenteditable="true"], [data-testid="agent-composer-blocks"]')) return
    e.preventDefault()
    if (!target.closest('button, a, label')) inputRef.current?.focus()
  }

  const placeholder = readonly ? (zh ? 'Weft 现在只读，解锁后可以发' : 'Weft is read-only right now')
    : draft.selectedSkillSlug ? (zh ? '给这个技能写点要求' : 'Tell the skill what you want')
      : draft.mode === 'research' ? (zh ? '想弄清什么？可以附上链接' : 'What do you want to find out?')
        : openResearch ? (zh ? '补充一句，它马上照着改' : 'Add a word and it changes course')
          : busy ? (zh ? '接着说，回车排队，⌘↵ 立刻改方向' : 'Add to it: ↵ waits in line, ⌘↵ takes over')
            : messages.length > 0 ? (zh ? '接着问' : 'Ask on') : zh ? '问点什么，或者贴个链接让它去读' : 'Ask something, or paste a link for it to read'
  const words: ReactNode = now?.words
  return (
    <div ref={boxRef} {...drop.dropHandlers} className="agent-box" data-testid="agent-box" data-busy={busy || undefined} data-drag-over={drop.isDragOver || undefined}
      onPasteCapture={onPaste} onKeyDownCapture={onKeys} onMouseDown={onPress}>
      <button type="button" className="agent-face" data-testid="agent-figure" title={zh ? '它在做什么、做过什么' : 'What it does and did'} onClick={onFigure}
        aria-label={`${agentName(picker.current)}${now ? `：${now.words}` : ''}`}>
        <AgentFigure state={now?.state ?? (empty ? 'idle' : 'listening')} yarn={yarnOf(picker.current)} />
      </button>
      <div className="agent-lines">
        {now && (
          <div className="agent-status" data-testid="agent-status" data-state={now.state}>
            <p role="status">{words}</p>
            {busy && now.since ? <Clock since={now.since} /> : null}
            {look && <button type="button" onClick={look.onClick}>{look.label}</button>}
            {busy && (
              <button type="button" data-testid="agent-run-stop-btn" disabled={readonly || stopping} onClick={() => void thread.stop()}><Square size={10} fill="currentColor" />{zh ? '停止' : 'Stop'}</button>
            )}
          </div>
        )}
        <ComposerQueue thread={thread} />
        <ComposerPieces thread={thread} />
        {thread.trouble && <p className="agent-trouble" role="alert" data-testid="agent-trouble">{thread.trouble}</p>}
        {agentsQuery.isError && (
          <p className="agent-trouble" role="status" data-testid="agent-agents-query-error">{t('ai.dataUnavailable')} <button type="button" onClick={() => void agentsQuery.refetch()}>{t('ai.retryData')}</button></p>
        )}
        <AgentMarkdownComposer
          key={place.box} variant="floating" textareaRef={inputRef} anchorRef={boxRef} slot={slot} reopenKey={reopenKey} rows={1} testId={testId}
          value={draft.reply} onChange={setReply} entities={draft.entities} onEntities={setEntities} hideInlineEntities disabled={readonly}
          onOpenChange={(open) => { setMenuOpen(open); onMenu(open) }} onSelectSlash={thread.slash} onSubmit={() => send()}
          onRemoveContext={scope.kind && !scope.off ? scope.toggle : undefined} placeholder={placeholder}
          className="agent-words"
        />
      </div>
      <div className="agent-controls">
        <ComposerPlusMenu thread={thread} disabled={readonly} onFiles={(files) => void drop.addFiles(files)} onTrigger={trigger} onDone={() => inputRef.current?.focus()} />
        <Scope scope={scope} zh={zh} />
        <i />
        {picker.current?.id && picker.current.id !== 'weft-byok' && <PermissionMenu agent={picker.current} disabled={readonly} />}
        <ModelPicker key={`model-${sessionId}`} picker={picker} disabled={readonly || draft.sending || running || queued > 0 || Boolean(sessionId && !session)}
          onAgentChosen={(id) => { if (!sessionId) useUIStore.getState().setActiveAgentId(id) }} />
        <button type="button" className="agent-send" data-testid="agent-send" disabled={!canSend || menuOpen} aria-label={busy ? (zh ? '排队发送' : 'Send next') : t('agentBar.send')}
          title={busy ? (zh ? '排队发送，⌘↵ 立刻改方向' : 'Send next. ⌘↵ takes over at once') : zh ? '发送 (↵)' : 'Send (↵)'} onClick={() => send()}>
          {draft.sending || drop.isUploading ? <LoaderCircle size={16} className="animate-spin" /> : <ArrowUp size={17} />}
        </button>
      </div>
      {drop.isDragOver && (
        <p className="agent-drop" data-testid="agent-drop-overlay">{drop.dropKind === 'file' ? (zh ? '松手，存进库里并带上' : 'Drop to save it and take it along') : zh ? '松手，带上它' : 'Drop to take it along'}</p>
      )}
    </div>
  )
}
