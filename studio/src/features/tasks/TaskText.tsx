import { useLayoutEffect, useRef, useState } from 'react'
import { MarkdownMentionPopover } from '../../components/markdown/MarkdownMentionPopover'
import { WeftMarkdown } from '../../components/markdown/WeftMarkdown'
import { toggleMarkdownTaskAtLine } from '../../components/markdown/markdownBlocks'
import { useI18n } from '../../i18n'
import '../vault/place/place.css'

/** What a task is about. It is read the way it was meant; a press anywhere but on a link writes on, at the same place and size. */
export function TaskText({ value, readOnly = false, onChange, onCommit }: {
  value: string
  readOnly?: boolean
  onChange: (text: string) => void
  /** The writing is over. */
  onCommit?: (text: string) => void
}) {
  const zh = useI18n().locale === 'zh-CN'
  const area = useRef<HTMLTextAreaElement>(null)
  const mentioning = useRef(false)
  const [writing, setWriting] = useState(false)
  const read = !writing && Boolean(value.trim())
  useLayoutEffect(() => {
    const el = area.current
    if (!el || read) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [read, value])
  const label = zh ? '说明' : 'Notes'
  if (readOnly && !value.trim()) return null
  return (
    <div className="weft-task-text">
      {read && (
        <div className="weft-task-read" data-testid="task-desc-view" data-still={readOnly || undefined} onClick={(e) => { if (!readOnly && !(e.target instanceof Element && e.target.closest('a, button, input, [role="button"], pre'))) area.current?.focus() }}>
          <WeftMarkdown content={value} compact showToolbar={false} hideMeta testId="task-desc-md" onToggleTask={readOnly ? undefined : (line, on) => { const next = toggleMarkdownTaskAtLine(value, line, on); onChange(next); onCommit?.(next) }} />
        </div>
      )}
      {!readOnly && (
        <>
          <textarea ref={area} rows={1} className={read ? 'sr-only' : 'weft-panel-note'} data-testid="task-desc-input" value={value} aria-label={label} placeholder={zh ? '写点说明，@ 可以提到别的东西' : 'Add notes. @ mentions other things.'}
            onFocus={() => setWriting(true)} onChange={(e) => onChange(e.target.value)} onBlur={() => { if (mentioning.current) return; setWriting(false); onCommit?.(value) }} />
          <MarkdownMentionPopover textareaRef={area} value={value} onChange={onChange} enableSlash={false} onOpenChange={(open) => { mentioning.current = open }} />
        </>
      )}
    </div>
  )
}
