import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowUpRight, Check, Pencil, Unlink, X } from 'lucide-react'
import { useMdBuildT } from '../../i18n/mdBuildCopy'
import './caretMenu.css'
import { isSafeHref } from './WeftMarkdownInline'

const WIDTH = 320

export interface LiveLinkPopoverProps {
  /** The `<a>` inside the editing surface the caret sits in. */
  anchor: HTMLAnchorElement
  mode: 'view' | 'edit'
  onModeChange: (mode: 'view' | 'edit') => void
  /** Applies a new (already validated) target. */
  onApply: (href: string) => void
  onUnlink: () => void
  onClose: () => void
}

function EditForm({ href, onApply, onCancel }: { href: string; onApply: (href: string) => void; onCancel: () => void }) {
  const { mbt } = useMdBuildT()
  const inputRef = useRef<HTMLInputElement>(null)
  const [invalid, setInvalid] = useState(false)

  useEffect(() => {
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [])

  const submit = () => {
    const next = inputRef.current?.value.trim() ?? ''
    if (!isSafeHref(next)) return setInvalid(true)
    onApply(next)
  }

  return (
    <form data-testid="live-link-form" onSubmit={(e) => { e.preventDefault(); submit() }} className="contents">
      <input
        ref={inputRef} data-testid="live-link-input" defaultValue={href} aria-label={mbt('link.url')} aria-invalid={invalid || undefined} placeholder="https://" spellCheck={false}
        onChange={() => setInvalid(false)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            onCancel()
          }
        }}
      />
      <button type="submit" data-testid="live-link-apply" aria-label={mbt('link.apply')} title={mbt('link.apply')} className="weft-icon-btn"><Check size={15} /></button>
      <button type="button" data-testid="live-link-cancel" aria-label={mbt('link.cancel')} title={mbt('link.cancel')} onClick={onCancel} className="weft-icon-btn"><X size={15} /></button>
      {invalid && <span role="alert" className="sr-only">{mbt('link.invalid')}</span>}
    </form>
  )
}

/**
 * The "Edit link" micro-popover of the rich editor. It follows the caret into a link (`view`: the
 * target, open / edit / remove) and opens straight into `edit` on ⌘+Click. Editing the target never
 * turns the block into raw Markdown: it patches the `<a href>` and the block re-serialises.
 */
export function LiveLinkPopover({ anchor, mode, onModeChange, onApply, onUnlink, onClose }: LiveLinkPopoverProps) {
  const { mbt } = useMdBuildT()
  const rootRef = useRef<HTMLDivElement>(null)
  const href = anchor.getAttribute('href') ?? ''

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (!rootRef.current?.contains(target) && !anchor.contains(target)) onClose()
    }
    const onScroll = () => {
      if (mode === 'view') onClose()
    }
    document.addEventListener('mousedown', onPointerDown)
    window.addEventListener('scroll', onScroll, true)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [anchor, mode, onClose])

  const rect = anchor.getBoundingClientRect()
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280
  const width = Math.min(WIDTH, Math.max(240, vw - 24))
  const left = Math.max(12, Math.min(rect.left, vw - width - 12))

  const popover = (
    <div
      ref={rootRef}
      role="dialog"
      aria-label={mbt('link.edit')}
      data-testid="live-link-popover"
      data-mode={mode}
      // Buttons must not steal the editor's focus; the address input is the one thing that may.
      onMouseDown={(e) => {
        if (!(e.target as HTMLElement).closest('input')) e.preventDefault()
      }}
      style={{ top: rect.bottom + 6, left, width }}
      className="weft-popover weft-caret-menu weft-caret-bar"
    >
      {mode === 'edit' ? (
        <EditForm href={href} onApply={onApply} onCancel={() => onModeChange('view')} />
      ) : (
        <>
          <span data-testid="live-link-href" title={href} className="weft-caret-address">{href}</span>
          <button type="button" data-testid="live-link-edit" aria-label={mbt('link.edit')} title={mbt('link.edit')} onClick={() => onModeChange('edit')} className="weft-icon-btn"><Pencil size={14} /></button>
          <a href={href} target="_blank" rel="noopener noreferrer" data-testid="live-link-open" aria-label={mbt('link.open')} title={mbt('link.open')} className="weft-icon-btn"><ArrowUpRight size={15} /></a>
          <button type="button" data-testid="live-link-unlink" aria-label={mbt('link.unlink')} title={mbt('link.unlink')} onClick={onUnlink} className="weft-icon-btn"><Unlink size={14} /></button>
        </>
      )}
    </div>
  )
  return typeof document !== 'undefined' ? createPortal(popover, document.body) : popover
}
