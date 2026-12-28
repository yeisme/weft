import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AlignLeft, Clock3, Code, Compass, Globe, Link2, Pencil, Table2, X } from 'lucide-react'
import { agentActivityKeys, editQueuedTurn, getAgentQueue, removeQueuedTurn, resumeAgentQueue, type AgentQueue } from '../../../api/endpoints/agentActivity'
import { Switch } from '../../../components/ui/Switch'
import { isEntityMentionedInline, removeEntityToken } from '../agentEntities'
import { useDecisionModelSync } from '../decisionModels'
import { getOutputFormatLabel, getOutputFormatSpec } from '../OutputFormatChips'
import { EntityPill } from '../RichMentionComposer'
import { askedWords } from './AgentAsk'
import { LENS_NAMES } from './ComposerPlusMenu'
import { mergeLinks, sameAddress, splitLinks, type PastedText } from './pasted'
import type { AgentThread } from './useAgentThread'

const TEXT_ICON = { text: AlignLeft, table: Table2, code: Code, colors: null }

function Piece({ icon, label, title, onOpen, onRemove, remove }: { icon: ReactNode; label: ReactNode; title?: string; onOpen?: () => void; onRemove?: () => void; remove: string }) {
  return (
    <span className="agent-piece" title={title}>
      {onOpen ? <button type="button" onClick={onOpen}>{icon}<span>{label}</span></button> : <span>{icon}<span>{label}</span></span>}
      {onRemove && <button type="button" className="agent-piece-off" aria-label={remove} title={remove} onClick={onRemove}><X size={13} /></button>}
    </span>
  )
}

function textName(piece: PastedText, zh: boolean): string {
  const lines = piece.text.split('\n').length
  if (piece.kind === 'table') return zh ? `表格 · ${lines - 2} 行` : `Table · ${lines - 2} rows`
  if (piece.kind === 'code') return zh ? `代码 · ${lines} 行` : `Code · ${lines} lines`
  if (piece.kind === 'colors') return zh ? `${lines} 个颜色` : `${lines} colours`
  return zh ? `长文 · ${piece.text.length.toLocaleString()} 字` : `Text · ${piece.text.length.toLocaleString()} characters`
}

/** What goes along with the words: links, folded texts, library items, a skill. All in the box, all removable. */
export function ComposerPieces({ thread }: { thread: AgentThread }) {
  const { zh, draft, openResearch, keepLinks, readonly } = thread
  const pages = thread.settings?.limits.max_pages
  const { lens, setLens } = useDecisionModelSync()
  const written = splitLinks(draft.reply).links
  const links = mergeLinks(draft.links, written)
  const entities = draft.entities.filter((entity) => !isEntityMentionedInline(draft.reply, entity))
  const off = (name: string) => (zh ? `去掉：${name}` : `Remove: ${name}`)
  const reads = links.length > 0 && !keepLinks
  if (!links.length && !draft.texts.length && !entities.length && !draft.selectedSkillSlug && !draft.outputFormat && lens === 'none' && draft.mode === 'chat') return null
  return (
    <div className="agent-pieces" data-testid="agent-pieces">
      <div>
        {draft.mode === 'research' && links.length === 0 && (
          <Piece icon={<Globe size={14} />} label={zh ? '上网调研' : 'Research'} remove={off(zh ? '上网调研' : 'Research')} onRemove={() => draft.setMode('chat')} />
        )}
        {links.map((link) => {
          const pasted = draft.links.some((item) => sameAddress(item.url) === sameAddress(link.url))
          return <Piece key={link.url} icon={<Link2 size={14} />} label={link.label} title={link.url} remove={off(link.label)}
            onRemove={pasted ? () => draft.setLinks((have) => have.filter((item) => sameAddress(item.url) !== sameAddress(link.url))) : undefined} />
        })}
        {draft.texts.map((piece) => {
          const Icon = TEXT_ICON[piece.kind]
          const name = textName(piece, zh)
          const drop = () => draft.setTexts((have) => have.filter((item) => item.id !== piece.id))
          return (
            <Piece key={piece.id} remove={off(name)} label={name} title={zh ? '点一下放回输入框里改' : 'Click to put it back into the box'} onRemove={drop}
              icon={Icon ? <Icon size={14} /> : <i className="agent-colors">{piece.text.split('\n').slice(0, 6).map((color) => <i key={color} style={{ background: color }} />)}</i>}
              onOpen={() => { drop(); draft.setReply((was) => (was.trim() ? `${was.trimEnd()}\n\n${piece.text}` : piece.text)) }} />
          )
        })}
        {entities.map((entity) => (
          <EntityPill key={`${entity.kind}:${entity.id}`} entity={entity} onRemove={() => {
            draft.setReply((was) => removeEntityToken(was, entity))
            draft.setEntities((have) => have.filter((item) => item !== entity))
          }} />
        ))}
        {draft.selectedSkillSlug && <Piece icon={null} label={`/${draft.selectedSkillSlug}`} remove={off(`/${draft.selectedSkillSlug}`)} onRemove={() => draft.setSelectedSkillSlug(null)} />}
        {draft.outputFormat && (() => {
          const { Icon } = getOutputFormatSpec(draft.outputFormat)
          const name = getOutputFormatLabel(draft.outputFormat, zh ? 'zh-CN' : 'en')
          return <Piece icon={<Icon size={14} />} label={name} remove={off(name)} onRemove={() => draft.setOutputFormat(null)} />
        })()}
        {lens !== 'none' && <Piece icon={<Compass size={14} />} label={LENS_NAMES[lens][zh ? 0 : 1]} remove={off(LENS_NAMES[lens][zh ? 0 : 1])} onRemove={() => setLens('none')} />}
      </div>
      {links.length > 0 && !openResearch && (
        <label className="agent-links-hint">
          <span>{reads
            ? (zh ? `发出后先存好，再去读这一页和它指向的内容${pages ? `，最多 ${pages} 页` : ''}` : `Saves it first, then reads the page and what it points to${pages ? `, ${pages} pages at most` : ''}`)
            : zh ? '只当文字发过去，不去读' : 'Sent as words only, nothing is opened'}</span>
          <Switch size="sm" checked={reads} disabled={readonly} onCheckedChange={(on) => draft.setKeepLinks(!on)} ariaLabel={zh ? '自己去读链接' : 'Read the links'} />
        </label>
      )}
      {links.length > 0 && openResearch && <p className="agent-links-hint">{zh ? '会加进正在做的调研' : 'Goes into the research that is running'}</p>}
    </div>
  )
}

