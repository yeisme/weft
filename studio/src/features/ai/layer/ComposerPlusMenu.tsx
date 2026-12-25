import { useCallback, useRef, useState } from 'react'
import { AtSign, BookMarked, Check, ChevronLeft, ChevronRight, Compass, Globe, MessageCircle, Paperclip, Plus, Shapes, Slash } from 'lucide-react'
import { Popover } from '../../../components/ui/Popover'
import { useDecisionModelSync, type ActiveDecisionLens } from '../decisionModels'
import { AgentPromptLibrary } from '../AgentPromptLibrary'
import { getOutputFormatLabel, OUTPUT_FORMAT_SPECS } from '../OutputFormatChips'
import type { AgentThread } from './useAgentThread'

type View = 'root' | 'prompts' | 'format' | 'lens'

export const LENS_NAMES: Record<ActiveDecisionLens, [string, string]> = {
  none: ['不用', 'None'], jev: ['判断 · 证据 · 价值', 'Judgment · Evidence · Value'], google: ['Google 决策法', 'Google model'], ice: ['ICE 优先级', 'ICE priority'],
}

/** Everything that can go along with a message, in one place. */
export function ComposerPlusMenu({ thread, disabled, onFiles, onTrigger, onDone }: {
  thread: AgentThread; disabled?: boolean; onFiles: (files: File[]) => void; onTrigger: (token: '@' | '/') => void; onDone: () => void
}) {
  const { zh, draft } = thread
  const locale = zh ? 'zh-CN' : 'en'
  const anchor = useRef<HTMLButtonElement>(null)
  const files = useRef<HTMLInputElement>(null)
  const [view, setView] = useState<View | null>(null)
  const { lens, setLens } = useDecisionModelSync()
  const close = useCallback(() => setView(null), [])
  const done = () => { close(); onDone() }
  const insert = (text: string) => { draft.setReply((was) => (was.trim() ? `${was.trimEnd()}\n\n${text}` : text)); done() }
  const back = (title: string) => (
    <button type="button" className="agent-plus-back" onClick={() => setView('root')}><ChevronLeft size={16} />{title}</button>
  )
  return (
    <>
      <button ref={anchor} type="button" className="weft-icon-btn" data-testid="agent-plus" disabled={disabled} aria-haspopup="dialog" aria-expanded={Boolean(view)}
        aria-label={zh ? '加点东西' : 'Add something'} title={zh ? '加文件、素材、提示词' : 'Add files, library items, prompts'} onClick={() => setView(view ? null : 'root')}>
        <Plus size={18} />
      </button>
      <input ref={files} type="file" multiple hidden data-testid="agent-file-input" aria-hidden="true" tabIndex={-1}
        onChange={(e) => { const list = [...(e.currentTarget.files ?? [])]; e.currentTarget.value = ''; if (list.length) onFiles(list) }} />
      <Popover open={Boolean(view)} anchorRef={anchor} onClose={close} name="agent-plus" label={zh ? '加点东西' : 'Add something'} align="start" side="top" width={view === 'prompts' ? 380 : 280} testId="agent-plus-menu" className="agent-plus">
        {view === 'root' && (
          <>
            <button type="button" className="weft-menu-row" onClick={() => { close(); files.current?.click() }}><Paperclip size={16} /><span>{zh ? '文件' : 'Files'}</span></button>
            <button type="button" className="weft-menu-row" onClick={() => { close(); onTrigger('@') }}><AtSign size={16} /><span>{zh ? '库里的内容' : 'Something from the library'}</span><kbd>@</kbd></button>
            <button type="button" className="weft-menu-row" onClick={() => { close(); onTrigger('/') }}><Slash size={16} /><span>{zh ? '技能和命令' : 'Skills and commands'}</span><kbd>/</kbd></button>
            <button type="button" className="weft-menu-row" data-testid="agent-plus-prompts" onClick={() => setView('prompts')}><BookMarked size={16} /><span>{zh ? '提示词库' : 'Prompt library'}</span><ChevronRight size={14} /></button>
            <button type="button" className="weft-menu-row" onClick={() => setView('format')}><Shapes size={16} /><span>{zh ? '回答的样子' : 'Shape of the answer'}</span>{draft.outputFormat && <em>{getOutputFormatLabel(draft.outputFormat, locale)}</em>}<ChevronRight size={14} /></button>
            <button type="button" className="weft-menu-row" onClick={() => setView('lens')}><Compass size={16} /><span>{zh ? '决策视角' : 'Decision lens'}</span>{lens !== 'none' && <em>{LENS_NAMES[lens][zh ? 0 : 1]}</em>}<ChevronRight size={14} /></button>
            <div role="radiogroup" aria-label={zh ? '怎么做' : 'How to work'} className="agent-modes">
              {([['chat', MessageCircle, zh ? '对话' : 'Chat', zh ? '用现有的东西回答' : 'Answers from what is there'], ['research', Globe, zh ? '调研' : 'Research', zh ? '上网查，写成报告' : 'Looks it up, writes a report']] as const).map(([mode, Icon, name, about]) => (
                <button key={mode} type="button" role="radio" aria-checked={draft.mode === mode} data-testid={`agent-mode-${mode}`} onClick={() => { draft.setMode(mode); done() }}>
                  <Icon size={16} /><b>{name}</b><span>{about}</span>
                </button>
              ))}
            </div>
          </>
        )}
        {view === 'prompts' && <>{back(zh ? '提示词库' : 'Prompt library')}<AgentPromptLibrary currentInput={draft.reply} onInsert={insert} /></>}
        {view === 'format' && (
          <>
            {back(zh ? '回答的样子' : 'Shape of the answer')}
            {OUTPUT_FORMAT_SPECS.map(({ id, Icon }) => (
              <button key={id} type="button" role="menuitemradio" aria-checked={draft.outputFormat === id} className="weft-menu-row" data-testid={`agent-format-${id}`} onClick={() => { draft.setOutputFormat(draft.outputFormat === id ? null : id); done() }}>
                <Icon size={16} /><span>{getOutputFormatLabel(id, locale)}</span>{draft.outputFormat === id && <Check size={16} />}
              </button>
            ))}
          </>
        )}
        {view === 'lens' && (
          <>
            {back(zh ? '决策视角' : 'Decision lens')}
            {(Object.keys(LENS_NAMES) as ActiveDecisionLens[]).map((id) => (
              <button key={id} type="button" role="menuitemradio" aria-checked={lens === id} className="weft-menu-row" data-testid={`agent-lens-${id}`} onClick={() => { setLens(id); done() }}>
                <span>{LENS_NAMES[id][zh ? 0 : 1]}</span>{lens === id && <Check size={16} />}
              </button>
            ))}
          </>
        )}
      </Popover>
    </>
  )
}
