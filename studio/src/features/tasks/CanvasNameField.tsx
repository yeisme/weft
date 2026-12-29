import { useEffect, useRef, useState } from 'react'

/** A name that can be written over where it stands: with a double click, or when it is asked for from outside. */
export function CanvasNameField({ name, label, testId, writing, readOnly, done, onWriting, onName }: {
  name: string
  label: string
  testId: string
  writing: boolean
  readOnly: boolean
  done?: boolean
  onWriting: () => void
  onName: (name: string) => void
}) {
  const [naming, setNaming] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  const open = !readOnly && (naming || writing)
  useEffect(() => {
    if (!open) return
    if (document.activeElement !== field.current) field.current?.select()
    if (writing) onWriting()
  }, [onWriting, open, writing])

  if (!open) return <h3 className="weft-node-name" data-done={done || undefined} onDoubleClick={(e) => { if (readOnly) return; e.stopPropagation(); setNaming(true) }}>{name}</h3>
  return (
    <input ref={field} className="weft-node-name" defaultValue={name} aria-label={label} data-testid={testId} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()} onFocus={() => setNaming(true)}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Escape') e.currentTarget.value = name
        if (e.key === 'Escape' || e.key === 'Enter') { e.stopPropagation(); e.currentTarget.blur() }
      }}
      onBlur={(e) => { setNaming(false); const next = e.currentTarget.value.trim(); if (next && next !== name) onName(next) }} />
  )
}