/** Messages that wait for the running one. They can be read, changed and taken back. */
export function ComposerQueue({ thread }: { thread: AgentThread }) {
  const { zh, sessionId, queued, running, readonly, fail, stopAll } = thread
  const qc = useQueryClient()
  const key = agentActivityKeys.queue(sessionId ?? 'none')
  const { data } = useQuery({ queryKey: key, queryFn: ({ signal }) => getAgentQueue(sessionId!, signal), enabled: Boolean(sessionId), staleTime: 5_000, retry: false })
  const [editing, setEditing] = useState<{ id: string; words: string } | null>(null)
  const seen = useRef(queued)
  useEffect(() => {
    if (seen.current === queued) return
    seen.current = queued
    void qc.invalidateQueries({ queryKey: agentActivityKeys.queue(sessionId ?? 'none') })
  }, [qc, queued, sessionId])
  const items = data?.items ?? []
  if (!sessionId || (items.length === 0 && queued === 0)) return null
  const change = (work: Promise<AgentQueue>) => void work.then((next) => { qc.setQueryData(key, next); setEditing(null) }, fail)
  const count = Math.max(items.length, queued)
  return (
    <div className="agent-queue" data-testid="agent-queue">
      <p>
        <Clock3 size={14} />
        <span>{data?.paused ? (zh ? `Weft 重启过，这 ${count} 条还没发` : `Weft was restarted. ${count} still unsent`) : zh ? `${count} 条在排队` : `${count} waiting`}</span>
        {data?.paused && <button type="button" disabled={readonly} onClick={() => change(resumeAgentQueue(sessionId))}>{zh ? '继续发' : 'Send now'}</button>}
        {running && <button type="button" disabled={readonly} onClick={() => void stopAll()}>{zh ? '全部停止' : 'Stop all'}</button>}
      </p>
      {items.map((item) => editing?.id === item.turn_id ? (
        <form key={item.turn_id} onSubmit={(e) => { e.preventDefault(); if (editing.words.trim()) change(editQueuedTurn(sessionId, item.turn_id, editing.words.trim())) }}>
          <input autoFocus className="weft-bare-input" value={editing.words} aria-label={zh ? '改这一条' : 'Change this message'} onChange={(e) => setEditing({ id: item.turn_id, words: e.currentTarget.value })}
            onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setEditing(null) } }} />
          <button type="submit" className="weft-tool">{zh ? '改好了' : 'Save'}</button>
        </form>
      ) : (
        <div key={item.turn_id}>
          <span>{askedWords(item.prompt).body || item.prompt}</span>
          <button type="button" className="weft-icon-btn" data-size="sm" disabled={readonly} aria-label={zh ? '改这一条' : 'Change this message'} title={zh ? '改' : 'Edit'} onClick={() => setEditing({ id: item.turn_id, words: item.prompt })}><Pencil size={13} /></button>
          <button type="button" className="weft-icon-btn" data-size="sm" disabled={readonly} aria-label={zh ? '不发这一条' : 'Do not send this'} title={zh ? '不发了' : 'Remove'} onClick={() => change(removeQueuedTurn(sessionId, item.turn_id))}><X size={14} /></button>
        </div>
      ))}
    </div>
  )
}
