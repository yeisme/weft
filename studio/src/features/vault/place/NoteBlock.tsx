import { useLayoutEffect, useRef } from 'react'
import { MarkdownMentionPopover } from '../../../components/markdown/MarkdownMentionPopover'
import { useI18n } from '../../../i18n'
import { useMdBuildT } from '../../../i18n/mdBuildCopy'

/** What somebody wrote about it. The field is as tall as the words in it, and @ points to other things. */
export function NoteBlock({ value, readOnly, onChange, onCommit }: { value: string; readOnly: boolean; onChange: (text: string) => void; onCommit: (text: string) => void }) {
  const zh = useI18n().locale === 'zh-CN'
  const { mbt } = useMdBuildT()
  const fieldRef = useRef<HTMLTextAreaElement>(null)
  const mentioning = useRef(false)
  useLayoutEffect(() => {
    const el = fieldRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [value])
  if (readOnly && !value) return null
  return (
    <section>
      <h3>{zh ? '备注' : 'Note'}</h3>
      <textarea ref={fieldRef} data-testid="asset-inspector-note-textarea" className="weft-panel-note" rows={1} disabled={readOnly} value={value} aria-label={zh ? '备注' : 'Note'}
        placeholder={zh ? '写一句，@ 可以提到别的东西' : 'Write something. @ mentions other things.'} title={readOnly ? undefined : mbt('inspector.mentionHint')}
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => { if (!mentioning.current) onCommit(value) }} />
      <MarkdownMentionPopover textareaRef={fieldRef} value={value} onChange={onChange} enableSlash={false} disabled={readOnly} onOpenChange={(open) => { mentioning.current = open }} />
    </section>
  )
}
