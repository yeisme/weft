import { useState, type CSSProperties } from 'react'
import { X } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { useI18nStore } from '../../i18n'
import { useProtoPlaybookT } from '../../i18n/protoPlaybookCopy'
import type { PressedElement } from './usePreviewFrame'

/** Where something in the picture was pressed: what should be different about it. */
export function ProtoPinComposer({ element, onSave, onAskAgent, onCancel }: { element: PressedElement; onSave: (words: string) => void; onAskAgent: (words: string) => void; onCancel: () => void }) {
  const t = useProtoPlaybookT()
  const zh = useI18nStore((s) => s.locale) === 'zh-CN'
  const [words, setWords] = useState('')
  const said = words.trim()
  return (
    <div className="weft-note" data-low={element.yPct > 55 || undefined} style={{ '--x': `${element.xPct}%`, '--y': `${element.yPct}%` } as CSSProperties}>
      <i aria-hidden="true" />
      <form data-testid="proto-pin-composer" className="weft-popover weft-popover-enter weft-note-sheet" onSubmit={(e) => { e.preventDefault(); if (said) onSave(said) }}>
        <header>
          <b title={element.selector}>{element.label}</b>
          <button type="button" className="weft-icon-btn" data-size="sm" aria-label={zh ? '不写了' : 'Never mind'} onClick={onCancel}><X size={14} /></button>
        </header>
        <textarea autoFocus rows={3} data-testid="proto-pin-input" aria-label={t('proto.pinPromptPlaceholder')} placeholder={t('proto.pinPromptPlaceholder')} value={words} onChange={(e) => setWords(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onCancel() }
            else if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (said) onSave(said) }
          }} />
        <footer>
          <Button variant="ghost" data-testid="proto-pin-ask-agent" onClick={() => onAskAgent(said)}>{zh ? '让 Agent 改' : 'Ask the Agent'}</Button>
          <Button type="submit" data-testid="proto-pin-save" disabled={!said}>{zh ? '记下来' : 'Add note'}</Button>
        </footer>
      </form>
    </div>
  )
}
