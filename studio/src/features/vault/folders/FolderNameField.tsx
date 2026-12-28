import { useEffect, useRef } from 'react'
import { useI18n } from '../../../i18n'

/** A name that is typed where it stands. Enter or a click elsewhere keeps it, Escape does not. */
export function FolderNameField({ value, onDone }: { value: string; onDone: (name: string | null) => void }) {
  const zh = useI18n().locale === 'zh-CN'
  const fieldRef = useRef<HTMLInputElement>(null)
  const over = useRef(false)
  useEffect(() => {
    fieldRef.current?.focus({ preventScroll: true })
    fieldRef.current?.select()
    fieldRef.current?.scrollIntoView?.({ block: 'nearest' })
  }, [])
  const done = (name: string | null) => {
    if (over.current) return
    over.current = true
    onDone(name && name.trim() && name.trim() !== value ? name.trim() : null)
  }
  return (
    <input ref={fieldRef} defaultValue={value} data-testid="folder-name-field" aria-label={zh ? '文件夹名称' : 'Folder name'} maxLength={120} spellCheck={false}
      className="weft-rail-field"
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onBlur={(e) => done(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Enter') { e.preventDefault(); done(e.currentTarget.value) }
        if (e.key === 'Escape') { e.preventDefault(); done(null) }
      }} />
  )
}
