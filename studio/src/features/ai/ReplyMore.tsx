import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Ellipsis } from 'lucide-react'
import { useI18n } from '../../i18n'

/** Expand inside the page so the drawer edge, scroll clipping and the composer never cover an action. */
export function ReplyMore({ id, children }: { id: string; children: ReactNode }) {
  const { locale } = useI18n()
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const panelId = useId()
  const label = locale === 'zh-CN' ? '更多操作' : 'More actions'
  useEffect(() => {
    if (!open) return
    panel.current?.scrollIntoView?.({ block: 'nearest' })
    const outside = (e: Event) => {
      const node = e.target as Node
      if (!trigger.current?.contains(node) && !panel.current?.contains(node)) setOpen(false)
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      setOpen(false)
      trigger.current?.focus()
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    document.addEventListener('keydown', escape, true)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
      document.removeEventListener('keydown', escape, true)
    }
  }, [open])
  return (
    <>
      <button type="button" ref={trigger} data-testid={`thread-more-${id}`} aria-label={label} title={label}
        aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(value => !value)}>
        <Ellipsis size={16} />
      </button>
      <div ref={panel} id={panelId} className="weft-reply-more" hidden={!open}
        onClick={e => {
          if (open && (e.target as Element).closest('button')) {
            setOpen(false)
            trigger.current?.focus()
          }
        }}>
        {children}
      </div>
    </>
  )
}
